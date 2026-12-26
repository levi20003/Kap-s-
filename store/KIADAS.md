# Kapás – kiadás a Google Play Áruházba, lépésről lépésre

A szövegek és válaszok a `play-aruhaz.md`-ben, a képek a `kepek/` mappában vannak. Ez a lap a sorrendet mutatja.

## 0a. Mielőtt bármit kiadsz (egyszer, ellenőrző lista)

1. **Tesztelés valódi telefonon:** `store/TELEFONOS-TESZT.md`, az 1–6. szakasz minden pontja rendben, legalább két telefonon.
2. ✅ **Visszajelzési cím** (2026. 12. 20.): `app/src/main/assets/index.html`, `FEEDBACK_EMAIL` kitöltve. A Profil
   „Visszajelzés küldése” gombja erre küld, előre kitöltött levéllel (verzió, build-azonosító, képernyőméret, a telefon azonosítója; a naplód,
   a helyed és a fotóid nincsenek benne). A kiadási workflow **megáll**, ha ez üres.
3. ✅ **Adatvédelmi oldal** (2026. 12. 20.): a kapcsolattartó e-mail-cím a `docs/adatvedelem.html`-ben és a `docs/fiok-torles.html`-ben kitöltve
   (ugyanaz, mint a visszajelzési cím), az adatkezelő teljes névvel (Paulik Levente), az áruházi név „Kapás”. A Play Console-ban a fejlesztői
   megjelenítési név legyen **Kapás**, a nyilvános kapcsolattartó e-mail ugyanaz a cím.
4. A tesztek zöldek (`cd tests && npm test`), a CI is zöld az ágon.
5. **Google-bejelentkezés:** `store/GOOGLE-BEJELENTKEZES.md` – Google Cloud-projekt, Drive API, hozzájárulási képernyő („In production”),
   Android OAuth-kliens a valódi app SHA-1-ével (és a Play app-aláíró kulcséval, ha az más). Enélkül a bejelentkezés gomb hibát ír.

## 0. Ami kell hozzá

- **Google Play Console fejlesztői fiók**: <https://play.google.com/console/signup>. Egyszeri díj (25 USD), személyazonosság-ellenőrzés,
  és egy Android-telefon, amin a Play Console appal igazolod a fiókot. Ez néhány napig tarthat, ezért érdemes most elindítani.
- **Az aláíró kulcsod**: `fogasnaplo.keystore` és a jelszava (`keystore-jelszo.txt`). Ezzel van aláírva a telefonodon lévő valódi Kapás.
  A kulcsot és a jelszavát soha ne küldd el csetben vagy e-mailben, senkinek.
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
3. A telefonon **egyszer** újra kell telepíteni a tesztappot: tesztapp → Profil → **Mentés fájlba** (ZIP; az 1083-as és régebbi buildekben „Mentés most”), a tesztapp törlése,
   az új `Fogasnaplo-TESZT.apk` telepítése a Releases oldalról, végül Profil → **Visszaállítás**.

Secret nélkül a CI a kulcsot az Actions cache-ben tartja, amit a GitHub 7 nap tétlenség után töröl; ilyenkor a tesztapp sávja szól, hogy újratelepítés kell.
A valódi app (`hu.fogasnaplo.app`) kulcsát ez nem érinti.

## 2. Adatvédelmi oldal (a Play kötelezően kéri)

1. ✅ A `docs/adatvedelem.html` kapcsolattartó e-mail-címe kitöltve; a Play Console-ban ugyanezt add meg kapcsolattartónak.
2. ✅ (2026. 12. 22., forrás: `fejlesztesek` / `/docs`) GitHub → a repó → **Settings → Pages** → Source: **Deploy from a branch**, Branch: `fejlesztesek` (vagy `main`), mappa: **/docs** → Save.
3. ✅ Él: `https://levi20003.github.io/Kap-s-/adatvedelem.html`. Ezt add meg a Play Console-ban adatvédelmi URL-nek.

## 3. A Play-be feltölthető csomag (AAB)

0. ✅ **A workflow-nak az alapértelmezett ágon kell lennie**, különben a GitHub nem kínálja fel a „Run workflow” gombot.
   2026. 12. 22. óta az alapértelmezett ág a `fejlesztesek` (Settings → General → Default branch), a „Kiadás (Play Áruház)” azóta megjelenik az Actions alatt.
   A `main` a régi 1.4-es állapot, nem kell vele foglalkozni.
1. **Próbacsomag** (egyszer kell, a kulcs ellenőrzéséhez): GitHub → **Actions → „Kiadás (Play Áruház)” → Run workflow**, `versionCode`: **10** (a mostani valódi app 9-es),
   `versionName`: pl. **2.0**, a telefonos teszt négyzete üresen. Az **Artifacts** alatt `Kapas-2.0-PROBA-ne-toltsd-fel` lesz.
2. **Ez a jó kulcs?** A telefonodon lévő valódi Kapásban **Mentés most** (az új verzióban „Mentés fájlba”), a fájlt másold le a telefonról. Aztán telepítsd rá a próbacsomag `.apk`-ját:
   - ráfrissül, és a naplód megvan → ez a jó kulcs. A futás összefoglalójában ott a kulcs 64 jegyű ujjlenyomata: ez kerüljön a `store/alairokulcs-sha256.txt` végére.
   - „az alkalmazás nincs telepítve” (ütközik egy meglévő csomaggal) → más kulcs van a GitHubon. **Ne töröld a régi appot**, és ne tölts fel semmit a Play-be.
3. **Végleges csomag**, ha a `TELEFONOS-TESZT.md` 1–6. szakasza két telefonon rendben volt: ugyanez a futtatás **nagyobb** számmal (a próba után **11**), a négyzet bejelölve.
   A `Kapas-2.0-play` csomagban a `.aab`-t töltöd fel a Play-be, a `.apk` ugyanez, közvetlen telepítéshez.

Mit ellenőriz magától, és mikor áll meg (`tools/kiadas-ellenorzes.sh`):

| Mit | Ha nem stimmel |
|---|---|
| Az alapértelmezett ágról indul, a `versionCode` nagyobb az előző kiadásénál (minden Play-be való csomag forrása `kiadas-<szám>` jelet kap) | megáll, mielőtt bármit építene |
| Az összes teszt lefut pontosan ezen a forráson | megáll |
| A csomagoló eszköz (bundletool) az, aminek lennie kell | megáll |
| Csomagnév, verzió, targetSdk 36, név; nem hibakereshető, nincs benne a tesztapp önfrissítője, minden kódfájl benne van | megáll |
| A rögzített kulccsal készült | más kulcsnál megáll; amíg nincs rögzített kulcs, csak próbacsomag készül |
| Be van jelölve a telefonos teszt | nélküle csak próbacsomag készül |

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
- Vagy: a Play-es telepítés előtt a régi appban **Mentés most** (az új verzióban „Mentés fájlba”, ZIP), töröld a régit, telepítsd a Play-ből, majd **Visszaállítás**.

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

Actions → „Kiadás (Play Áruház)” → nagyobb `versionCode` (12, 13, …), a telefonos teszt után bejelölt négyzettel → az új `.aab` a Play Console-ba → Éles → Új verzió.

## Tesztapp és valódi app

A tesztapp (`hu.fogasnaplo.app.teszt`) marad, ahogy van: a GitHubról frissül magától, a valódi mellé települ, és soha nem kerül a Play-be.
