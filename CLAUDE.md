# Kapás (régi nevén Fogásnapló) – Android app

Horgász fogásnapló (pergetés). A felület egyetlen WebView-ban futó HTML/JS oldal
(`app/src/main/assets/index.html`), a natív rész csak a burok (`MainActivity.java`,
`ShotProvider.java`). Csomagnév: `hu.fogasnaplo.app`, minSdk 24, targetSdk 36 (Google Play: 2026. aug. 31-től kötelező).

## Build

```
./build.sh <versionCode> <versionName>     # pl. ./build.sh 8 1.7
```

- Gradle nélkül, közvetlenül az SDK eszközeivel: `aapt2` → `javac` → `d8` → `zipalign` → `apksigner`.
- Kimenet: `out/Fogasnaplo.apk`. Az SDK helye `ANDROID_HOME` (alapértelmezés `/home/claude/android-sdk`), build-tools 36.0.0, platform android-36
  (felülírható: `PLATFORM=35 BUILD_TOOLS=35.0.0 ./build.sh …`, de Play-be csak 36-tal).
- Aláírás: `fogasnaplo.keystore` + `keystore-jelszo.txt` a projekt gyökerében.
  **Ezek soha nem kerülhetnek a repóba** (`.gitignore` kizárja őket, az `out/`, `*.apk`, `*.zip` mellett).
- A Gradle-fájlok (`build.gradle.kts` stb.) megvannak, de a hivatalos build a `build.sh`.
- **Google Play-szolgáltatás (bejelentkezés)**: a `build.sh` a `tools/gms-deps.lock`-ban rögzített (sha256) `play-services-auth` 20.7.0-t és függőségeit
  tölti le (`tools/gms-deps.py fetch`, gyorsítótár: `.gms-cache/`, `GMS_CACHE=`): az AAR-ok `classes.jar`-ja a dexbe, az erőforrásaik
  overlayként (`-R`, `--extra-packages`) kerülnek. Manifest-összefésülő nincs: a könyvtárak 4 bejegyzése (SignInHubActivity, RevocationBoundService,
  GoogleApiActivity, `com.google.android.gms.version`) kézzel van a manifestben. Verzióváltás: `tools/gms-deps.py lock …` és a manifest-bejegyzések ellenőrzése.
- **Google Play: AAB** (a Play új appnál csak ezt fogadja): `AAB=1 ./build.sh …` → `out/Fogasnaplo.aab` is (aapt2 `--proto-format` → `base` modul → `bundletool`,
  `jarsigner`). Kell hozzá `bundletool.jar` (`tools/bundletool.sh` tölti le, rögzített verzió és sha256; vagy `BUNDLETOOL=…`). Az APK-ba és az AAB-ba minden `classes*.dex` bekerül. A CI minden pushnál megépíti és ellenőrzi (universal APK-vá alakítja).
- **Kiadás**: a „Kiadás (Play Áruház)” workflow (`.github/workflows/kiadas.yml`, kézzel indítva, versionCode/versionName bemenettel) a valódi kulccsal
  (secrets: `FOGASNAPLO_KEYSTORE_B64`, `FOGASNAPLO_KEYSTORE_PASS`) aláírt AAB-t és APK-t ad artifactként. Előtte lefut a teljes tesztsor (`tesztek.yml`, ugyanaz, mint a CI-ban; kulcs nélküli gépen),
  utána a `tools/kiadas-ellenorzes.sh`: csomagnév, verzió, targetSdk, nincs debug és önfrissítő, minden kódfájl benne van, a kulcs a `store/alairokulcs-sha256.txt`-ben rögzített. `…-play` nevű csomag csak akkor készül,
  ha a telefonos teszt négyzete is be van jelölve; különben `…-PROBA-ne-toltsd-fel`. A Play-be való csomag forrása `kiadas-<versionCode>` taget kap, a következőnek nagyobb szám kell. A CI a CI-kulccsal minden pushnál kipróbálja. Lépések, Play Console-válaszok, képek:
  `store/KIADAS.md`, `store/play-aruhaz.md`, `store/kepek/`. Adatvédelmi oldal: `docs/adatvedelem.html`, fióktörlés: `docs/fiok-torles.html` (GitHub Pages, `docs/` mappa, `.nojekyll`; a kapcsolattartó cím mindkettőben ugyanaz, mint a `FEEDBACK_EMAIL` – teszt védi; a kiadási workflow megáll, ha helyőrző vagy üres cím kerülne vissza).
  Telefonos tesztlista a kiadás előtt: `store/TELEFONOS-TESZT.md`. A Play-követelmények ellenőrzött állapota és a nyitott akadályok: `store/PLAY-ELLENORZOLISTA.md`.
  A „Kiadás” workflow csak az alapértelmezett ágon lévő fájlból indítható kézzel; 2026. 12. 22. óta az alapértelmezett ág a `fejlesztesek`. A `main` 2026. 12. 27. óta vele együtt halad; a régi 1.4 a `49774aa` commiton érhető el.
- Tesztapp a valódi mellé: `APP_ID=hu.fogasnaplo.app.teszt LABEL="Kapás" ./build.sh …` (külön csomagnév, külön adatok).
  A CI minden pushnál ezt is megépíti („Fogasnaplo-TESZT-telefonra” artifact), egy csak CI-s kulccsal. A kamera-provider authority a csomagnévből jön.
  A CI-kulcs a `FOGASNAPLO_TESZT_SEED` secret jelmondatából determinisztikusan készül (`tools/ci-teszt-kulcs.py`: mindig ugyanaz a tanúsítvány);
  secret nélkül az Actions cache-ből, amit a GitHub 7 tétlen nap után töröl. A `version.json` `cert` mezője a tanúsítvány SHA-256-ja: ha eltér a telepítettétől
  (vagy a telepítés `INSTALL_FAILED_UPDATE_INCOMPATIBLE`), a tesztapp nem tölt le, hanem a sávon az egyszeri újratelepítés lépéseit mutatja (`resignBar`).
- **Push nem tesz közzé tesztbuildet**, csak tesztel és épít. A `teszt` GitHub Release-be (`Fogasnaplo-TESZT.apk` + `version.json`, versionCode = 1000 + futásszám)
  csak kézzel kerül, a „Tesztbuild közzététele” workflow-val (`kozzetetel.yml`, a `fejlesztesek` ágról). Ez **nem épít**: egy korábbi, sikeres CI-futás kész APK-ját
  teszi ki, a futás azonosítója és a telefonon tesztelt APK SHA-256 értéke alapján. A `tools/kozzetetel.sh` feltöltés előtt ellenőrzi a futást, a commitot, a fájlt, a kulcsot és
  a verziót, eltérésnél megáll; az előző build az `elozo-build` csomagba kerül. Ok: a telefonok magától letöltik, azokon is, ahol valódi napló van, és régebbi buildre
  csak az app eltávolításával lehet visszatérni, ami a telefonon lévő naplót is törli. Közzététel csak a tulajdonos külön jóváhagyásával.
  Tesztelőnek a build a CI-futás „Fogasnaplo-TESZT-telefonra” csomagjából adható (90 napig). A tesztapp **magától frissül**: induláskor és előtérbe jövéskor (legfeljebb 30 percenként) `checkUpdate` megnézi,
  újabb verziónál a háttérben letölti, és amikor kilépsz az appból (`onStop`, de nem kamera/fájlválasztó közben), `PackageInstaller`-munkamenettel telepíti.
  Android 12+-on ez csendes (`USER_ACTION_NOT_REQUIRED`), ha az app a telepítője önmagának; különben a rendszer egyszer rákérdez, amikor visszajössz.
  A sáv „Frissítés most” gombja azonnal telepít (`installUpdate`). Az eredmény az `UpdateReceiver`-be jön; elutasított verziót nem telepít újra magától.
  Csak a tesztbuildben: a manifest `<!--TESZT:…-->` sorait a `build.sh` kapcsolja be (`REQUEST_INSTALL_PACKAGES`, `UPDATE_PACKAGES_WITHOUT_USER_ACTION`, `UpdateReceiver`).

## Működés, amire figyelni kell

- A Leaflet (`lib/leaflet.js`) nincs a `<head>`-ben: `withLeaflet(cb)` tölti be, amikor először kell térkép. Új térképes kód is ezen át menjen.
- Hálózati kérés `fetchT(url, ms)`-sel (15 mp időkorlát, a válasz törzsére is), ne nyers `fetch`-csel. Hiba: `e.net` = nem jött válasz, `http <kód>` = a szolgáltató
  utasított el (`answered(e)`); a felület csak az elsőnél írjon „Nincs internet”-et. A hiányzó adatok pótlása (`retryPendingWx`: időjárás, víz, üres napok) részenként az
  első ilyen hibánál megáll, elutasítás (429/5xx) után 10–160 percet vár.
- Ha a fő szkript nem jut a végére (`__fnReady`; pl. elavult WebView), a `<head>` szkriptje kiírja a teendőt (`#startWarn`). Android 9 gyári WebView-ja Chrome 66: a hiányzó `replaceChildren`, `flatMap`, `Object.fromEntries` a `<head>`-ben van pótolva,
  a CSS-ben `inset` helyett `top/right/bottom/left`, `max()` elé sima érték kell. A kódban ne legyen `??`, `?.`, `||=`, `replaceAll`:
  a régi WebView az egész szkriptet elutasítaná. Teszt: `halozat.test.js`.
- **Tizedes mező**: `decField` + `toNum` (szövegmező számbillentyűzettel), ne `type=number`: angol nyelvű telefonon az eldobja a vesszőt, a 2,4 kg-ból 24 lett.
- Ha az app napváltás után jön előtérbe (és nincs nyitva szerkesztő), újratölti magát, hogy a dátumok és a tilalmi címkék frissek legyenek.
  Más visszatéréskor a lap marad: a köszöntés, az időjárás (45 perc után) és 10 percenként a hiányzó időjárás-adatok (`retryPendingWx`) frissülnek.
- Értesítések: a JS számolja ki az eseményeket (`reminderEvents`: tilalom előtti este 18:00, vége utáni reggel 8:00, azonos napiak összevonva),
  és `ANDROID.setReminders(json)`-nel átadja; a `ReminderReceiver` egyszerre a következő időpontra tart riasztást, újraindítás után újra élesít.
  Be/ki: `fogasnaplo.notify` kulcs. Android 13+ engedélyt kér (`POST_NOTIFICATIONS`).
  Egy esemény: `{at, title, text, k, end?, late?, lateAt?}`. `k` a csatorna (`tilalom`, `ido`, `kihivas`: a telefonon külön némítható), `end` eddig érdemes még megmutatni
  (nélküle 12 óra), `late` a szövege `lateAt` után („Holnaptól tilalom” → „Tilalom kezdődött”). Ami esedékes volt, de még nem látszott (kikapcsolt telefon, frissítés, új lista),
  azt a `postDue` pótolja. Az azonosító az időpontból és a címből készül: két értesítés ugyanarra a percre is megmarad. A döntések az Android nélküli
  `Reminders.java`-ban vannak (`native.test.js`). Két riasztás szól ugyanarra az időpontra (`setWindow` 10 perces ablakkal és `setAndAllowWhileIdle`), az elsőnek beérkező mutatja.
- Parancsikonok: a 4 leggyakoribb faj „+ Faj” ikonja (`pushShortcuts` → `ShortcutManager`). Koppintásra `__fnQuick({sp})` → `quickCatch`.
  Az activity `singleTask`; újra létrehozott activity nem rögzít újra fogást. A saját indítók (parancsikon, widget, állandó kártya) a
  telepítésenkénti `quickKey`-t teszik az intentbe (`k`); kulcs nélkül (más app indította) `trusted:false` → nem ment, csak az új fogás szerkesztője nyílik.
- Android 15+ teljes képernyő: a WebView egy `FrameLayout`-ban van, ami a rendszersávok és a billentyűzet méretével párnáz (API 35+).
- Vissza gomb: API 33+ `OnBackInvokedCallback` (Android 16-tól csak ez működik), régebben `onBackPressed`; mindkettő `handleBack()` → `__fnBack`.
  Ha a lapnak nincs mit bezárnia, az app a háttérbe megy (`moveTaskToBack`), **nem** fejeződik be: visszatéréskor ugyanaz a lap folytatódik.
