"""
CYRAXI Test Dataset Slicer & Stack Populator
=============================================
Downloads ONLY a small test subset (default: 100 observations) from the large
Google Drive Phishpedia ZIP archive without downloading the full multi-GB file,
updates .env to point to data/phish_sample_test.zip, and optionally populates
RustFS (S3) and Neo4j.

Usage:
    # 1. Download 100-observation test slice from Google Drive & update .env:
    python scripts/setup_test_dataset.py --limit 100

    # 2. Download + populate Neo4j + populate RustFS in one command:
    python scripts/setup_test_dataset.py --limit 100 --populate
"""

from __future__ import annotations

import argparse
import io
import os
import re
import struct
import subprocess
import sys
import urllib.error
import urllib.request
import zipfile
from pathlib import Path
from typing import Dict, List, Optional, Tuple

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from modules.dataset_adapter.s3_artifacts import load_project_env

DEFAULT_FILE_ID = "1ZrpEFKKjqUmbu5IQAZwQOzEjKfxRpS4p"
DEFAULT_OUTPUT = "data/phish_sample_test.zip"


def _resolve_gdrive_url(file_id: str) -> Tuple[str, urllib.request.OpenerDirector]:
    """Resolve Google Drive direct download URL, handling large-file virus-scan confirmation."""
    import http.cookiejar

    cj = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
    opener.addheaders = [("User-Agent", "Mozilla/5.0")]

    base_url = f"https://drive.usercontent.google.com/download?id={file_id}&export=download&confirm=t"
    req = urllib.request.Request(base_url, method="HEAD")
    try:
        with opener.open(req, timeout=20) as resp:
            return resp.geturl(), opener
    except Exception:
        fallback = f"https://drive.google.com/uc?export=download&id={file_id}&confirm=t"
        return fallback, opener


def _http_range_get(opener: urllib.request.OpenerDirector, url: str, start: int, end: int, retries: int = 3) -> Tuple[int, bytes, Optional[int]]:
    """Fetch byte range [start, end] inclusive with retries. Returns (status, data, total_size)."""
    import time
    last_err = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"Range": f"bytes={start}-{end}"})
            with opener.open(req, timeout=60) as resp:
                status = getattr(resp, "status", 200)
                cr = resp.headers.get("Content-Range", "")
                total = None
                m = re.search(r"/(\d+)$", cr)
                if m:
                    total = int(m.group(1))
                elif resp.headers.get("Content-Length"):
                    total = int(resp.headers["Content-Length"])
                return status, resp.read(), total
        except Exception as exc:
            last_err = exc
            if attempt < retries - 1:
                time.sleep(2 ** attempt)
    raise last_err


def _get_content_length(opener: urllib.request.OpenerDirector, url: str) -> Optional[int]:
    """Probe total file size via Range bytes=0-0."""
    status, _, total = _http_range_get(opener, url, 0, 0)
    if status == 206 and total:
        return total
    return None


