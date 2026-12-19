# Kapás – kiadás a Google Play Áruházba, lépésről lépésre

A szövegek és válaszok a `play-aruhaz.md`-ben, a képek a `kepek/` mappában vannak. Ez a lap a sorrendet mutatja.

## 0a. Mielőtt bármit kiadsz (egyszer, ellenőrző lista)

1. **Tesztelés valódi telefonon:** `store/TELEFONOS-TESZT.md`, az 1–6. szakasz minden pontja rendben, legalább két telefonon.
2. **Visszajelzési cím:** `app/src/main/assets/index.html`, a `const FEEDBACK_EMAIL="";` sorba írd be a saját e-mail-címed. A Beállítások
   „Visszajelzés küldése” gombja erre küld, előre kitöltött levéllel (verzió, build-azonosító, képernyőméret, a telefon azonosítója; a naplód,
   a helyed és a fotóid nincsenek benne). A kiadási workflow **megáll**, ha ez üres.
3. **Adatvédelmi oldal:** `docs/adatvedelem.html`, a `[ide jön a fejlesztői e-mail-cím]` helyére ugyanazt az e-mail-címet, a
   `[ide jön a fejlesztő neve, …]` helyére pedig a fejlesztő nevét pontosan úgy, ahogy a Play Console-ban szerepel (a Play ellenőrzi, hogy a tájékoztató
   ugyanazt nevezi-e meg). `docs/fiok-torles.html`: ugyanaz az e-mail-cím. A kiadási workflow mindhármat ellenőrzi.
4. A tesztek zöldek (`cd tests && npm test`), a CI is zöld az ágon.
5. **Google-bejelentkezés:** `store/GOOGLE-BEJELENTKEZES.md` – Google Cloud-projekt, Drive API, hozzájárulási képernyő („In production”),
   Android OAuth-kliens a valódi app SHA-1-ével (és a Play app-aláíró kulcséval, ha az más). Enélkül a bejelentkezés gomb hibát ír.

## 0. Ami kell hozzá

- **Google Play Console fejlesztői fiók**: <https://play.google.com/console/signup>. Egyszeri díj (25 USD), személyazonosság-ellenőrzés,
  és egy Android-telefon, amin a Play Console appal igazolod a fiókot. Ez néhány napig tarthat, ezért érdemes most elindítani.
- **Az aláíró kulcsod**: `fogasnaplo.keystore` és a jelszava (`keystore-jelszo.txt`). Ezzel van aláírva a telefonodon lévő valódi Kapás.
  **Ezt soha ne töltsd fel a repóba**, és tarts róla biztonsági másolatot (pl. jelszókezelőben vagy pendrive-on).

## 1. A kulcs a GitHubra, titkosan (egyszer kell)

A kiadási build a GitHubon fut, és a kulcsot a repó titkos változóiból (Secrets) olvassa. A kulcs így sosem kerül a kódba.

1. Gépen, ahol a kulcs van: `base64 -w0 fogasnaplo.keystore > kulcs.txt` (Windows PowerShell:
   `[Convert]::ToBase64String([IO.File]::ReadAllBytes("fogasnaplo.keystore")) > kulcs.txt`).
2. GitHub → a repó → **Settings → Secrets and variables → Actions → New repository secret**:
   - `FOGASNAPLO_KEYSTORE_B64` = a `kulcs.txt` tartalma
   - `FOGASNAPLO_KEYSTORE_PASS` = a kulcs jelszava
3. Töröld a `kulcs.txt`-t.

## 1b. A tesztapp kulcsa (egyszer kell, a telefonos tesztapp frissüléséhez)

