#!/bin/bash
# The backup file on a real Android, through the system's own file picker: saved with pictures and a clip, the app's data wiped, restored, every file the
# same. Then a cut and a foreign file, a phone that is nearly full, and whether the app notes that Android ended it. Made-up data only.
#   bash mentes.sh <build>.apk        (what it needs: see run.sh)
set -u
cd "$(dirname "$0")" && HERE=$PWD && cd "$OLDPWD" || exit 1
NEW=$1
. "$HERE/kozos.sh"
D=/data/data/$PKG DL=/sdcard/Download TMP=$(mktemp -d); trap 'adb shell rm -f /data/local/tmp/tolto > /dev/null 2>&1; rm -rf "$TMP"' EXIT
API=$(adb shell getprop ro.build.version.sdk | tr -d '\r')
msg() { ask "document.getElementById('backupMsg').textContent"; }
until_msg() { local m; for _ in $(seq 1 40); do m=$(msg); case "$m" in *"$1"*) say "OK   $2"; return 0;; esac; sleep 1; done; say "FAIL $2: „$m”, pedig ez kellene: „$1”"; FAILS=$((FAILS + 1)); return 1; }
# the middle of the first thing on the screen whose line in the UI dump matches; "" when there is none
at() { adb shell "rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; cat /sdcard/ui.xml" 2>/dev/null | sed 's/<node /\n<node /g' | grep -aE "$1" | head -1 | sed -nE 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/p' | { read -r a b c d && echo $(((a + c) / 2)) $(((b + d) / 2)); }; }
tap() { local p; for _ in $(seq 1 "${2:-20}"); do
  p=$(at "$1"); [ -z "$p" ] || { adb shell input tap $p; return 0; }
  p=$(at 'resource-id="android:id/aerr_wait"'); [ -z "$p" ] || { say "     a rendszer lassú („nem válaszol”): várunk"; adb shell input tap $p; } # Android's own question on a slow machine
  sleep 1; done; return 1; }
seen() { adb shell "cat /sdcard/ui.xml" | grep -aoE 'text="[^"]+"' | tr '\n' ' ' | cut -c1-600; }
sums() { adb shell "cd $D/files && find photos -type f | sort | xargs md5sum" | tr -d '\r'; }
restore() { # a file of the Download folder, picked in the system's file picker
  job "document.getElementById('backupMsg').textContent='';w.__fnGo('more');document.getElementById('restoreBtn').click()"; sleep 3
  if ! tap "text=\"$1\"" 6; then # not among the recent files: the drawer, then Downloads
    tap 'content-desc="Show roots"' 10 && sleep 2 && tap 'text="Downloads"' 10 && sleep 2
    tap "text=\"$1\"" 15 || stop "a fájlválasztóban nincs meg: $1 ($(seen))"
  fi
}
load() { # the question about the backup, then "Betöltés"
  local B="[...document.querySelectorAll('#importAsk:not([hidden]) button')].find(b=>b.textContent==='Betöltés')"
  for _ in $(seq 1 40); do [ "$(ask "!!$B")" = true ] && { job "$B.click()"; return; }; sleep 1; done; say "     a visszaállítás nem kérdezett rá: „$(msg)”"
}
wipe() { adb shell pm clear $PKG > /dev/null; for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION POST_NOTIFICATIONS; do adb shell pm grant $PKG android.permission.$p 2>/dev/null; done; open; ask "localStorage.setItem('fogasnaplo.welcome','1')" > /dev/null; adb shell am force-stop $PKG; open; }

adb uninstall $PKG > /dev/null 2>&1; adb logcat -b crash -c 2>/dev/null; adb shell "rm -f $DL/fogasnaplo-*.zip $DL/serult.zip $DL/idegen.zip"
say "Android API $API, WebView $(adb shell "dumpsys webviewupdate | grep -m1 'Current WebView package'" | tr -d '\r' | sed 's/.*: //') · $(install "$NEW" | tr '\n' ' ')"; seed

# three pictures and a clip in the log; one more picture is named, but its file is gone
job "(async()=>{const cv=document.createElement('canvas');cv.width=1200;cv.height=900;const g=cv.getContext('2d'),A=FogasnaploAndroid,L=JSON.parse(localStorage.getItem('fogasnaplo.v1')),out=[];
 for(let i=0;i<3;i++){for(let k=0;k<400;k++){g.fillStyle='hsl('+(k*37+i*90)+',70%,50%)';g.fillRect((k*97)%1200,(k*61)%900,80,60)}out.push(A.saveThumb(cv.toDataURL('image/jpeg',.9)))}
 const ph=u=>u.replace('/thumbs/','/photos/');
 out.forEach((u,i)=>{L.catches[i].photo={src:ph(u),thumb:u};L.catches[i].media=[{src:ph(u),thumb:u}]});
 L.catches[0].media.push({src:ph(out[0]).replace(/[^/]+\$/,'klip-1.mp4'),thumb:out[0],video:true,dur:3000});L.catches[3].photo={src:ph(out[0]).replace(/[^/]+\$/,'nincs-meg.jpg'),thumb:''};
 L.rev=Date.now();const t=JSON.stringify(L);A.writeLog(t);localStorage.setItem('fogasnaplo.v1',t);w.kesz=out.join().includes('file:')})()"
sleep 3; ok "$(ask "window.kesz")" true "képek a naplóban"
adb shell am force-stop $PKG
adb shell "cd $D/files && mkdir -p photos && cp thumbs/*.jpg photos/ && dd if=/dev/urandom of=photos/klip-1.mp4 bs=1048576 count=6 2>/dev/null; chown -R \$(stat -c %u:%g $D/files) photos; restorecon -R photos"
BEFORE=$(sums); open; ok "$(echo "$BEFORE" | wc -l)" 4 "három fotó és egy videó a telefonon"; IDS=$(ids)

