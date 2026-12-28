# Kapás – tesztlista valódi telefonra

Ezt a listát a tesztelő végigjárja egy valódi Android-telefonon, **mielőtt** a zárt tesztbe (Play Console) kerül a csomag.
Minden pont mellett ott a várt eredmény. Ha valami nem stimmel: **Profil → Visszajelzés küldése**, a levél a verziót,
a képernyőméretet és a telefon típusát automatikusan tartalmazza. Írd hozzá, melyik pontnál tart (pl. „3.4”).

## 0. Előkészület

- [ ] Android 7 vagy újabb. Ha lehet, két különböző telefonon: egy régebbin (pl. Android 9–11) és egy újabbon (Android 14–16).
- [ ] Wi-Fi vagy mobilnet, a helymeghatározás bekapcsolva.
- [ ] A tesztapp telepítve (`Fogasnaplo-TESZT.apk`, a Releases oldalról: `…/releases/download/teszt/Fogasnaplo-TESZT.apk`; ott az utoljára kézzel közzétett build van, a még közzé nem tettet a fejlesztő a CI-futás csomagjából küldi el). A telepítésnél engedélyezd az ismeretlen forrásokat.
- [ ] Profil → Verzió: felírod (pl. `1.8-abc1234 (1042)`).
- [ ] **Csak eldobható tesztnaplóval és teszt Google-fiókkal tesztelj, valódi naplóval soha.** Ha a tesztappban valódi napló van, előbb mentsd ki
  (Profil → Biztonsági mentés → „Mentés fájlba”, az 1083-as és régebbi buildekben „Mentés most”), és a fájlt másold le a telefonról; csak utána ürítsd a tesztappot.
- [ ] Az 1082-es (`1.8-b8193e5`) tesztbuilddel ne tesztelj: kilépés és újranyitás után fogást veszíthet.

## 1. Első indítás és alapok

| # | Lépés | Várt eredmény |
|---|---|---|
| 1.1 | Indítsd el az appot | Megjelenik a Kezdőlap („Szép napot!”), nincs hibaüzenet, a fejlécben a Kapás név látszik |
| 1.2 | Váltogass a fülek között | Mind a négy fül (Kezdőlap, Napló, Térkép, Profil) megnyílik, az aktív alatt színes pirula; a Közösség füle csak beállított szervernél látszik |
| 1.3 | Fordítsd el a telefont | Az app álló marad (fekvő nézet nincs engedélyezve), nem törik el semmi |
| 1.4 | Váltsd át a telefont sötét módra, majd vissza | Az app követi (sötét ↔ világos), a rendszersáv ikonjai olvashatók maradnak |
| 1.5 | Nyomd meg a nap/hold gombot a fejlécben | Kézzel vált, újraindítás után is megmarad |
| 1.6 | Android Vissza gomb/mozdulat a Kezdőlapon | Kilép az appból, nem a Kezdőlapról ugrik máshova; újranyitva ugyanott folytatja |
| 1.7 | Vissza gomb, ha egy fül (pl. Statisztika) van nyitva | Visszavisz a Kezdőlapra; egy nyitott lapról (szerkesztő) bezárja a lapot |

## 2. GPS: helymeghatározás fogásrögzítéskor

| # | Lépés | Várt eredmény |
|---|---|---|
| 2.1 | Koppints egy halfaj melletti „+”-ra, ha még nincs hely-engedély | Az Android megkérdezi, megadod-e a hozzáférést |
| 2.2 | Add meg az engedélyt („használat közben”) | A fogás rögzül, a szerkesztő megnyílik; a Hely alatt hamarosan „Jelenlegi helyem” jelenik meg |
| 2.3 | Kint, szabad ég alatt: nyisd meg a Hely → Módosítás térképet | A jelölő a valódi helyeden áll (kb. 10–30 m pontossággal), a térkép betölt |
| 2.4 | Mentsd a fogást, nyisd meg a Térkép fület | A fogás jelölőként látszik (kék, ha csak GPS-es) |
| 2.5 | Tiltsd le a hely-engedélyt a rendszerben, rögzíts egy új fogást | Az app nem omlik össze; a hely nélkül is mentődik, a térképen kézzel is megadható |
| 2.6 | Kapcsold ki a telefon helymeghatározását (GPS), rögzíts | Hibaüzenet helyett barátságos jelzés, a fogás hely nélkül is mentődik |
| 2.7 | Időjárás-kártya a Kezdőlapon | **Soha** nem kér helyet magától; Szeged az alap, a helyet a gomb váltja |
| 2.8 | A vízparton rögzíts 5 fogást gyors rögzítéssel, egymástól pár perccel, majd nézd meg őket a Térkép fülön | Legalább 4 jelölő 30 méteren belül van a valódi helyedhez; a hely néhány másodperc, legfeljebb 20 mp alatt jelenik meg |
| 2.9 | Épületben, ablaktól távol rögzíts egy próbafogást | Ha a telefon csak pontatlan helyet tud, a fogás kártyáján „Pontatlan GPS-hely (± … m)” áll, a helyválasztó pedig a pontos helyet kéri |

