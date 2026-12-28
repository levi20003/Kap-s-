#!/bin/bash
# No catch may be lost on a real Android either (an emulator; the browser tests cannot see what Android does with the activities and the WebView).
# Made-up catches in the build before this one, the update to this one, then the order that lost a catch in test build 1082: a catch whose weather
# answer is late, back button, opened again, another catch, back button, opened again, and only now the answer. Then quickly over and over, and
# stopped right after a catch. Every time the screen and the app's own file must have every catch.
#   bash run.sh <this build>.apk [<the build before it>.apk]
# Needs adb, node 22+ and one emulator with a userdebug image (adb root, WebView DevTools). It uninstalls the test app, so it refuses a real phone.
set -u
cd "$(dirname "$0")" && HERE=$PWD && cd "$OLDPWD" || exit 1
NEW=$1 OLD=${2:-}
. "$HERE/kozos.sh"
adb uninstall $PKG > /dev/null 2>&1
adb logcat -b crash -c 2>/dev/null

if [ -n "$OLD" ] && [ -f "$OLD" ]; then
  say "az előző build: $(install "$OLD" | tr '\n' ' ')"; seed; A=$(ids); ok "$(count)" "16 / 16" "az előző buildben"
  say "frissítés: $(install "$NEW" | tr '\n' ' ')"; open; ok "$(count)" "16 / 16" "frissítés után"; [ "$A" = "$(ids)" ] || ok "más fogások" "ugyanazok" "frissítés után"
else say "$(install "$NEW" | tr '\n' ' ')"; seed; ok "$(count)" "16 / 16" "induláskor"; fi

# The answer of the weather is kept back by hand, not by a timer: a slow emulator would be late for its own test. And the test gives the place,
# because an emulator finds none by itself, and a catch without a place asks for no weather.
job "w.late=[];w.fetch=()=>new Promise((_,no)=>w.late.push(no));w.__fnQuick({sp:'s1',trusted:true});w.__fnLocation({lat:46.25,lng:20.15,acc:12})"
ok "$(count)" "17 / 17" "a 17. fogás, az időjárás válaszára még vár ($(ask "window.late.length") kérés)"
leave; open; ok "$(count)" "17 / 17" "Vissza gomb, újranyitás"
catch s2; ok "$(count)" "18 / 18" "a 18. fogás"
leave; open; ok "$(count)" "18 / 18" "Vissza gomb, újranyitás"
# now the answer comes, in every page that waits for it: in 1082 that was the first page too, long left, with 17 catches in its memory
N=$(js "(()=>{const a=window.late||[];window.late=[];a.forEach(no=>no(new Error('timeout')));return a.length})()" all | tr '\n' ' '); sleep 5
ok "$(count)" "18 / 18" "a késői válasz után (élő lapok, várakozó kérésekkel: ${N:-?})"
adb shell am force-stop $PKG; open; ok "$(count)" "18 / 18" "az app leállítása után"
for i in 19 20 21 22; do catch s1; leave; open; done; ok "$(count)" "22 / 22" "négy új fogás, mindegyik után kilépés és újranyitás"
catch s2; adb shell am force-stop $PKG; open; ok "$(count)" "23 / 23" "fogás után azonnal leállítva"
# half way through a catch the way leads to the HORGÁSZ app (its page in the store, or a message), and the app is ended meanwhile: the editor has to be there again
Y="new Date().getFullYear()"; job "localStorage.setItem('fogasnaplo.naplotipus',JSON.stringify({[$Y]:'e'}));w.__fnGo('list');document.querySelector('.citem').click()"; sleep 1
job "[...document.querySelectorAll('#sheet button')].find(b=>/Szerkesztés/.test(b.textContent)).click()"; sleep 1
job "const e=document.getElementById('edW');e.value='1,5';e.dispatchEvent(new Event('input',{bubbles:true}));const c=[...document.querySelectorAll('#sheet .chip')].find(b=>b.textContent==='Elvittem');if(!c.classList.contains('sel'))c.click()"; sleep 1
ok "$(ask "/e-naplóba/.test((document.querySelector('#sheet .lognote')||{}).textContent)")" true "e-napló híd: „Elvittem” után szól"
job "document.querySelector('#sheet .lognote button').click()"; sleep 4; say "     megnyílt: $(adb shell "dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity'" 2>/dev/null | grep -o '[a-z.]*/[A-Za-z.]*' | head -1)"
adb shell input keyevent 3; sleep 2; adb shell am force-stop $PKG; open; sleep 1
ok "$(ask "(document.getElementById('edW')||{}).value")" "1,5" "közben leállítva: a félig kitöltött szerkesztő visszajött"; ok "$(count)" "23 / 23" "és minden fogás megvan"
ok "$(adb logcat -d -b crash 2>/dev/null | grep -cE "Process: $PKG|>>> $PKG")" 0 "összeomlás a rendszernaplóban"
[ $FAILS = 0 ] || stop "$FAILS hibás lépés, a FAIL sorok mutatják, melyik"
say "minden fogás megmaradt"
