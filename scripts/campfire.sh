#!/bin/bash
# Rebuild the browser atlas from JangaFX SmallCampfireVDB.zip (CC0).
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -f "$tmp/campfire.mp4" "$tmp/campfire.webp"; rmdir "$tmp"' EXIT
python3 - "$tmp" <<'PY'
from zipfile import ZipFile
import sys
with ZipFile("SmallCampfireVDB.zip") as archive:
    with open(sys.argv[1]+"/campfire.mp4","wb") as output:
        output.write(archive.read("smallCampfire/smallCampfire.mp4"))
PY
# Feather each tile before screen blending to avoid hard smoke seams.
edge='clip(min(X,143-X)/19,0,1)*clip(Y/52,0,1)*clip((143-Y)/5,0,1)'
# The movie is composited over black. Recover straight RGB and use the
# strongest channel as coverage. Discard compression noise in dark pixels.
peak='max(r(X,Y),max(g(X,Y),b(X,Y)))'
alpha="clip(($peak-3)/12,0,1)*$peak*$edge"
rgb="255/max(1,$peak)"
ffmpeg -loglevel error -i "$tmp/campfire.mp4" -vf "
  crop=768:768:192:836,scale=144:144:flags=lanczos,format=gbrap,
  geq=r='max(0,r(X,Y)-5)':g='max(0,g(X,Y)-6)':b='max(0,b(X,Y)-9)':a=255,
  geq=r='r(X,Y)*$rgb':g='g(X,Y)*$rgb':b='b(X,Y)*$rgb':a='$alpha',
  tile=12x8,format=bgra" -frames:v 1 -quality 90 "$tmp/campfire.webp"
cp "$tmp/campfire.webp" frontend/src/assets/