A tesztapp (`hu.fogasnaplo.app.teszt`) egy csak CI-s kulccsal van aláírva. Ha ez a kulcs megváltozik, az Android nem engedi ráfrissíteni a
telefonon lévő tesztappra (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`). Hogy mindig ugyanaz maradjon, egy jelmondatból készül:

1. GitHub → a repó → **Settings → Secrets and variables → Actions → New repository secret**
   - név: `FOGASNAPLO_TESZT_SEED`
   - érték: egy általad kitalált, legalább 12 karakteres jelmondat (pl. négy-öt szó). Tedd el a jelszókezelődbe.
2. Actions → **CI** → a legutóbbi futás → **Re-run all jobs** (vagy egy új push). Ettől kezdve a tesztapp kulcsa ebből jön, és soha nem változik.
3. A telefonon **egyszer** újra kell telepíteni a tesztappot: tesztapp → Beállítások → **Mentés most** (ZIP), a tesztapp törlése,
   az új `Fogasnaplo-TESZT.apk` telepítése a Releases oldalról, végül Beállítások → **Visszaállítás**.

Secret nélkül a CI a kulcsot az Actions cache-ben tartja, amit a GitHub 7 nap tétlenség után töröl; ilyenkor a tesztapp sávja szól, hogy újratelepítés kell.
A valódi app (`hu.fogasnaplo.app`) kulcsát ez nem érinti.

## 2. Adatvédelmi oldal (a Play kötelezően kéri)

1. A `docs/adatvedelem.html` végén a `[ide jön a fejlesztői e-mail-cím]` helyére írd be azt az e-mail-címet, amit a Play Console-ban is
   kapcsolattartónak adsz meg.
2. GitHub → a repó → **Settings → Pages** → Source: **Deploy from a branch**, Branch: `fejlesztesek` (vagy `main`), mappa: **/docs** → Save.
3. Pár perc múlva él: `https://levi20003.github.io/Kap-s-/adatvedelem.html`. Ezt add meg a Play Console-ban adatvédelmi URL-nek.

## 3. A Play-be feltölthető csomag (AAB)

0. **A workflow-nak az alapértelmezett ágon (`main`) is ott kell lennie**, különben a GitHub nem kínálja fel a „Run workflow” gombot.
   2026. 12. 19-én a `main` 87 committal le volt maradva, és egyetlen workflow sem volt rajta: előbb a `fejlesztesek` ágat be kell olvasztani a `main`-be
   (vagy a repó alapértelmezett ágát `fejlesztesek`-re állítani: Settings → General → Default branch).
1. GitHub → **Actions → „Kiadás (Play Áruház)” → Run workflow**.
2. `versionCode`: **10** (minden kiadásnál nagyobb szám kell; a mostani valódi app 9-es), `versionName`: pl. **2.0**.
3. A futás végén az **Artifacts** alatt: `Kapas-2.0.aab` (ezt töltöd fel a Play-be) és `Kapas-2.0.apk` (ugyanez, közvetlen telepítéshez).

A build ellenőrzi, hogy a csomag a valódi `hu.fogasnaplo.app`, targetSdk 36, és nincs benne a tesztapp frissítő-engedélye.

## 4. Az app létrehozása a Play Console-ban

**Alkalmazás létrehozása**: név `Kapás – horgász fogásnapló`, alapértelmezett nyelv **magyar**, Alkalmazás, Ingyenes.

**⚠️ Aláírás (PEPK) – fontos a telefonodon lévő adataid miatt.** A Play alapból saját kulccsal írja alá az appot, és akkor a Play-es verzió nem tud
ráfrissülni a telefonodon lévő Kapásra (csak törlés után telepíthető, ami az adatokat is törli). Két megoldás:
- **Ajánlott:** az első feltöltésnél a „Play-alkalmazásaláírás” résznél válaszd: *Kulcs exportálása és feltöltése Java-kulcstárból*.
  A Console ilyenkor letölthetővé teszi a `pepk.jar` eszközt és egy `encryption_public_key.pem` titkosító kulcsot. Futtasd a saját gépeden, ahol a kulcsod van:

  ```
  java -jar pepk.jar --keystore=fogasnaplo.keystore --alias=fogasnaplo --output=kapas-kulcs.zip \
       --include-cert --rsa-aes-encryption --encryption-key-path=encryption_public_key.pem
  ```

  (a jelszavakat az eszköz kérdezi; a kulcstár jelszava a `keystore-jelszo.txt`-ben van). A keletkező `kapas-kulcs.zip`-et töltsd fel a Console-ban.
  Ez a fájl a titkosított kulcsod: nem kerül a repóba, a feltöltés után töröld. Így a Play a te mostani kulcsoddal ír alá,
  és a telefonodon lévő app adatostul frissíthető marad. Az eljárás egyszeri és **nem visszavonható**, ezért előtte csinálj mentést (6.6 pont).
- Vagy: a Play-es telepítés előtt a régi appban **Mentés most** (ZIP), töröld a régit, telepítsd a Play-ből, majd **Visszaállítás**.

**Az alkalmazás beállítása** (Irányítópult → feladatlista), a válaszok a `play-aruhaz.md`-ben:
- Adatvédelmi irányelvek URL-je (2. lépés)
- Alkalmazás-hozzáférés: minden funkció elérhető különleges hozzáférés nélkül
- Hirdetések: nincsenek
- Tartalom-besorolás (IARC kérdőív)
- Célközönség: 13 év felett
- Adatbiztonság (Data safety)
- Kormányzati / pénzügyi / egészségügyi app: nem

**Fő áruházi adatlap**: név, rövid és teljes leírás a `play-aruhaz.md`-ből; ikon `kepek/ikon-512.png`, kiemelt grafika
`kepek/kiemelt-grafika.png`, telefonos képernyőképek `kepek/kepernyo-1…8.png`. Kategória: Sport.

## 5. Zárt tesztelés (új személyes fiókoknál kötelező)

A 2023 novembere után nyitott személyes fejlesztői fiókoknál az éles kiadás előtt **legalább 12 tesztelőnek 14 egymást követő napig**
be kell lépnie a zárt tesztbe. Utána kérhetsz hozzáférést az éles kiadáshoz.

1. **Tesztelés → Zárt tesztelés → Új verzió**: töltsd fel a `.aab`-t, „Újdonságok” szöveg a `play-aruhaz.md`-ből.
2. Tesztelők: hozz létre egy listát a Gmail-címükkel (horgásztársak, család, egy horgászcsoport tagjai), és küldd el nekik a csatlakozási linket.
3. Kérd meg őket, hogy a 14 nap alatt tényleg használják (rögzítsenek egy-két fogást), és ha van, írjanak visszajelzést.
4. 14 nap után: **Irányítópult → Hozzáférés kérése az éles verzióhoz**. Pár kérdésre kell válaszolni a tesztelésről.

## 6. Éles kiadás, fokozatos bevezetéssel

1. **Mielőtt feltöltöd az AAB-t, ellenőrizd:** a GitHub Actions kiadási futása zöld, az artifact `Kapas-<verzió>.aab`. Ha magadnál akarod ellenőrizni:
   `java -jar bundletool.jar validate --bundle=Kapas-2.0.aab`, majd
   `java -jar bundletool.jar build-apks --bundle=Kapas-2.0.aab --output=check.apks --mode=universal --ks=fogasnaplo.keystore --ks-key-alias=fogasnaplo`
   (a `check.apks` egy zip, benne a `universal.apk`, ami telepíthető egy telefonra). A CI ugyanezt minden pushnál elvégzi.
2. **Éles → Új verzió** → töltsd fel az `.aab`-t → országok: Magyarország (később bővíthető) → „Újdonságok” szöveg a `play-aruhaz.md`-ből.
3. **Fokozatos bevezetés (staged rollout):** a kiadásnál add meg a százalékot, és lépj sorban: **10% → 25% → 50% → 100%**. Minden lépés között
   nézd meg a Play Console **Android vitals** részét (összeomlási arány, ANR) és az értékeléseket néhány napig. Ha összeomlás-hullám van,
   a **Kiadás leállítása** gombbal megáll, a javított verzió új versionCode-dal megy tovább.
4. Az első ellenőrzés általában néhány nap; a bevezetés a jóváhagyás után indul.

## Később: frissítés

Actions → „Kiadás (Play Áruház)” → nagyobb `versionCode` (11, 12, …) → az új `.aab` a Play Console-ba → Éles → Új verzió.

## Tesztapp és valódi app

A tesztapp (`hu.fogasnaplo.app.teszt`) marad, ahogy van: a GitHubról frissül magától, a valódi mellé települ, és soha nem kerül a Play-be.
