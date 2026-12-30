#!/usr/bin/env bash
set -euo pipefail
out=${1:?absolute artifact directory}
export VERSION=${2:?version}
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/arch"
cp "$here/PKGBUILD" "$out/execute-linux-amd64" "$tmp/arch/"
(
 cd "$tmp/arch"
 export SHA256=$(sha256sum execute-linux-amd64 | cut -d' ' -f1)
 if command -v makepkg >/dev/null; then
   makepkg --nodeps --noconfirm
 else
   docker run --rm -e VERSION -e SHA256 -v "$PWD:/work" archlinux:base-devel bash -ec '
     useradd -m builder
     cp /work/{PKGBUILD,execute-linux-amd64} /home/builder/
     cd /home/builder
     runuser -u builder -- makepkg --nodeps --noconfirm
     cp *.pkg.tar.zst /work/'
 fi
 cp *.pkg.tar.zst "$out/"
)
# Isolate the signing key to this release. Never upload the private key.
openssl genrsa -out "$tmp/execute.rsa" 3072 2>/dev/null
openssl rsa -in "$tmp/execute.rsa" -pubout -out "$out/execute.rsa.pub"
for pair in 386:x86 amd64:x86_64 arm64:aarch64; do
  arch=${pair#*:}
  install -Dm755 "$out/execute-linux-${pair%:*}" "$tmp/root/usr/bin/execute"
  file="execute-tui-$VERSION-r0-$arch.apk"
  docker run --rm -v "$tmp:/work" -w /work node:22-alpine apk mkpkg \
    -I name:execute-tui -I version:"$VERSION-r0" -I arch:"$arch" \
    -I description:'Execute terminal task client' -I license:custom \
    -F root --sign-key execute.rsa -o "$file"
  cp "$tmp/$file" "$out/"
done
(cd "$out"; sha256sum execute* > SHA256SUMS)
