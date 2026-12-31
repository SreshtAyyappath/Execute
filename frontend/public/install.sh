#!/bin/sh
set -eu
version="1.1.0"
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
f1658dd455ca9ad2e68483acee7fc4ffba6fa9597cbaeabc503dcdf87414b38b  execute-darwin-amd64
6f651226f4c4dea7a49c9187f335c9feed382caad6830352db05f9763a1344b7  execute-darwin-arm64
615ac8824618045e507fa47cc69db70ca517e5d967d1d092d5cfcc8e645116d6  execute-linux-386
9fd20dbc59e733949bae532417332aad806ad36ea2d0f83f659afb2d3739c95c  execute-linux-amd64
cc93d204599252e3ba7a01654f6e4648e0f5dcb9b010244d68bb58473c663afc  execute-linux-arm64
4da1469e684a23b8e82a77a46738f539bc56be344a8862f7f87fe41372ab3718  execute-tui-1.1.0-1-x86_64.pkg.tar.zst
54b513279484c1de600a2b37bdb54cd5c623493f37be35674a80e908b5acf112  execute-tui-1.1.0-r0-aarch64.apk
a84ed7bea094e1407f0a666b6aa187505ae8982fb261e9619e8bae47dcb9bdac  execute-tui-1.1.0-r0-x86.apk
a472804eb5cfad8271a22091ea7576f907cc1f1c4d410f430ef1d4c4c8e09275  execute-tui-1.1.0-r0-x86_64.apk
c7fc401e2444f1c3ba5be094b05bda5dd9357b6c36c633eec957657fbb23e98e  execute-windows-amd64.exe
0ae8feb1e3802972650be9d9a4eadb702c20f05a00939c77524ee912a174c97b  execute-windows-arm64.exe
7c3aa3b2c1f58546c2866ee0151d8fe958d38abda29e086c2a8197497f0c3566  execute.rsa.pub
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