- **Egyszerre egy lap él** (2026. dec., adatvesztés az 1082-es tesztbuildben: kilépés után a régi lap tovább futott, és egy késő időjárás- vagy
  helyválasznál a saját, régi naplójával írta felül az újat, 18 fogásból 17 lett). A lap a teljes naplót a memóriában tartja és egészben írja vissza,
  ezért új activity előbb bezárja a régi lapot és átveszi az írási jogot, csak utána tölt (`takeOver`: `endPage`, `LogStore.own`), a megszűnő activity
  pedig viszi a lapját (`onDestroy` → `web.destroy()`). A lap mindig frissen töltődik (`restoreState` nincs). `js()` a mindenkori élő lapnak szól; amíg az nem
  töltött be, a hívások várnak (`waiting`), így a kamera mögött leállított app is megkapja a fotót. Ha a renderelő egy percen belül háromszor leáll, az app kilép.
- Térkép: a fogás helye `coordsOf(c)` (kézi `place`, ennek híján az automatikus `gps`); a csak GPS-es fogás kék (`.pin.gps`) jelölőt kap.
- Helyválasztó: a fogás GPS-helyén nyílik, a jelölő előre ott van; 12-es nagyítás alatt a koppintás csak ránagyít (pontatlan jelölés ellen).
- **Melyik GPS-hely a fogásé** (`PlacePick.java`, Android nélkül, `native.test.js`): 25 méteren belülit azonnal elfogad, 8 mp után 100 méteren belülit, 20 mp után a legjobbat;
  10 percnél régebbi mérést soha (az otthon is lehet). 100 m felett a pontatlanság a fogáshoz kerül (`gps.acc`, száz méterre kerekítve), és a kártya, a térkép-buborék és a
  helyválasztó kiírja (`gpsName`: „Pontatlan GPS-hely (± 300 m)”).
- **Fülsáv (2026. nov.): Kezdőlap · Napló · Közösség · Térkép · Profil.** A Közösség gombja csak beállított szervernél látszik (`communityOn()`:
  `SUPABASE_URL` + kulcs, vagy a tesztek `__kapasCfg`-je); nélküle 4 fül, a `go("community")` a Kezdőlapra vált, a gyorselérésből is kimarad (`favActs`),
  a jelzőpirula szélessége `--tn` (fülek száma). `TABS` = home, list, stats, community, map, more; `go(tab)` vált
  (`window.__fnGo` is), `render()` rajzolja az aktívat. A Statisztikának nincs gombja: a Napló tetején a „Fogások | Statisztika” váltó (`.seg`),
  és a `TAB_BTN` szerint ilyenkor is a Napló gomb világít. A Profil (`more`) tetején a közösségi fiók (`#meSec`), alatta a **beállításközpont**:
  ugrógombok (`#setNav`) és öt csoport (`.setgroup`): Megjelenés (`#lookSec`) · Horgászati preferenciák (Halfajaim, Vizeim `#waterPrefSec`, Csalitáram) ·
  Értesítések (`#notifySec`, `#widgetSec`; a csoport rejtett, ha egyik sem látszik) · Adatvédelem (`#privacySec`) · Mentés és szinkronizálás (`#backupSec`), végül Az appról.
  Kezdőlap (hős-összesítő, mai horgászidő, halfaj-számlálók, rekordok), Napló (lista, keresés, szűrők / statisztika),
  Térkép, Profil (közösségi fiók, halfajaim, értesítések, widget, biztonsági mentés, verzió). A Kezdőlapon csak az kell, ami a vízparton: régebbi fogások adatai nem.
  Új funkciónak először a helyét döntsd el, ne a Kezdőlapra tedd alapból.
- Kezdőlap → Időjárás: a hely kézi (`wxPlace()`, alapból **Szeged**; a fejléc helygombja: település-keresés az Open-Meteo geocodinggal,
  vagy egyszeri „Jelenlegi helyem”). Az időjárás **soha nem kér GPS-t magától** (akkumulátor). Mutatja: értékelés (1–5), hőmérséklet, szél/lökés,
  napkelte/napnyugta, eső (mm, %), óránkénti sáv (ma: a következő 24 óra; más napra koppintva 4–23 óra), napi előrejelzés (alapból 3 nap,
  „Részletek” alatt 7 + légnyomás-görbe, horgászablakok, indoklás és magyarázat a pontozásról / hPa-ról). Kompakt/nyitott: `fogasnaplo.todayOpen`.
  A pontozás (`scoreToday`) változásakor a felületi magyarázatot (`explainEl`) is igazítsd.
  Üres naplónál a Kezdőlap a gyakori halfajokat kínálja egy koppintásra.
- **Vizek és „Mire menj?”** (Kezdőlap `#mireSec`, `renderMire`, a „Ma neked” alatt, a „Mivel horgássz?” fölött): `WATERS` (10 víz/vízszakasz:
  Tisza – Szeged/Csongrád/Szolnok, Tisza-tó, szegedi holtág, Maros, Körös, Duna – Budapest/Baja, Balaton; `region`, `type` folyó/tó, koordináta,
  rablóhalak), a választás `fogasnaplo.viz` (alapból Tisza – Szeged, Duna-szabálynál Duna – Budapest). `setWater` a szabályt (`state.region`),
  az időjárás helyét (`setWxPlace`) és a vízhő-modellt (`WATER_STILL` állóvíznél) is átállítja. `rankSpecies(date)` a víz rablóit rangsorolja:
  vízhő szerinti aktivitás (`FISH_TEMP` trapéz, `actOf`), napszak (`FISH_PART`; hideg vízben a nappal mindenkinek jó), óránként a `scoreToday`
  (szél, légnyomás, felhő…) + fajonkénti módosítók (balin: fodros szél; süllő/csuka: borult ég nappal; harcsa: eső légnyomás, áradó víz;
  gyorsan áradó víz −), saját fogások ±1 hónapon belül (+0,5/db, max. 1,5). A legjobb 2 óra (ma csak a hátralévő órákból), szint 1–5, 2 indok,
  a top 3-nak a saját csalitárból 3 csali (`rankLures` az ablak napszakára). Tilalmi hal a végén, csali nélkül. Koppintás: `planFor` →
  a csaliajánló arra a halra, napra, napszakra áll (ha a hal nincs a listán, felveszi). Időjárás nélkül is működik (jelzi).
  A Közösségi profilban is választható (`profiles.home_water`, `0003_home_water.sql`, `K.waters()`); új telefonon a profil vize lesz az appé, ha itt még nem választottak.
- **Egy nap az egész Kezdőlapon** (`pickDay(i)` → `wxDay`): az időjárás napsávja, a „Mire menj?” és a „Mivel horgássz?” napválasztója ugyanazt állítja,
  és mind újrarajzol; a „Horgászidő” fejléc is a választott napot mutatja (más napnál a napi előrejelzésből). A `planPrefs().day` mindig `wxDay`.
- **A nap legjobbja** (Kezdőlap `#dayTopSec`, `renderDayTop`, az időjárás alatt): a választott napra a legjobb saját hely (`spotsOf` + `spotDay`, a helyek
  előrejelzése 7 napos), ennek híján a választott víz; a legjobb nyitott hal (`rankSpecies`) és a top 3 saját csali fotóval (`lureImg`); koppintás → `planFor`.
  A hal szintje legfeljebb eggyel lehet jobb a legjobb 2 óra időjárásánál (viharban a jó vízhő sem teszi jóvá).
- **Szél a pontozásban** (`scoreToday`): 5–20 km/h +1, szélcsend +0,5, 21–28 −0,5, 29–38 −1,5, fölötte −2,5; 55 km/h fölötti lökés további −1.
- **Csalitár és csaliajánló.** A csalik a naplóban: `data.lures = [{id, name, type, color?, size?, note?}]` (opcionális mező, régi mentésekben nincs;
  `lureBox()` olvas, `store.addLure/removeLure/restoreLure` ír). Típusok `LURE_TYPES`, színek `LURE_COLORS`. A mentés (JSON és ZIP) is viszi,
  a visszaállítás név vagy id szerint fésüli össze (`planImport` → `newL`). Profil → „Csalitáram” (`#lureBoxSec`, `renderLureBox`);
  a szerkesztő csali-gombjai (`knownLures`) a csalitárral kezdődnek.
  Szerkesztés: a csali nevére koppintva (`lureEditForm`, `store.updateLure(id, patch, renameIn)`); új névnél a korábbi fogások `lure` mezője is
  átírható (alapból igen), hogy az ajánló „saját fogás” bonusza és a csali-rangsor ne szakadjon ketté.
  **„Mire jó?”** (`lure.fish` = halfajnevek listája, opcionális; a csali szerkesztőjében chipek, a Csalitár sorában narancs címke): az ajánló
  az így jelölt csalit +2,5-tel előre veszi annál a halnál („a Csalitárban ehhez a halhoz jelölted”, `lureFish` → `canon`). Az import megtartja (max. 8 név).
  Ez azért kell, mert az ajánló a csalit különben csak a típusa (pl. mind „Gumihal / jig”), színe és mérete szerint ítéli meg.
  **Forma** (`lure.form`: `shad` / `karcsu` / `geb`, csak `gumi` és `twister` típusnál, `LURE_FORMS`, `FORM_TYPES`): halanként `FORM_FIT`
  (pl. harcsa: géb +1,5; süllő: karcsú +1,5), hideg vízben a nem-shad +0,5, zavarosban a shad +0,5, indoklás `FORM_WHY`. A szerkesztőben választó.
  **Becsült vízhő** (`waterTempEst`): a Tisza havi átlaga (`WATER_CLIM`, hónap közepére interpolálva) + 0,4 × az elmúlt (legfeljebb 5) nap
  léghőmérsékletének eltérése a szokásostól (`AIR_CLIM`). Ebből jön a hideg/meleg (`coldOf` 12 °C alatt, `warmOf` 17 °C felett, folytonos súly),
  nem a hónapból; a „Mivel horgássz?” alatt `.plan-water` sor mutatja.
  **Mért vízhő** („Megmérted? Írd be”, `wtAsk`, `setMeasured`; `fogasnaplo.vizho` = vizenként `{t, at, off, wx}`): aznap a mért érték számít, utána a becsléstől való eltérés
  (`off`) 10 nap alatt lineárisan kifut, így az azóta változó idő is benne van (`waterTempBase` = a becslés maga). A szövegek ilyenkor mérést írnak (`wtFrom`), és a bizonyosság is nő.
  **Elfogyott csali** (`lure.out`: `true` = beszakadt, elveszett; „Megvettem” után `false`, hogy a Drive-összefésülés is átvigye): az ajánlók és a gyors lap csak a meglévőkből választ (`stock()`),
  a Csalitár tetején „Beszerzendő” lista (`#lureBuy`, `setOut`). A csali és a régi fogásai megmaradnak, utólagos fogáshoz is választható.
  Saját fogás: az azonos csalival fogott hal +3 (max. 6), ebből ami ±1 hónapon belül +1 (max. 2), ami a választott napszakban (`partAt`) +1 (max. 2).
  Visszaállításkor a már meglévő csali (id vagy név szerint) csak a hiányzó „Mire jó?”-t és formát kapja meg (`enrichL`), semmi nem íródik felül.
  Csalifotó: `lure.photo = {src, thumb}` fájlként (a Csalitár sorában a képre koppintva fotó/galéria, `photoFor` irányítja a `__fnPhoto`-t a csalihoz);
  a takarítás (`sweepFiles`) megtartja, a JSON-mentés beágyazza, visszaállításkor `saveThumb` fájlba teszi, a ZIP-visszaállítás áthelyezi.
  Kezdőlap → „Mivel horgássz?” (`#planSec`, `renderPlan`, az időjárás alatt): hal, nap (7 nap), napszak (hajnal/nappal/alkony/éjszaka) választható,
  a választás a `fogasnaplo.terv` kulcsban. `rankLures` halanként top 3-at ad a csalitárból: típus–hal illeszkedés (`LURE_FIT`), napszak (`PART_FIT`),
  évszak (`COLD_FIT` / `WARM_FIT` a becsült vízhő szerint), a nap előrejelzéséből fény és víz (`planWx` → szín), méret, és a saját fogások
  (pontosan azzal a csalival +3/fogás, max +6; azonos típussal kevesebb). Azonos típusból csak ha nincs más (−3). Okok és vezetési tipp (`lureTip`),
  hiányzó csalitípus javaslata (`MISSING`, éjszakára sötét szín), tilalmi időben lévő halra nem ajánl. Éjszakánál figyelmeztet a helyi szabályra.
