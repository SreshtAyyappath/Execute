#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../desktop"
npm ci
npm test
npm run linux
npm run windows
npm run mac
cd dist
bsdtar --format zip -cf Execute-Windows-x64.zip Execute-win32-x64
bsdtar --format zip -cf Execute-macOS-arm64.zip -C Execute-darwin-arm64 Execute.app
stage=$(mktemp -d)
mkdir -p "$stage/Execute-Linux-x64/dist"
cp ../icon.png ../install-linux.sh "$stage/Execute-Linux-x64/"
cp -a Execute-linux-x64 "$stage/Execute-Linux-x64/dist/"
tar -czf Execute-Linux-x64.tar.gz -C "$stage" Execute-Linux-x64
rm -r "$stage"
sha256sum Execute-Linux-x64.tar.gz Execute-Windows-x64.zip Execute-macOS-arm64.zip > SHA256SUMS