def download_test_slice_streaming(opener: urllib.request.OpenerDirector, url: str, output_path: Path, limit_obs: int = 100) -> int:
    """
    Fallback when Range requests are unavailable: stream from byte 0, parse ZIP
    Local File Headers (PK\\x03\\x04) on the fly, and close the stream as soon as
    `limit_obs` observation directories have been collected.
    """
    import zlib

    print(f"  [GDrive] Streaming first {limit_obs} observations from archive start...")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    seen_dirs: List[str] = []
    seen_set = set()
    written = 0

    with opener.open(url, timeout=60) as resp, zipfile.ZipFile(output_path, "w", compression=zipfile.ZIP_DEFLATED) as out_zf:
        buf = bytearray()

        def _ensure_bytes(n: int) -> bool:
            while len(buf) < n:
                chunk = resp.read(262144)
                if not chunk:
                    return False
                buf.extend(chunk)
            return True

        while True:
            if not _ensure_bytes(4):
                break
            sig = bytes(buf[:4])
            if sig != b"PK\x03\x04":
                # Reached Central Directory or non-local header
                break
            if not _ensure_bytes(30):
                break
            _, _, flags, method, _, _, _, comp_size, _, fn_len, ex_len = struct.unpack("<IHHHHHIIIHH", buf[:30])
            if flags & 0x08:
                raise RuntimeError("ZIP uses streaming data descriptors; Range request is required for slicing.")
            header_total = 30 + fn_len + ex_len
            if not _ensure_bytes(header_total + comp_size):
                break

            fname = bytes(buf[30: 30 + fn_len]).decode("utf-8", errors="replace")
            raw_comp = bytes(buf[header_total: header_total + comp_size])
            del buf[: header_total + comp_size]

            parts = fname.strip("/").split("/")
            if len(parts) < 2 or fname.endswith("/"):
                continue
            top_dir = parts[0]
            if top_dir not in seen_set:
                if len(seen_dirs) >= limit_obs:
                    break
                seen_set.add(top_dir)
                seen_dirs.append(top_dir)

            if method == 0:
                payload = raw_comp
            elif method == 8:
                payload = zlib.decompress(raw_comp, -zlib.MAX_WBITS)
            else:
                continue
            out_zf.writestr(fname, payload)
            written += 1
            if written % 25 == 0:
                print(f"\r  [GDrive] Streamed {len(seen_dirs)}/{limit_obs} observations ({written} files)...", end="", flush=True)

    print()
    size_mb = output_path.stat().st_size / (1024 * 1024)
    print(f"  [GDrive] Saved test dataset: {output_path} ({size_mb:.2f} MB, {len(seen_dirs)} observations)")
    return len(seen_dirs)


def _find_eocd_and_cd(opener: urllib.request.OpenerDirector, url: str, total_size: int) -> Tuple[int, int]:
    """Locate Central Directory offset and size from End of Central Directory (supports ZIP64)."""
    tail_size = min(65536 + 22, total_size)
    _, tail, _ = _http_range_get(opener, url, total_size - tail_size, total_size - 1)

    eocd_pos = tail.rfind(b"PK\x05\x06")
    if eocd_pos == -1:
        raise RuntimeError("Could not find ZIP End of Central Directory.")

    eocd = tail[eocd_pos: eocd_pos + 22]
    _, _, _, _, _, cd_size, cd_offset, _ = struct.unpack("<IHHHHIIH", eocd)

    # Handle ZIP64 if values are 0xFFFFFFFF
    if cd_offset == 0xFFFFFFFF or cd_size == 0xFFFFFFFF:
        loc_pos = tail.rfind(b"PK\x06\x07", 0, eocd_pos)
        if loc_pos == -1:
            raise RuntimeError("ZIP64 locator not found.")
        _, _, zip64_eocd_offset, _ = struct.unpack("<IIQI", tail[loc_pos: loc_pos + 20])
        _, z64, _ = _http_range_get(opener, url, zip64_eocd_offset, zip64_eocd_offset + 55)
        if z64[:4] != b"PK\x06\x06":
            raise RuntimeError("Invalid ZIP64 EOCD record.")
        cd_size, cd_offset = struct.unpack("<QQ", z64[40:56])

    return cd_offset, cd_size


def _parse_cd_entries(cd_bytes: bytes) -> List[Tuple[str, int, int, int]]:
    """
    Parse Central Directory entries.
    Returns list of (filename, compression_method, compressed_size, local_header_offset).
    """
    entries = []
    pos = 0
    n = len(cd_bytes)
    while pos + 46 <= n:
        if cd_bytes[pos: pos + 4] != b"PK\x01\x02":
            break
        (
            _sig, _ver_made, _ver_need, _flags, method,
            _mtime, _mdate, _crc, comp_size, uncomp_size,
            fname_len, extra_len, comment_len, _disk, _iattr, _eattr, lfh_offset
        ) = struct.unpack("<IHHHHHHIIIHHHHHII", cd_bytes[pos: pos + 46])

        fname_start = pos + 46
        fname = cd_bytes[fname_start: fname_start + fname_len].decode("utf-8", errors="replace")
        extra = cd_bytes[fname_start + fname_len: fname_start + fname_len + extra_len]

        # Handle ZIP64 extra field (0x0001)
        if comp_size == 0xFFFFFFFF or uncomp_size == 0xFFFFFFFF or lfh_offset == 0xFFFFFFFF:
            epos = 0
            while epos + 4 <= len(extra):
                eid, esize = struct.unpack("<HH", extra[epos: epos + 4])
                edata = extra[epos + 4: epos + 4 + esize]
                if eid == 0x0001:
                    off = 0
                    if uncomp_size == 0xFFFFFFFF and off + 8 <= len(edata):
                        uncomp_size = struct.unpack("<Q", edata[off: off + 8])[0]
                        off += 8
                    if comp_size == 0xFFFFFFFF and off + 8 <= len(edata):
                        comp_size = struct.unpack("<Q", edata[off: off + 8])[0]
                        off += 8
                    if lfh_offset == 0xFFFFFFFF and off + 8 <= len(edata):
                        lfh_offset = struct.unpack("<Q", edata[off: off + 8])[0]
                        off += 8
                epos += 4 + esize

        entries.append((fname, method, comp_size, lfh_offset))
        pos = fname_start + fname_len + extra_len + comment_len

    return entries


