"""Create an auditable, deduplicated metadata manifest from the Phishpedia ZIP.

Raw ZIP artifacts are read-only. Outputs are lightweight JSONL files under
outputs/cleaned_dataset by default; screenshots and HTML are not duplicated.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from modules.dataset_adapter.reader import PhishpediaDatasetReader


def normalize_url(raw_url: str) -> tuple[str | None, str | None]:
    """Normalize URL scheme/host/default port and strip fragment only."""
    try:
        parts = urlsplit(str(raw_url).strip())
        scheme = parts.scheme.lower()
        if scheme not in {"http", "https"} or not parts.hostname:
            return None, "unsupported_or_missing_scheme_or_host"
        hostname = parts.hostname.encode("idna").decode("ascii").lower().rstrip(".")
        port = parts.port
        netloc = f"[{hostname}]" if ":" in hostname else hostname
        if port and not ((scheme == "http" and port == 80) or (scheme == "https" and port == 443)):
            netloc = f"{netloc}:{port}"
        if parts.username or parts.password:
            return None, "userinfo_in_url"
        path = parts.path or "/"
        return urlunsplit((scheme, netloc, path, parts.query, "")), None
    except (ValueError, UnicodeError):
        return None, "malformed_url"


def clean_dataset(archive: Path, output_dir: Path, limit: int = 0, offset: int = 0) -> dict:
    output_dir.mkdir(parents=True, exist_ok=True)
    clean_path = output_dir / "cleaned_observations.jsonl"
    audit_path = output_dir / "excluded_records.jsonl"
    reader = PhishpediaDatasetReader(str(archive))
    counts = Counter()
    families = Counter()
    brands = Counter()
    unique_urls: dict[str, tuple[str, str | None]] = {}
    sample_limit = limit if limit > 0 else 2**31 - 1

    with clean_path.open("w", encoding="utf-8") as clean_file, audit_path.open("w", encoding="utf-8") as audit_file:
        for obs in reader.stream_observations(limit=sample_limit, offset=offset):
            counts["source_records"] += 1
            raw_url = (obs.get("url") or {}).get("raw") or ""
            canonical_url, error = normalize_url(raw_url)
            source = obs.get("source") or {}
            family_id = source.get("family_id")
            if error:
                counts[f"excluded_{error}"] += 1
                audit_file.write(json.dumps({
                    "observation_id": obs.get("observation_id"),
                    "source_record_id": obs.get("source_record_id"),
                    "reason": error,
                    "raw_url": raw_url,
                }, ensure_ascii=False) + "\n")
                continue

            prior = unique_urls.get(canonical_url)
            if prior:
                counts["excluded_duplicate_url"] += 1
                previous_obs_id, previous_family = prior
                conflict = previous_family != family_id
                if conflict:
                    counts["duplicate_family_conflicts"] += 1
                audit_file.write(json.dumps({
                    "observation_id": obs.get("observation_id"),
                    "source_record_id": obs.get("source_record_id"),
                    "reason": "duplicate_normalized_url",
                    "duplicate_of": previous_obs_id,
                    "family_label_conflict": conflict,
                }, ensure_ascii=False) + "\n")
                continue
            unique_urls[canonical_url] = (obs["observation_id"], family_id)

            label = (obs.get("label") or {}).get("ground_truth") or {}
            network = obs.get("network") or {}
            availability = obs.get("availability") or {}
            url = obs.get("url") or {}
            record = {
                "schema_version": "1.0.0",
                "observation_id": obs["observation_id"],
                "source_record_id": obs.get("source_record_id"),
                "canonical_url": canonical_url,
                "url": {
                    "raw": raw_url,
                    "host": (url.get("host") or "").lower(),
                    "registered_domain": url.get("domain"),
                    "path": url.get("path") or "/",
                    "query": url.get("query"),
                    "scheme": url.get("scheme"),
                },
                "network": {
                    "ip": network.get("ip"),
                    "asn": network.get("asn"),
                    "country_code": network.get("country_code"),
                },
                "label": {
                    "class": label.get("normalized_label") or "phishing",
                    "provenance": "Phishpedia source annotation; archive records are phishing examples",
                    "target_brand": label.get("target_brand"),
                },
                "campaign_family_id": family_id,
                "artifact_availability": {
                    "html": bool(availability.get("has_html")),
                    "screenshot": bool(availability.get("has_screenshot")),
                    "ocr_text": bool(availability.get("has_ocr")),
                },
                "captured_at": (obs.get("timestamps") or {}).get("captured_at"),
            }
            clean_file.write(json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n")
            counts["retained_records"] += 1
            counts["records_with_html"] += int(record["artifact_availability"]["html"])
            counts["records_with_screenshot"] += int(record["artifact_availability"]["screenshot"])
            counts["records_with_ocr_text"] += int(record["artifact_availability"]["ocr_text"])
            counts["records_with_family_label"] += int(bool(family_id))
            families[str(family_id or "__unlabeled__")] += 1
            brands[str(label.get("target_brand") or "__unlabeled__")] += 1

    class_counts = Counter()
    with clean_path.open("r", encoding="utf-8") as stream:
        for line in stream:
            row = json.loads(line)
            class_counts[row["label"]["class"]] += 1

    summary = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "source_archive": str(archive),
        "source_archive_bytes": archive.stat().st_size,
        "source_archive_mtime": datetime.fromtimestamp(archive.stat().st_mtime, timezone.utc).isoformat(),
        "offset": offset,
        "requested_limit": limit or None,
        "counts": dict(counts),
        "class_counts": dict(class_counts),
        "unique_campaign_families": len([x for x in families if x != "__unlabeled__"]),
        "top_campaign_family_sizes": families.most_common(10),
        "unique_target_brands": len([x for x in brands if x != "__unlabeled__"]),
        "cleaned_manifest": str(clean_path),
        "excluded_record_audit": str(audit_path),
        "training_readiness": {
            "binary_phishing_classifier": "blocked: source archive contains phishing examples only; benign samples are required",
            "campaign_link_model": "ready if at least two distinct family IDs and positive same-family pairs remain",
        },
    }
    (output_dir / "cleaning_summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Clean Phishpedia metadata without altering the source archive.")
    parser.add_argument("--archive", type=Path, default=ROOT / "data/phish_sample_30k.zip")
    parser.add_argument("--output-dir", type=Path, default=ROOT / "outputs/cleaned_dataset")
    parser.add_argument("--limit", type=int, default=0, help="0 means all records")
    parser.add_argument("--offset", type=int, default=0)
    args = parser.parse_args()
    print(json.dumps(clean_dataset(args.archive, args.output_dir, args.limit, args.offset), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