## 3. Fotók és videók a fogásokhoz

| # | Lépés | Várt eredmény |
|---|---|---|
| 3.1 | Szerkesztő → 📷 Fotó, készíts egy képet | Az előnézet azonnal megjelenik a rácsban, a kép nincs elforgatva rosszul |
| 3.2 | 🖼 Galéria: jelölj ki 3 képet egyszerre | Mind a három megjelenik a rácsban |
| 3.3 | 🎥 Videó: vegyél fel 10 mp-et | Megjelenik egy előnézet ▶ jellel és a hossz (0:10) |
| 3.4 | Galéria: válassz egy videót | A videó bekerül, a hossza és az előnézet helyes |
| 3.5 | Távolíts el egy elemet a „×”-szel | Eltűnik a fogásról; a fájl legfeljebb 30 napig még a telefonon marad, hogy a fogás korábbi állapota visszahozható legyen |
| 3.6 | Mentsd a fogást, koppints rá a listán | Megtekintő kártya nyílik: lapozható képek, a videó lejátszóval; **nem** szerkesztő nyílik |
| 3.7 | Játszd le a videót a kártyán | Hang és kép megy, a lejátszó vezérlői működnek |
| 3.8 | „Szerkesztés” gomb a kártyán | Megnyílik a szerkesztő; Mégse után vissza a kártyára |
| 3.9 | Vegyél fel 13 elemet | A 13.-nál az app jelzi, hogy legfeljebb 12 fér el |
| 3.10 | Zárd be az appot (kilépés) és nyisd újra | Minden fotó és videó még megvan |
| 3.11 | Készíts egy fotót, és nyomj azonnal „Mentés”-t, mielőtt a kép megjelenne a szerkesztőben | Pár másodpercen belül a fotó a fogáshoz kerül |
| 3.12 | Írj be egy méretet, készíts egy fotót, majd mentés nélkül nyomj Vissza gombot | Megkérdezi, elmented-e; még egy Vissza után tovább szerkeszthető, semmi nem tűnt el |

## 4. Megosztható fogáskártya és év összefoglaló (Android megosztás)

| # | Lépés | Várt eredmény |
|---|---|---|
| 4.1 | Megtekintő kártya → Megosztás | Pár másodpercen belül megnyílik az Android megosztás-menü a képpel |
| 4.2 | Válaszd a Messenger, WhatsApp vagy Galéria mentést | A kép a fogás fotójával (vagy a zöld háttérrel) és a méret, dátum, hely felirattal érkezik |
| 4.3 | Fotó nélküli fogás megosztása | A kártya a folyóvölgyes háttérrel készül, a szöveg olvasható |
| 4.4 | Napló → Statisztika → Összkép → „Évösszefoglaló megosztása” | Függőleges (sztori-méretű) kép: év, fogásszám, az év hala, top fajok |
| 4.5 | Nagyon hosszú helynév vagy csali | A szöveg levágódik vagy összezsugorodik, nem lóg ki a képből |

## 5. Offline működés és tárolás