def download_test_slice_via_range(file_id: str, output_path: Path, limit_obs: int = 100) -> int:
    """Fetch only the first `limit_obs` observation folders from Google Drive via HTTP Range (with streaming fallback)."""
    url, opener = _resolve_gdrive_url(file_id)
    total_size = _get_content_length(opener, url)
    if not total_size:
        return download_test_slice_streaming(opener, url, output_path, limit_obs=limit_obs)

    print(f"  [GDrive] Remote archive size: {total_size / (1024**2):.1f} MB")
    cd_offset, cd_size = _find_eocd_and_cd(opener, url, total_size)
    print(f"  [GDrive] Fetching ZIP Central Directory ({cd_size / 1024:.1f} KB)...")
    _, cd_bytes, _ = _http_range_get(opener, url, cd_offset, cd_offset + cd_size - 1)

    entries = _parse_cd_entries(cd_bytes)
    if not entries:
        raise RuntimeError("No entries parsed from ZIP Central Directory.")

    # Select first `limit_obs` distinct observation directories
    selected_dirs: List[str] = []
    seen_dirs = set()
    dir_entries: Dict[str, List[Tuple[str, int, int, int]]] = {}

    for entry in entries:
        fname = entry[0]
        parts = fname.strip("/").split("/")
        if len(parts) < 2 or fname.endswith("/"):
            continue
        top_dir = parts[0]
        if top_dir not in seen_dirs:
            if len(selected_dirs) >= limit_obs:
                continue
            seen_dirs.add(top_dir)
            selected_dirs.append(top_dir)
        dir_entries.setdefault(top_dir, []).append(entry)

    # Sort by lfh_offset and coalesce nearby byte ranges (<= 512 KB gap) into bulk spans
    target_entries = [e for d in selected_dirs for e in dir_entries[d]]
    target_entries.sort(key=lambda e: e[3])
    spans = []  # list of [span_start, span_end, list_of_entries]
    max_gap = 512 * 1024
    for entry in target_entries:
        fname, method, comp_size, lfh_offset = entry
        est_end = min(total_size - 1, lfh_offset + 30 + len(fname.encode("utf-8")) + 256 + comp_size)
        if spans and lfh_offset <= spans[-1][1] + max_gap:
            spans[-1][1] = max(spans[-1][1], est_end)
            spans[-1][2].append(entry)
        else:
            spans.append([lfh_offset, est_end, [entry]])

    print(f"  [GDrive] Selected {len(selected_dirs)} observations ({len(target_entries)} files in {len(spans)} bulk span(s)). Downloading...")

    output_path.parent.mkdir(parents=True, exist_ok=True)
    import zlib

    written = 0
    with zipfile.ZipFile(output_path, "w", compression=zipfile.ZIP_DEFLATED) as out_zf:
        for s_idx, (s_start, s_end, s_entries) in enumerate(spans, 1):
            _, span_bytes, _ = _http_range_get(opener, url, s_start, s_end)
            for fname, method, comp_size, lfh_offset in s_entries:
                rel = lfh_offset - s_start
                if span_bytes[rel: rel + 4] != b"PK\x03\x04":
                    continue
                fn_len, ex_len = struct.unpack("<HH", span_bytes[rel + 26: rel + 30])
                data_start = rel + 30 + fn_len + ex_len
                raw_comp = span_bytes[data_start: data_start + comp_size]

                if method == 0:
                    payload = raw_comp
                elif method == 8:
                    payload = zlib.decompress(raw_comp, -zlib.MAX_WBITS)
                else:
                    continue

                out_zf.writestr(fname, payload)
                written += 1
            print(f"  [GDrive] Span {s_idx}/{len(spans)} complete ({written}/{len(target_entries)} files)...", flush=True)
    size_mb = output_path.stat().st_size / (1024 * 1024)
    print(f"  [GDrive] Saved test dataset: {output_path} ({size_mb:.2f} MB, {len(selected_dirs)} observations)")
    return len(selected_dirs)


