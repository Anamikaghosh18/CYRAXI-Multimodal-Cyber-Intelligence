"""
Google Drive Streaming Dataset Reader
Streams the Phishpedia zip archive directly from Google Drive into memory —
no local download required.

How it works:
  1. Fetches the Drive file into a BytesIO buffer (streamed, not saved to disk)
  2. Opens the BytesIO buffer as a ZipFile
  3. Yields canonical observations exactly like PhishpediaDatasetReader

Usage in code:
    from modules.dataset_adapter.gdrive_reader import GDriveDatasetReader

    reader = GDriveDatasetReader()   # uses GDRIVE_DATASET_FILE_ID from env
    for obs in reader.stream_observations(limit=100):
        print(obs["observation_id"])

Environment variables (set in .env):
    GDRIVE_DATASET_FILE_ID   Google Drive file ID (default: project dataset)
    PHISHPEDIA_ARCHIVE_PATH  Ignored — Drive reader streams directly
"""

from __future__ import annotations

import io
import os
import sys
import zipfile
from typing import Generator, Dict, Any

from modules.dataset_adapter.reader import (
    assign_dataset_split,
    record_to_canonical_observation,
    parse_info_content,
)

# ── Default Drive file ID ──────────────────────────────────────────────────────
# https://drive.google.com/file/d/1ZrpEFKKjqUmbu5IQAZwQOzEjKfxRpS4p/view
DEFAULT_FILE_ID = "1ZrpEFKKjqUmbu5IQAZwQOzEjKfxRpS4p"

# Google Drive direct-download endpoint
_GDRIVE_URL = "https://drive.google.com/uc?export=download&id={file_id}&confirm=t"


def _stream_drive_to_buffer(file_id: str, verbose: bool = True) -> io.BytesIO:
    """
    Download a public Google Drive file into an in-memory BytesIO buffer.
    Nothing is written to disk.

    Args:
        file_id: The Google Drive file ID.
        verbose: Print download progress.

    Returns:
        A seekable BytesIO buffer containing the full file contents.

    Raises:
        RuntimeError: If the download fails or the file is not publicly shared.
    """
    import urllib.request
    import urllib.error

    url = _GDRIVE_URL.format(file_id=file_id)

    if verbose:
        print(f"  [GDrive] Streaming file_id={file_id} into memory ...", flush=True)

    buf = io.BytesIO()

    try:
        with urllib.request.urlopen(url) as response:
            content_length = response.headers.get("Content-Length")
            total = int(content_length) if content_length else None
            downloaded = 0
            chunk_size = 1024 * 256  # 256 KB chunks

            while True:
                chunk = response.read(chunk_size)
                if not chunk:
                    break
                buf.write(chunk)
                downloaded += len(chunk)

                if verbose:
                    mb = downloaded / 1_048_576
                    if total:
                        pct = downloaded / total * 100
                        print(f"\r  [GDrive] {pct:.1f}%  {mb:.1f} MB", end="", flush=True)
                    else:
                        print(f"\r  [GDrive] {mb:.1f} MB streamed", end="", flush=True)

    except urllib.error.URLError as exc:
        raise RuntimeError(
            f"Failed to stream from Google Drive (file_id={file_id}): {exc}\n"
            "Make sure the file is publicly shared ('Anyone with the link can view')."
        ) from exc

    if verbose:
        mb = downloaded / 1_048_576
        print(f"\r  [GDrive] Loaded {mb:.1f} MB into memory.           ", flush=True)

    buf.seek(0)
    return buf


class GDriveDatasetReader:
    """
    Stream-reads observations from the Phishpedia dataset hosted on Google Drive.
    The zip file is never saved to disk — it is loaded into an in-memory buffer
    and read as a ZipFile.

    Args:
        file_id:    Google Drive file ID. Defaults to GDRIVE_DATASET_FILE_ID env var
                    or the project's dataset file.
        dataset_id: Logical dataset identifier stamped on every observation.
        verbose:    Print streaming progress.
    """

    def __init__(
        self,
        file_id: str | None = None,
        dataset_id: str = "phishpedia_primary",
        verbose: bool = True,
    ) -> None:
        self.file_id   = file_id or os.getenv("GDRIVE_DATASET_FILE_ID", DEFAULT_FILE_ID)
        self.dataset_id = dataset_id
        self.verbose    = verbose
        self._buffer: io.BytesIO | None = None  # cached after first load

    def _get_buffer(self) -> io.BytesIO:
        """Lazy-load the buffer — downloads once, reuses for multiple stream calls."""
        if self._buffer is None:
            self._buffer = _stream_drive_to_buffer(self.file_id, verbose=self.verbose)
        else:
            self._buffer.seek(0)
        return self._buffer

    def stream_observations(
        self,
        limit: int = 50,
        offset: int = 0,
    ) -> Generator[Dict[str, Any], None, None]:
        """
        Yield canonical observation dicts directly from the in-memory zip buffer.

        Args:
            limit:  Maximum number of observations to yield.
            offset: Skip this many observations from the start of the archive.

        Yields:
            Canonical observation dicts (same schema as PhishpediaDatasetReader).
        """
        buf = self._get_buffer()

        with zipfile.ZipFile(buf, "r") as zf:
            # Group zip entries by top-level capture directory
            dirs_seen: Dict[str, list] = {}
            for name in zf.namelist():
                parts = name.strip("/").split("/")
                if len(parts) >= 2:
                    top_dir  = parts[0]
                    file_name = parts[1]
                    dirs_seen.setdefault(top_dir, []).append(file_name)

            sorted_dirs  = sorted(dirs_seen.keys())
            target_dirs  = sorted_dirs[offset: offset + limit]

            for d in target_dirs:
                available_files = dirs_seen[d]
                info_dict: Dict[str, Any] = {}

                if "info.txt" in available_files:
                    try:
                        raw_bytes  = zf.read(f"{d}/info.txt")
                        content_str = raw_bytes.decode("utf-8", errors="replace")
                        info_dict  = parse_info_content(content_str)
                    except Exception:
                        info_dict = {}

                yield record_to_canonical_observation(
                    dataset_id=self.dataset_id,
                    source_record_id=d,
                    info_dict=info_dict,
                    available_files=available_files,
                    source_archive_path=f"gdrive://{self.file_id}",
                    split=assign_dataset_split(self.dataset_id, d, info_dict),
                )

    def total_count(self) -> int:
        """Return the number of capture directories in the archive."""
        buf = self._get_buffer()
        with zipfile.ZipFile(buf, "r") as zf:
            dirs = {
                name.strip("/").split("/")[0]
                for name in zf.namelist()
                if "/" in name.strip("/")
            }
        return len(dirs)

