#!/bin/bash
# Puts a test build on the phones: not a new one, but exactly the APK of an earlier CI run, the one the phone tests were done with.
# Installed test apps update themselves to it, some of them have a real log, and there is no way back. The workflow kozzetetel.yml runs this.
#   tools/kozzetetel.sh ellenoriz <CI run id> <SHA-256 of the tested APK> <true|false>   the last word: is the box in the workflow ticked;
#                                                    downloads and checks, writes nothing to GitHub. out/jelolt: this build, out/elozo: the one that is out now
#   tools/kozzetetel.sh feltolt <SHA-256 of the tested APK>                              only after "ellenoriz": the APK, a check, then version.json
# Needs GH_REPO, GH_TOKEN, GITHUB_REF, GITHUB_SHA, ANDROID_HOME.
set -uo pipefail
P=$(cd "$(dirname "$0")/.." && pwd); O=${OUT:-$P/out}; BT=${ANDROID_HOME:-}/build-tools/${BUILD_TOOLS:-36.0.0}; PKG=hu.fogasnaplo.app.teszt; APK=Fogasnaplo-TESZT.apk
R=repos/${GH_REPO:?}
stop() { echo "HIBA  $*"; [ -n "${GITHUB_ACTIONS:-}" ] && echo "::error::$*"; echo "${VEGE:-Nem került ki semmi.}"; exit 1; }
ok() { echo "OK    $*"; }
sha() { sha256sum "$1" | cut -d' ' -f1; }
field() { python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$1" "$2" 2>/dev/null; }
cert() { "$BT/apksigner" verify --print-certs "$1" 2>/dev/null | sed -n 's/^Signer #1 certificate SHA-256 digest: //p'; }
badge() { "$BT/aapt2" dump badging "$1" 2>/dev/null | sed -n "s/^package: name='\([^']*\)' versionCode='\([^']*\)'.*/\1 \2/p"; }
# a file of the "teszt" release, as it is on GitHub at this moment
kint() { local id; id=$(gh api "$R/releases/tags/teszt" --jq ".assets[] | select(.name == \"$1\") | .id") && [ -n "$id" ] && gh api "$R/releases/assets/$id" -H "Accept: application/octet-stream" > "$2" && [ -s "$2" ]; }

ellenoriz() {
  local run=$1 want=$2 box=$3 j=$O/jelolt e=$O/elozo info ev path concl repo commit st id have code old
  [ "$box" = true ] || stop "Nincs bejelölve, hogy a telefonos P0- és R1-teszt ezen a builden rendben volt, és a tulajdonos jóváhagyta."
  [ "${GITHUB_REF:-}" = refs/heads/fejlesztesek ] || stop "Közzétenni csak a fejlesztesek ágról lehet (ez: ${GITHUB_REF:-nincs})."
  [[ "$run" =~ ^[1-9][0-9]*$ ]] || stop "A CI-futás azonosítója csak szám lehet: a futás címének vége (…/actions/runs/<ez>)."
  [[ "$want" =~ ^[0-9a-f]{64}$ ]] || stop "Az SHA-256 értéke 64 jel (0–9, a–f), a tesztjegyzőkönyvből."

  info=$(gh api "$R/actions/runs/$run" --jq '[.event, .path, .conclusion // "nincs", .head_repository.full_name // "nincs", .head_sha] | join(" ")') || stop "Nem olvasható a(z) $run azonosítójú futás."
  read -r ev path concl repo commit <<< "$info"
  # a pull request's run has somebody else's code in it, so only a push to this repository counts
  [ "$ev $path $repo" = "push .github/workflows/ci.yml $GH_REPO" ] || stop "Ez nem ennek a repónak egy pushra indult CI-futása ($ev, $path, $repo)."
  [ "$concl" = success ] || stop "Ez a CI-futás nem sikeres ($concl)."
  ok "sikeres CI-futás: $run, commit $commit"
  st=$(gh api "$R/compare/$commit...${GITHUB_SHA:?}" --jq .status) || stop "Nem hasonlítható össze a futás commitja a fejlesztesek ággal."
  case "$st" in ahead | identical) ok "a commit benne van a fejlesztesek ágban" ;; *) stop "A futás commitja nincs benne a fejlesztesek ágban ($st)." ;; esac

  rm -rf "$j" "$e"; mkdir -p "$j" "$e"
  id=$(gh api "$R/actions/runs/$run/artifacts" --jq '.artifacts[] | select(.name == "kozzetetel" and (.expired | not)) | .id') && [ -n "$id" ] || stop "A futás „kozzetetel” csomagja nincs meg, vagy lejárt (90 nap)."
  gh api "$R/actions/artifacts/$id/zip" > "$j/csomag.zip" && unzip -qo "$j/csomag.zip" "$APK" version.json -d "$j" || stop "Nem tölthető le a futás csomagja."
  have=$(sha "$j/$APK")
  [ "$have" = "$want" ] || stop "Nem a tesztelt APK. A futásé: $have, a megadott: $want."
  ok "pontosan a tesztelt APK: $have"
  kint "$APK" "$e/$APK" && kint version.json "$e/version.json" || stop "Nem tölthető le a most kint lévő build."

  info=$(badge "$j/$APK"); code=${info#* }; old=$(badge "$e/$APK"); old=${old#* }
  [ "${info% *}" = $PKG ] || stop "Nem a tesztapp csomagja (${info% *})."
  [[ "$code" =~ ^[0-9]+$ && "$old" =~ ^[0-9]+$ ]] || stop "Nem olvasható a versionCode (új: $code, kint: $old)."
  [ "$(field "$j/version.json" versionCode) $(field "$j/version.json" sha)" = "$code $commit" ] || stop "A version.json nem ehhez az APK-hoz tartozik."
  [ "$(field "$e/version.json" versionCode)" = "$old" ] || stop "A most kint lévő APK és version.json nem egyezik ($old). Előbb ezt kell tisztázni."
  [ "$code" -gt "$old" ] || stop "Nem újabb: ez a $code-es, kint a $old-es van."
  ok "tesztapp, $code-es verzió (kint: $old)"
  have=$(cert "$j/$APK")
  [ ${#have} = 64 ] && [ "$have" = "$(cert "$e/$APK")" ] && [ "$have" = "$(field "$j/version.json" cert)" ] || stop "Más kulccsal készült, mint a kint lévő: a telefonok nem tudnák telepíteni."
  ok "ugyanaz az aláírókulcs"
  echo "Kitehető."
}

feltolt() {
  local want=$1 j=$O/jelolt e=$O/elozo t=$O/kint
  [ "$(sha "$j/$APK")" = "$want" ] || stop "Nem a tesztelt APK van az out/jelolt mappában."
  mkdir -p "$t"
  # somebody may have put out another build since the check
  kint version.json "$t/version.json" && cmp -s "$t/version.json" "$e/version.json" || stop "Az ellenőrzés óta megváltozott a kint lévő build."
  # the APK first: until version.json is there too, no phone looks for it
  VEGE="A version.json nem változott, ezért a telefonok nem frissülnek, de a kiadás APK-ja már nem biztosan a régi. Az előző build ennek a futásnak az „elozo-build” csomagjában van."
  gh release upload teszt "$j/$APK" --clobber || stop "Nem sikerült feltölteni az APK-t."
  kint "$APK" "$t/$APK" && [ "$(sha "$t/$APK")" = "$want" ] || stop "A feltöltött APK nem egyezik a tesztelttel."
  ok "az APK fent van, és pontosan a tesztelt"
  VEGE="Az APK már fent van, a version.json állapotát kézzel kell megnézni. Az előző build ennek a futásnak az „elozo-build” csomagjában van."
  gh release upload teszt "$j/version.json" --clobber || stop "Nem sikerült feltölteni a version.json-t."
  kint version.json "$t/version.json" && cmp -s "$t/version.json" "$j/version.json" || stop "A feltöltött version.json nem egyezik."
  ok "a telefonok mostantól a(z) $(field "$j/version.json" versionCode)-es buildre frissülnek"
}

case "${1:-}" in
  ellenoriz) ellenoriz "${2:-}" "${3:-}" "${4:-}" ;;
  feltolt) feltolt "${2:-}" ;;
  *) sed -n '2,8p' "$0"; exit 2 ;;
esac
