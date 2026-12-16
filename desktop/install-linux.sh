#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
dest="$HOME/.local/opt/execute"
apps="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
[[ -x dist/Execute-linux-x64/execute ]] || { echo 'Run npm run linux first.' >&2; exit 1; }
mkdir -p "$apps" "$HOME/.local/opt"
if [[ -e "$dest" && ! -f "$dest/.execute-install" ]]; then
  echo "Refusing to overwrite an unrelated directory at $dest" >&2
  exit 1
fi
stage=$(mktemp -d "$HOME/.local/opt/execute-stage.XXXXXX")
cp -a dist/Execute-linux-x64/. "$stage/"
cp icon.png "$stage/"
touch "$stage/.execute-install"
if [[ -d "$dest" ]]; then
  previous=$(mktemp -d "$HOME/.local/opt/execute-old.XXXXXX")
  mv "$dest" "$previous/app"
fi
mv "$stage" "$dest"
cat > "$apps/app.execute.desktop" <<ENTRY
[Desktop Entry]
Type=Application
Name=Execute
Comment=Personal task manager
Exec="$dest/execute"
Icon=$dest/icon.png
Terminal=false
Categories=Office;ProjectManagement;
StartupWMClass=app.execute
ENTRY
if command -v desktop-file-validate >/dev/null; then desktop-file-validate "$apps/app.execute.desktop"; fi
if command -v update-desktop-database >/dev/null; then update-desktop-database "$apps"; fi
