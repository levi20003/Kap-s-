# Kapás – kiadási készültség (2026. december 19.)

> **Google Play-kiadás:** az ellenőrzött állapot és a megjelenést még akadályozó pontok (B1–B10) a `store/PLAY-ELLENORZOLISTA.md`-ben.

## Aktuális állapot (2026. 12. 27.): nem adható ki

| | Állapot | Mi igazolja eddig | Mikor zárható le |
|---|---|---|---|
| **P0**: kilépés utáni felülírás, fogás vész el (javítási kód: `ad2e102`, 1083-as tesztbuild) | **NYITOTT / VALÓS TELEFONON NEM ELLENŐRZÖTT** | Android 14-es emulátoron PASS (27 ellenőrzés; az 1082-es ellenpróbán FAIL) | Android 14-es valódi telefonon PASS, bizonyítékkal, tulajdonosi jóváhagyással |
| **R1**: Drive-mentés két telefonnal (javítási kód: `45ff703`, `b8193e5`) | **MANUÁLIS TESZTRE VÁR** | csak automatikus tesztek | két valódi telefonon, teszt Google-fiókkal PASS, a P0 után, tulajdonosi jóváhagyással |

- A CI, az emulátor és a szóbeli közlés egyiket sem zárja le. A tesztekben csak eldobható napló lehet, valódi soha.
- A telefonos eredmény csak arra a buildre érvényes, amelyen készült. A `csomagok` ág a naplókezelést is módosítja, ezért azon a P0-tesztet és az R1 fő pontjait meg kell ismételni.
- Tesztbuild 2026. 12. 27. óta csak kézi indításra kerül a telefonokra (`CLAUDE.md`, Build). A szabály azon az ágon él, amelyiken a `ci.yml` új változata ott van.

Részletek: `docs/AUDIT.md`, A. pont. A lenti QA-jelentés a december 19-i állapotot írja le.

Ág: `fejlesztesek`. A QA-kör (`bbbe850`) pusholva, a CI zöld (tesztek + APK + AAB). **Nincs kiadva.**
A push és a kiadás a tulajdonos döntése.
Jelölés: ✅ kész · 🟡 részben kész · ❌ nem kész · ⛔ blokkoló (nélküle nem adható ki).

## QA- és teljesítménykör – jelentés (2026. 12. 19.)

### Kritikus hibák
- **Kódban nyitott kritikus hiba nem volt ismert** (december 19-én; a később talált P0 és R1: fent). A kiadást akkor a lenti ⛔ tételek blokkolták (valódi telefonos próba, aláírókulcs, zárt teszt), nem programhiba.
- Az előző környezetváltáskor elveszett közösségi munka (szerver: 0005, 0006; kliens) újraépítve és tesztelve.

### Magas prioritású hibák (mind javítva)
| # | Hiba | Javítás | Teszt |
|---|---|---|---|
| H1 | Fióktörléskor a profilkép és a félbemaradt feltöltések a tárhelyen maradtak; tárhelyhiba esetén a kliens csendben továbblépett, és a fiókot törölte (gazdátlan képek) | a saját mappa minden fájlja listázással törlődik; ha nem sikerül, a fiók marad, és érthető üzenet jön (üres `catch` megszüntetve) | `community.test.js` (2 eset) |
| H2 | Bármely belépett felhasználó olvashatta mások értesítési beállítását és tiltási idejét (`profiles` select *) | oszloponkénti `select` jog, a sajátot a `my_settings()` adja; a kliens `PCOLS` listával kér | `social.test.sql`, `community.test.js` |
| H3 | A `security definer` segédfüggvényekkel (`is_blocked`, `can_see_*`) mások letiltásai, láthatósága kifürkészhető volt | `asks_self`: csak a hívóról válaszolnak | `social.test.sql` |
| H4 | A követési lista privát vagy letiltó horgász kapcsolatait is mutatta | mindkét félnek láthatónak kell lennie | `social.test.sql` |
| H5 | Feed: töltés közbeni fülváltásnál a régi fül oldala az új listába keveredett, az új fül nem töltődött be | generációszámláló, a késve érkező oldal eldobva | `perf.test.js` |
| H6 | A Profil fülön a közösségi profil félig kitöltött űrlapját az app gyakori újrarajzolása törölte | `box.__dirty` őr | `community.test.js` |
| H7 | A tárhelyre felhasználónként korlátlan számú kép volt feltölthető | 500 fájl / felhasználó (`own_file_count`, csak a hívóról válaszol) | `social.test.sql` |

