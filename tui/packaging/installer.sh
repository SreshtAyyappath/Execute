#!/bin/sh
set -eu
out=$1
version=$2
sed -e "s/@VERSION@/$version/g" -e "/@CHECKSUMS@/r $out/SHA256SUMS" -e '/@CHECKSUMS@/d' "$(dirname "$0")/install.sh.in" > "$out/install.sh"
sh -n "$out/install.sh"