| # | Lépés | Várt eredmény |
|---|---|---|
| 5.1 | Repülő üzemmód be, indítsd az appot | Elindul, a napló, a statisztika és a Kihívások látszik |
| 5.2 | Repülő üzemmódban rögzíts egy fogást | Mentődik; az időjárásnál „Nincs internet, amint lesz, magától letölti” |
| 5.3 | Kapcsold vissza a hálózatot, nyisd meg az appot | A fogás időjárása néhány másodpercen belül magától kitöltődik |
| 5.4 | Térkép fül, hálózat nélkül | A korábban megnézett csempék látszanak; a hiányzók szürkék, nincs összeomlás |
| 5.5 | Rögzíts egy fogást, majd **azonnal** zárd be az appot az „utolsó alkalmazások” listából (lehúzás) | Újranyitáskor a fogás megvan |
| 5.6 | Háttérben hagyd az appot 10 percig, nyisd újra | Ugyanott folytatja, nem tölt újra mindent, adat nem vész el |
| 5.7 | Kapcsold ki, majd be a telefont, nyisd meg az appot | A napló és a fotók megvannak |
| 5.8 | Napváltás után hozd előtérbe az appot (ha nincs nyitva szerkesztő) | Magától frissül a dátum és a tilalmi címkék |
| 5.9 | Telefon tárhelye majdnem tele | Az app nem omlik össze; megfelelő figyelmeztetés jelenik meg, ha a mentés nem sikerül |
| 5.10 | Számold meg a fogásokat. Rögzíts egyet a „+”-szal, lépj ki a **Vissza** gombbal, 5 mp-en belül nyisd újra, rögzíts még egyet, várj fél percet | A darabszám kettővel nőtt, és egyszer sem csökkent |
| 5.11 | Az 5.10 után zárd be az appot az „utolsó alkalmazások” listából, és nyisd újra | Ugyanannyi fogás, minden fotó megnyílik |
| 5.12 | Ötször egymás után, gyorsan: „+”, Vissza, újranyitás; közben kapcsold ki a mobilnetet és a Wi-Fit | Mind az öt fogás megvan |

## 6. Mentés és visszaállítás („háttérbeli tárolás”)

| # | Lépés | Várt eredmény |
|---|---|---|
| 6.1 | Profil → Mentés fájlba | Fájlválasztóval ZIP-et ment, a siker visszajelzést ad |
| 6.2 | Profil → Mappa kiválasztása (pl. SD-kártya vagy Letöltések; a Drive itt nem választható, arra a Google-bejelentkezés való) | A kiválasztott mappa látszik az állapotsorban |
| 6.3 | Mentés fájlba, ha van kiválasztott mappa | Közvetlenül oda ment, fotókkal együtt |
| 6.3b | Nyomd meg még egyszer a „Mentés fájlba” gombot ugyanazon a napon, majd nézd meg a mappát a Fájlok appban | Ebből a napból egyetlen `fogasnaplo-ÉÉÉÉ-HH-NN.zip` van, `-uj` végű fájl nem maradt |
| 6.4 | Hagyd 7+ napig az automatikus mentést (vagy módosítsd az óra dátumát) | A mappában megjelenik a heti `fogasnaplo-ÉÉÉÉ-HH-NN.zip`; legfeljebb 4 marad |
| 6.5 | **Visszaállítás** egy másik/tiszta telefonon vagy az app törlése után | Megerősítést kér, majd a fogások és fotók visszajönnek, a meglévőt nem írja felül |
| 6.6 | Mentés → az app törlése → telepítés újra → Visszaállítás (a Play-es verzióra váltás próbája) | Minden fogás és fotó visszajön; ezt a Play aláírás-átmenet előtt kötelező kipróbálni |
| 6.7 | Rögzíts egy **próba** fogást fotóval, várj egy percet, töröld, és várd meg, míg a „Visszavonás” sáv eltűnik. Zárd be az appot, nyisd újra, majd Profil → Biztonsági mentés → Törölt vagy eltűnt fogások → „Megnézem, mi hiányzik” | A törölt próba fogás a listában van, a fotójával |
| 6.8 | „Vissza” a sorában | A fogás minden adatával és fotójával visszakerül a naplóba, a fogások száma eggyel nő |
| 6.9 | Töröld újra a próba fogást, majd ugyanott „Végleg törlöm” | Rákérdez; igen után a lista üres, a próba fogás többé nem hozható vissza, a többi fogás és fotó sértetlen |

## 7. Tilalmak, értesítések, időjárás

