#!/usr/bin/env python3
"""Zips the built extension folders for Chrome and Firefox."""
import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")
VERSION = "1.1.4"

def zip_dir(src_dir, out_path):
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for base, _dirs, files in os.walk(src_dir):
            for name in sorted(files):
                full = os.path.join(base, name)
                rel = os.path.relpath(full, src_dir).replace(os.sep, "/")
                zf.write(full, rel)
    print("wrote", out_path, os.path.getsize(out_path), "bytes")

def main():
    for browser in ("chrome", "firefox"):
        src = os.path.join(DIST, browser)
        if not os.path.isdir(src):
            raise SystemExit(f"Missing {src}. Run npm run build first.")
        out = os.path.join(DIST, f"indout-{browser}-v{VERSION}.zip")
        zip_dir(src, out)

if __name__ == "__main__":
    main()
