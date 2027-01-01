#!/usr/bin/env python3
"""
Builds store-ready Chrome and Firefox MV3 packages from a single codebase.

Usage:
  python3 build.py          # Build both dist/chrome and dist/firefox + zips
  python3 build.py --clean  # Remove dist/ before building
"""

import json
import os
import shutil
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"
EXCLUDED_NAMES = {
    "dist",
    "build.py",
    "manifest.json",
    "manifest.firefox.json",
    "CHROMEWEBSTORE.md",
    "__pycache__",
    ".DS_Store",
}


def copy_sources(target_dir: Path) -> None:
    target_dir.mkdir(parents=True, exist_ok=True)
    for item in ROOT.iterdir():
        if item.name in EXCLUDED_NAMES or item.name.startswith("."):
            continue
        dest = target_dir / item.name
        if item.is_dir():
            shutil.copytree(item, dest, ignore=shutil.ignore_patterns(".DS_Store", "__pycache__"))
        else:
            shutil.copy2(item, dest)


def validate_manifest(target_dir: Path, manifest: dict, target: str) -> None:
    assert manifest.get("manifest_version") == 3, f"{target}: must be MV3"
    refs = []
    if target == "chrome":
        refs.append(manifest["background"]["service_worker"])
        refs.append(manifest["options_page"])
    else:
        refs.extend(manifest["background"]["scripts"])
        refs.append(manifest["options_ui"]["page"])
    refs.append(manifest["action"]["default_popup"])
    refs.extend(manifest.get("icons", {}).values())
    for rel in refs:
        assert (target_dir / rel).is_file(), f"{target}: missing referenced file {rel}"


def create_zip(source_dir: Path, zip_path: Path) -> None:
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(source_dir.rglob("*")):
            if file_path.is_file():
                zf.write(file_path, arcname=file_path.relative_to(source_dir))


def build_target(target: str, base_manifest: dict, firefox_overrides: dict) -> None:
    out_dir = DIST / target
    if out_dir.exists():
        shutil.rmtree(out_dir)

    copy_sources(out_dir)

    manifest = dict(base_manifest)
    if target == "firefox":
        manifest.pop("options_page", None)
        manifest.update(firefox_overrides)

    manifest_path = out_dir / "manifest.json"
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")

    validate_manifest(out_dir, manifest, target)

    zip_path = DIST / f"epoch-{target}.zip"
    create_zip(out_dir, zip_path)
    print(f"Built {target:7s} -> {out_dir.relative_to(ROOT)}/ and {zip_path.relative_to(ROOT)} ({zip_path.stat().st_size:,} bytes)")


def main() -> None:
    if "--clean" in sys.argv and DIST.exists():
        shutil.rmtree(DIST)

    DIST.mkdir(parents=True, exist_ok=True)
    with open(ROOT / "manifest.json", encoding="utf-8") as f:
        base_manifest = json.load(f)
    with open(ROOT / "manifest.firefox.json", encoding="utf-8") as f:
        firefox_overrides = json.load(f)

    build_target("chrome", base_manifest, firefox_overrides)
    build_target("firefox", base_manifest, firefox_overrides)


if __name__ == "__main__":
    main()