| # | Lépés | Várt eredmény |
|---|---|---|
| 7.1 | Halfaj-kártyák a Kezdőlapon | Címkék: „Fogható”, „Tilalom kezdete…”, „Tilalom …-ig”, a mai napnak megfelelően |
| 7.2 | Profil → Értesítések bekapcsolása | Android 13+: engedélyt kér; utána „Bekapcsolva. Következő: …” |
| 7.3 | Várj a tilalom előtti estére | 18:00 után legfeljebb 10 perccel értesítés érkezik („Holnaptól tilalom: …”); alvó, nem használt telefonon ritkán később |
| 7.3b | A tilalom előtti estén 17:30-kor kapcsold ki a telefont, 19:00-kor vissza | Bekapcsolás után magától megjön a „Holnaptól tilalom: …”; ha csak másnap kapcsolod vissza, akkor „Tilalom kezdődött: …” |
| 7.3c | Legyen bekapcsolva a „Jó horgászidő” is, 18 órára. Olyan estén nézd, amikor mindkettő esedékes | Mindkét értesítés látszik, egyik sem tünteti el a másikat |
| 7.3d | Telefon Beállításai → Alkalmazások → Kapás → Értesítések (az első értesítések után) | Külön sorok: „Tilalmi idők, naplóleadás, papírok”, „Jó horgászidő, sorozat”, „Kihívások, heti összefoglaló”; bármelyik külön kikapcsolható |
| 7.4 | Kezdőlap → Időjárás | Érték, hőmérséklet, szél, napív (napkelte, napnyugta), óránkénti sáv, 7 napos sáv; a „Ma” elöl, kiemelve |
| 7.5 | Település keresése (pl. Csongrád) | Találatok jönnek, a választás megmarad újraindítás után |

## 8. Gyors rögzítés és a játék

| # | Lépés | Várt eredmény |
|---|---|---|
| 8.1 | Lebegő „+” gomb → csali és hal | A csaliknál elöl ★-gal a mai ajánlás, mellette a legutóbbi csalijaid és a kedvenceid, legfeljebb hat; a többi a „Mind” alatt. A halra koppintva a fogás azonnal mentődik a választott csalival, a szerkesztő megnyílik |
| 8.2 | Tartsd nyomva az app ikonját a kezdőképernyőn | A leggyakoribb 4 faj gyorsgombja látszik; rájuk koppintva új fogás indul |
| 8.3 | Napló → Statisztika → Kihívások | XP, szint, heti sorozat, jelvények; új fogás után értesítés („+XP”) |
| 8.4 | Ugyanott, lejjebb | Heti kihívás, a hónap hala, az évszak kihívása („Új” jelzés 3 napig), egyéni céljaid, heti összefoglaló, szezonális események, mérföldkő- és ritka fogás jelvények; az XP-szám nem változott a frissítés előtti állapothoz képest |
| 8.5 | Profil → Értesítések → Kihívások és heti összefoglaló | Alapból mind ki; a heti összefoglaló hétfő 8-kor csak akkor jön, ha volt fogásod; kikapcsolva semmi nem jön |
| 8.6 | Napló → Fogások, sok fogással (vagy egy nagy mentés visszaállítása után): görgetés végig, keresés gépelése | Az első sorok azonnal látszanak, a lista végig görgethető (a többi sor a háttérben töltődik), a keresés gépelés közben nem akad, kis szünet után szűr |
| 8.7 | Fogás szerkesztése, a súly mezőbe: 2,4 | A fogás 2,4 kg (nem 24), akkor is, ha a telefon nyelve angol |
| 8.7b | Indítás után azonnal: Profil → Csalitáram → egy csali neve → írd át a nevét, válassz színt, és várj fél percet | Amit beírtál, megmarad, és a billentyűzet sem záródik be, akkor sem, ha közben megjön az időjárás; ugyanígy a félig beírt cél (Profil → Céljaim) |
| 8.8 | Napló → Statisztika: Összkép, Mintázatok, Kihívások | Mindhárom rész megnyílik; az Összképen a „Halfajonként” is látszik |
| 8.9 | Napfényben, a telefont egy kézben tartva nyomkodd végig a Kezdőlap, a Napló és a Profil gombjait | Elsőre a megnyomott gomb nyílik meg, nem a szomszédja; minden gombnak egyenletes kerete van, minden felirat olvasható |
| 8.10 | Napló: görgess lefelé, majd kicsit vissza | Lefelé a „+” gomb kisebb lesz, felfelé újra nagy; a lista végén az utolsó fogás sem marad alatta |
| 8.11 | Profil → Betűméret → „Legnagyobb”, majd Napló | A fogások kártyáin semmi nem takar mást, kis kijelzőn a méret a hal neve mellett áll |
| 8.12 | Kezdőlap a frissítés után egy eddig is használt telefonon | Ugyanazok a kártyák vannak, ugyanabban a sorrendben, mint a frissítés előtt |
| 8.13 | Első indítás üres naplóval (tiszta telefon vagy ürített tesztapp) | Rövid Kezdőlap: gyorselérés, összesítő, időjárás, a nap legjobbja, halfajok; a „Mire menj?” és a „Csaliajánló” gomb megnyitja a saját kártyáját |

