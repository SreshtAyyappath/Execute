#!/bin/sh
set -eu
version="1.0.0"
base="https://github.com/SreshtAyyappath/Execute/releases/download/cli-v$version"
fail() { echo "$*" >&2; exit 1; }
case $(uname -m) in
  x86_64|amd64) arch=amd64; apkarch=x86_64 ;;
  arm64|aarch64) arch=arm64; apkarch=aarch64 ;;
  *) fail "Unsupported architecture" ;;
esac
case $(uname -s) in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  *) fail "For Windows download execute-windows-$arch.exe from $base" ;;
esac
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/SHA256SUMS" <<'SUMS'
1a9cad77c98432c412718b022806c1003df80e058be8692605a05b852127992e  execute-darwin-amd64
cd0bb74f0c2e318d5bfcebe7b105959b5f630260f2c8b41eabb9d7cfd3356993  execute-darwin-arm64
9f3922a410aa16b9ec8ca6282f785f7e043b8418fa604c94ed1ed7f1eb1e101a  execute-linux-amd64
82f6cdb053804ca7f70ec4e10372c084b701c00e76753ee1d35f02c572553781  execute-linux-arm64
41320ef64c1a6d22b58e597f7c59b4020957fb95a60e3f2b4e7a3027eb82f1db  execute-tui-1.0.0-1-x86_64.pkg.tar.zst
04550028cb3884976228dfa8cb244410902a1748e0c43774854bee3eb3a54f00  execute-tui-1.0.0-r0-aarch64.apk
25eb89822d584a1bec8a4eb053aa376fa0c9c005470bce5d100bdde653f9a21a  execute-tui-1.0.0-r0-x86_64.apk
8a3d15961c93e46ee68bc4e08b2d8a319277977768631f62efe705854fa1dade  execute-windows-amd64.exe
adb27c7615f002d3e5a32be582ad32a477d9dd680335f9bd166951549a45c04b  execute-windows-arm64.exe
a5395593353762500a02b43f9c748e7c8b07235a64aba255847371a17fedec10  execute.rsa.pub
SUMS
fetch() {
  if command -v curl >/dev/null; then
    curl --retry 3 -fsSL "$base/$1" -o "$tmp/$1"
  else
    wget -qO "$tmp/$1" "$base/$1"
  fi
  expected=$(awk -v file="$1" '$2==file {print $1}' "$tmp/SHA256SUMS")
  if command -v sha256sum >/dev/null; then
    actual=$(sha256sum "$tmp/$1")
  else
    actual=$(shasum -a 256 "$tmp/$1")
  fi
  [ "${actual%% *}" = "$expected" ] || fail "Checksum mismatch for $1"
}
admin() {
  if [ "$(id -u)" = 0 ]; then "$@"
  elif command -v sudo >/dev/null; then sudo "$@"
  elif command -v doas >/dev/null; then doas "$@"
  else fail "Package installation needs root. Run without flags for a user install."; fi
}
case ${1:-user} in
  --pacman)
    command -v pacman >/dev/null && [ "$arch" = amd64 ] || fail "Requires x86_64 Arch Linux"
    pkg="execute-tui-$version-1-x86_64.pkg.tar.zst"
    fetch "$pkg"
    admin pacman -U --noconfirm "$tmp/$pkg"
    ;;
  --apk)
    command -v apk >/dev/null || fail "Requires Alpine Linux with apk-tools 3"
    pkg="execute-tui-$version-r0-$apkarch.apk"
    fetch "$pkg"
    fetch execute.rsa.pub
    mkdir "$tmp/keys"
    mv "$tmp/execute.rsa.pub" "$tmp/keys/"
    admin apk --keys-dir "$tmp/keys" --repositories-file /dev/null add --no-network "$tmp/$pkg"
    ;;
  user)
    file="execute-$os-$arch"
    fetch "$file"
    bin=${EXECUTE_BIN_DIR:-"$HOME/.local/bin"}
    mkdir -p "$bin"
    install -m 755 "$tmp/$file" "$bin/execute"
    case ":$PATH:" in *":$bin:"*) ;; *) echo "Add $bin to your PATH or run $bin/execute" ;; esac
    ;;
  *) fail "Usage: sh install.sh [--pacman|--apk]" ;;
esac
echo "Installed Execute $version. Run execute to sign in or press Tab to sign up."
