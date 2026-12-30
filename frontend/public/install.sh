#!/bin/sh
set -eu
version="1.0.1"
base="https://github.com/SreshtAyyappath/Execute/releases/download/cli-v$version"
fail() { echo "$*" >&2; exit 1; }
case $(uname -m) in
  i386|i486|i586|i686) arch=386; apkarch=x86 ;;
  x86_64|amd64) arch=amd64; apkarch=x86_64 ;;
  arm64|aarch64) arch=arm64; apkarch=aarch64 ;;
  *) fail "Unsupported architecture" ;;
esac
if [ "$arch" = 386 ] && [ "$(uname -s)" != Linux ]; then fail "32-bit x86 requires Linux"; fi
case $(uname -s) in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  *) fail "For Windows download execute-windows-$arch.exe from $base" ;;
esac
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/SHA256SUMS" <<'SUMS'
2093062c70af7436ccfa5edc3a71dcc4296d77c7a88010681a5286c012515c01  execute-darwin-amd64
2d80af9603306b40b753c57c31669b589e9e4bae721f3a6ab7617e9dfce30aca  execute-darwin-arm64
cc363154fd40873b259430b44e9f70bdf65224c4713cba642d971d63a80a3d7d  execute-linux-386
74609a85774052d1ee58701e1493f73010d8b1dc336d1d8fcaded1f3c1c99e61  execute-linux-amd64
6d7a514f1f04ce8c99dfb25863188edf5ee063e956421390cc136c74be8b5f8c  execute-linux-arm64
9e8e9031133ba7c090ac3177137a5971c88e076b47a58defce65b6ecc235dd62  execute-tui-1.0.1-1-x86_64.pkg.tar.zst
ff2d60772c3acfe0a18f3e788d8b6c59792fdf1e248388895cf96e0a9898db00  execute-tui-1.0.1-r0-aarch64.apk
cdf0dd67ceff82c786fd68deeef0dbd413450a0c7c518def6ed89f390c5204d8  execute-tui-1.0.1-r0-x86.apk
36b3e0cea0c984760532578762fbebc8e5e74b541706240c57d0b38df4fc0881  execute-tui-1.0.1-r0-x86_64.apk
560645e02136894f90c0dd0bd5f409d497884bd72c4947fd9e1ace4e2182ec44  execute-windows-amd64.exe
4f10f951d4a683f70888ebd8e1e7923cecce5eca46bcc8af7247f74f9d048b2b  execute-windows-arm64.exe
8935a94f57551e7b1e6b55967c2e13b26d78cfa68523f58c7cc932c0de0a7107  execute.rsa.pub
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
# Older Alpine releases cannot read apk-tools 3 packages.
if [ "${1:-user}" = --apk ] && [ "$arch" = 386 ] && command -v apk >/dev/null; then
  case $(apk --version) in
    *"apk-tools 2."*) echo "Using standalone binary for apk-tools 2."; set -- user ;;
  esac
fi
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