- **Gyors rögzítés** (`#fab`, lebegő gomb a fülsáv felett): a `#quickWrap` lapon csali (egy érintés kiválaszt/visszavon) és hal gombok.
  Csalik (`quickLures`): ★ a mai ajánlás a legjobb nyitott saját halra (`rankSpecies` → `rankLures`), a 3 legutóbb használt, a kedvencek, a doboz többi csalija használat szerint; üres
  Csalitárnál `QUICK_LURES`. Halak (`quickFish`): kedvencek, majd a leggyakoribbak, 5-ig a `QUICK_SPECIES`. Soronként `QUICK_MAX` (6) látszik, a többi a „Mind (n)” alatt; a kiválasztott mindig. Halra koppintva `quickPick` → `quickCatch(sp, lure)` mentés, és a részletek szerkesztő azonnal nyílik. Friss fogásnál (`ed.fresh`) felül csak a méret, a hal sorsa és a fotó van, minden más a „Több adat” alatt (`.ed-more`, nyitva-csukva: `ed.more`); később megnyitott és utólagos fogásnál minden mező egyben, a halfajjal elöl. Ha a halfaj még nincs
  a listán, `store.addSpecies` felveszi. A `__fnBack` is bezárja.
- **Még egy ugyanilyen** (`sameAgain`, `canAgain`: a mai vagy 6 óránál frissebb fogás): ugyanaz a hal, csali, hely és GPS, a mostani idővel; méret, fotó, megjegyzés, a hal sorsa nem másolódik.
  A mentés / „Kihagyás” utáni sávon (`againAct`), a fogás kártyáján (`#again`) és a gyors lap tetején (`.again-btn`). A sáv a ＋ gomb fölött van, nem takarja; amelyik gomb a másik helyén jelenik meg
  (`act.after`), az első 0,4 mp-ben nem számít, hogy a dupla koppintás ne vonjon vissza. A pontokról szóló üzenet (`checkGame`) megtartja a gombot, visszavonásra elmarad.
- **Az üzenetsáv** (`#toast`) helye: a ＋ gomb fölött; nyitott lapnál (`.overlay`) a képernyő tetején, hogy a lap egyik gombját se takarja (korábban a gyors fogás után a „Visszaengedtem”,
  törlés után a „Szerkesztés” volt alatta); a helyválasztó térképen lent. A `horgasznap.test.js` méri, hogy semmit nem takar.
- **Üres nap** (Napló → „+ Üres nap”, `renderBlank`, `blankDays`): kint voltam, nem volt kapás. A `data.trips`-be kerül `none:true`-val (`{id, none, start, end, place?, wx?, water?}`, egy nap egyszer),
  az időjárását és a vízhozamát ugyanaz tölti, mint a fogásokét (`ensureBlank`). Csak addig üres, amíg aznapra nincs fogás. A listában szaggatott keretes sor, törlése visszavonható; a horgásznapok
  számába beleszámít (`daysOut`: évkártya, cél, jelvény), pontot nem ad. Két telefon azonos napi bejegyzése egynek számít és együtt törlődik.
- **Napló régi fotókból** (Napló → „+ Fotókból”, üres naplónál a Kezdőlapon és a Napló üres kártyáján is; csak Androidon: `canBulk`): `openBulk` → `pickPhoto("photos",{bulk})` (`onlyPhotos`, legfeljebb `BULK_MAX` = `PICK_MAX` = 30 kép),
  a képek a `takeBulk`-ba jönnek (`photoFor.bulk`), idő szerint sorba. Képenként egy lépés (`#bulkWrap`, `renderBulk`): hal, hossz; „Ugyanaz a hal” összevon (`same`, legfeljebb `MEDIA_MAX` kép), „Kihagyom” (`bulkSkip`: a hal következő képe lép a helyére).
  **Semmit nem talál ki**: a nap és az idő a képből jön (`exifDate`), dátum nélküli képnél a felhasználó adja a napot (`t:false`, dél); hely, csali, a hal sorsa üres. A napló a „Mentés”-ig nem változik, akkor egyetlen `save()` (`saveBulk`), visszavonható.
  Addig a `bulk` a `nyitva.json`-ban van (`keepEditor`), leállás után `reopenEditor` visszahozza; a `sweepFiles` a képeit megtartja. Ha ugyanarra a percre már van fogás, szól.
- **Papírjaim** (Profil `#paperSec`, `renderPapers`; `fogasnaplo.papirok` = `[{id, k, name, until}]`, legfeljebb 10; hibás elem kimarad): horgászjegyek utolsó érvényes napja. Érvényességi időt az app nem feltételez, okmányszámot nem kér; a naplóba és a mentésekbe nem kerül.
  A Kezdőlapon `#paperNudge` 14 nappal előtte és utána 30 napig („Értem” = `fogasnaplo.papir_latott`, sürgősebb állapotnál újra szól); értesítés 14 nappal és 1 nappal előtte 18:00 (`paperEvents`, a tilalmi emlékeztetők kapcsolójával). A félig kitöltött űrlap a `paperDraft`.
- **Tavaly ilyenkor** (Kezdőlap `#lastYearSec`, `renderLastYear`, `yearsAgo`): a mai nap ±3 napja egy éve, ennek híján a legutóbbi olyan évben, amelyikben volt fogás; saját kártya (`lastyear`), mert új telepítésnél a Lendület rejtett. XP nincs.
- **Hasonló napok a naplódban** (`similarDays`, „A nap legjobbja” alján és a „Miért ezt ajánlom?”-ban): a választott naphoz hasonló fogások: az évszak (±6 hét) kötelező, a hőmérséklet (±4 °C), a szél
  (±8 km/h), a légnyomás és a víz iránya közül egy eltérhet, a fogás órájában összevetve. 10-nél több időjárásos fogástól és 3 találattól, darabszámmal. **A pontozást és a sorrendet nem változtatja.**
- **Statisztika három része** (`#statParts`, `state.part`): Összkép (`all`: évösszefoglaló, számok, hivatalos napló, hónapok, halfajok) · Mintázatok (`pat`: mintázatok, csalik,
  legnagyobbak, napszak, időjárás, hold) · Kihívások (`game`). A szakasz `data-in` attribútuma mondja meg, melyikben van (üresen is jár); csak a nyitott rész rajzolódik (`renderStats`).
  Odavezető gomb: `goStats("all"|"pat"|"game")`.
- Statisztika: **halfajonkénti megoszlás** (`#spShareSec`, `#speciesList`, darab és %; az azonosító 2026. dec.-ig a Kezdőlap `#speciesSec`-jével egyezett, ezért sosem látszott: teszt védi, hogy minden `id` egyszer szerepeljen), és **csali-rangsor** (`#lures`, `.lure-row`): fogásszám és a csali
  legnagyobb hala (`better`), a csali szerinti legnagyobb hal a rangsor kártyáján.
- **Kap-ás Kihívások** (Statisztika fül, `#gameSec`, `renderGame`): minden a naplóból számolódik (`gameState`), a napló formátuma nem változott.
  XP: fogás 10, hossz/súly +5, csali +3, hely +3, fotó/videó +5, visszaengedett +5, jelvényszint +20. **Heti küldetések nincsenek** (2026. nov.: kivéve).
  9 szint (`GAME_LEVELS`, „Novícius Pergető” → „Tiszai Helyi Legenda”). Heti sorozat (hétfő–vasárnap, a folyó héten még él).
  Jelvények: az 5 tiszai faj (1/10/25), Spintail és Salmo Thrill (1/5/15), fogd és engedd (1/10/25); bronz/ezüst/arany.
  `checkGame` (a `sync` végén) XP-növekedéskor egyszer jelzi a szintlépést és az új jelvényt (`toast`, 0,9 mp késéssel, visszavonás-sávot nem ír felül);
  a már bejelentett állás a `fogasnaplo.kihivasok` kulcsban, első induláskor csendben indul. Színek: olíva/homok (`tailwind.config.js`).
  A Tailwind gradiens-osztályai preflight/base nélkül nem működnek: gradienshez sima CSS kell `theme()`-mel.
- **Kihívások, célok, összefoglaló** (2026. dec., `renderEngage` a `#gameSec`-ben a régi blokk alatt; **egyik sem ad XP-t**, a `gameState` érintetlen, ezt teszt védi):
  heti kihívás (`WEEK_POOL`, minőségi feladatok: mérés, csali, visszaengedés, két faj, napszak, fotó, új csali; `weekTask` a hét szerint determinisztikus, a múlt hetivel nem egyezik),
  a hónap hala (`monthFish`: a választott víz rablói közül az egész hónapban nyitott, nem tilalmas), az évszak kihívása (`SEASON_TASKS`, `fishSeason`), egyéni célok
  (a Horgászprofil `goalProgress`-e), heti összefoglaló (`weekSummary`: ez a hét, múlt hét), szezonális események (`SEASON_EVENTS`: téli süllőzés, tavaszi ébredés,
  nyári esti balinozás, őszi rablás). „Új” jelzés 3 napig (`fogasnaplo.kihivas_latott`). Mérföldkő-, halfaj- és ritka fogás jelvények (`extraBadges`: 50/100/250 fogás,
  5/10/15 faj, 10/30/60 nap, rabló-négyes, négy évszak, alkonyi vadász, harcsa 100 / csuka 80 / süllő 60 / balin 70 cm felett, mért hosszból) – XP nélkül.
  `checkGame` csendes sorban jelzi a teljesített kihívást (konfetti nélkül) és az új jelvényt. A Kezdőlap lendület-kártyáján egy sor a heti kihívásról (`.mo-ch`).
  Értesítés (Profil → Értesítések `#engageBox`, `fogasnaplo.engage` = `{weekly, challenge, season}`, **alapból mind ki**, `engageEvents` a `setReminders`-be):
  heti összefoglaló hétfő 8:00 (csak ha volt fogás; benne az új kihívás), új kihívás hétfő/hónap/évszak elején 9:00, szezonális esemény kezdete 9:00.
- **Visszajelzés** (Profil → Az appról, `#feedbackBtn`): `sendFeedback` előre kitöltött levelet nyit (`ANDROID.sendFeedback` → `ACTION_SENDTO`; levelező nélkül
  vágólapra másol). A levélben csak technikai adat van (`feedbackInfo`: verzió, képernyő, UA, téma, nyelv, fogás/halfaj darabszám), a napló, a hely és a fotók nincsenek;
  ezt teszt védi. Címzett: `FEEDBACK_EMAIL` az `index.html`-ben (2026. dec. óta kitöltve; ugyanaz, mint az adatvédelmi és a fióktörlési oldal
  kapcsolattartó címe, ezt teszt védi); a kiadási workflow megáll, ha üres lenne vagy helyőrző kerülne vissza a két oldalra. A tesztapp versionName-je a CI-ban `1.8-<commit>`, így a levélben a build-azonosító is ott van.
- **Horgászat-mód: 2026. nov. óta nincs a felületen** (a felhasználó kérésére: túl bonyolult). A `data.trips` adat marad (mentés, visszaállítás `newT`,
  a helyek `spotsOf` még olvassa; a `none:true` bejegyzés az „Üres nap”); induláskor `closeOldTrip` lezárja a régi verzióból futva maradtat (utolsó fogás + 30 perc), `pushTripNotif` csak
  eltünteti a régi stopperes értesítést, `__fnTripStart`/`__fnTripEnd` (régi widget-gomb) csak megnyitja az appot. A felületi kód (`tripSheet`, élő kártya, statisztika) törölve.
