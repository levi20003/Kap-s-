#!/bin/bash
# What has to be true before a package may go to the Play Store. The release workflow (kiadas.yml) runs it, the CI tries it at every push.
#   tools/kiadas-ellenorzes.sh elotte <versionCode> <versionName>              before the build: the numbers, and nothing left unfilled
#   tools/kiadas-ellenorzes.sh csomag <versionCode> <versionName> <true|false> after the build: out/Fogasnaplo.apk and .aab; the last word is
#                                                                             whether the phone tests have passed (the tick box of the workflow)
#   tools/kiadas-ellenorzes.sh kulcs <file.apk>                               prints the SHA-256 of the certificate that signed the APK
# "csomag" ends with FAJTA=play (it may be uploaded) or FAJTA=proba (it may not, and why); a package that is wrong stops it with exit code 1.
# The expected key: store/alairokulcs-sha256.txt (a certificate's fingerprint is not a secret, every installed copy carries it), or KULCS_SHA256.
set -uo pipefail
P=$(cd "$(dirname "$0")/.." && pwd); BT=${ANDROID_HOME:-}/build-tools/${BUILD_TOOLS:-36.0.0}; PKG=hu.fogasnaplo.app
# version 9 of the real app is on the phones: the first one in the Play Store has to be above it
ELSO=10
FAILS=0
ok() { echo "OK    $*"; }
bad() { echo "HIBA  $*"; [ -n "${GITHUB_ACTIONS:-}" ] && echo "::error::$*"; FAILS=$((FAILS + 1)); }
is() { if [ "$1" = "$2" ]; then ok "$3: $1"; else bad "$3: „$1”, pedig „$2” kellene"; fi; }
hex() { tr -d ' :\r\n' | tr A-F a-f; }
kulcs() { "$BT/apksigner" verify --print-certs "$1" 2>/dev/null | sed -n 's/^Signer #1 certificate SHA-256 digest: //p' | hex; }

elotte() {
  local vc=$1 vn=$2 last
  [[ "$vc" =~ ^[1-9][0-9]{0,8}$ ]] || { bad "A versionCode csak egész szám lehet (pl. 10)."; return; }
  [[ "$vn" =~ ^[0-9A-Za-z.-]+$ ]] || { bad "A versionName csak számot, betűt, pontot és kötőjelet tartalmazhat (pl. 2.0)."; return; }
  # every package that was good for the Play Store has left a kiadas-<versionCode> tag; the Play never takes the same or a smaller number again
  if ! last=$(cd "$P" && git ls-remote --tags origin 'refs/tags/kiadas-*'); then bad "Nem olvashatók a korábbi kiadások jelei (kiadas-… tagek)."; return; fi
  last=$(sed -n 's|.*refs/tags/kiadas-\([0-9][0-9]*\)$|\1|p' <<< "$last" | sort -n | tail -1)
  if [ "$vc" -lt $ELSO ]; then bad "A versionCode legalább $ELSO legyen: a telefonokon lévő valódi app a 9-es."
  elif [ "$vc" -le "${last:-0}" ]; then bad "A $last-es versionCode már elkészült, ez legyen nagyobb: legalább $((last + 1))."
  else ok "versionCode $vc (az előző kiadás: ${last:-még nem volt}), versionName $vn"; fi
  if grep -q 'ide jön' "$P/docs/adatvedelem.html" "$P/docs/fiok-torles.html"; then bad "Helyőrző maradt a docs/adatvedelem.html vagy a docs/fiok-torles.html oldalon."; else ok "az adatvédelmi és a fióktörlési oldal ki van töltve"; fi
  if grep -q 'const FEEDBACK_EMAIL="";' "$P/app/src/main/assets/index.html"; then bad "Üres a visszajelzés címe (FEEDBACK_EMAIL, index.html)."; else ok "a visszajelzés címe ki van töltve"; fi
}

