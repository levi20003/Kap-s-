#!/bin/bash
# Downloads the bundletool (it makes the package for the Play Store) and accepts only this exact file:  tools/bundletool.sh [where, default ./bundletool.jar]
# Another version: change V and SUM together (sha256sum of the downloaded file, compared with a second source, e.g. the hash in nixpkgs).
set -euo pipefail
V=1.17.2 SUM=2d4ad908faea64047c1cc9cb747e6aa667c6ab192e09607bd16b67246a8cd6ae OUT=${1:-bundletool.jar}
good() { [ -f "$1" ] && echo "$SUM  $1" | sha256sum -c --status; }
good "$OUT" && exit 0
curl -sSfL --retry 3 -o "$OUT.uj" "https://github.com/google/bundletool/releases/download/$V/bundletool-all-$V.jar"
good "$OUT.uj" || { echo "A letöltött bundletool nem az, aminek lennie kell: $(sha256sum "$OUT.uj" | cut -d' ' -f1) (várt: $SUM)"; rm -f "$OUT.uj"; exit 1; }
mv "$OUT.uj" "$OUT"
