"""
CYRAXI Dataset Downloader
Downloads the Phishpedia dataset archive from Google Drive.

Usage:
    python scripts/download_dataset.py
    python scripts/download_dataset.py --output data/phish_sample_30k.zip
    python scripts/download_dataset.py --file-id YOUR_FILE_ID --output data/phish_sample_30k.zip

The Google Drive file ID is read from (in priority order):
    1. --file-id CLI argument
    2. GDRIVE_DATASET_FILE_ID environment variable (from .env)
    3. Hardcoded default from the project dataset link
"""

import argparse
import os
import sys
import urllib.request
import urllib.error
from pathlib import Path


# ── Default from project Google Drive link ────────────────────────────────────
# https://drive.google.com/file/d/1ZrpEFKKjqUmbu5IQAZwQOzEjKfxRpS4p/view
DEFAULT_FILE_ID   = "1ZrpEFKKjqUmbu5IQAZwQOzEjKfxRpS4p"
DEFAULT_OUTPUT    = "data/phish_sample_30k.zip"

# Google Drive direct-download URL template
GDRIVE_URL = "https://drive.google.com/uc?export=download&id={file_id}&confirm=t"


def _load_dotenv(env_path: str = ".env") -> None:
    """Minimal .env loader — avoids python-dotenv dependency."""
    if not os.path.exists(env_path):
        return
    with open(env_path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            key   = key.strip()
            value = value.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = value


def _progress_hook(block_num: int, block_size: int, total_size: int) -> None:
    """Display a simple download progress bar."""
    if total_size <= 0:
        downloaded = block_num * block_size
        print(f"\r  Downloaded {downloaded / 1_048_576:.1f} MB ...", end="", flush=True)
        return
    downloaded = min(block_num * block_size, total_size)
    pct        = downloaded / total_size * 100
    bar_len    = 40
    filled     = int(bar_len * downloaded / total_size)
    bar        = "█" * filled + "░" * (bar_len - filled)
    mb_done    = downloaded / 1_048_576
    mb_total   = total_size / 1_048_576
    print(f"\r  [{bar}] {pct:5.1f}%  {mb_done:.1f}/{mb_total:.1f} MB", end="", flush=True)


def download(file_id: str, output_path: str, overwrite: bool = False) -> str:
    """
    Download a public Google Drive file by its file ID.

    Args:
        file_id:     Google Drive file ID.
        output_path: Local path to save the downloaded file.
        overwrite:   If False, skip download when file already exists.

    Returns:
        Absolute path to the downloaded file.
    """
    output = Path(output_path)
    output.parent.mkdir(parents=True, exist_ok=True)

    if output.exists() and not overwrite:
        size_mb = output.stat().st_size / 1_048_576
        print(f"  Dataset already present: {output}  ({size_mb:.1f} MB)")
        print("  Use --overwrite to re-download.")
        return str(output.resolve())

    url = GDRIVE_URL.format(file_id=file_id)

    print(f"  Source  : Google Drive (file_id={file_id})")
    print(f"  URL     : {url}")
    print(f"  Dest    : {output.resolve()}")
    print()

    try:
        urllib.request.urlretrieve(url, str(output), reporthook=_progress_hook)
        print()  # newline after progress bar
    except urllib.error.URLError as exc:
        print(f"\n  [ERROR] Download failed: {exc}")
        print("  Check your internet connection and that the file is publicly shared.")
        sys.exit(1)
    except KeyboardInterrupt:
        print("\n  [CANCELLED] Download interrupted.")
        if output.exists():
            output.unlink()
        sys.exit(1)

    size_mb = output.stat().st_size / 1_048_576
    print(f"  Saved   : {output.resolve()}  ({size_mb:.1f} MB)")
    return str(output.resolve())


def main() -> None:
    _load_dotenv()

    parser = argparse.ArgumentParser(
        description="Download the CYRAXI Phishpedia dataset from Google Drive"
    )
    parser.add_argument(
        "--file-id",
        default=os.environ.get("GDRIVE_DATASET_FILE_ID", DEFAULT_FILE_ID),
        help=f"Google Drive file ID (default: {DEFAULT_FILE_ID})",
    )
    parser.add_argument(
        "--output",
        default=os.environ.get("PHISHPEDIA_ARCHIVE_PATH", DEFAULT_OUTPUT),
        help=f"Output path for the downloaded zip (default: {DEFAULT_OUTPUT})",
    )
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="Re-download even if the file already exists",
    )

    args = parser.parse_args()

    print("=" * 60)
    print("  CYRAXI — Dataset Downloader")
    print("=" * 60)

    result = download(
        file_id=args.file_id,
        output_path=args.output,
        overwrite=args.overwrite,
    )

    print()
    print("  Done. Run the pipeline with:")
    print(f"    python run_pipeline.py --archive {args.output} --dry-run --limit 10")
    print("=" * 60)


if __name__ == "__main__":
    main()