- **Kezdőképernyő-widget** (`KapasWidget.java`, `res/layout/widget.xml`, `res/xml/widget_info.xml`): a JS `pushWidget` → `ANDROID.setWidget(json)`
  a következő 7 nap értékelését adja (`days:[{d,lv,label,win}]`), így a widget egy hétig az app megnyitása nélkül is a jó napot mutatja; ezen kívül
  a hely és a 2 „+ hal” (a gyorsrögzítés útján); a harmadik gomb „Megnyitás” (a `trip` mindig null). A rendszer 3 óránként újrarajzolja (`updatePeriodMillis`), változáskor az app. RemoteViews-ban csak egyszerű nézetek lehetnek.
- Widget-tartalom (`fogasnaplo.widget` = `{rating, temp, wind, rain, sun, water, btns}`, alapból mind be; Profil → Kezdőképernyő-widget
  `#widgetSec`, `renderWidgetBox`, élő előnézet `.wpv`): a napokhoz `widgetWx` adja a `tx, tn, now, sky, w, g, r, rp, sun, wat` mezőket (null nem megy át).
  Szerkesztés a widgetről: `WidgetConfig` activity (azonnal OK, majd `WIDGET_SETTINGS` → `__fnWidgetSettings`), Android 12+ `reconfigurable`. Alapméret 4×3.
- **Állandó kártya** (Profil → Értesítések `#pinBox`, `renderPin`; `fogasnaplo.pinned` = "1"; natív: `PinnedCard.java`): opcionális, csendes,
  folyamatos értesítés (csatorna `allando`, IMPORTANCE_LOW): mai értékelés pöttyökkel, esti rablás, hely, holnap; gombok „+ hal” ×2.
  A widget adatából dolgozik (`KapasWidget.push` → `PinnedCard.refresh`), riasztás 3 óránként és éjfél után, újraindítás/frissítés után a
  `ReminderReceiver` hozza vissza. Induláskor a JS `ANDROID.setPinned(pinOn())`-nal szinkronizál.
- **Lendület-kártya** (Kezdőlap `#momentumSec`, `renderMomentum`, a köszöntés alatt; csak az idei nézetben, ha van fogás/horgászat): heti sorozat lánggal,
  szintgyűrű (`ringSvg`), „Napi tipp” (`DAILY_TIPS`, az év napja szerint); koppintásra a Kihívások.
- **Okos értesítés** (Profil → Értesítések `#smartBox`, `renderSmart`; `fogasnaplo.smart` = `{on, h, streak}`): `smartEvents` a betöltött
  előrejelzésből a „Nagyon jó”/„Kiváló” napokra (`dayLevel` ≥ 4), naponta egyet, legfeljebb ~3 nappal előre, a választott órában (7/12/15/18);
  szöveg: a napnyugta órájának pozitív okai (`scoreToday`), esti rablás, a csalitár legjobb csalija (`rankLures`, nyitott halra). `streakEvents`:
  vasárnap 17:00, ha a heti sorozat élne, de a héten még nem volt fogás. A tilalmi emlékeztetőkkel együtt megy a `setReminders`-be.
- **Érzés**: `buzz(kind)` → `ANDROID.haptic` (`performHapticFeedback`, engedély nélkül; tap/confirm/reject/success) gyors fogásnál, mentésnél,
  törlésnél, horgászat indításánál/befejezésénél. `celebrate(msg)`: konfetti-vászon (`canvas.confetti`, 1,4 mp, az évszak színeivel) + dupla rezgés,
  ha a mentés megdönti a faj rekordját (`saveEditor`: előtte számolt `prevBest`), és szintlépésnél / új jelvénynél (`checkGame`);
  csökkentett mozgásnál csak üzenet. Fogáslista: `swipeable` (jobbra szerkesztés, balra törlés visszavonással, 84 px küszöb, a koppintás megmarad).
  Időjárás töltés közben vázzal (`.today.skel`).
- **Helyeim és Ma neked** (Térkép `#spotsSec`, `renderSpots`; Kezdőlap `#forYouSec`, `renderForYou`, az időjárás alatt): a helyek a fogások és a
  befejezett horgászatok `place` mezőjéből, név szerint, 2+ alkalomtól (`spotsOf`). A top 4 mai előrejelzése egy Open-Meteo-kérésben (koordináta-lista),
  vízhozama a saját `floodNear`-ével (`loadSpotsWx`, `fogasnaplo.spotswx`, 1 óra); a pontozás a hely saját vizével (`scoreToday`/`dayLevel` `waterFn`
  paramétere). Kártyán: mai szint, legjobb 2 óra (`spotToday`), víz, fogások, üres nappal együtt „n horgásznapból m fogásos”, legjobb csali, napszak.
  A „Ma neked” a ma legjobb helyét ajánlja a legjobb órákkal, a víz irányával, a csaliajánlóval.
- **Hibanapló** (`fogasnaplo.errlog`, legfeljebb 20, ismétlődés ×n-nel): a `<head>` első szkriptje gyűjti (`error`, `unhandledrejection`,
  `window.__fnLogError`), így a fő szkript szintaxishibáját is; a natív összeomlást (`installCrashHook`) és a WebView-renderer leállását a
  `no_backup/crash.txt` őrzi, a következő induláskor `ANDROID.takeCrashes()` veszi át. Csak a visszajelző levélbe kerül (`errLogText`).
- **Személyre szabás** (minden helyben, `localStorage`, fiók nélkül is; hibás érték → alapérték):
  - **Kezdőlap-elrendezés** (`fogasnaplo.kezdolap` = `{v, order, off, fav}`, `homePref`/`setHomePref`/`applyHomeLayout`): a kártyák `data-card` attribútuma
    (`HOME_CARDS`: fav, momentum, lastyear, total, today, daytop, foryou, mire, plan, species, records); a köszöntés és a mentés-emlékeztető fix. Elrejtés: `.card-off`
    (nem a `hidden`, mert azt a renderelők állítják). Új kártya a régi mentésben az alapértelmezett szomszédja mögé kerül. Szerkesztő: `#prefWrap` lap
    (`openHomeEdit`, ↑/↓ gombok + kapcsoló, fókusz megmarad), a Kezdőlap alján és a Megjelenésben gomb; „Alapértelmezett” törli a kulcsot.
    **Új telepítésnél rövid a Kezdőlap**: az első indítás végén, üres naplónál `fogasnaplo.kezdolap_alap` = `rovid` (`closeWelcome`), ilyenkor saját elrendezés híján a `SHORT_OFF`
    kártyái rejtettek. Meglévő telefonon nincs ilyen kulcs, ott semmi nem változik; visszaállított naplónál (`applyImport`) a kulcs törlődik.
  - **Gyorselérés** (`#favSec`/`#favBar`, `FAV_ACTS`, legfeljebb 6, alapból `FAV_DEFAULT`): új fogás, utólag, Mire menj?, csaliajánló, időjárás, napló,
    statisztika, kihívások, térkép, csalitár, mentés, közösség. Kezdőlapi célnál `homeScroll` (a rejtett kártyát az app következő indulásáig megnyitja, `peek`).
  - **Megjelenés** (`renderLook`): mód (Automatikus / Világos / Sötét, `setMode`, a fejléc gombja is marad), évszak-színvilág (lent), **hangsúlyszín**
    (`fogasnaplo.accent`, `ACCENTS`, `<html data-accent>`: a `--accent*` tokeneket írja felül mindkét módban, mind a 8 évszak–mód párosításra ellenőrzött
    kontraszttal), **betűméret** (`fogasnaplo.betumeret` 90/112/125, a gyökér `font-size`, a `body` 1rem; a fejléc fix méretű marad, hogy 320 px-en elférjen),
    **animációk csökkentése** (`fogasnaplo.mozgas` = "reduce" → `data-motion`, `reducedMotion()` is figyeli; a telefon beállítása mellett). Mindhármat a
    `<head>` szkript is beállítja az első rajzolás előtt (`applyLook`).
  - **Vizeim** (`renderWaterPref`): alap víz + kedvencek (`fogasnaplo.vizek`); a „Mire menj?” tetején a kedvencek egy koppintásos pirulák (`.fav-waters`).
  - **Adatvédelem** (`renderPrivacy`): mi marad a telefonon, „Hely rögzítése gyors fogásnál” (`fogasnaplo.autogps` = "0" → `quickCatch` nem kér helyet),
    a hibanapló törlése.
  - **Horgászprofil** (Profil → Horgászati preferenciák `#angProfSec`, `renderAngProfile`; `fogasnaplo.profil` = `{level, methods, parts, days, favSp, favLures, goals}`,
    `angProfile()` tisztítja, hibás érték → alap): tapasztalat (`kezdo`/`halado`/`profi`), kedvenc halfajok (kanonikus kulcs), módszerek (`profMethods` → csalitípusok),
    kedvenc csalik (id), kedvelt napszakok és napok (hétköznap/hétvége), célok (legfeljebb 5; `goalProgress` csak a naplóból számol: fogásszám, méret, fajszám,
    visszaengedett, horgásznap). **A meglévő pontozást csak kiegészíti**: `rankSpecies`-ben a személyes rész külön (`pers`: kedvenc +0,5, cél +0,4, visszajelzés),
    csak a sorrendet állítja, a szintet (`lv`) soha; a kedvelt napszak a 2 óra választásánál +0,3 billentyű, az értéket nem növeli. `rankLures`-ben a `base` után:
    kedvenc csali +1, kedvelt módszer +1, kezdőnek könnyű típus +0,5, visszajelzés. Profil nélkül a kimenet azonos a korábbival (6 helyzetben összevetve).
    A „Mivel horgássz?” alap hala és napszaka a profilból indul; az okos értesítés csak a kijelölt napokra szól (`profDayOk`). Első indításkor a tapasztalat is választható.
  - **Magyarázat és bizonyosság**: `speciesBasis`/`speciesWhy`, `whyBox` („Miért ezt ajánlom?”: hal, csali, „Mire alapoztam?”), `adviceConf` (magas/közepes/alacsony:
    előrejelzés, vízhő forrása, vízhozam, saját fogások száma). Csak valós adatot ír: időjárás nélkül „nincs betöltve”, a vízhő mindig „becsült, nem mért”.
    Nem „magas” bizonyosságnál a kártyán is pirula. Kezdőnek az első magyarázat nyitva.
  - **Visszajelzés** (`fbButtons`, „Hasznos volt? Igen / Nem”; `fogasnaplo.visszajelzes` = `{v:1, e:[{k, v, d}]}`, k = `sp:<hal>` vagy `lure:<id>:<hal>`,
    naponta egy jelölés, újra koppintva visszavon, 180 napig számít): hal −0,6/+0,4 (max −1,8/+0,8), csali −1/+0,75 (max −3/+1,5), azonnal újraszámol;
    „Nem” után a toast a preferenciákhoz vezet. A Profilban összesítő és törlés.
  - **Üres állapotok**: a Napló üres listája / üres szűrés gombbal vezet tovább (`.empty-act`: „Fogás most”, „Fogás utólag”, „Szűrők törlése”, „Halfaj felvétele”).
- **Első indítás** (`#welcomeWrap`, `maybeWelcome`, `renderWelcome`, `welcomeSteps`): csak üres naplónál és ha `fogasnaplo.welcome` nincs;
  1. halfajok és tapasztalat, 2. kedvenc vizek (az első ★ lesz az alap: `setWater`, a többi `fogasnaplo.vizek`), 3. mód + színvilág, 4. Google-mentés (ha van híd),
  5. értesítések (ha van), 6. rövid bemutató („Kezdjük”). Minden lépés kihagyható, a Vissza gomb továbblép, a „Bemutató átugrása” (`.w-skip`) bezár.
  A tesztek alapból „látottnak” veszik (`b.newContext({welcome:true})` kéri).
