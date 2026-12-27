# Kapás – Google Play-kiadás: ellenőrzőlista (2026. december 25.)

Ez a lap azt mutatja, mi **ellenőrzött** és mi **akadályozza még** a megjelenést. A lépések sorrendje: `store/KIADAS.md`;
a bemásolható szövegek és a Play Console-válaszok: `store/play-aruhaz.md`; telefonos tesztlista: `store/TELEFONOS-TESZT.md`.

Jelölés: ✅ ellenőrizve (és hogyan) · 🟡 kész, de a tulajdonosnak még át kell néznie · ❌ hiányzik · ⛔ blokkoló.
**Semmi nincs feltöltve a Play Console-ba, és semmi nincs publikálva.** A publikálás a tulajdonos külön döntése.

## 1. Android build

| Pont | Állapot | Ellenőrzés |
|---|---|---|
| Csomagnév `hu.fogasnaplo.app` | ✅ | `build.sh` alapértéke; a kiadási workflow `aapt2 dump badging`-gel ellenőrzi. Nem változott, és nem is szabad megváltoztatni (a telepített app és az adatai ehhez kötődnek). |
| targetSdk 36, minSdk 24, compileSdk 36 | ✅ | CI-napló, 2026. 12. 19. (`bbbe850`): `targetSdkVersion:'36'`, `compileSdkVersion='36'` az APK-ban és az AAB-ból készült universal APK-ban is. |
| versionCode / versionName | 🟡 | A kiadási workflow bemenete (csak szám / betű, pont, kötőjel). Javaslat az első Play-kiadásra: **versionCode 10, versionName 2.0** (a telefonokon lévő saját aláírású app 9-es). Minden újabb feltöltésnél nagyobb versionCode kell. |
| AAB build | ✅ | CI minden pushnál: `OK: out/Fogasnaplo.aab`, `bundletool validate`, universal APK-vá alakítva (CI-kulccsal). A valódi kulccsal aláírt AAB-t a „Kiadás (Play Áruház)” workflow adja – **ez még soha nem futott**; 2026. 12. 22. óta indítható (B1 ✅), a valódi kulcshoz a B5 secretjei kellenek. Az ellenőrzéseit (`tools/kiadas-ellenorzes.sh`) a CI minden pushnál kipróbálja a CI-kulccsal. |
| Release-aláírás | 🟡 | A workflow csak a `store/alairokulcs-sha256.txt`-ben rögzített kulcsot fogadja el; ez **még üres**, az első próbacsomag után kell kitölteni (`KIADAS.md` 3.). `apksigner` (APK) és `jarsigner` SHA-256 (AAB) a `fogasnaplo.keystore`-ral, a jelszó a GitHub-secretből. A secretek meglétét innen nem lehet ellenőrizni (a GitHub nem adja ki). A kulcs nem változott. |
| Play App Signing | ❌ | Döntés az első feltöltéskor: a **saját kulcs feltöltése (PEPK)** ajánlott, hogy a telefonodon lévő app adatostul ráfrissülhessen (`KIADAS.md` 4.). Egyszeri, nem visszavonható. |
| Debug kizárva | ✅ | Nincs `android:debuggable`, nincs `setWebContentsDebuggingEnabled`, a `d8 --release` módban fordít. |
| Teszt-részek kizárva | ✅ | A `<!--TESZT:…-->` sorokat (telepítési engedélyek, `UpdateReceiver`) a `build.sh` csak a tesztcsomagnévnél kapcsolja be; a kiadási workflow ellenőrzi, hogy nincs `REQUEST_INSTALL_PACKAGES`. Az önfrissítő kód futáskor `isTestBuild()`-del tiltva. |
| 16 KB-os memórialap (Android 15+) | ✅ | Nincs natív könyvtár: a 32 rögzített függőség (play-services-auth 20.7.0 és társai) egyikében sincs `.so` (megszámolva 2026. 12. 19-én). |
| Engedélyek | ✅ | INTERNET, hely (csak előtérben, nincs `ACCESS_BACKGROUND_LOCATION`), POST_NOTIFICATIONS, RECEIVE_BOOT_COMPLETED. Nincs pontos riasztás-engedély (`setAndAllowWhileIdle`), nincs média-olvasási engedély (rendszer-kamera és -galéria), nincs foreground service. |
| Több kódfájl (65 536 metódus felett) | ✅ | A `build.sh` minden `classes*.dex`-et becsomagol az APK-ba és az AAB-ba; mesterségesen felnövelt apppal kipróbálva (3 fájl), a kiadási ellenőrzés a darabszámot is nézi. Ma egy fájl van. |