def _update_env_archive_path(archive_rel_path: str) -> None:
    """Point PHISHPEDIA_ARCHIVE_PATH in .env to the test dataset."""
    env_path = ROOT / ".env"
    if not env_path.is_file():
        example = ROOT / ".env.example"
        if example.is_file():
            env_path.write_text(example.read_text(encoding="utf-8"), encoding="utf-8")
        else:
            env_path.write_text("", encoding="utf-8")

    lines = env_path.read_text(encoding="utf-8").splitlines()
    updated = False
    new_lines = []
    for line in lines:
        stripped = line.strip()
        if stripped.startswith("PHISHPEDIA_ARCHIVE_PATH=") or stripped.startswith("# PHISHPEDIA_ARCHIVE_PATH="):
            new_lines.append(f"PHISHPEDIA_ARCHIVE_PATH={archive_rel_path}")
            updated = True
        else:
            new_lines.append(line)

    if not updated:
        new_lines.append(f"PHISHPEDIA_ARCHIVE_PATH={archive_rel_path}")

    env_path.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
    print(f"  [env] Updated .env -> PHISHPEDIA_ARCHIVE_PATH={archive_rel_path}")


def main() -> int:
    load_project_env()

    parser = argparse.ArgumentParser(description="Download a lightweight test dataset slice from Google Drive and connect CYRAXI.")
    parser.add_argument("--file-id", default=os.getenv("GDRIVE_DATASET_FILE_ID", DEFAULT_FILE_ID))
    parser.add_argument("--output", default=DEFAULT_OUTPUT)
    parser.add_argument("--limit", type=int, default=100, help="Number of observations to slice into the test archive (default: 100)")
    parser.add_argument("--populate", action="store_true", help="Also populate RustFS and Neo4j immediately")
    parser.add_argument("--overwrite", action="store_true", help="Re-download test archive even if it exists")
    args = parser.parse_args()

    out_path = ROOT / args.output

    print("=" * 64)
    print("  CYRAXI — Test Dataset Slicer & Connector")
    print("=" * 64)

    if out_path.exists() and not args.overwrite:
        print(f"  [dataset] Test archive already exists: {out_path}")
    else:
        download_test_slice_via_range(args.file_id, out_path, limit_obs=args.limit)

    _update_env_archive_path(args.output)

    if args.populate:
        print("\n  [populate] Importing test artifacts into RustFS...")
        subprocess.run(
            [sys.executable, "scripts/import_archive_to_rustfs.py", "--archive", args.output],
            cwd=ROOT,
            check=False,
        )
        print("\n  [populate] Running pipeline to populate Neo4j...")
        subprocess.run(
            [sys.executable, "run_pipeline.py", "--archive", args.output, "--limit", str(args.limit)],
            cwd=ROOT,
            check=False,
        )
    else:
        print("\n  Next steps to start services & populate DBs:")
        print("    1. docker compose up -d neo4j rustfs")
        print(f"    2. python scripts/import_archive_to_rustfs.py --archive {args.output}")
        print(f"    3. python run_pipeline.py --archive {args.output} --limit {args.limit}")
        print("    4. python backend_main.py")
        print("    5. cd frontend && npm run dev")

    print("=" * 64)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