- Statisztika teteje: **év összefoglaló** (`renderYearCard`, `yearSummary`): fogásszám, az év hala, legtöbb faj, legjobb hónap, horgásznapok;
  „Évösszefoglaló megosztása” → `yearCardImage` 1080×1920-as sztori-kép (`shareDataUrl`, ugyanaz az út, mint a fogáskártyánál).
- Statisztika: havi oszlopra koppintva a Fogások fülre ugrik, arra a hónapra szűrve (`state.month`, a Fogások fülön chip törli).
- Profil → halfaj törlése megerősítéssel (a hozzá tartozó fogások is törlődnek).
- Oldalfejléc a 4 belső fülön (`.pagehead`: nagy cím, színes ikon, egy sor arról, mire való az oldal); a Kezdőlapon a köszöntés.
- Elrendezés: a tab-konténerek `.wrap` elemek egymásban, ezért `.wrap .wrap{width:100%}` kell (a `margin:auto` különben a tartalom szélességére zsugorítaná,
  és a kártyák kilógnának a képernyőből). A tesztek minden fülön ellenőrzik, hogy 360 és 412 px-en nincs vízszintes túlcsordulás.
- **Érintés és betű** (mind a 8 színvilágban és 5 méretben a `kinezet.test.js` méri): minden gomb és mező érintési területe legalább 44 px (a kisebb gombokat láthatatlan `::after` / `::before`
  réteg növeli; kivétel a 12 hónap oszlopa), a betű alapméretnél legalább .75rem (12 px), a rajzok (`sunArcEl`, `sparkSvg`) valódi pixelben készülnek (`cardInner`, `fontK`).
  Preflight nincs, ezért a gombok keretét a `button{border:0 solid var(--line)}` alapszabály adja: ne vedd ki, különben a böngésző kétszínű kerete jön vissza.
  A fogáskártya keskeny helyen (`@container`, 19rem) kétsoros: a méret a hal neve mellé kerül. A + gomb lefelé görgetve összébb megy (`.tucked`).
- Animáció: `playEnter` a fülváltáskor `.enter` osztályt ad a konténernek (kártyák felcsúsznak, sávok nőnek), `countTo` számlál a hős-számnál.
  Minden `prefers-reduced-motion` alatt kikapcsol (a tesztek is ezzel futnak, hogy determinisztikusak legyenek).
- **Hosszú napló (1000+ fogás)**: `norm` és a dátumformázók gyorsítótárazva (`normCache`, `DTF`: egy `Intl.DateTimeFormat` példány; ne hívj
  `toLocaleDateString(…, {opciók})`-t ciklusban), `weekQuests` hetenként memoizált, `tripCatches` időrendi indexszel (bináris keresés, a
  `state.catches` hivatkozása szerint újraépül), a Fogások sorai `content-visibility:auto` (`.swipe`): a képernyőn kívüli sor `innerText`-je üres,
  tesztben `textContent`. Mérés: 1000 fogás, 4× lassított CPU mellett fülváltás 0,15–0,4 mp.
- **Háttérben érkező adat = egy rajzolás**: amit az app magától tölt ki (`save(auto)`: időjárás, vízhozam, hely, előnézet), az a `syncSoon`-on át rajzol: a 0,7 mp-en belül
  egymás után jövő válaszok egyszer (legfeljebb 4 mp várakozás), és addig sem, amíg a nyitott fül egy mezőjében gépelnek (`typing`) vagy nyomva van egy gomb (`press`):
  különben elveszne a szöveg, a billentyűzet vagy a koppintás. Ne hívj `render()`-t ciklusban. (Korábban indulás után akár 90 rajzolás jött egymás után.)
- **A Napló listája csak a megváltozott sorokat cseréli** (`renderList`: `listKey` = év, faj, hónap, keresés; a sor `_k`-ja a fogás adata szövegként): az olvasó a helyén marad, a képek
  nem villannak. Ha a sor olyat is mutat, ami nem a fogásban van, azt vedd be a `_k`-ba. A „Miért ezt ajánlom?” nyitott/csukott állapotát a `whyOpen` őrzi
  (`whyBox` harmadik paramétere a kulcs).
- **Amit a felhasználó elkezdett kitölteni, az minden újrarajzolást túlél**, másik gomb megnyomását is: a cél (`goalDraft`), a nyitott csaliszerkesztő (`lureEditEl`: ugyanaz az
  elem kerül vissza), a keresett település (`wxPick.q`). Új, rajzolt űrlapnál is így legyen. A tesztek a kitöltés közepén újrarajzoltatják a lapot.
- Internet nélkül: időjárás „Nincs internet…” (15 mp-es `fetchT` után is), a térkép üres hátterénél `.map-offline` jelzés (`tileerror`/`tileload`).
- Ha a WebView renderelője összeomlik, a `MainActivity` újraindítja magát (`onRenderProcessGone`).

## Közösség (Supabase)

- Döntés és architektúra: `docs/KOZOSSEG-ARCHITEKTURA.md`; a tulajdonos teendői: `docs/KOZOSSEG-BEALLITAS.md`; audit: `docs/AUDIT.md`; állapot: `RELEASE_READINESS.md`.
- Séma, RLS, triggerek (rate limit, tiltott szavak, számlálók, értesítések), moderáció, export, fióktörlés: `supabase/migrations/0001_community.sql`.
  Új migráció új fájlba (`0002_…`), a meglévőt ne írd át, ha már élesben fut.
- Kliens: `app/src/main/assets/community.js`, a Közösség fül első megnyitásakor töltődik (`withCommunity`); az app API-ját a `window.__kapas` adja.
  Konfiguráció: `SUPABASE_URL`, `SUPABASE_ANON_KEY` az `index.html`-ben (a publikus kulcs; **a service_role kulcs soha**); üresen a Közösség fül rejtve van.
  A tesztek `window.__kapasCfg`-gel állítják be. Munkamenet: `fogasnaplo.kozosseg` (token, frissítő token), a napló kulcsaihoz nem nyúl.
- Szabályok: más felhasználó szövege csak `textContent`-ként; a napló semmit nem tölt fel magától; fogásmegosztásnál csak a bepipált mezők,
  koordináta / helynév / megjegyzés soha (az adatbázis `catch_ok` CHECK-je is tiltja). Feed: kurzoros lapozás (`created_at`, `id`), 20-asával.
- A Közösség csak fülváltáskor rajzolódik újra (az app sok eseményre újrarajzol, ez nem törölheti a félig kitöltött űrlapot).
- CSP (`<meta http-equiv="Content-Security-Policy">` az `index.html`-ben): új külső cím csak oda felvéve működik.
- **Saját csoportok** (`0002_groups_avatars.sql`): `create_community(p_name, p_description)` / `delete_community(cid)` RPC (legfeljebb 3 saját,
  tiltott szó és névütközés ellen, a létrehozó moderátor, hivatalos nem törölhető); a táblába közvetlenül csak a staff ír. Kliens: „Új csoport” (`newGroupSheet`),
  saját csoportnál „Csoport törlése” (`confirmSheet`). **Profilkép**: 400 px-es négyzet (`toJpeg(src, true)`) a `post-images/<uid>/avatar-….jpg`-be,
  a régi fájl törlődik; a `profiles_avatar_own` CHECK csak a saját mappát engedi; `avatar()` aláírt url-lel rajzolja.
- **Adatvédelem, spam, moderációs sor** (`0005_community_social.sql`, teszt: `tests/db/social.test.sql`): a `profiles` táblán oszloponkénti `select` jog, ezért a kliens
  **soha nem kér `select=*`-ot a profilokra**, hanem a `PCOLS` listát (community.js); a saját `notify`/`banned_until` a `my_settings()` RPC-ből jön. A segédfüggvények csak a hívóról
  válaszolnak (`asks_self`). `fav_lures` (≤5×40), fogás-szövegmezők koordináta nélkül (`catch_values_ok` + `posts_catch_values` trigger), ≤2 link, ismétlés 10 percen belül nem, kedvelés-értesítés
  naponta egyszer, `reports_once_idx`, 3 jelentőnél automatikus elrejtés (`on_report`), `mod_queue()` / `review_target()`, `profile_stats(uid)` (security invoker), a feed `hidden` oszlopa
  (a szerző a saját rejtett bejegyzését jelölve látja), `set_role` csak admin és nem a sajátját. A letiltó a tiltólistáján látja a letiltott nevét (fordítva nem).
  Kliens: Mentett fül, halfajszűrő (`ui.sp`), profiloldal statisztikával és jelvényekkel, kedvenc csalik a Csalitárból (`K.lures`), összevont moderációs sor; a `renderMe` nem törli a félig
  kitöltött űrlapot (`box.__dirty`); elutasított bejegyzés feltöltött képe törlődik (`postWithImages`); fióktörlés előtt a saját mappa minden fájlja (`ownFiles` listázással), hiba esetén a fiók marad.
- **Kihívások, ranglista, csoportkezelés** (`0006_community_engagement.sql`, teszt: `tests/db/engage.test.sql`): globális (staff) és csoportos (csoportmoderátor) kihívások (`create_challenge`,
  `challenge_board`: fotós, nem rejtett, a kihívás alatt feltöltött fogás, naponta max. 3/horgász, a leghosszabbnál csak ellenőrzött), `rank_board` (horgászonként egy legjobb, holtverseny, saját sor),
  csoport: víz, leírás (`update_community`; a név nem változik), szerepek (`set_member_role`, csak az alapító), eltávolítás/kitiltás (`remove_member`, `community_bans`), `challenge` értesítés alapból ki.
  Kliens: Ranglista → Ranglista | Kihívások, csoportoldal (`#cGroupHead`, `drawGroupHead`), tagok lapja, csoportkereső. XP a szerveren nincs.
- **Javítások a bekapcsolás előtt** (`0007_community_fixes.sql`, teszt: `tests/db/fixes.test.sql`): értesítést közvetlenül senki nem küldhet (a `notify_user` és a trigger-függvények futtatási joga visszavonva:
  a Supabase minden új függvényre jogot ad az `authenticated` szerepnek is), a táblajogok teljes listája egy helyen. **Új tábla, függvény, sorozat magától nem kap jogot**: a migráció írja ki (`grant`), függvénynél a
  `public`-tól is vedd vissza; a `tests/db/rights.sql` listája alapján a `run.sh` nézi, hogy a jogok nem függenek a projekt alapjogaitól. A feltöltés idejét a szerver adja. `posts.hidden_by`: `staff` / `group` /
  `reports`; a csoportmoderátor csak a `group`-ot hozhatja vissza. A szószűrő a profilra is fut (`guard_profile`). Csoporttagot csak tagtárs és a staff, kedvelést csak a kedvelő lát. Moderációs értesítésnek nincs `actor`-a.
- **Kliens-munkamenet**: a frissítő token egyszer használható, ezért minden megújítás a közös `refresh()`-en megy (`once`: az egyszerre indult kérések ugyanarra várnak); kiléptetni csak a token-végpont 400/401/403
  válasza szabad (`endSession`, `ended`), a 429 és a hálózati hiba nem. Kijelentkezés: `?scope=local`, a másik telefon bent marad. Másik telefonra (Android-mentésből) áttelepített tárban a munkamenet törlődik
  (`fogasnaplo.eszkoz` ≠ `ANDROID.deviceId()`), a `kozosseg.xml` pedig a mentésből is kimarad. Szerverhiba szövege: `errText` (kód szerint magyarul; a saját függvényeink P0001 üzenete változatlanul).
