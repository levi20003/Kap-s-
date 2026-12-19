# Kapás – kiadási készültség (2026. december 18.)

Ág: `fejlesztesek` (a `main` a régi 1.4-es állapot). A `725aa7c`-ig pusholva, a CI zöld; az utána következő javítások helyben vannak. A push és a kiadás a tulajdonos döntése.
Jelölés: ✅ kész · 🟡 részben kész · ❌ nem kész · ⛔ blokkoló (nélküle nem adható ki).

## Napló (offline app)

| Terület | Állapot | Megjegyzés |
|---|---|---|
| Fogásnapló: rögzítés, szerkesztés, törlés visszavonással, fotó/videó, halfajok | ✅ | böngészős tesztekkel lefedve |
| Statisztika, év-összefoglaló, kihívások, mintázatok, hivatalos fogási napló | ✅ | a Napló fülön, „Statisztika” váltóval |
| Tilalmi idők és méretkorlátok (133/2013. VM rendelet + Duna/Tisza) | ✅ | `rules.test.js`; a 2027-es áthelyezett munkanapok (`BRIDGE_DAYS`) a rendelet megjelenésekor |
| Térkép, helyválasztó, Helyeim | ✅ | internet nélkül jelzi az üres hátteret |
| Időjárás, vízhozam, horgászidő-értékelés, widget, értesítések | ✅ | a natív részek telefonon nincsenek kipróbálva |
| Mentés: belső tükör, ZIP, heti mappa, Android felhőmentés, Google Drive | ✅ | a Drive-ot élesben csak telefonon lehet kipróbálni |
| Adatmegőrzés, migráció | ✅ | a `fogasnaplo.v1` formátuma nem változott; a közösség külön kulcsot használ, migráció nem kellett |
| Teljesítmény (1000 fogás) | ✅ | fülváltás 0,15–0,4 mp, 4× lassított CPU-val |
| Biztonság: CSP, a JS-híd fájlelérése, ZIP-visszaállítás | ✅ | `docs/AUDIT.md` C |
| Valódi telefonos próba | ⛔ | `store/TELEFONOS-TESZT.md` – itt nincs emulátor |

## Közösség

| Terület | Állapot | Megjegyzés |
|---|---|---|
| Backend-döntés (Supabase) és architektúra | ✅ | `docs/KOZOSSEG-ARCHITEKTURA.md` |
| Adatbázis-séma, RLS, rate limit, tiltott szavak, értesítés-triggerek, moderáció, export, fióktörlés | ✅ | 88 teszt valódi PostgreSQL 16-on (Supabase-szerepkörökkel); saját csoportok (`0002`), saját víz a profilban (`0003`), képek csak láthatóság szerint olvashatók (`0004`) |
| Kliens: belépés, profil, feed (4 fül, lapozás), bejegyzés, fogásmegosztás, kedvelés, hozzászólás, mentés, követés, jelentés, letiltás, csoportok, ranglista, értesítések, moderálás | ✅ | `community.test.js`, ál-Supabase ellen |
| Élő Supabase-projekt | ❌ | a tulajdonos hozza létre és futtatja a 0001–0004 migrációt (`docs/KOZOSSEG-BEALLITAS.md`); addig a fül „hamarosan indul” |
| E-mail-kódos belépés élesben (SMTP, levélsablon `{{ .Token }}`) | ❌ | tulajdonosi beállítás |
| Valódi végponttól végpontig próba (Auth + Storage + RLS egyszerre) | ❌ | csak élő projekten lehetséges |
| Telefonos értesítés közösségi eseményekről | 🟡 | választható, natív ellenőrzés kb. 3 óránként, amikor az app zárva van (`CommunityPoll.java`); valódi push (FCM) nincs, telefonon még nem kipróbálva |
| Saját közösség létrehozása felhasználóknak | ✅ | „Új csoport” (legfeljebb 3 saját), törlés megerősítéssel (`0002_groups_avatars.sql`) |
| Profilkép feltöltése | ✅ | 400 px-es négyzet a saját tárhelymappába (`0002` migráció: csak a saját mappára mutathat) |
| Fióktörlés weboldalon (Play-követelmény) | 🟡 | `docs/fiok-torles.html` kész (belinkelve az adatvédelmi oldalról); a helyőrző e-mail-címet ki kell cserélni, a kiadási workflow addig megáll |

