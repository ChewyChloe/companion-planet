#!/usr/bin/env bash
# Builds the Windows installer from WSL by running the build on Windows' own Node.
# electron-builder's Linux Wine toolset cannot produce NSIS installers, so no Wine is involved.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
command -v powershell.exe >/dev/null || { echo "package-win: powershell.exe not found (WSL interop required)" >&2; exit 1; }
rm -f "$root"/release/Companion-Planet-Setup-*.exe "$root"/release/Companion-Planet-Setup-*.exe.blockmap "$root"/release/*.nsis.7z
script="$(wslpath -w "$root/scripts/package-win.ps1")"
source="$(wslpath -w "$root")"
# Start PowerShell from a Windows directory: cmd-style tools reject UNC working directories.
cd /mnt/c
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$script" -Source "$source"