- **Képek**: aláírt link egy óráig él, ezért `signed[path] = {u, till}`, olvasni `urlOf(path)`-szal; képet a `picture(path, alt, gone)` rajzol (lejárt linknél egyszer újat kér, ha nincs, `gone()`).
- **Értesítés → tartalom**: `openNote` (bejegyzés: `post` nézet, `openPost`; csoport; követési kérelem: Profil). A nagybetűvel kezdődő értesítés-szöveg önálló mondat, a többi elé a küldő neve kerül (a `CommunityPoll.line` is így dönt).
- `tests/db/run.sh` sorban futtatja: `rls`, `social`, `engage`, `fixes` (ugyanabban az adatbázisban, mindegyik saját felhasználókkal), kétszer: alapjogok nélkül és a Supabase alapjogaival.
- **Képek láthatósága** (`0004_image_visibility.sql`): a `post-images` tárolóból (listázás, aláírt url) csak az olvasható, ami a néző saját mappájában van,
  egy általa látható bejegyzés `images` listájában (`can_see_post`, staff), vagy egy általa látható profil `avatar_path`-ja (`can_see_image`).
  Elrejtett, privát, letiltó szerzőtől származó, törölt bejegyzéshez vagy törölt fiókhoz tartozó kép így másnak nem olvasható.
  Bejegyzés csak a szerző saját mappájából mutathat képet (`posts_images_own` CHECK, `images_own`).
- **Telefonos értesítés** (Android, választható: Profil → Közösségi fiók → „Értesítés a telefonra”, `fogasnaplo.kozpush`): `CommunityPoll.java` kb. 3 óránként
  (csak ha az app nincs előtérben, `MainActivity.live == null`) megújítja a munkamenetet és lekéri az olvasatlan, `lastId`-nél újabb értesítéseket, egy helyi
  értesítést tesz ki (csatorna `kozosseg`); koppintásra `__fnCommunityNotes` → a Közösség értesítései. A frissítő token egyszer használható, ezért mindkét irányba
  megy: minden új token `ANDROID.setCommunityPoll(json)`-nal a natív részhez (`pushNative`), a lap saját megújítása előtt a natív újabbat veszi át
  (`pullNative` ← `ANDROID.communitySession()`). Kijelentkezés/fióktörlés leállítja. Valódi push (FCM) nincs.

## Tesztek és CI

- `cd tests && npm ci && npx playwright install chromium && npm test`: tilalmi számítás (`rules.test.js`) és böngészős tesztek ál-Android híddal (`browser.test.js`).
  Az `npm test` (`run.js`) a tesztfájlokat egymás mellett futtatja (mindegyik saját porttal és böngészővel, legfeljebb 3; `JOBS=1` egymás után);
  egy fájl önállóan: `node <név>.test.js`. Új tesztfájlt a `run.js` listájába is vegyél fel, saját porttal (178xx; 32768 fölött a rendszer a portot
  bármikor odaadhatja egy kimenő kapcsolatnak, és a teszt „Address already in use” hibával elhasal).
  A böngészős tesztek egy helyi HTTP-szerverről (127.0.0.1:17821) töltik az oldalt, mert a fej nélküli Chromium `file://` alatt újratöltéskor
  elveszíti a localStorage-ot (a telefon WebView-ja nem); `TEST_FILE_URL=1` a régi módra vált.
- Hálózat tiltása tesztben: `route('https://**/*', …)`. A `'https://**'` minta a Playwright 1.56-ban **semmit nem fog meg** (a tesztek egy része emiatt
  korábban a valódi Open-Meteót hívta).
- `login.test.js` (az `npm test` része): a Google-bejelentkezés és Drive-mentés minden állapota és folyamata (ki/be, mégse, nincs beállítva, nincs Play,
  nincs net, feltöltés, kész, hosszú név, másik telefon, letöltés, visszaállítva, újra kéri, megtelt, kijelentkezés, új telefon, üdvözlő) 320–800 px-en,
  világos és sötét témában: szöveg, gombok (és tiltásuk), 40 px-es érintési cél, túlcsordulás, a híd hívásai. `node login.test.js <mappa>` képet is ment.
  A túlcsordulás-teszt 320 px-en is fut (a fejléc 340 px alatt összébb húzódik).
- `community.test.js` (az `npm test` része): a közösségi kliens egy ál-Supabase ellen (`alszerver.js`: belépés, profil, feed + lapozás, XSS, kedvelés, hozzászólás,
  jelentés, fogásmegosztás koordináta nélkül, csoport, ranglista, profil, export, fióktörlés, offline). `SHOTS=<mappa>` képernyőképet is ment.
  `community2.test.js`: egymástól független esetek belépett felhasználóval (egyszer használatos token, 429, lejárt képlink, értesítések, csoportmoderátor, áttelepített telefon); `ONLY=<eset nevének része>`.
- `naplo.test.js` (az `npm test` része, JDK 17+ kell hozzá, mint a `drive.test.js`-hez; közös segéd: `java.js`): egyetlen fogás vagy fotó sem veszhet el. A valódi lap
  a valódi `LogStore.java` fölött (`tests/naplo/LogHarness.java` = az app folyamata): 18 fogás + Vissza + újranyitás + késői válasz, sok gyors újranyitás, leállítás
  mentés közben (SIGKILL), háttér, lassú telefon, fotók, kamera mögötti leállítás, véletlen lépéssorok. `RUNS=<n>` és `SEED=<n>`: véletlen futások; `ONLY=<eset>`.
  Ugyanitt: törölt vagy elveszett fogás visszahozása a korábbi állapotokból (minden véletlen futás végén is), sérült napló.
- `native.test.js` (az `npm test` része, JDK 17+): a natív rész Android nélküli döntései a valódi osztályokkal: `Reminders.java` (melyik értesítés jön, milyen szöveggel és csatornán),
  `PlacePick.java` (melyik GPS-hely a fogásé).
- `horgasznap.test.js` (az `npm test` része): „Még egy ugyanilyen”, elfogyott csali, üres nap, hasonló napok, mért vízhő, régi fotó dátuma; mindig ugyanazon a kitalált napon, kitalált időjárással.
- `kinezet.test.js` (az `npm test` része): minden oldal, a gyors lap, a megtekintő és a szerkesztő mind a 8 évszak–mód párban (keretek, kontraszt a betűk mögötti valódi képpontokból) és
  5 kijelző–betű párban (túllógás, 44 px-es érintés, 12 px-es betű, üres helyek, egymásra csúszó szöveg a fogáskártyán, a + gomb). `node kinezet.test.js <mappa>` képet is ment, `LIST=60` minden hibát kiír.
- `tests/emulator/run.sh <ez a build>.apk [<az előző>.apk]`: ugyanez valódi Androidon (emulátor): 16 kitalált fogás az előző buildben, frissítés, majd az 1082-es hiba
  sorrendje (késő időjárás-válasz, Vissza gomb, újranyitás) és sok gyors kilépés. A CI `emulator` munkája minden pushnál lefuttatja (KVM), egyelőre csak jelez, a közzétételt nem
  állítja meg. Letörli a tesztappot, ezért valódi telefonon nem hajlandó futni. A valódi telefonos próbát nem helyettesíti.
- `tests/emulator/mentes.sh <ez a build>.apk`: ZIP-mentés és visszaállítás a rendszer fájlválasztójával (adattörlés után minden fogás, fotó és videó bájtra azonos), idegen és
  elvágott fájl, kevés és megtelt tárhely, a leállás oka a hibanaplóban (Android 11+). A közös rész: `kozos.sh`. A CI Android 9, 14 és 16 alatt futtatja mindkettőt.
- `tests/db/run.sh`: a migrációk és a jogosultsági tesztek (rls + social + engage + fixes) valódi PostgreSQL-en (helyben `runuser -u postgres`, CI-ban `PSQL="sudo -u postgres psql"`).
- `PW_CHROMIUM=/opt/pw-browsers/chromium`: egy előre telepített Chromiummal futnak a böngészős tesztek (ha a rögzített Playwright-böngésző nincs meg).
- `kozzetetel.test.js` (az `npm test` része): a `tools/kozzetetel.sh` ál-GitHubbal, jó és rossz bemenetekkel: rossz bemenetnél semmi nem kerülhet ki.
- Új funkcióhoz tegyél tesztet a `browser.test.js`-be. A GitHub Actions (`.github/workflows/ci.yml`) minden pushnál lefuttatja, és a `build.sh`-val egy eldobható CI-kulccsal megépíti az APK-t.

## Adattárolás

- A fogásadatok a WebView `localStorage`-ában vannak, kulcs: **`fogasnaplo.v1`**.
- Egyéb kulcsok: `fogasnaplo.eszkoz` (melyik telefoné ez a tár: csak a közösségi belépéshez), `fogasnaplo.engage`, `fogasnaplo.kihivas_latott` (kihívások), `fogasnaplo.kezdolap`, `fogasnaplo.kezdolap_alap`, `fogasnaplo.accent`, `fogasnaplo.betumeret`, `fogasnaplo.mozgas`, `fogasnaplo.vizek`, `fogasnaplo.autogps` (személyre szabás), `fogasnaplo.profil` (horgászprofil), `fogasnaplo.visszajelzes` (ajánlás-visszajelzés), `fogasnaplo.vizho` (mért vízhő), `fogasnaplo.naplotipus` (papír vagy e-napló), `fogasnaplo.papirok` és `fogasnaplo.papir_latott` (Papírjaim), `fogasnaplo.serult` (sérült naplóról szóló figyelmeztetés), `fogasnaplo.region`, `fogasnaplo.home`, `fogasnaplo.today` (időjárás-gyorsítótár: `h` óránkénti, `d` napi), `fogasnaplo.wxplace` (időjárás helye).
- A kulcsot vagy az adatformátumot ne változtasd meg migráció nélkül, különben a felhasználók elveszítik a naplójukat.
- Fotók és videók: fogásonként `media: [{src, thumb, video?, dur?}]` (max. 12; `mediaOf(c)` olvas, `setMedia(c, list)` ír). A régi `photo: {src, thumb}`
  mező **megmarad és mindig az első fotó** (régebbi verziók és mentések miatt); a régi fogásoknak csak `photo`-juk van, a `mediaOf` ebből is listát ad.
  Videó: kamera (`ACTION_VIDEO_CAPTURE`, max. 30 mp) vagy galéria (több elem egyszerre, kép + videó), `.mp4` a `files/photos/`-ban (max. 200 MB),
  előnézet az első képkockából. A teljes kép `files/photos/`, az előnézet `files/thumbs/` (Android), a naplóban csak `file://` uri van.
  A galériából választott kép készítési idejét (EXIF, `takenOf` → `taken`) az app felajánlja a fogás idejének („A kép ideje: … Ezt állítsam be?”, `#photoTime`), magától soha nem állítja át.
  1.4-ig az előnézet base64-ként a localStorage-ban volt; induláskor `migrateThumbs` átköltözteti (a localStorage ~5 MB-nál megtelik).
  Új adatot soha ne tegyél base64-ként a naplóba.
- **Korábbi állapotok** (`LogStore.remember`, `no_backup/allapot/`): a napló addigi állapota tömörítve félrekerül a nap első mentése előtt (`nap-…`, 14 db) és minden
  olyan mentés előtt, amelyikből kimarad egy addig meglévő rekord (`elott-…`, 60 db; egy órán belüli törlések egy állapotban), akár a felhasználó törölte, akár hiba.
  30 nap után mind törlődik. Ha nem írható, a napló mentése akkor is megtörténik. Visszahozás: Profil → Biztonsági mentés → „Törölt vagy eltűnt fogások” (`#lostBox`,
  `ANDROID.findLost` → `__fnLost` → `bringBack` az import útján); „Végleg törlöm” azonnal eldobja őket a fotóikkal. **Fotót törölni csak a `LogStore.drop` / `sweep` útján szabad**:
  amit egy állapot említ, az marad, amíg vissza lehet hozni. A ZIP-mentésbe csak a naplóban szereplő fotók kerülnek.
- **Sérült napló** (`readLogText`, `cutLog`): ha a localStorage vagy a fájl szövege sérült, az app az ép másikat használja; ha egyik sem ép, az ép rekordokat olvassa ki. A sérült szöveg
  érintetlenül félrekerül (`serult-…`, magától nem törlődik; böngészőben a `fogasnaplo.serult` kulcsban), a lap tetején `#hurtBox` szól. Amíg a felhasználó nem döntött (`hurt`),
  nincs automatikus mentés, Drive-szinkron és fotótakarítás. Új listát a naplóban a `LOG_LISTS`-be is vegyél fel.