job "w.__fnGo('more');document.getElementById('saveBtn').click()"; sleep 3
tap 'resource-id="android:id/button1"|text="(SAVE|Save)"' || stop "a fájlválasztóban nincs Mentés gomb ($(seen))"
until_msg "ellenőrizve: a napló és 4 fotó" "ZIP-mentés a rendszer fájlválasztójával, visszaolvasva"; until_msg "Az 1 kép vagy videó fájlja már nincs meg" "a hiányzó fotót kiírja"
ZIP=$(adb shell "ls $DL" | tr -d '\r' | grep -m1 '^fogasnaplo-.*\.zip$'); adb pull "$DL/$ZIP" "$TMP/jo.zip" > /dev/null 2>&1
ok "$(unzip -tqq "$TMP/jo.zip" > /dev/null 2>&1 && unzip -Z1 "$TMP/jo.zip" | grep -c '^photos/')" 4 "a mentés számítógépen is ép ($ZIP)"

wipe; ok "$(ask "(JSON.parse(localStorage.getItem('fogasnaplo.v1'))||{catches:[]}).catches.length")" 0 "az app adatai törölve"
restore "$ZIP"; load; until_msg "Visszatöltve" "visszaállítás új telefonon"
ok "$(count)" "16 / 16" "minden fogás visszajött"; [ "$IDS" = "$(ids)" ] || ok "más fogások" "ugyanazok" "visszaállítás után"
[ "$BEFORE" = "$(sums)" ] && say "OK   minden fotó és videó bájtra azonos" || ok "$(sums)" "$BEFORE" "a fotók és a videó"

# cut in the middle of the clip, and a ZIP that is not ours
head -c $(($(stat -c %s "$TMP/jo.zip") / 2)) "$TMP/jo.zip" > "$TMP/serult.zip"; (cd "$TMP" && echo x > valami.txt && python3 -m zipfile -c idegen.zip valami.txt)
for f in serult idegen; do adb push "$TMP/$f.zip" "$DL/$f.zip" > /dev/null 2>&1; adb shell "am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://$DL/$f.zip" > /dev/null 2>&1; done
restore idegen.zip; until_msg "Ez a fájl nem Kapás mentés." "idegen fájl: nem tölti be"; ok "$(count)" "16 / 16" "idegen fájl után a napló"
wipe; restore serult.zip; load; until_msg "Visszatöltve" "sérült mentés: a napló betöltve"; ok "$(count)" "16 / 16" "sérült mentésből is minden fogás visszajött"
ok "$(adb shell "ls $D/files/photos | grep -c tmp" | tr -d '\r')" 0 "félkész fotó nem maradt"

# nearly full: the app sees less room than root does, so the filler is measured by what the app says
P=$(adb shell "ls $D/files/photos" | tr -d '\r'); ok "$(ask "document.getElementById('lowSpace').hidden")" true "elég hely: nincs figyelmeztetés"
fill() { local mb; mb=$(ask "FogasnaploAndroid.freeMb()"); adb shell "fallocate -l $(((mb - $1) * 1048576)) /data/local/tmp/tolto$2 || dd if=/dev/zero of=/data/local/tmp/tolto$2 bs=1048576 count=$((mb - $1)) 2>/dev/null"; }
trap 'adb shell "rm -f /data/local/tmp/tolto*" > /dev/null 2>&1; rm -rf "$TMP"' EXIT
fill 100 1; adb shell am force-stop $PKG; open; sleep 1; say "     szabad hely: $(ask "FogasnaploAndroid.freeMb()") MB"
ok "$(ask "!document.getElementById('lowSpace').hidden")" true "kevés hely: figyelmeztet"
catch s1; sleep 1; ok "$(count)" "17 / 17" "kevés hely: a fogás elmentve"
fill 30 2; catch s2; sleep 1; ok "$(count)" "18 / 18" "majdnem megtelt telefon: a fogás elmentve"; say "     szabad hely: $(ask "FogasnaploAndroid.freeMb()") MB"; restore "$ZIP"; until_msg "Nincs elég hely a telefonon" "megtelt telefon: a visszaállítás megáll és megmondja, miért"
ok "$(count)" "18 / 18" "megtelt telefon: a napló nem változott"; [ "$P" = "$(adb shell "ls $D/files/photos" | tr -d '\r')" ] && say "OK   megtelt telefon: nem maradt ott kibontott fájl" || ok "más fájlok" "ugyanazok" "megtelt telefon: a fotók mappája"
adb shell "rm -f /data/local/tmp/tolto*"

# Android 11+: the app is told why it was ended; a killed page or a native crash leaves no trace anywhere else
CRASH=$(adb logcat -d -b crash 2>/dev/null | grep -cE "Process: $PKG|>>> $PKG"); ok "$CRASH" 0 "összeomlás a rendszernaplóban"
if [ "$API" -ge 30 ]; then
  adb shell "kill -ABRT \$(pidof $PKG)"; for _ in $(seq 1 40); do adb shell "dumpsys activity exit-info $PKG" | grep -q "reason=5 " && break; sleep 1; done # Android first writes its own report
  adb shell am force-stop $PKG; open; sleep 1
  ok "$(ask "(localStorage.getItem('fogasnaplo.errlog')||'').includes('natív összeomlás')")" true "a natív összeomlás bekerült a hibanaplóba"
else say "     Android $API: a leállás okát a rendszer nem adja meg (11 alatt)"; fi
[ $FAILS = 0 ] || stop "$FAILS hibás lépés, a FAIL sorok mutatják, melyik"
say "a mentés és a visszaállítás rendben"
