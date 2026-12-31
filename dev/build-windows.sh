#!/usr/bin/env bash
# 在 Linux 上交叉编译 Windows 绿色包（需要 mingw-w64 与 x86_64-pc-windows-gnu target）
set -euo pipefail
cd "$(dirname "$0")/.."

npm run build
cargo build --release --manifest-path src-tauri/Cargo.toml --target x86_64-pc-windows-gnu

EXE="src-tauri/target/x86_64-pc-windows-gnu/release/DeskTidy.exe"
DLL="src-tauri/target/x86_64-pc-windows-gnu/release/WebView2Loader.dll"
if [ -f "$DLL" ]; then
  python3 dev/package.py --exe "$EXE" --dll "$DLL"
else
  python3 dev/package.py --exe "$EXE"
fi
