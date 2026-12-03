"""Download Cricsheet ball-by-ball JSON for IPL and men's T20 internationals.

Writes each zip to ml/data/raw/ and unzips it into ml/data/raw/<competition>/.
Re-running is cheap: a zip that is already downloaded is not fetched again, and a
match file that is already unzipped is not extracted again.

Usage (from the repo root):
    ml\\.venv\\Scripts\\python ml/01_download.py
"""

import zipfile
from pathlib import Path

import requests

BASE_URL = "https://cricsheet.org/downloads/"
RAW_DIR = Path(__file__).parent / "data" / "raw"

# competition name (also the folder name) -> zip on cricsheet.org/downloads.
# "t20s" are official men's T20 internationals; "it20s" (non-official internationals)
# is left out on purpose so the model only learns from full-status international cricket.
SOURCES = {
    "ipl": "ipl_male_json.zip",
    "t20i": "t20s_male_json.zip",
}


def download(zip_name):
    target = RAW_DIR / zip_name
    if target.exists():
        print(f"  {zip_name}: already downloaded, skipping")
        return target

    print(f"  {zip_name}: downloading...")
    # Stream to a temporary file and rename at the end, so an interrupted download never
    # leaves a half-written zip that the "already exists" check above would trust.
    partial = target.with_suffix(".part")
    with requests.get(BASE_URL + zip_name, stream=True, timeout=60) as response:
        response.raise_for_status()
        with open(partial, "wb") as out:
            for chunk in response.iter_content(chunk_size=1 << 20):
                out.write(chunk)
    partial.rename(target)
    print(f"  {zip_name}: {target.stat().st_size / 1e6:.1f} MB")
    return target


def unzip(zip_path, folder):
    folder.mkdir(parents=True, exist_ok=True)
    extracted = 0
    with zipfile.ZipFile(zip_path) as archive:
        for member in archive.namelist():
            # Only the match files; the zip also carries a README.txt.
            if not member.endswith(".json"):
                continue
            if (folder / Path(member).name).exists():
                continue
            archive.extract(member, folder)
            extracted += 1
    total = len(list(folder.glob("*.json")))
    print(f"  {folder.name}/: {extracted} new files, {total} match files in total")


def main():
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    for competition, zip_name in SOURCES.items():
        print(f"[{competition}]")
        zip_path = download(zip_name)
        unzip(zip_path, RAW_DIR / competition)


if __name__ == "__main__":
    main()