### Közepes hibák
Javítva:
- Más profilján a profilkép soha nem jelent meg (az `avatar_path` nem volt lekérve); hozzászólásnál és értesítésnél sem.
- A tiltólistán a letiltott neve „@?” volt (a szerver a letiltónak sem adta ki) → a letiltó látja, fordítva nem.
- Elutasított bejegyzés (pl. tiltott szó) feltöltött képe árván maradt → törlődik (`postWithImages`).
- Ugyanazt többször lehetett jelenteni → egyszer, érthető üzenettel; 3 különböző jelentőnél a tartalom a moderátori döntésig rejtve; összevont moderációs sor.
- Spam: legfeljebb 2 link, ismételt szöveg 10 percen belül nem, kedvelés–visszavonás nem árasztja el a szerzőt értesítéssel.
- A fogás szöveges mezőiben (víz, csali, módszer) koordináta szerveroldalon nem volt tiltva → `catch_values_ok`.
- Hosszú napló: a Fogások lista minden sort egyszerre rajzolt, a keresés minden betűre → első 100 sor azonnal, a többi darabokban; a keresés 180 ms szünet után fut (2000 fogás, 4× lassított CPU: listanyitás 1,6 s → 0,7 s).
- Lassú hálózat: a közösségi profil 3 kérése egymás után ment → párhuzamosan (1,5 s/kérés mellett az első bejegyzések 8,0 s → 4,9 s alatt).

Nyitott (nem blokkoló):
- Keresés 2000 fogásnál 4× lassított CPU-n ~2,3 s (a JS ~60 ms, a többi a nagy lista újrarajzolása; valódi telefonon kb. 0,6 s). Javaslat később: virtuális lista.
- Az `index.html`-ben ~89 üres `catch(e){}` maradt: átnézve ezek a nem kötelező híd-hívások és a `localStorage` olvasása; a mentés útja (`save`, tükörfájl) jelzi a hibát. Nem írtam át mindet.
- A „Neked” feed lekérdezése soronként RLS-függvényt hív; 10 000+ bejegyzésnél élő projekten `EXPLAIN`-nel mérni kell. A Népszerű fül offset-lapozású (kedvelés közben ismétlődhet egy bejegyzés).
- Android 16 nagy képernyőn (sw600dp+) figyelmen kívül hagyja a `portrait` rögzítést: az elrendezés 560 px-re korlátozott, táblagépen nincs kipróbálva.

### Sikeres tesztek (ebben a környezetben ténylegesen lefuttatva)
| Teszt | Eredmény |
|---|---|
| `tests/rules.test.js` (tilalmi számítás) | 20 ellenőrzés, mind rendben |
| `tests/browser.test.js` (fogásrögzítés, kép/videó, mentés, Drive-felület, térkép, időjárás, beállítások, offline, navigáció, widget, értesítések, kihívások, hosszú lista; 320–412 px) | 444 ellenőrzés, mind rendben |
| `tests/login.test.js` (Google-bejelentkezés és Drive-mentés minden állapota, 5 szélesség × 2 téma) | 1115 ellenőrzés, 0 hiba |
| `tests/community.test.js` (belépés, profil, feed, lapozás, XSS, posztolás, fogásmegosztás GPS nélkül, kedvelés, hozzászólás, jelentés, Mentett, halfajszűrő, profiloldal, csoportok, tagok, kihívások, ranglista, moderációs sor, fióktörlés, offline, telefonos értesítés, kedvenc csalik) | 88 ellenőrzés, mind rendben |
| `tests/db/run.sh` (0001–0006 valódi PostgreSQL 16-on: RLS, auth, tárhely-jogosultság, rate limit, spam, jelentés, moderáció, fióktörlés, export, kihívások, ranglista) | 186 ellenőrzés, mind rendben |
| `tests/perf.test.js` (új, `npm run perf`: 2000 fogás 4× lassított CPU-n, memória, lassú és akadozó hálózat) | 11 ellenőrzés, mind rendben (indulás 1,1 s, fülváltás 0,2–0,8 s, JS-memória ~25 MB) |
| Titokkeresés a repóban (keystore, jelszó, service_role, JWT, API-kulcs) | semmi nincs a repóban; a kliensben csak az üres publikus kulcs-helyőrző |

### Sikertelen tesztek
- A végső futásban **nincs**. Közben elbukott és javítás után zöld lett: a teljesítményteszt (feed-verseny, H5; lista- és keresési idő), és a közösségi teszt egyszer, mert az ál-szerver a profil nélküli `my_settings` hívásnál összeomlott (a valódi SQL-függvény ilyenkor `null`-t ad; az ál-szervert igazítottam, a klienst nem kellett).
- **Nem futott, ezért nem tekintem sikeresnek:** APK/AAB build (ebben a konténerben nincs Android SDK; a CI push után építi), valódi telefon vagy emulátor (engedélykérések, háttérbe tétel és visszatérés, értesítés, kamera, videó, Drive, Google-belépés, frissítés), élő Supabase (Auth e-mail-kód, Storage, RLS együtt).