## 2. Google Play-követelmények

| Követelmény | Állapot | Megjegyzés |
|---|---|---|
| Target API (2026. aug. 31-től új appnál és frissítésnél API 36) | ✅ | targetSdk 36. |
| Alkalmazásadatok (név, leírás, kategória, kapcsolattartó e-mail) | 🟡 | Szövegek kész (`play-aruhaz.md`); fejlesztői név: Kapás; kapcsolattartó e-mail: ugyanaz, mint az adatvédelmi oldalon (2026. 12. 20.). A Play Console-ba a tulajdonos viszi be. |
| Tartalombesorolás (IARC) | 🟡 | Válaszok kész; várhatóan PEGI 3. Csak a Közösség nélküli állapotra igaz („felhasználók közötti kommunikáció: nem”). |
| Célközönség | 🟡 | 13 év felett, nem gyerekeknek szóló app. |
| Data safety | 🟡 | Válaszok kész (Open-Meteo, OSM, Google Drive-mentés); 2026. 12. 19-én javítva: a hely nem „átmeneti”, mert a Drive-mentés is viszi. A Közösség bekapcsolásakor ki kell egészíteni. |
| Adatvédelmi tájékoztató (nyilvános URL, a fejlesztő neve és elérhetősége) | ✅ | `docs/adatvedelem.html` kész. 2026. 12. 20.: a kapcsolattartó e-mail-cím és az áruházi név („Kapás”) szerepel, a Play feltétele (az áruházi név + kapcsolattartó) ezzel teljesül; az adatkezelő teljes nevén szerepel (Paulik Levente), így a GDPR 13. cikk (1) a) pontja szerinti azonosítás (kilét + elérhetőség) is megvan. 2026. 12. 22.: nyilvánosan elérhető (B4): `https://levi20003.github.io/Kap-s-/adatvedelem.html`, fióktörlés: `https://levi20003.github.io/Kap-s-/fiok-torles.html`. A közösségi rész **jogászi átnézést** igényel, mielőtt a Közösség élesedik. |
| Felhasználási feltételek | 🟡 nem kell az 1. kiadáshoz | A Play csak felhasználói tartalomnál (Közösség) követeli meg. Vázlat: `docs/FELHASZNALASI-FELTETELEK-VAZLAT.md` (jogász + szolgáltatói adatok kellenek). |
| Hirdetési nyilatkozat | ✅ | Nincs hirdetés, nincs hirdetési SDK, nincs analitika (a függőséglista ellenőrizve). |
| Fióktörlés | ✅ 1. kiadás / 🟡 Közösség | Az 1. kiadásban az app nem hoz létre fiókot a fejlesztőnél (a Google-belépés csak a saját Drive-hoz ad hozzáférést) → „nem teszi lehetővé fiók létrehozását”. A Közösséghez kész az appon belüli törlés és a `docs/fiok-torles.html` (az e-mail-cím 2026. 12. 20. óta kitöltve). |
| Alkalmazás-hozzáférés (bírálóknak) | ✅ | Minden funkció belépés nélkül elérhető; a Google-belépés választható. |
| Zárt teszt (személyes fiók, 2023. nov. 13. után nyitva): 12 tesztelő, 14 egymást követő nap | ⛔ | Csak a Play Console-ban teljesíthető; 14 napnál hamarabb nem lehet éles. |
| Fejlesztői fiók, személyazonosság-ellenőrzés | ❌ nem ellenőrizhető innen | A tulajdonos Play Console-fiókja. |
| Google-bejelentkezés (OAuth-kliens a valódi app SHA-1-ével, és a Play aláíró kulcsáéval, ha más) | ⛔ a Drive-mentéshez | `store/GOOGLE-BEJELENTKEZES.md`. Nélküle a bejelentkezés gomb hibát ad (DEVELOPER_ERROR); a napló többi része működik. |
| Felhasználói adatok / helymeghatározás irányelv | ✅ | Hely csak előtérben, a fogáshoz, az időjáráshoz soha magától; ki is kapcsolható (`fogasnaplo.autogps`). |
| Eszköz- és hálózati visszaélés (önfrissítés tilalma) | 🟡 | A Play-buildben nincs telepítési engedély, és az önfrissítés futáskor tiltott, de a letöltő kód benne van a binárisban. Alacsony kockázat; ha a bírálat kifogásolná, a tesztbuildre szűkíthető. |
| Minimális funkcionalitás | ✅ | 2026. 12. 19.: szerver nélkül a Közösség fül nem látszik (4 fül), nem nyitható meg, és a gyorselérésből is kimarad, így nincs „hamarosan indul” oldal. Tesztelve: `browser.test.js`, `community.test.js`. |

