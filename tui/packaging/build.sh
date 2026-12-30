#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
out=${1:?provide an absolute artifact directory}
version=${2:?provide a release version}
mkdir -p "$out"
export CGO_ENABLED=0
# Avoid requiring SSE2 on 32-bit x86 emulators.
export GO386=softfloat
build_target() {
 local target=$1 suffix=""
 [[ $target != windows-* ]] || suffix=".exe"
 GOOS=${target%-*} GOARCH=${target#*-} go build -trimpath -buildvcs=false \
   -ldflags "-s -w -X main.version=$version -X main.defaultOrigin=https://execute-nyfl.onrender.com" \
   -o "$out/execute-$target$suffix" .
}
export out version
export -f build_target
printf '%s\n' linux-386 {linux,darwin,windows}-{amd64,arm64} | xargs -P 2 -n1 bash -c 'build_target "$1"' _