## 9. Automatikus frissítés (csak a tesztappnál)

| # | Lépés | Várt eredmény |
|---|---|---|
| 9.1 | Új tesztverzió kerül fel a GitHubra | Az app (induláskor/visszatéréskor) jelzi: „Új verzió letöltése…”, majd „kész” |
| 9.2 | Lépj ki az appból | Csendben telepíti (Android 12+), vagy egyszer rákérdez |
| 9.3 | Nyisd meg újra | Az új verzió fut, a napló érintetlen |

## 10a. Adatbiztonság, vízhozam, hivatalos napló

| # | Lépés | Várt eredmény |
|---|---|---|
| 10a.1 | Rögzíts egy fogást, zárd be az appot a listából, nyisd újra | A fogás megvan (a belső tartalék-másolat is frissült) |
| 10a.2 | 3+ fogás, heti mentés nélkül: Kezdőlap | Figyelmeztető kártya: „A N fogásod csak ezen a telefonon van”; „Heti mentés bekapcsolása” mappát kér |
| 10a.3 | Heti mentés bekapcsolva | A figyelmeztetés eltűnik |
| 10a.4 | Kezdőlap → Időjárás (Szeged) | „Víz … m³/s” és irány (árad / stagnál / apad); a „Részletek” magyarázata leírja |
| 10a.5 | Régi fogás kártyája (néhány perc internet után) | „Víz” sor a fogás napjának vízhozamával |
| 10a.6 | Statisztika → Hivatalos fogási napló, lenyitva | Az elvitt halak naponta; jelöletlen fogásoknál „Elvittem / Elengedtem”; víztérkód helyenként megmarad |
| 10a.7 | „Összesítő másolása”, majd beillesztés egy jegyzetbe | Soronként: dátum, víztérkód, halfaj, db, kg, a végén összesítő |
| 10a.8 | Profil → Bejelentkezés Google-fiókkal (Google Cloud beállítva) | Fiókválasztó, engedélykérés; utána név és e-mail, „Feltöltés a Drive-ra…”, majd „Minden fent van” |
| 10a.9 | drive.google.com → Kapás mentés mappa | Benne a `fogasnaplo.json`, a fotók, a videók (wifin) és az előnézetek |
| 10a.10 | App törlése, újratelepítés, bejelentkezés ugyanazzal a fiókkal | Magától letölti, rákérdez, és minden fogás, fotó és videó visszajön |
| 10a.11 | Mobilneten új videós fogás | „1 videó wifire vár”; wifin (vagy a kapcsolóval) felmegy |

## 10c. Kezdőképernyő-widget

| # | Lépés | Várt eredmény |
|---|---|---|
| 10c.1 | Kezdőképernyő → hosszan nyomni → Modulok / Widgetek → Kapás – horgászidő | Zöld kártya: „Horgászidő ma · Szeged”, értékelés pöttyökkel, esti rablás ideje, 2 „+ hal” és „Megnyitás” gomb |
| 10c.2 | „+ Balin” a widgeten | Az app megnyílik, a fogás rögzül |
| 10c.3 | „Megnyitás” a widgeten | Az app a Kezdőlapon nyílik, új fogás nem jön létre |
| 10c.4 | Másnap (az app megnyitása nélkül) | A widget a másnapi értékelést mutatja |

## 10d. Okos értesítés, érzés, helyek

| # | Lépés | Várt eredmény |
|---|---|---|
| 10d.1 | Profil → Értesítések → Jó horgászidő bekapcsolása, időpont | „Következő: …” sor; jó napon a választott időben értesítés okokkal és csalival |
| 10d.2 | Fogás mentése, törlése | Rövid rezgés (ha a telefonon be van kapcsolva az érintési visszajelzés) |
| 10d.3 | Egy fajnál a rekordnál nagyobb hossz mentése | Konfetti és „Új rekord!” |
| 10d.4 | Fogások lista: elem húzása jobbra / balra | Jobbra: szerkesztő; balra: törlés, a sávon „Visszavonás” |
| 10d.5 | Térkép fül → Helyeim (2+ alkalom egy helyen) | Kártyánként mai értékelés, legjobb órák, fogások, legjobb csali; „Megnézem a térképen” |
| 10d.6 | Kezdőlap → Ma neked | A ma legjobb helyed, órákkal; „Megnézem a térképen” a Térkép fülön arra a helyre áll |