## 3. Áruházi megjelenés

| Elem | Állapot | Megjegyzés |
|---|---|---|
| Név (≤30) | ✅ | `Kapás – horgász fogásnapló` (26); alternatívák a `play-aruhaz.md`-ben. |
| Rövid leírás (≤80) | ✅ | 72 karakter; két alternatíva. |
| Hosszú leírás (≤4000) | ✅ | 2026. 12. 19-én a harmadik féltől származó márkanevek (Messenger, Instagram…) kikerültek. |
| Keresőszavak | ✅ | Táblázat a `play-aruhaz.md`-ben (a Play a szövegből indexel; kulcsszóhalmozás tilos). |
| Ikon 512×512, 32 bites PNG | ✅ | `store/kepek/ikon-512.png`, RGBA, 16 KB. |
| Kiemelt grafika 1024×500, alfacsatorna nélkül | ✅ | `kiemelt-grafika.png`, RGB. |
| Képernyőképek (2–8 db, 9:16, alfacsatorna nélkül) | 🟡 | 8 db 1080×1920 RGB, 2026. nov. 15-i felületről. A 3. csomag (kényelem, 2026. dec.) után újra kell készíteni, mert megváltozott a fogáskártya, a gyors lap és a Statisztika. Ha frissíted: `node tools/aruhaz-kepek.js <munkamappa> <csalitár.json>` **a saját csalitárad mentésével** (nélküle a 3. kép üres csalitárat mutat – 2026. 12. 19-én kipróbálva). |
| Kategória | ✅ | Sport (címkék: Horgászat, Időjárás). |

## 4. Tesztkiadás

1. **Belső teszt (Internal testing)** – az első AAB ide menjen: legfeljebb 100 tesztelő, órákon belül elérhető, nem számít bele a 14 napba.
   Cél: a Play által aláírt csomag települ-e, ráfrissül-e a meglévő appra (PEPK esetén), működik-e a Google-belépés a Play aláíró kulcsával.
2. **Zárt teszt (Closed testing)** – kötelező: legalább 12 tesztelő, 14 egymást követő napig bent. A tesztelők Gmail-listával vagy Google-csoporttal kerülnek be.
   Ha közben hibajavítás kell, új AAB nagyobb versionCode-dal **ugyanabba a sávba** – a sáv szüneteltetése kockázatos (a számlálás újraindulhat).
3. **Valódi eszközökön**: `store/TELEFONOS-TESZT.md` 1–6. szakasz, legalább két telefonon (egy Android 13 alatti és egy Android 15/16), világos és sötét témában.
4. **Visszajelzések**: a Play zárt teszt saját visszajelzési csatornája (Play Console → Értékelések → Tesztelői visszajelzés) és az app „Visszajelzés küldése” gombja
   (a `FEEDBACK_EMAIL` kitöltve). A levél technikai adatot és a hibanaplót tartalmazza, a naplót és a helyet nem. Feldolgozás: hibánként egy sor a
   `RELEASE_READINESS.md`-ben (kritikus / magas / közepes), a kritikus hibák javítása új versionCode-dal még a 14 nap alatt.
