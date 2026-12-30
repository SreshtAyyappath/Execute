#!/bin/sh
# Run after Publish terminal succeeds, then deploy the updated public file.
set -eu
cd "$(dirname "$0")/.."
version=${1:?usage: sh deploy/update-installer.sh 1.0.1}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
gh release download "cli-v$version" --repo SreshtAyyappath/Execute --dir "$tmp"
(
  cd "$tmp"
  sha256sum -c SHA256SUMS
  sh -n install.sh
  grep -Fxq "version=\"$version\"" install.sh
  for artifact in execute-linux-386 "execute-tui-$version-r0-x86.apk"; do
    test -s "$artifact"
    grep -Fq "  $artifact" SHA256SUMS
  done
  sed -n "/<<'SUMS'$/,/^SUMS$/p" install.sh | sed '1d;$d' | cmp - SHA256SUMS
)
cp "$tmp/install.sh" frontend/public/install.sh