- **Belső tartalék-másolat** (`LogStore.java`: egy zár az egész appban): minden `save()` nagyobb `data.rev`-et ad (időbélyeg, de visszaállított óránál is nő),
  és a naplót **azonnal** fájlba is írja (`ANDROID.writeLog(json)` → `files/naplo.json`), mert a localStorage csak másodpercekkel később ér a lemezre, és az
  appot addig is leállíthatják. Csak az vár 400 ms-ot, amit az app újra le tud tölteni (`save("again")`: időjárás, vízhozam). Írás: ideiglenes fájl → lemez → átnevezés, az előző
  `naplo.prev.json`; a félbeszakadt utolsó lépést a `read` befejezi. Csak a legújabb lap írhat bele (`own`). Induláskor `ANDROID.readLog()`: ha a localStorage
  üres/sérült, vagy a fájl `rev`-je újabb, a fájl nyer (`rescued` → toast). Megtelt localStorage-nál a fájlba ment (`#saveWarn` ezt írja). Az Android
  felhőmentése (`backup_rules.xml`, `data_extraction_rules.xml`) a fájlt is viszi, a `photos/`-t nem.
- **Régi napló nem írhat felül újat** (`seen`, `catchUp`): mentés előtt a lap megnézi, hogy a localStorage az-e, amit utoljára olvasott vagy írt. Ha nem, a saját
  változásait rekordonként és mezőnként az ott lévő naplóra viszi rá. Amit az app maga töltött ki (`save("again")`, a hely és az előnézet: `save("once")`), az közben
  törölt fogást nem hoz vissza; a felhasználó módosítása igen. A napló új listáját (a `species`, `catches`, `lures`, `trips` mellé) a `catchUp`-ba is vedd fel,
  és a naplót soha ne írd a `save()` megkerülésével. Fájlt csak a nélküle elmentett napló **után** törölj.
- **Nyitott szerkesztő**: a Vissza gomb és a lap mellé koppintás csak akkor kérdez („Elmented a változásokat?”), ha van mit elveszíteni (`edChanged`). A szerkesztő
  minden módosítás után (300 ms) és háttérbe kerüléskor a `no_backup/nyitva.json`-ba kerül (`keepEditor`); ha közben leállt az app, induláskor újra nyílik (`reopenEditor`).
  A készülő kép célja a `photoFor` (`{ed, catch}` vagy `{lure}`): a „Mentés” után elkészülő fotó is a fogáshoz kerül, és ha az app a kép feldolgozása közben állt le,
  induláskor a kamera ott hagyott fájljából pótolja (`latePhoto`). A nyitás `ed.key`-e lesz az új fogás azonosítója, így egy visszahozott szerkesztő nem ment kétszer.
  Félig kitöltött szerkesztő mellett a widget „+ hal” gombja a fogást a szerkesztő mellé rögzíti.
- **Google-bejelentkezés és Drive-mentés** (Profil → Biztonsági mentés `#gAcct`, `renderGAcct`; natív: `googleSignIn` → `AuthorizationClient`,
  hatókör `drive.file`; `DriveSync.java`): a napló (a `naplo.json` tükörből), az összes fotó, videó és előnézet a felhasználó Drive-jának
  „Kapás mentés” mappájába, fájlonként egyszer (név + méret), resumable feltöltéssel. A napló `appProperties` (`catches`, `rev`, `device` – a
  `no_backup/device-id`). Minden naplómentés új fájl: feltöltés után ellenőrzött (méret + MD5), és csak utána megy az előző a kukába. Csak az a mentés cserélhető le,
  amelynek a tartalma már ebben a naplóban van („ismert”); minden más napló, akármilyen régi, megállítja a mentést (`state:"remote"` → összefésülés a ZIP-visszaállítás
  útján: `driveRestore` → `__fnZipIn {drive:true}` → `askImport` → `afterDriveMerge`). Üres vagy hirtelen megfogyatkozott napló magától nem ír felül. A kukába csak olyan
  fotó megy, amelyet ennek a telefonnak az előző mentése használt, és a napló már nem. A szabályok a `DriveSync.java` osztály-megjegyzésében.
  Videó alapból csak nem forgalomkorlátos hálózaton (`fogasnaplo.gvideo`). Indítók: mentés után 20 mp, induláskor, előtérbe jövéskor (`driveSyncSoon`).
  Állapot: `__fnDrive` → `fogasnaplo.gdrive`. Új telefonon bejelentkezés után üres naplónál magától visszaállít. Kijelentkezés: token visszavonása.
  Beállítás (Google Cloud, Android OAuth-kliensek SHA-1-gyel): `store/GOOGLE-BEJELENTKEZES.md`; a CI és a kiadási workflow kiírja a SHA-1-et.
  Hiba 10 (DEVELOPER_ERROR) = nincs OAuth-kliens a csomagnévhez + kulcshoz.
- **Fotók a Google-mentésben**: a `photos/` kimarad (25 MB felett a Google semmit nem ment), helyette `files/bkphotos/` 1280 px-es JPEG-másolatok
  a legújabb fotókról, amennyi a 22 MB-os keretbe fér a többi adat mellett (`syncBackupPhotos`, JS: `syncBkPhotos`, mentés után 8 mp-cel és induláskor;
  állapot: `__fnBkPhotos` → Profil `#gbkInfo`). Videó nem. Induláskor `restoreBackupPhotos` a hiányzó `photos/<név>`-t a másolatból pótolja
  (`.tmp` néven másol, csak a kész kép kapja meg a nevét).
- **Mentés-emlékeztető** (Kezdőlap `#bkNudge`, `renderBkNudge`, `backupState`): 3+ fogásnál, ha 30 napja nem készült el mentés (sem mappába, sem kézzel; a kiválasztott mappa önmagában nem számít)
  (`fogasnaplo.lastbk`); „Később” 14 napra (`fogasnaplo.bknudge`). Üres naplónál a Kezdőlap „Visszaállítás mentésből” kártyát mutat.
- Induláskor `sweepFiles` → `ANDROID.cleanup` → `LogStore.sweep` törli a naplóban nem szereplő fotókat (1 óra türelmi idővel), üres naplónál nem fut; amit a napló
  bármelyik mentett példánya említ, azt nem, régi lap kérésére pedig semmit.
- Biztonsági mentés (Profil): két gomb. „Mentés fájlba” (a Drive-é „Mentés a Drive-ra”): Androidon ZIP (napló + fotók; ha van kiválasztott mappa, oda, különben fájlválasztóval),
  böngészőben .json. „Visszaállítás”: Androidon a fájl első bájtjai döntik el, hogy ZIP vagy .json; böngészőben fájlválasztó. A heti automatikus mentés
  (mappa) a háttérben megy, a Profilon csak állapotsor és „Másik mappa” / „Kikapcsolás”.
- Mentésfájl (`version: 2`): az előnézetek beágyazva (data url). Visszatöltés = összefésülés megerősítés után, meglévő fogást nem ír felül.
- Fogás `kept`: `true` = elvitt, `false` = visszaengedett, hiányzik = nincs megadva. A napi darabszám-figyelmeztetés (`LIMITS`, `LIMITED`, `limitVerdict`)
  csak az elvitt halakat számolja: fajonként 3, összesen 5 db (Duna: 2 / 4), a rendelet 9. melléklete szerinti 9 halra. Súlykorlát (`kgVerdict`): `KG_LIMITED`
  (sügér, garda, domolykó, jász, szilvaorrú, paduc, menyhal) fajonként 3 kg, ezek és a `KG_OTHER` együtt 10 kg (Duna: 7). Aki egy hallal átlépi, azt még megtarthatja
  (28. § (13)), utána aznap többet nem. Hiányzó súlynál az app azt írja, hogy nem tudja. Nem őshonos vagy ismeretlen nevű halra nem szól. Csak figyelmeztet, nem tilt.
- **ZIP és tárhely** (`ZipLog.java`, Android nélküli osztály, teszt: `zip.test.js`): a kész ZIP-et az app visszaolvassa (napló, darabszám, ellenőrzőösszegek), a hibásat törli;
  a hiányzó fotófájlokat megszámolja (`missing`). Visszaállításkor a napló után megszakadó fájlból is betölti a naplót (`part`), megtelő telefonnál azt törli, amit kibontott.
  50 MB szabad hely alatt nem vesz át fotót, videót (`ZipLog.room`); 150 MB alatt a lap figyelmeztet (`#lowSpace`, `ANDROID.freeMb`).
- A rendszer általi leállások oka (Android 11+: nem válaszolt, natív összeomlás, kevés memória használat közben) a hibanaplóba kerül (`noteExits`).
- ZIP-mentés (Android): ZIP = `fogasnaplo.json` (a napló `file://` uri-kkal) + `photos/` + `thumbs/`. Visszatöltéskor a fotók a saját nevükkel
  kicsomagolódnak, a JS átírja az uri-kat az új telefon mappáira, és az összefésülés ugyanúgy megerősítést kér.
- Heti automatikus mentés: a mappa SAF tree uri-ja a `SharedPreferences`-ben (`backupTree`), állapot a `fogasnaplo.autobackup` kulcsban.
  Induláskor és előtérbe jövéskor `maybeAutoBackup()`; a mappában a 4 legutóbbi `fogasnaplo-ÉÉÉÉ-HH-NN.zip` marad. Az új fájl `…-uj.zip` néven készül, és az aznapi régit csak
  a kész fájl váltja le (`zipToFolder`).
- „Mentés másként” (`saveAs`, `writeSaved`: .json és ZIP): a mentendő szöveg fájlban várja a fájlválasztót (`outbox`, gyorsítótár-mappa), mert az appot közben leállíthatja a rendszer.
- Törlés (− gomb, „Fogás törlése”) 6 mp-ig visszavonható (`deleteWithUndo`); a fotó csak utána törlődik.
- Fogásra koppintva (lista, rekord, térkép-buborék „Részletek”) **megtekintő kártya** nyílik (`openViewer`: lapozható fotók/videók, adatok);
  szerkeszteni a „Szerkesztés” gombbal lehet (`openEditor({fromView:true})`, mentés/mégse után vissza a kártyára). A gyors „+” rögzítés közvetlenül a szerkesztőt nyitja.
- **Fogáskártya** (a megtekintőben „Kártya megosztása” → `view.card`, `renderCardMaker`): 3 stílus (`CARD_STYLES`: Fotó, Trófea, Napló) × 2 formátum
  (poszt 1080×1350, sztori 1080×1920), élő előnézet, a választás a `fogasnaplo.kartya` kulcsban; a faj rekordja „ÚJ REKORD” szalagot kap (`isSpeciesRecord`),
  a visszaengedett hal jelölést. `catchCardImage(c,{style,fmt})`, a szöveg függőlegesen középre igazítva (`block`); Androidon `shareImage` → megosztás-menü.
  A helyi fotót a WebView nem engedi vászonra rajzolni, ezért `ANDROID.readPhoto` adja át data url-ként.
- **Folyó vízhozama** (Open-Meteo Flood API, GloFAS, m³/s; `floodNear`: a 3×3 környező rácscellából a legnagyobb folyó, mert a part menti pont
  mellékágba eshet). Időjárás-kártya: `loadWater` (`fogasnaplo.water`, 3 óránként), `waterOn(date)` 3 napos irány (`waterTrend`: ±10% stagnál, ±30% gyorsan),
  20 m³/s alatt nincs folyó (nem mutat, nem pontoz). `scoreToday`: stagnál/lassan apad +0,5, árad −0,5, gyorsan árad −1; személyes víz-mintázat +0,5 (8+ fogás).
  A pontozás változásakor az `explainEl`-t is igazítsd. Fogásonként `c.water = {key, q, pct, k}` vagy `{key, none:true}` (`ensureWater`, a `retryPendingWx` tölti).
- **Mintázataid** (Statisztika `#patSec`, `renderPatterns`, `PAT_DIMS`): minden évből, fajonként 5+ fogástól: napszak, légnyomás, víz, hold;
  csak ha legalább 3 fogás és a fele egyezik, darabszámmal. Két felvett üres naptól „Mikor jársz jól?” is (`goodDays`): helyenként és légnyomás-irányonként hány horgásznapból hány volt fogásos (3 naptól).