## 10e. Állandó kártya

- [ ] Profil → Értesítések → **Állandó kártya** be (Android 13+ engedélyt kér) → az értesítési sávban: „Horgászidő ma: … ●●●○○”, esti rablás, hely.
- [ ] Lenyitva: „Holnap: …”, gombok: „+ hal” ×2 (a gyakori halaid): az app megnyílik, a fogás rögzül. Magára a kártyára koppintva csak az app nyílik meg.
- [ ] Zárolt képernyőn is látszik; nem csörög, nem rezeg.
- [ ] Telefon újraindítása után app-megnyitás nélkül is visszajön; éjfél után magától a következő napot mutatja.
- [ ] Kikapcsolva azonnal eltűnik.

## 10. Teljesítmény és stabilitás

- [ ] 100+ fogással (importálva) a lista és a statisztika folyamatosan görgethető.
- [ ] Néhány perc használat után az app nem melegszik, nem fogy gyorsan az akksi.
- [ ] A telefon másik alkalmazásba váltás és visszaváltás után a nyitott szerkesztő (és a beírt szöveg) megmarad.
- [ ] Nincs vízszintes elcsúszás kis (360 px) és nagy (412 px) képernyőn.

## 10f. Mire menj? és vizek

- [ ] Kezdőlap → **Mire menj?**: a Tisza – Szeged rablói rangsorban, mindegyiknél a legjobb 2 óra, a top 3-nál a saját csalijaid közül 3.
- [ ] Víz átállítása (pl. Duna – Baja) → az Időjárás helye Baja lesz, a Halfajok „Víz” választója Duna; visszaállítás Tisza – Szegedre.
- [ ] Nagy szeles napon (30+ km/h) a horgászidő és a halak szintje is láthatóan gyengébb, az indoklásban ott a szél.
- [ ] A „Mire menj?”-ben a „Holnap”-ra koppintva felül az Időjárás is holnapra vált („Horgászidő holnap”), és a „Mivel horgássz?” is.
- [ ] „A nap legjobbja” panel: hely, hal, 3 csali a fotójával (a Csalitárban fotózott csalinál a kép látszik).
- [ ] Egy halra „Részletek a csaliajánlóban” → a „Mivel horgássz?” arra a halra, napra és napszakra áll.

## 10g. Személyre szabás

- [ ] Kezdőlap alján „Kezdőlap testreszabása”: egy kártyát feljebb viszel, egyet elrejtesz → bezárás után így látszik, az app újraindítása után is.
- [ ] Gyorselérés: a Kezdőlap tetején a gombok működnek egy kézzel (Statisztika, Csaliajánló, Fogás utólag); új gomb felvétele és levétele.
- [ ] „Alapértelmezett” → visszajön az eredeti sorrend.
- [ ] Profil → Megjelenés: Világos / Sötét / Automatikus; a rendszersáv színe is vált.
- [ ] Hangsúlyszín (pl. Kék): az értékelés pöttyei, a rekord, a narancs kiemelések kékek lesznek; világos és sötét módban is jól olvasható.
- [ ] Betűméret „Legnagyobb”: minden fül olvasható, semmi nem lóg ki oldalra (a fejléc mérete marad).
- [ ] Animációk csökkentése: fülváltáskor nincs beúszás, témaváltáskor nincs kör.
- [ ] Adatvédelem → „Hely rögzítése gyors fogásnál” ki → a + gombos fogásnál nem kér helyet, a fogás hely nélkül mentődik.
- [ ] Első indítás (app adatainak törlése után): halak → vizek (★ az első) → megjelenés → Google → értesítés → bemutató; „Bemutató átugrása” bármelyik lépésnél bezár.

## 10h. Horgászasszisztens (profil, magyarázat, visszajelzés)

