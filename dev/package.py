#!/usr/bin/env python3
"""把 Windows 产物打成便携 zip，并生成 SHA256SUMS.txt。

用法：
  python3 dev/package.py --exe <DeskTidy.exe> [--dll <WebView2Loader.dll>] [--out dist]
"""
import argparse
import hashlib
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--exe", required=True)
    ap.add_argument("--dll", default="")
    ap.add_argument("--out", default=str(ROOT / "dist"))
    args = ap.parse_args()

    exe = Path(args.exe)
    if not exe.is_file():
        raise SystemExit(f"找不到 exe: {exe}")
    conf = json.loads((ROOT / "src-tauri" / "tauri.conf.json").read_text(encoding="utf-8"))
    version = conf["version"]
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    zip_path = out_dir / f"DeskTidy_{version}_win64_portable.zip"
    top = "桌面整理"

    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.write(exe, f"{top}/DeskTidy.exe")
        dll = Path(args.dll) if args.dll else None
        if dll and dll.is_file():
            zf.write(dll, f"{top}/WebView2Loader.dll")
        for name in ["README.md", "README.en.md", "LICENSE", "THIRD-PARTY-NOTICES.md"]:
            p = ROOT / name
            if p.is_file():
                zf.write(p, f"{top}/{name}")
        faq = ROOT / "docs" / "FAQ.md"
        if faq.is_file():
            zf.write(faq, f"{top}/docs/FAQ.md")
        for p in sorted((ROOT / "docs" / "screenshots").glob("*.png")):
            zf.write(p, f"{top}/docs/screenshots/{p.name}")
        for p in sorted((ROOT / "assets").glob("support-*")):
            zf.write(p, f"{top}/assets/{p.name}")

    digest = hashlib.sha256(zip_path.read_bytes()).hexdigest()
    (out_dir / "SHA256SUMS.txt").write_text(f"{digest}  {zip_path.name}\n", encoding="utf-8")
    print(f"打包完成: {zip_path} ({zip_path.stat().st_size} 字节)")
    print(f"SHA256: {digest}")
    if dll and not dll.is_file():
        print("提示: 未找到 WebView2Loader.dll，未打入 zip")


if __name__ == "__main__":
    main()
