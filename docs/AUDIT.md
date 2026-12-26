# Kapás (Fogásnapló) – teljes audit, 2026. november

Alap: a `fejlesztesek` ág (8f3495e). A `main` ág a régi 1.4-es állapot (70 committal le van maradva, a CLAUDE.md-je is a régi Mélyvíz-designt
és targetSdk 34-et írja). Minden alábbi megállapítás a `fejlesztesek` ágra vonatkozik.

Prioritás: **P0** kritikus, azonnal · **P1** publikálás előtt kötelező · **P2** erősen ajánlott · **P3** később.
Állapot: ✅ javítva ebben a körben · 🔧 javítva korábban · ⏳ nyitott · 👤 a tulajdonos dönt / teszi meg.

## Amit ellenőriztem, és hogyan

| Terület | Módszer | Eredmény |
|---|---|---|
| Build | `build.sh` eldobható kulccsal, SDK 36 / build-tools 36.0.0 | sikeres, 1,4 MB APK |
| Napló-funkciók, mentés, migráció, időjárás, víz, tilalmak, térkép, widget, értesítés-ütemezés | `tests/browser.test.js` (ál-Android híddal), `tests/rules.test.js` | 321 + tilalmi ellenőrzés, mind zöld |
| Google-bejelentkezés és Drive-mentés felülete | `tests/login.test.js`, 5 szélesség × 2 téma | 1115 ellenőrzés, 0 hiba |
| WebView-beállítások, JS-híd, fájlelérés, ZIP-visszaállítás, manifest | kódolvasás | lásd C |
| Felhasználói adat HTML-be kerülése (XSS) | minden `innerHTML` átnézve | csak saját ikon-SVG és fix szöveg; a felhasználói szöveg mindenhol `textContent` |
| Valódi telefon, natív részek futás közben | az audit idején **nem futott**; 2026. dec. óta a kilépés–újranyitás–frissítés sora emulátoron (Android 14) is: `tests/emulator/run.sh` | az emulátor nem helyettesíti a telefont: `store/TELEFONOS-TESZT.md` szerint kézzel |

## A. Kritikus hibák

**2026. 12. 25-i állapot: két P0 vár telefonos igazolásra**, addig egyik sem lezárt:

- **Kilépés és újranyitás után eltűnő fogás** (az 1082-es tesztbuildben 18-ból 17 maradt: a háttérben tovább élő régi lap felülírta az újabb naplót). Javítva: `ad2e102`,
  az 1083-as tesztbuildben. Az 1082-es build tesztelésre nem alkalmas.
- **Drive-mentés két telefonnal** (R1: egy telefon felülírhatta vagy kidobhatta a másik mentését). Javítva: `45ff703`, `b8193e5`. Állapota: MANUÁLIS TESZTRE VÁR.

Az audit idején (2026. nov.) nem volt ismert nyitott P0. A korábbi körökben javítva (🔧): a tesztapp aláírókulcs-váltása miatti adatvesztés, a hálózati tesztek valódi API-hívásai,
a Drive-fiókválasztó megszakítása miatti kijelentkezés, a 320 px-es túlcsordulás.

## B. Publikálást akadályozó hibák

| # | Prio | Leírás | Állapot |
|---|---|---|---|
| B1 | P1 | `FEEDBACK_EMAIL` üres az `index.html`-ben és helyőrző e-mail van a `docs/adatvedelem.html`-ben; a kiadási workflow ezért megáll | ✅ kitöltve, az adatkezelő teljes névvel (2026. 12. 20.) |
| B2 | P1 | GitHub Pages nincs bekapcsolva: az adatvédelmi oldal URL-je 404 (a Play kötelezően kéri) | ✅ bekapcsolva, mindkét oldal él (2026. 12. 22.) |
| B3 | P1 | A natív részek (értesítés, widget, állandó kártya, kamera, videó, Drive, bejelentkezés) valódi telefonon nincsenek kipróbálva | 👤 `store/TELEFONOS-TESZT.md` |
| B4 | P1 | A `main` ág elavult (1.4); a kiadás a `fejlesztesek` ágról menjen, vagy azt kell a `main`-be olvasztani | ✅ az alapértelmezett ág a `fejlesztesek` (2026. 12. 22.) |
| B5 | P1 | Google Cloud: a valódi app OAuth-kliense (release SHA-1) és a hozzájárulási képernyő „In production” állapota | 👤 `store/GOOGLE-BEJELENTKEZES.md` |
| B6 | P1 | Új személyes Play-fióknál 12 tesztelő × 14 nap zárt teszt | 👤 |

