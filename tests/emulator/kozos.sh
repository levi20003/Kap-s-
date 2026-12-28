# Shared by run.sh and mentes.sh: talking to the app on the emulator, and waiting for Android to start. Sourced with HERE set.
PKG=hu.fogasnaplo.app.teszt FAILS=0
LOG="JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches"
say() { echo "$(date +%T) $*"; }
ok() { if [ "$1" = "$2" ] && [[ "$1" != *"?"* ]]; then say "OK   $3 ($1)"; else say "FAIL $3: $1, pedig $2 kellene"; FAILS=$((FAILS + 1)); fi; }
stop() { say "FAIL $*"; [ -z "${GITHUB_ACTIONS:-}" ] || echo "::error title=Emulátoros próba::$*"; exit 1; }
alive() { [ -z "${EMU_PID:-}" ] || kill -0 "$EMU_PID" 2>/dev/null || stop "az emulátor leállt, az oka a Diagnosztikai napló végén"; } # EMU_PID: its process, given by the workflow
js() { node "$HERE/cdp.js" $PKG "$@" 2>/dev/null; }
# a question can be asked again until there is an answer; something to do is done once even if its answer got lost
ask() { local r; for _ in $(seq 1 12); do r=$(js "$1") && { echo "$r"; return; }; sleep 1; done; echo "?"; }
JOB=0; job() { JOB=$((JOB + 1)); ask "(()=>{const w=window,k='__job$JOB';if(!w[k]){w[k]=1;$1}return 1})()" > /dev/null; }
count() { echo "$(ask "$LOG.length") / $(adb shell "grep -o '\"at\"' /data/data/$PKG/files/naplo.json | wc -l" | tr -d '\r')"; } # on the screen / in the file
ids() { ask "$LOG.map(c=>c.id).sort().join()"; }
# A slow emulator may close an app that is slow to start ("not responding"): then it is opened again, and the log says so. A crash is not forgiven, see the end.
open() {
  adb shell am start -n $PKG/hu.fogasnaplo.app.MainActivity > /dev/null 2>&1
  for n in $(seq 1 90); do
    alive
    [ "$(js "typeof __fnQuick==='function'&&document.readyState==='complete'")" = true ] && return
    if [ $((n % 15)) = 0 ] && ! adb shell pidof $PKG | grep -q .; then say "     az app nem fut (lassú indulás vagy összeomlás): újra megnyitva"; adb shell am start -n $PKG/hu.fogasnaplo.app.MainActivity > /dev/null 2>&1; fi
    sleep 1
  done
  adb logcat -d -b crash 2>/dev/null | grep -aE "Process: $PKG|Caused by|>>> $PKG" | tail -6
  stop "az app nem indult el"
}
front() { adb shell "dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity'" 2>/dev/null | grep -q $PKG; }
leave() { local k; for k in $(seq 1 8); do adb shell input keyevent 4; for _ in 1 2 3 4 5 6; do front || return; sleep 0.5; done; done; stop "a Vissza gomb nem lép ki ($(adb shell "dumpsys window | grep -m1 mCurrentFocus" | tr -d '\r'))"; }
install() { adb install -r "$1" 2>&1 | tail -1; for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION POST_NOTIFICATIONS; do adb shell pm grant $PKG android.permission.$p 2>/dev/null; done; adb shell dumpsys package $PKG | grep -m1 -o 'versionCode=[0-9]*'; }
seed() { open; ask "$(cat "$HERE/seed.js")" > /dev/null; adb shell am force-stop $PKG; open; }
catch() { job "w.__fnQuick({sp:'$1',trusted:true})"; }

# GitHub's machine starts Android in half a minute. When it does not start, there is no point in waiting until the job is out of time; a slow machine can get more (BOOT).
until [ "$(timeout 10 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; do
  alive; [ $SECONDS -lt "${BOOT:-240}" ] || stop "az emulátor fut, de az Android ${BOOT:-240} másodperc alatt sem indult el rajta"; sleep 3
done
say "az Android elindult ($SECONDS mp)"
[ "$(adb shell getprop ro.boot.qemu | tr -d '\r')$(adb shell getprop ro.kernel.qemu | tr -d '\r')" ] || stop "ez nem emulátor: a teszt letörölné a tesztappot a telefonról"
adb root > /dev/null; sleep 2; timeout 120 adb wait-for-device || stop "az emulátor nem válaszol"; adb shell svc power stayon true; adb shell wm dismiss-keyguard
for _ in $(seq 1 60); do adb shell pm path android 2>/dev/null | grep -q package: && break; sleep 2; done