- [ ] Profil → Horgászprofilom: tapasztalat, kedvenc hal, módszer, csali, napszak, napok beállítása → az app újraindítása után is megvan.
- [ ] Kezdőlap „Mire menj?”: a top 3 halnál „Miért ezt ajánlom?” → hal, csali, „Mire alapoztam?” (víz, becsült vízhő, időjárás, vízhozam, saját fogások) és bizonyosság.
- [ ] Repülő üzemmódban (nincs időjárás): a magyarázat azt írja, hogy nincs betöltve, és a kártyán „bizonyosság: alacsony” pirula látszik.
- [ ] „Nem” egy halnál → hátrébb kerül, az indoka is látszik; a toast „Preferenciák” gombja a profilhoz visz; újra „Nem” → visszavonva.
- [ ] Csaliajánlóban egy csalira „Igen” → a csali előrébb kerül annál a halnál (más halnál nem).
- [ ] Cél: „Süllő legalább 70 cm” és „idén 10 fogás” → a haladás a naplódból jön; a süllőnél az ajánló megemlíti a célt.
- [ ] Csak „Hétvégén” kijelölve: a „Jó horgászidő” értesítés hétköznapra nem jön.

## 10i. A vízparton: gyors és pontos napló

- [ ] ＋ → hal → „Kihagyás” → lent a sávon **„Még egy ugyanilyen”** → új fogás ugyanazzal a csalival és hellyel, a mostani idővel; a „Visszavonás” leveszi. A sáv nem takarja el a ＋ gombot.
- [ ] Törölj egy próbafogást, és rögtön nyiss meg egy másikat: a „Fogás törölve | Visszavonás” sáv a képernyő tetejére kerül, a kártya minden gombja megnyomható, és a „Visszavonás” onnan is működik.
- [ ] Gyors dupla koppintás a „Még egy ugyanilyen”-re: egy új fogás lesz, nem tűnik el.
- [ ] ＋ lap teteje és a mai fogás kártyája: ott is van „Még egy ugyanilyen”; a tegnapi fogásnál nincs.
- [ ] Profil → Csalitáram → egy csali neve → **„Elfogyott (beszakadt, elveszett)”** → „Beszerzendő (1)” felül, a „Mivel horgássz?” és a ＋ lap nem kínálja; „Megvettem” → újra kínálja.
- [ ] Napló → **„+ Üres nap”** → mai nap, hely → a listában szaggatott keretes sor az időjárással; fogásos napra nem engedi, és megírja, miért; × → „Visszavonás” visszahozza.
- [ ] Kezdőlap → A nap legjobbja: ha van elég időjárásos fogásod, alul **„Hasonló napok a naplódban”**; a „Miért ezt ajánlom?” megmondja, mit hasonlít össze. Egy ismert napot ellenőrizz fejben.
- [ ] Kezdőlap → „Mire menj?” → **„Megmérted? Írd be”** → pl. 4,5 → a sor a mérésedet írja („a mérésed (4,5 °C, ma) alapján”); másik vízre váltva becslés; „Új mérés” → „Mérés törlése” → újra becslés.
- [ ] Napló → „+ Fogás utólag” → Galéria → egy régi, a telefonnal készült fotó → **„A kép ideje: … Ezt állítsam be?”** → „Beállítom” → a dátum és az idő átíródik. Üzenetben kapott képnél (nincs dátuma) nem kérdez.

## 10j. E-napló híd

**A hivatalos e-naplóba tesztfogást beírni tilos.** A gombok csak megnyitják a HORGÁSZ appot.

- [ ] Profil → Hivatalos naplóm → **E-napló** → ＋ lap alján: „E-napló: elindítottad ma a horgászatot?”
- [ ] ＋ → Süllő → „Elvittem” → „Írd be most az e-naplóba is” → **HORGÁSZ app megnyitása** → a telepített HORGÁSZ app nyílik meg; visszalépve a szerkesztő ugyanott tart.
- [ ] Olyan telefonon, ahol nincs HORGÁSZ app: a Play Áruházban az oldala nyílik meg, és az a MOHOSZ appja.
- [ ] Napló → Statisztika → Hivatalos fogási napló: „Egyezik az e-naplóddal?”; **Papír**-ra váltva a táblázat visszajön, a süllő alatt a fogás idejével.
- [ ] A választást újra megkoppintva törlöd → sehol nincs e-naplós üzenet.

## 10k. Friss fogás és hivatalos napló röviden