### Nyitott kockázatok
- A natív réteg (engedélyek, életciklus, vissza gomb, frissítő, widget) csak kódszinten és ál-híddal ellenőrzött; a `store/TELEFONOS-TESZT.md` végigvitele ⛔.
- A 0005–0007 migráció csak helyi PostgreSQL-en, Supabase-stubokkal futott: élő projekten futtatás előtt mentés, utána a `docs/KOZOSSEG-BEALLITAS.md` ellenőrzései. A 0005 után a régi kliens (`select=*` a profilokra) nem működik: szerver és app együtt frissüljön (a Közösség még nincs élesben, ezért most ez nem érint felhasználót).
- Tárhely: a fióktörlés a képeket kliensből törli; ha a telefon közben elveszti a netet, a fiók megmarad (újrapróbálható), gazdátlan fájl nem keletkezik.
- A tiltottszó-szűrő egyszerű szólista; a ranglista hitelessége a moderátori ellenőrzésen múlik.

## Napló (offline app)

| Terület | Állapot | Megjegyzés |
|---|---|---|
| Fogásnapló: rögzítés, szerkesztés, törlés visszavonással, fotó/videó, halfajok | ✅ | böngészős tesztekkel lefedve |
| Statisztika, év-összefoglaló, kihívások, mintázatok, hivatalos fogási napló | ✅ | a Napló fülön, „Statisztika” váltóval |
| Tilalmi idők és méretkorlátok (133/2013. VM rendelet + Duna/Tisza) | ✅ | `rules.test.js`; a 2027-es áthelyezett munkanapok (`BRIDGE_DAYS`) a rendelet megjelenésekor |
| Térkép, helyválasztó, Helyeim | ✅ | internet nélkül jelzi az üres hátteret |
| Időjárás, vízhozam, horgászidő-értékelés, widget, értesítések | ✅ | a natív részek telefonon nincsenek kipróbálva |
| Mentés: belső tükör, ZIP, heti mappa, Android felhőmentés, Google Drive | 🟡 | automatikus tesztekkel lefedve; a P0 és az R1 valódi telefonon nincs igazolva (fent) |
| Adatmegőrzés, migráció | ✅ | a `fogasnaplo.v1` formátuma nem változott; a közösség külön kulcsot használ, migráció nem kellett |
| Teljesítmény (1000 fogás) | ✅ | fülváltás 0,15–0,4 mp, 4× lassított CPU-val |
| Biztonság: CSP, a JS-híd fájlelérése, ZIP-visszaállítás | ✅ | `docs/AUDIT.md` C |
| Valódi telefonos próba | ⛔ | `store/TELEFONOS-TESZT.md`; a kilépés–újranyitás–frissítés sora emulátoron is fut (`tests/emulator/run.sh`), de ez nem helyettesíti a telefont |

## Közösség

| Terület | Állapot | Megjegyzés |
|---|---|---|
| Backend-döntés (Supabase) és architektúra | ✅ | `docs/KOZOSSEG-ARCHITEKTURA.md` |
| Adatbázis-séma, RLS, rate limit, tiltott szavak, értesítés-triggerek, moderáció, export, fióktörlés | ✅ | 258 teszt valódi PostgreSQL 16-on (Supabase-szerepkörökkel, a Supabase alapjogaival és nélkülük is); saját csoportok (`0002`), saját víz (`0003`), képláthatóság (`0004`), adatvédelem és spam (`0005`), kihívások, ranglista, csoportkezelés (`0006`), javítások a bekapcsolás előtt (`0007`) |
| Kliens: belépés, profil, feed (5 fül + halfajszűrő, lapozás), bejegyzés, fogásmegosztás, kedvelés, hozzászólás, mentés, követés, jelentés, letiltás, csoportok, ranglista, kihívások, csoportkezelés, értesítések, moderációs sor | ✅ | `community.test.js`, `community2.test.js`, ál-Supabase ellen |
| Élő Supabase-projekt | ❌ | a tulajdonos hozza létre és futtatja a 0001–0007 migrációt (`docs/KOZOSSEG-BEALLITAS.md`); addig a Közösség fül nem látszik (4 fül) |
| E-mail-kódos belépés élesben (SMTP, levélsablon `{{ .Token }}`) | ❌ | tulajdonosi beállítás |
| Valódi végponttól végpontig próba (Auth + Storage + RLS egyszerre) | ❌ | csak élő projekten lehetséges |
| Telefonos értesítés közösségi eseményekről | 🟡 | választható, natív ellenőrzés kb. 3 óránként, amikor az app zárva van (`CommunityPoll.java`); valódi push (FCM) nincs, telefonon még nem kipróbálva |
| Saját közösség létrehozása felhasználóknak | ✅ | „Új csoport” (legfeljebb 3 saját), törlés megerősítéssel (`0002_groups_avatars.sql`) |
| Profilkép feltöltése | ✅ | 400 px-es négyzet a saját tárhelymappába (`0002` migráció: csak a saját mappára mutathat) |
| Fióktörlés weboldalon (Play-követelmény) | 🟡 | `docs/fiok-torles.html` kész (belinkelve az adatvédelmi oldalról); a kapcsolattartó e-mail-cím kitöltve (2026. 12. 20.) |