## C. Biztonsági problémák

| # | Prio | Leírás | Állapot |
|---|---|---|---|
| C1 | P1 | Nem volt Content-Security-Policy. A közösségi résszel mások szövege is megjelenik, egy esetleges HTML-befecskendezés elérné a `FogasnaploAndroid` hidat | ✅ CSP: csak saját szkript, nincs frame/object, a hálózat az időjárás-, térkép- és (bekapcsolva) Supabase-címekre korlátozva. `file://` alatt a távoli szkriptet tiltja; az `eval`-t ott a Chromium nem tiltotta, ezért a fő védelem az, hogy felhasználói szöveg csak `textContent`-ként kerül az oldalba |
| C2 | P3 | `MainActivity` exportált (kell a parancsikonokhoz): egy másik app `ACTION_QUICK` intenttel indíthat egy fogásrögzítést. Kár: egy fogás, amit a felhasználó lát és visszavonhat | ✅ javítva: a saját indítók (parancsikon, widget, állandó kártya) telepítésenkénti kulcsot (`quickKey`) tesznek az intentbe; kulcs nélkül az app nem ment, csak megnyitja az új fogás szerkesztőjét (teszt: „idegen gyorsrögzítés”) |
| C3 | – | Fájlelérés a hídon (`readPhoto`, `deletePhoto`, `readThumb`): kanonikus útvonal, csak a saját `photos/`/`thumbs/` mappa | rendben |
| C4 | – | ZIP-visszaállítás: a fájlnevek szigorú mintán mennek át (`(photos|thumbs)/[A-Za-z0-9-]+\.(jpg|mp4)`), nincs zip slip | rendben |
| C5 | – | Navigáció: nem `file:` URL a rendszerböngészőben nyílik, a WebView-ban sosem | rendben |
| C6 | – | Titkok: a keystore és a jelszó nincs a repóban (`.gitignore`), a CI secretből építi | rendben |
| C7 | P2 | `ReminderReceiver` exportált (a BOOT_COMPLETED miatt); csak a saját akcióit kezeli, kár nem okozható | rendben, megjegyzés |

## D. UX/UI problémák

| # | Prio | Leírás | Állapot |
|---|---|---|---|
| D1 | P2 | A `theme-color` meta a régi háttérszínt adta | ✅ |
| D2 | P3 | A belső füleken nincs `h1` (akadálymentességi apróság) | 🔧 oldalfejléc `h1`-gyel |
| D3 | P2 | A prompt által javasolt navigáció (Kezdőlap, Napló, Közösség, Térkép, Profil) | ✅ bevezetve a közösséggel együtt, minden meglévő funkció elérhető maradt (lásd ARCHITEKTURA) |

## E. Teljesítmény

| # | Prio | Leírás | Állapot |
|---|---|---|---|
| E1 | – | 1000 fogás, 4× lassított CPU: fülváltás 0,15–0,4 mp | 🔧 |
| E2 | – | localStorage ~5 MB: kb. 5000 fogásig; megtelt tárnál a `files/naplo.json` tükör ment | 🔧 |
| E3 | P2 | A közösségi feed nem tölthet le mindent egyszerre | ✅ kurzoros lapozás (20-asával), lusta képbetöltés |

## F. Hiányzó funkciók

| # | Prio | Leírás | Állapot |
|---|---|---|---|
| F1 | P2 | Közösség: feed, fogásmegosztás, profil, követés, csoportok, ranglista, moderáció, értesítések | ✅ séma + RLS + kliens; **éles használathoz a tulajdonosnak létre kell hoznia a Supabase-projektet** |
| F2 | P3 | Angol nyelv | ⏳ |
| F3 | P3 | Távoli összeomlás-naplózás (most: hibanapló a visszajelző levélben + Play Console Vitals) | ⏳ szándékosan nincs harmadik fél |

## G. Fejlesztési lehetőségek (P3)

- ✅ A Horgászat-mód felületi kódja (`tripSheet`, élő kártya, statisztika, CSS) törölve; az adatkezelés (`data.trips`, `closeOldTrip`, mentés/visszaállítás, `spotsOf`) maradt.
- R8/minifikálás: most nincs (d8). Az APK 1,4 MB, nem szükséges; a Play-szolgáltatás könyvtárai miatt később csökkenthető.
- A `index.html` ~3900 sor: a közösségi rész ezért külön fájlba (`community.js`) került.
- Kép-előfeldolgozás a közösségi feltöltéshez: a natív oldal már 1600 px-re méretez; a feltöltés ebből a JPEG-ből megy.