- **E-napló híd** (`fogasnaplo.naplotipus` = `{"2027":"e"|"papir"}`, évente; Profil `#logTypeSec`, a Hivatalos fogási napló teteje; `logType`, `logTypeEl`): nincs vagy hibás érték = minden a régi. Az app **nem ír a hivatalos
  naplóba, nem olvas belőle, és nem állítja, hogy a bejegyzés megtörtént**. Mai elvitt halnál a szerkesztő szól (`logNote`): darabra korlátozott (`limitKey`) = azonnal; `ONE_BY_ONE` (amur, angolna…) e-naplónál egyenként; a többi a horgászat végén.
  A nap első fogásáig a gyors lap rákérdez a kezdésre (`logStart`). E-naplónál a táblázat helyett rövid összevetés, és arra az évre nincs februári emlékeztető; papírnál a darabra korlátozott halak időpontja is látszik.
  Gomb: `ANDROID.openOfficialLog()` (`hu.mohosz.horgaszapp`, ennek híján a Play-oldala; adat nem megy át). Szabály: a rendelet fogási naplóról szóló bekezdései és a HORINFO e-napló oldala (2025. febr. 14.): **januárban ellenőrizd**.
- **Hivatalos fogási napló** (Statisztika `#offSec`, `renderOfficial`): az év elvitt (`kept:true`) halai naponta + helyenként + fajonként (`officialRows`), a kártyán csak az összesítés és a hiányok, a sorok, a víztérkódok és a jelöletlen fogások lenyitva (`.off-more`, `offOpen`: jelölés után is nyitva marad),
  víztérkód helyenként egyszer (`fogasnaplo.vtk`), hiányzó súly/kód jelzése, jelöletlen fogások „Elvittem/Elengedtem” gombbal, összesítő vágólapra
  (`ANDROID.copyText`). Halfajkódot nem talál ki (a hivatalos kódlistát nem tudtuk ellenőrizni). Leadás: következő év febr. 28. (2025-ös szabály);
  értesítés febr. 21-én és 27-én 18:00-kor, ha abban az évben volt elvitt hal (`reminderEvents` → `log`).
- Fogás időjárása (`ensureWx`, induláskor `retryPendingWx` a hiányzókat pótolja, 85 napnál régebbire az archív API-ból). Hely nélküli fogásnál
  `wxCoords`: a szokásos hely, ennek híján az időjárás helye (Szeged); ilyenkor `wx.near` jelzi, hogy közelítő adat.

## „Erdei csend” design – két téma

Meleg krémpapír alap, mélyzöld (Evergreen `#2F4A3A`) panelek és gombok, talpas címek (**Fraunces**, `--f-display`, 500/600, helyi woff2 + OFL a `fonts/`-ban),
törzsszöveg Figtree. Narancs csak kiemelésre (értékelés 4–5, rekord, napív). A régi zsálya paletta (Sage `#8EA58C`, Moss, Mint) a másodlagos tónusokban él tovább.
Világos és sötét téma: alapból a telefon módját követi (`ANDROID.isNight()`, váltáskor `__fnSysTheme`). Profil → Megjelenés → Mód, vagy a fejléc nap/hold gombja váltja
(`#themeBtn`): ha a gomb a telefon módjától eltérőre vált, `fogasnaplo.theme` = `light`/`dark` (felülbírálás), ha a telefon módjára, a kulcs törlődik
(újra követi a telefont). Váltáskor körkörös átváltás (View Transitions, ahol van). A téma `<html data-theme>`-ként él;
a `<head>` apró szkriptje az első rajzolás előtt beállítja. `ANDROID.setTheme(light)` a rendszersávok ikonszínét és az ablak hátterét igazítja
(a `MainActivity` színei a `--bg`-vel egyeznek).

| Token | Sötét | Világos |
|---|---|---|
| `--bg` | `#121915` | `#f4f0e8` (krém) |
| `--surface` | `#1c261f` | `#fdfbf7` |
| `--fg` | `#efebe1` | `#1e2a22` |
| `--water` (fő szín: gombok, kiválasztott elemek) | `#c5d4be` | `#2f4a3a` (Evergreen) |
| `--accent` / `--accent-txt` (kiemelés / narancs szöveg) | `#ff8350` / `#ffa070` | `#c4501f` / `#a3401a` |
| `--hero-*` (zöld panelek: hős-kártya, horgászidő-panel, táj) | sötétebb erdő | Evergreen átmenet |
| `--edge` / `--shadow-card` / `--shadow-pop` | finom perem és lágy, mély árnyék | ugyanazok, meleg barnás árnyékkal |

- Kezdőlap: köszöntés (`renderGreet`: napszak szerint, alatta dátum + a mai horgászidő), hős-kártya (zöld panel SVG folyóvölgy-tájjal, „Fogásaim →” gomb),
  időjárás-kártya: felül teljes szélességű zöld „Horgászidő ma” panel 5 körös értékeléssel, rá ráfutó **napsáv** (`daysEl`: 7 nap chipként, a „Ma”
  körvonalas, a kiválasztott teli zöld), alatta a kiválasztott nap fejléce (`.selday`), napív, eső/szél, óránkénti sáv.
- Alsó fülsáv: az aktív ikon mögött csúszó pirula (`.tabind`).
- Halfaj-kártya: kerek jelvény (talpas kezdőbetű), számláló, zöld + gomb; bal csík csak tilalomnál / közelgő tilalomnál. Rekord: vízszintes trófea-sor, az első arany.
- Szakaszcímek színes ikon-csippel (`.sechead h2 .ic`, a `data-ic` szerint `--hue-sky/gold/amber/leaf/teal/rose`; csak a két alapblokkban, az évszakok öröklik).
  2026. nov.: nagyobb kontraszt (sötétebb `--bg`, világosabb `--surface`, erősebb `--edge`/`--shadow-card`); a natív ablakszín `#0D120F` / `#EDE7DE`.
- Minden szín token a két `:root` blokkban (`:root` = sötét, `:root[data-theme="light"]` = világos). **Ne írj kézzel hexet a CSS-be**:
  ha új szín kell, vegyél fel tokent mindkét blokkba – és a három évszak-blokkba is (lent).
- **Évszak-színvilágok** (`<html data-season>`: `tavasz` / `nyar` / `osz` / `tel`), mindegyik világos és sötét változattal (8 kombináció).
  Az ősz a fenti alap (Erdei csend); a tavasz (levélzöld + virágrózsaszín), nyár (türkiz folyó + napsárga) és tél (jeges kékesszürke + áfonyapiros)
  a `:root[data-season="…"]:not([data-theme="light"])` és `:root[data-season="…"][data-theme="light"]` blokkokban felülírja a tokeneket.
  A Tailwind `emerald` / `olive` / `sand` színei a `--em-*` / `--ol-*` / `--sd-*` RGB-hármasokból jönnek (`tailwind.config.js`), így ezek is évszakot váltanak.
  Alapból a naptár szerint (márc–máj, jún–aug, szept–nov, dec–feb), a `<head>` szkript az első rajzolás előtt beállítja; kézzel: Profil → Megjelenés
  (`fogasnaplo.season`, `setSeason`, „Automatikus” törli a kulcsot). A világos/sötét mód ettől független. Az ablak- és rendszersáv-színeket
  `ANDROID.setWindowColors(--bg, --bg-top, --surface)` állítja. Mind a 8 kombináció kontrasztját ellenőrizd (szöveg 4,5:1, nagy szöveg és ikon 3:1).
- A kontrasztot (WCAG) mindkét témában ellenőrizd: a szöveg legalább 4,5:1, a nagy szöveg és ikon legalább 3:1.
- **Tailwind + Lucide réteg** (`tailwind/`): a stílus forrása `tailwind/input.css` (a meglévő osztályokra `@apply`-jal), a fordított
  `app/src/main/assets/tw.css` a repóban van, így offline is működik. Újraépítés: `tailwind/build.sh` (a `tailwind/node_modules` ki van zárva a gitből).
  A `tw.css` a `index.html` végén, a saját `<style>` után töltődik, ezért az osztályok felülírják a régit. Preflight ki van kapcsolva.
  Kivétel a token-szabály alól: a `border-emerald-900/30`, `zinc-*` és `emerald-500/20` a Tailwind palettáját használja (a felhasználó kérésére).
  A `light:` variáns a `[data-theme="light"]`-ra vonatkozik; alapértelmezés a sötét.
  Kártyák: `rounded-2xl border shadow-sm`; számok (`.now-t b`, `.kpi b`, `.rcard .big`, `.citem .csize`): `text-3xl font-extrabold`;
  másodlagos szöveg: `text-zinc-400`; specifikációk pirula (`.spec`, a csali, a hely, a dátum, a kept-címke); fülsáv aktív pirula: `bg-emerald-500/20`.
  A statisztika kártyái bento-rácsban: az első (fogás idén) teljes szélességű.
- Ikonok: a `ICONS` tábla **Lucide** (lucide-static) rajzolatokat tartalmaz; új ikonhoz a `lucide-static/icons/<név>.svg` belső elemeit másold be.

## Tilalmi idők és méretkorlátok

- Forrás: **133/2013. (XII. 29.) VM rendelet**. A `RULES` a rendelet *alapdátumait* tartalmazza (pl. csuka 02.01–03.31), nem egy adott év dátumait.
- A tényleges dátumot a `closedSpans()` számolja évente: ha az első nap szombat vagy pihenőnap, a következő munkanapon kezdődik;
  ha az utolsó nap az, az előtte lévő munkanapon ér véget. Ünnepnapok: fix + húsvéthoz kötött (nagypéntek, húsvét, pünkösd).
- **Évente teendő:** a `BRIDGE_DAYS` táblába beírni a következő év áthelyezett pihenőnapjait, amikor az NGM-rendelet megjelenik
  (2025-ben pl. máj. 2. hídnap volt, ezért a ponty tilalma máj. 5-én kezdődött). Amíg egy év hiányzik, a `rules.test.js` figyelmeztet (decembertől a következő évre is);
  ha a rendelet szerint nincs áthelyezés, üres listát írj be. December 24. 2027-től munkaszüneti nap, ezért a fix ünnepek között van.
- Ellenőrzés: a számítás 2026-ra pontosan a korábbi kézi táblát adja (csuka 02.02., ponty 05.04–05.29. stb.).
- Duna és Tisza: `OVERRIDES` (szigorúbb minimum és felső méretkorlát, harcsára téli elviteli tilalom). Ezek a helyi szabályok nem tolódnak (`shift:false`).
- `ALIAS`: fajnév-szinonimák. A helyi horgászrend szigorúbb lehet; az app ezt a felületen jelzi is.

## Név és logó

- Az app neve **Kapás** (1.8-ig Fogásnapló). Logó: **„Tisza-kanyar”** (folyókanyar, esti nap, part; forrás: `store/kepek/logo.svg`, 512 egység).
  Adaptív ikon vektorosan: háttér `res/drawable/ic_launcher_bg.xml` (ég-átmenet + part), előtér `ic_launcher_fg.xml` (nap + folyó), egyszínű
  téma-ikon `ic_launcher_mono.xml`; a 768 egységes vásznon a rajz a látható középső 72 dp-be esik (eltolás 128). Értesítési ikon `ic_stat_fish.xml`
  (nap + folyó maszk, a név maradt). PNG-k a vektorból: `mipmap-*/ic_launcher.png` (régi Android), `assets/logo.png` (fejléc, üdvözlő),
  `store/kepek/ikon-512.png` (Play, lekerekítés nélkül, RGBA). A többi ötlet: `store/logo-otletek/`.
- **Nem változott** (kompatibilitás): csomagnév `hu.fogasnaplo.app`, `fogasnaplo.*` tárolókulcsok, `FogasnaploAndroid` híd, mentésfájl-nevek,
  és a release-eszközök neve (`Fogasnaplo-TESZT.apk`, `version.json`), mert a már telepített tesztappok frissítője ezeket keresi.