## Jog és áruház

| Terület | Állapot | Megjegyzés |
|---|---|---|
| Adatkezelési tájékoztató (napló + Drive) | ✅ | `docs/adatvedelem.html`; a kapcsolattartó e-mail-cím és az adatkezelő neve kitöltve (2026. 12. 20.) |
| Adatkezelési tájékoztató – közösségi rész | 🟡 | vázlat a `docs/adatvedelem.html`-ben, **jogászi ellenőrzés kell** |
| Felhasználási feltételek | 🟡 | `docs/FELHASZNALASI-FELTETELEK-VAZLAT.md`, **jogászi ellenőrzés kell** |
| GitHub Pages (az adatvédelmi oldal URL-je) | ✅ | 2026. 12. 22. óta él a `fejlesztesek` / `docs` forrásból: `https://levi20003.github.io/Kap-s-/adatvedelem.html`, `https://levi20003.github.io/Kap-s-/fiok-torles.html` (HTTPS, 200, tartalom = `559b4ab`) |
| Fejlesztő (adatkezelő) neve az adatvédelmi oldalon | ✅ | teljes név (Paulik Levente) + áruházi név „Kapás” (2026. 12. 20.) |
| A kiadási workflow indíthatósága | ✅ | 2026. 12. 22. óta az alapértelmezett ág a `fejlesztesek`; a „Kiadás (Play Áruház)” indítható (még nem futott, a valódi kulcshoz secretek kellenek) |
| Data safety válaszok | ✅ | `store/play-aruhaz.md` (a közösségi rész csak bekapcsolás után kell) |
| Áruházi leírás, képek, ikon | ✅ | `store/`; a közösség bekapcsolásakor érdemes egy képet a feedről |

## Build és kiadás

| Terület | Állapot | Megjegyzés |
|---|---|---|
| Csomagnév `hu.fogasnaplo.app`, targetSdk 36, minSdk 24 | ✅ | a Play 2026. aug. 31-i követelménye teljesül |
| `build.sh` (APK) | ✅ | a CI minden pushnál megépíti |
| AAB, kiadási workflow | 🟡 | az AAB-t és a kiadási ellenőrzést (`tools/kiadas-ellenorzes.sh`) a CI minden pushnál kipróbálja a CI-kulccsal; maga a „Kiadás (Play Áruház)” még soha nem futott |
| R8 / ProGuard | ✅ nem szükséges | WebView-app, kis méret; a Play-szolgáltatás könyvtárai miatt később szűkíthető |
| Splash screen | ✅ | Android 12+ rendszer-splash az ikonnal |
| Összeomlás-naplózás | ✅ | helyi hibanapló a visszajelző levélben + Play Console Vitals; harmadik fél nélkül |
| Visszajelzési e-mail (`FEEDBACK_EMAIL`) | ✅ | kitöltve (2026. 12. 20.), teszt: egyezik az adatvédelmi oldal címével |
| Valódi aláírókulcs a GitHubon, Google Cloud OAuth-kliens a valódi apphoz | ⛔ | `store/KIADAS.md`, `store/GOOGLE-BEJELENTKEZES.md` |
| Zárt teszt: 12 tesztelő × 14 nap | ⛔ | új személyes Play-fióknál kötelező |

## Lefuttatott tesztek

Lásd fent: „QA- és teljesítménykör – jelentés” → Sikeres / Sikertelen tesztek.

## Megmaradt kockázatok

- A natív részek közül az értesítések, a mentés és a helyválasztás döntései JVM-en, a kilépés–újranyitás–frissítés emulátoron ellenőrzött; a widget, a kamera, a videó, a Drive és a Google-belépés csak telefonon próbálható ki.
- A tiltottszó-szűrő egyszerű szólista: a moderátori munkát nem váltja ki.
- A ranglista hitelessége a moderátor ellenőrzésén múlik (fotó + méret); visszaélésnél a jelentés és a kitiltás a védelem.
- Az `eval`-t a CSP `file://` alatt a Chromium nem tiltotta; a fő XSS-védelem az, hogy más szövege soha nem kerül HTML-ként az oldalba.