- [ ] ＋ → hal → felül: hossz, súly, a hal sorsa, fotó; görgetés nélkül elérhető a „Mentés”. „Több adat” → halfaj, idő, csali, hely, megjegyzés.
- [ ] Friss fogásnál hossz beírása → „Több adat” → megjegyzés → fotó a kamerával → visszatéréskor minden ott van, a „Több adat” nyitva maradt → „Mentés”.
- [ ] Félrenyomott hal: ＋ → hal → „Fogás törlése” → a fogás eltűnik, a sávon visszavonható.
- [ ] Napló → Statisztika → Hivatalos fogási napló: röviden az összesítés és a hiányok; lenyitva a sorok, a víztérkódok és a jelöletlen fogások. „Elvittem” után nyitva marad.

## 10l. Napló régi fotókból

- [ ] Napló → „+ Fotókból” → a galériában több kép kijelölése → képenként a kép saját napja és órája látszik, a legrégebbivel kezdve.
- [ ] Hal gombja → a következő képre lép; „Ugyanaz a hal” → két kép egy fogás; „Kihagyom” → nem kerül a naplóba. A végén összesítő → „Mentés” → a fogások a saját évükben vannak, a galériában minden kép megmaradt.
- [ ] Üzenetben kapott kép (nincs benne dátum) → napot kér, nap nélkül nem lép tovább; a fogás időpont nélkül kerül be.
- [ ] A harmadik képnél zárd be az appot a legutóbbi appok közül → újranyitva ott folytatja. Vissza gomb → rákérdez, mielőtt eldobná.

## 10m. Papírjaim, Tavaly ilyenkor

- [ ] Profil → Papírjaim → „Papír felvétele” → fajta, víz, holnapi nap → „Mentés” → a Kezdőlap tetején „holnap jár le”; „Értem” után eltűnik.
- [ ] Bekapcsolt értesítéssel ugyanez → aznap este 18 órakor értesítés jön a lejáratról (ha 18 óra előtt vetted fel).
- [ ] „Megújítottam” → új dátum → a figyelmeztetés eltűnik. Törlés → „Visszavonás” visszahozza.
- [ ] Ha tavaly ezen a héten volt fogásod: a Kezdőlapon „Tavaly ilyenkor”; koppintásra a Napló arra a hónapra nyílik.

## 11. Közösség (ha a Supabase be van állítva)
- [ ] Profil → Közösségi fiók → **Vized, vízszakaszod** → mentés után a Kezdőlap „Mire menj?” is arra áll; a profilodon látszik.

- [ ] Profil → Közösségi fiók → **Profilkép**: galériából kép → a kör alakú avatarban megjelenik, a feedben a bejegyzéseid mellett is.
- [ ] Közösség → Csoportok → **Új csoport** → létrejön, tagja vagy; „Csoport törlése” megerősítés után eltűnik.
- [ ] Közösség → csengő → egy hozzászólásról szóló értesítés → **a bejegyzés és a hozzászólásai** nyílnak meg (nem a másik profilja); a Vissza gomb az értesítésekhez visz.
- [ ] Bejegyzés → hozzászólások → a saját hozzászólásodnál **„Törlés” → „Igen, törlöm”** → eltűnik, a számláló csökken.
- [ ] Profil → Közösségi fiók → **Adataim letöltése** → a telefon megkérdezi, hová mentse; a fájl megnyitható.
- [ ] Hagyd nyitva a Közösséget több mint egy óráig (vagy csukd be, és nyisd meg később) → a képek akkor is megjelennek, és nem léptet ki.
- [ ] Két telefon ugyanazzal a fiókkal: az egyiken „Kijelentkezés” → a másikon bent maradsz.
- [ ] Profil → **Értesítés a telefonra** be (Android 13+ engedélyt kér) → zárd be az appot; egy másik fiókkal kedveld egy bejegyzésedet →
  legfeljebb ~3 órán belül értesítés jön; rákoppintva a Közösség értesítései nyílnak. Kijelentkezés után nem jön több.
- [ ] Gyorsrögzítés idegen indítóval nem ment: (fejlesztői ellenőrzés) `adb shell am start -a hu.fogasnaplo.app.QUICK --es sp <id>` → csak a szerkesztő nyílik.

## Eredmény rögzítése

| Telefon (típus, Android) | Verzió | Dátum | Kiesett pontok | Megjegyzés |
|---|---|---|---|---|
|  |  |  |  |  |
|  |  |  |  |  |

**A zárt tesztbe csak akkor menj, ha:** az 1–6. szakasz minden pontja rendben van legalább két telefonon, és a 7–10. szakaszban nincs
súlyos hiba (összeomlás, adatvesztés, nem megnyíló képernyő).