## Jog és áruház

| Terület | Állapot | Megjegyzés |
|---|---|---|
| Adatkezelési tájékoztató (napló + Drive) | 🟡 | `docs/adatvedelem.html`; az e-mail-cím helyőrző ⛔ |
| Adatkezelési tájékoztató – közösségi rész | 🟡 | vázlat a `docs/adatvedelem.html`-ben, **jogászi ellenőrzés kell** |
| Felhasználási feltételek | 🟡 | `docs/FELHASZNALASI-FELTETELEK-VAZLAT.md`, **jogászi ellenőrzés kell** |
| GitHub Pages (az adatvédelmi oldal URL-je) | ⛔ | Settings → Pages → `fejlesztesek` / `docs` |
| Data safety válaszok | ✅ | `store/play-aruhaz.md` (a közösségi rész csak bekapcsolás után kell) |
| Áruházi leírás, képek, ikon | ✅ | `store/`; a közösség bekapcsolásakor érdemes egy képet a feedről |

## Build és kiadás

| Terület | Állapot | Megjegyzés |
|---|---|---|
| Csomagnév `hu.fogasnaplo.app`, targetSdk 36, minSdk 24 | ✅ | a Play 2026. aug. 31-i követelménye teljesül |
| `build.sh` (APK) | ✅ | itt is lefordult eldobható kulccsal, 1,4 MB |
| AAB, kiadási workflow | ✅ | a CI-ban ellenőrizve |
| R8 / ProGuard | ✅ nem szükséges | WebView-app, kis méret; a Play-szolgáltatás könyvtárai miatt később szűkíthető |
| Splash screen | ✅ | Android 12+ rendszer-splash az ikonnal |
| Összeomlás-naplózás | ✅ | helyi hibanapló a visszajelző levélben + Play Console Vitals; harmadik fél nélkül |
| Visszajelzési e-mail (`FEEDBACK_EMAIL`) | ⛔ | a kiadási workflow nélküle megáll |
| Valódi aláírókulcs a GitHubon, Google Cloud OAuth-kliens a valódi apphoz | ⛔ | `store/KIADAS.md`, `store/GOOGLE-BEJELENTKEZES.md` |
| Zárt teszt: 12 tesztelő × 14 nap | ⛔ | új személyes Play-fióknál kötelező |

## Lefuttatott tesztek (2026. 12. 18., ebben a környezetben)

| Teszt | Eredmény |
|---|---|
| `tests/rules.test.js` (tilalmi számítás) | 20 ellenőrzés, mind rendben |
| `tests/browser.test.js` (napló, mentés, navigáció, widget, értesítés-ütemezés, csaliajánló, Mire menj?, a nap legjobbja, közös napválasztás, vízválasztás, szél, személyre szabás, első indítás, horgászprofil, magyarázat, visszajelzés, kihívások, heti összefoglaló, mérföldkő-jelvények XP nélkül, választható értesítések, 320–412 px) | 441 ellenőrzés, mind rendben |
| `tests/login.test.js` (Google-fiók felülete, 5 szélesség × 2 téma) | 1115 ellenőrzés, 0 hiba |
| `tests/community.test.js` (közösségi kliens, ál-Supabase, csoportok, profilkép, telefonos értesítés hídja, saját víz) | 55 ellenőrzés, mind rendben |
| `tests/db/run.sh` (séma + RLS, PostgreSQL 16) | 88 ellenőrzés, mind rendben |
| `build.sh` | sikeres APK |

**Nem futott** (és nem tekintem sikeresnek): valódi telefon / emulátor; élő Supabase (Auth, Storage); az AAB a mostani változásokkal (a CI a push után építi meg).

## Megmaradt kockázatok

- A natív részek (értesítés, widget, kamera, videó, Drive, Google-belépés) csak kódszinten ellenőrzöttek.
- A tiltottszó-szűrő egyszerű szólista: a moderátori munkát nem váltja ki.
- A ranglista hitelessége a moderátor ellenőrzésén múlik (fotó + méret); visszaélésnél a jelentés és a kitiltás a védelem.
- Az `eval`-t a CSP `file://` alatt a Chromium nem tiltotta; a fő XSS-védelem az, hogy más szövege soha nem kerül HTML-ként az oldalba.