5. **Kritikusnak számít**: adatvesztés, összeomlás induláskor vagy mentéskor, sikertelen visszaállítás, hibás tilalmi dátum, engedélykérés utáni elakadás.

## 5. Ami még akadályozza a megjelenést

| # | Teendő | Ki | Blokkol? |
|---|---|---|---|
| B1 | A `fejlesztesek` ág beolvasztása a `main`-be (vagy az alapértelmezett ág átállítása): a `main` 87 committal le van maradva, és nincs rajta workflow, ezért a „Kiadás (Play Áruház)” nem indítható | – | ✅ kész (2026. 12. 22.): az alapértelmezett ág a `fejlesztesek` (merge nélkül); a „Kiadás (Play Áruház)” regisztrálva és indítható, a CI és a Pages változatlan. A `main` a régi 1.4, archívum. |
| B2 | `FEEDBACK_EMAIL` az `index.html`-ben | – | ✅ kész (2026. 12. 20.): kitöltve, a visszajelzés címzettje; teszt ellenőrzi, hogy egyezik az adatvédelmi és a fióktörlési oldal címével |
| B3 | Kapcsolattartó e-mail és adatkezelő neve a `docs/adatvedelem.html`-ben, e-mail a `docs/fiok-torles.html`-ben | – | ✅ kész (2026. 12. 20.): adatkezelő teljes névvel (Paulik Levente), áruházi név „Kapás”, a kapcsolattartó e-mail mindkét oldalon kitöltve és egyezik a `FEEDBACK_EMAIL`-lel (teszt ellenőrzi); a kiadási workflow megáll, ha helyőrző vagy üres cím kerülne vissza. |
| B4 | GitHub Pages bekapcsolása (Settings → Pages → ág + `/docs`), az URL ellenőrzése böngészőben | – | ✅ kész (2026. 12. 22.): a `fejlesztesek` ág `/docs` mappájából publikál; mindkét oldal HTTPS-en 200, a tartalom bájtra egyezik a `559b4ab` commit `docs/` mappájával, a név, az e-mail, a belső linkek és a 360 px-es nézet ellenőrizve. A `docs/`-ba pusholt változás pár percen belül élesbe megy. |
| B5 | GitHub secretek: `FOGASNAPLO_KEYSTORE_B64`, `FOGASNAPLO_KEYSTORE_PASS` | tulajdonos | ⛔ |
| B6 | Play Console-fiók, személyazonosság-ellenőrzés | tulajdonos | ⛔ |
| B7 | Play App Signing döntés (PEPK ajánlott) | tulajdonos | ⛔ az első feltöltéskor |
| B8 | Telefonos tesztlista végigvitele (`TELEFONOS-TESZT.md`), benne a két adatvesztési javítás igazolása (P0: NYITOTT / VALÓS TELEFONON NEM ELLENŐRZÖTT, Android 14-es telefon kell hozzá; R1: Drive-mentés két telefonnal, MANUÁLIS TESZTRE VÁR; feltételek: `RELEASE_READINESS.md`) | tulajdonos | ⛔ |
| B9 | Zárt teszt 12 tesztelővel, 14 nap | tulajdonos | ⛔ |
| B10 | Google Cloud OAuth-kliens (valódi SHA-1 + Play aláíró SHA-1) | tulajdonos | ⛔ a Drive-mentéshez |
| R1 | ~~Közösség fül szerver nélkül~~ – elrejtve (2026. 12. 19.) | – | megoldva |
| R2 | A tesztapp (GitHubról telepítve) 2027-től: a Google fejlesztői ellenőrzése a nem Play-ből telepített appokra is kiterjed (2026. szept. 30-tól 4 országban, 2027-ben világszerte). A tesztapp CI-kulcsát akkor regisztrálni kell, vagy a tesztelés a Play belső tesztjére költözik | tulajdonos | később |
| R3 | A közösségi adatvédelmi rész és a felhasználási feltételek jogászi átnézése – a Közösség élesítése előtt | tulajdonos | a Közösséghez |