csomag() {
  local vc=$1 vn=$2 phone=$3 apk=$P/out/Fogasnaplo.apk aab=$P/out/Fogasnaplo.aab b m n have aabkey want why=()
  [ -s "$apk" ] && [ -s "$aab" ] || { bad "Nincs meg az out/Fogasnaplo.apk vagy az out/Fogasnaplo.aab."; return; }
  b=$("$BT/aapt2" dump badging "$apk") || { bad "Az APK nem olvasható."; return; }
  is "$(sed -n "s/^package: name='\([^']*\)'.*/\1/p" <<< "$b")" $PKG "csomagnév"
  is "$(sed -n "s/^package:.* versionCode='\([^']*\)'.*/\1/p" <<< "$b")" "$vc" "versionCode"
  is "$(sed -n "s/^package:.* versionName='\([^']*\)'.*/\1/p" <<< "$b")" "$vn" "versionName"
  is "$(sed -n "s/^targetSdkVersion:'\([^']*\)'.*/\1/p" <<< "$b")" 36 "targetSdk"
  is "$(sed -n "s/^application-label:'\([^']*\)'.*/\1/p" <<< "$b")" Kapás "az app neve"
  if grep -q '^application-debuggable' <<< "$b"; then bad "Hibakereshető (debuggable) csomag."; else ok "nem hibakereshető"; fi
  if grep -Eq "REQUEST_INSTALL_PACKAGES|UPDATE_PACKAGES_WITHOUT_USER_ACTION" <<< "$b"; then bad "Benne maradt a tesztapp önfrissítő engedélye."; else ok "nincs benne a tesztapp önfrissítő engedélye"; fi
  m=$(java -jar "${BUNDLETOOL:-$P/bundletool.jar}" dump manifest --bundle="$aab") || { bad "Az AAB nem olvasható."; return; }
  is "$(grep -o ' package="[^"]*"' <<< "$m" | head -1 | cut -d'"' -f2) $(grep -o 'android:versionCode="[^"]*"' <<< "$m" | head -1 | cut -d'"' -f2)" "$PKG $vc" "az AAB csomagneve és versionCode-ja"
  # every code file has to be in both packages: with more than 65536 methods there are more of them
  n=$(ls "$P"/out/dex/classes*.dex 2>/dev/null | wc -l)
  is "$(unzip -Z1 "$apk" | grep -c '^classes[0-9]*\.dex$') / $(unzip -Z1 "$aab" | grep -c '^base/dex/classes[0-9]*\.dex$')" "$n / $n" "kódfájlok az APK-ban / az AAB-ban"
  have=$(kulcs "$apk"); aabkey=$(keytool -printcert -jarfile "$aab" 2>/dev/null | sed -n 's/^[[:space:]]*SHA256: //p' | head -1 | hex)
  [ ${#have} = 64 ] || { bad "Az APK aláírása nem olvasható."; return; }
  if [ "$have" = "$aabkey" ]; then ok "az APK-t és az AAB-t ugyanaz a kulcs írta alá"; else bad "Az APK-t és az AAB-t más kulcs írta alá."; fi
  want=${KULCS_SHA256:-$(grep -v '^#' "$P/store/alairokulcs-sha256.txt" 2>/dev/null)}; want=$(hex <<< "$want")
  if [ -z "$want" ]; then why+=("még nincs rögzítve, melyik a jó aláírókulcs. Ez most ezzel készült: $have. Hogyan ellenőrizd: store/KIADAS.md, 3. pont")
  elif [ "$have" = "$want" ]; then ok "a rögzített aláírókulcs"
  else bad "Nem a rögzített kulccsal készült. A csomag kulcsa: $have, a rögzített: $want (store/alairokulcs-sha256.txt)."; fi
  [ "$phone" = true ] || why+=("nincs bejelölve, hogy a telefonos teszt két telefonon rendben volt (store/TELEFONOS-TESZT.md, 1–6. szakasz)")
  [ $FAILS -gt 0 ] && return
  if [ ${#why[@]} = 0 ]; then echo "Feltölthető a Play Áruházba."; echo "FAJTA=play"
  else echo "Csak próba, a Play Áruházba még ne töltsd fel:"; printf -- '- %s\n' "${why[@]}"; echo "FAJTA=proba"; fi
}

case "${1:-}" in
  elotte) elotte "${2:-}" "${3:-}" ;;
  csomag) csomag "${2:-}" "${3:-}" "${4:-false}" ;;
  kulcs) kulcs "${2:?apk}"; exit ;;
  *) sed -n '2,9p' "$0"; exit 2 ;;
esac
[ $FAILS = 0 ] || { echo "$FAILS hiba, a kiadás nem folytatódhat."; exit 1; }
