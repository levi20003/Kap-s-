# Kapás Közösség – backend-döntés és architektúra

## 1. Supabase vagy Firebase?

| Szempont | Supabase | Firebase |
|---|---|---|
| WebView-kompatibilitás | Sima HTTPS + JSON (PostgREST, Auth, Storage REST): `fetch`-csel hívható, SDK és új függőség nélkül | A JS SDK nagy, a WebView-ban `file://` alól a hitelesítés (redirect/popup) körülményes; natív SDK-hoz Gradle-függőségek kellenének, a projekt viszont Gradle nélkül épül |
| Hitelesítés | E-mail egyszer használatos kód (OTP), Google ID-token, Apple stb.; JWT, frissítő token | Hasonló kínálat; a WebView-ban a Google-belépés natív SDK-t igényel |
| Adatbázis | PostgreSQL: relációs adat (követés, kedvelés, hozzászólás, ranglista) természetes; tranzakciók, triggerek, nézetek | Firestore (dokumentum): számlálók, ranglisták, „követettek feedje” denormalizálást és Cloud Functions-t kíván |
| Jogosultság | **Row Level Security** az adatbázisban: a szabály ott van, ahol az adat; SQL-ben tesztelhető | Security Rules: jó, de külön nyelv, és a bonyolultabb lekérdezések (blokkolás, privát profil) nehezen fejezhetők ki |
| Képtárolás | Storage bucket RLS-szabályokkal (mappa = felhasználó-azonosító) | Cloud Storage; új projektnél a tárhelyhez fizetős (Blaze) csomag kellhet – a regisztrációkor ellenőrizendő |
| Költség, ingyenes csomag | Ingyenes csomag: kis adatbázis és tárhely, tétlen projekt egy hét után szünetel (a pontos keretek a supabase.com/pricing oldalon) | Spark csomag napi olvasás/írás-kerettel; a feed jellegű olvasás gyorsan fogyasztja |
| Skálázhatóság | Postgres-indexekkel és kurzoros lapozással jól skálázódik; később fizetős csomag | Nagyon jól skálázódik, de a költség az olvasások számával nő |
| Adatvédelem | EU-régió (pl. Frankfurt) választható; nyílt forrás, saját szerveren is futtatható | EU-régió választható; Google-szolgáltatás |
| Fejlesztési komplexitás | SQL-séma + RLS; a kliens vékony | Kevesebb SQL, több kliens- és függvénykód |

**Döntés: Supabase.** Indok: a WebView-ból függőség nélkül, sima `fetch`-csel elérhető; a közösségi adatok relációsak; a jogosultság az
adatbázisban, RLS-szel van, így a kliens nem tudja megkerülni; az EU-régió választható; és a séma itt, ebben a környezetben, valódi
PostgreSQL-en tesztelhető volt (lásd 5.).

## 2. Mi hol fut

```
Telefon (WebView)                                   Supabase (EU-régió)
 ├─ index.html: napló, offline, localStorage   ──X  (a napló SOHA nem megy fel magától)
 └─ community.js: Közösség fül          ── HTTPS ──►  Auth (e-mail kód) → JWT
                                                     PostgREST /rest/v1 → PostgreSQL + RLS
                                                     Storage /storage/v1 → post-images bucket (RLS)
```

- A napló offline marad, és nem függ a közösségtől. A közösség csak internettel működik; hálózat nélkül ezt írja ki.
- A kliensben csak a projekt URL-je és a **publikus (anon/publishable) kulcs** van. Ez a Supabase szerint nyilvános kulcs: magától
  semmihez nem ad jogot, mindent az RLS dönt el. **A service role kulcs soha nem kerül az appba vagy a repóba.**
- Ha a konfiguráció üres (`SUPABASE_URL`, `SUPABASE_ANON_KEY` az `index.html`-ben), a Közösség fül „még nincs bekapcsolva” állapotot mutat.
  Nincs bemutató- vagy álnév-adat.

## 3. Adatmodell (supabase/migrations)

| Tábla | Lényeg |
|---|---|
| `profiles` | felhasználónév (egyedi, 3–20 kisbetű/szám/_.), bemutatkozás, kedvenc módszer és fajok, privát profil, a fogások nyilvánossága, szerep (`user` / `moderator` / `admin`), tiltás vége, értesítési beállítások |
| `posts` | fajta (`catch`, `tip`, `gear`, `question`, `talk`), szöveg, legfeljebb 4 kép, opcionális fogásadat (`catch` jsonb, **koordináta nélkül**), csoport, rejtett/törölt állapot, kedvelés- és hozzászólás-számláló |
| `comments`, `likes`, `saves` | hozzászólás, kedvelés, mentés |
| `follows` | követés; privát profilnál `pending`, a tulajdonos fogadja el |
| `blocks` | letiltás: kölcsönösen elrejti a tartalmat |
| `communities`, `community_members` | csoportok (a hivatalosakat az admin hozza létre; saját csoportot bárki indíthat, legfeljebb hármat: `create_community`, `0002`), csoport-moderátorok |
| `reports` | jelentés bejegyzésre, hozzászólásra, profilra; moderátori állapot |
| `notifications` | új követő / kérelem, kedvelés, hozzászólás, követett új bejegyzése, meghívás, moderáció; triggerek írják |
| `leaderboard` (nézet) | csak moderátor által **ellenőrzött** fogás-bejegyzések (fotó + hossz kötelező), faj / időszak / módszer szerint szűrhető |

### Helyadatok
- A fogásadat (`posts.catch`) csak ezeket a kulcsokat fogadja el: `species, length_cm, weight_kg, date, lure, method, water, region, released`.
  `lat`, `lng`, `place`, `gps` és bármi más kulcs adatbázis-szinten tiltott (CHECK).
- A `water` szabad szöveges vízterület-név (pl. „Tisza”), a `region` megye/tájegység. Az app alapból egyiket sem küldi; a felhasználó külön kapcsolja be.

## 4. Biztonság

- **RLS minden táblán.** Olvasás: nem rejtett, nem törölt bejegyzés; a szerző nincs kitiltva; nincs kölcsönös blokkolás; privát
  profilnál csak elfogadott követő. Írás: csak a saját nevedben (`author_id = auth.uid()`), a szerep és a tiltás oszlopait nem írhatod.
- **Rate limit** triggerrel: percenként 5 bejegyzés / 20 hozzászólás / 60 kedvelés, óránként 10 jelentés; túllépésnél hibaüzenet.
- **Tartalomszűrés**: `banned_words` tábla (trágár és sértő szavak, a moderátor bővíti); tiltott szót tartalmazó szöveg nem menthető.
- **Kitiltott felhasználó** (`banned_until` a jövőben) nem írhat semmit, a tartalma rejtve.
- **Moderáció**: moderátor/admin elrejthet bejegyzést és hozzászólást, lezárhat jelentést, kitilthat, ellenőrzöttnek jelölhet rekordot
  (`moderate_*` függvények, szerep-ellenőrzéssel). Csoport-moderátor a saját csoportjában rejthet.
- **Fióktörlés**: `delete_my_account()` – a profil és minden tartalom törlődik (kaszkád); a kliens előtte a saját tárhelymappája **minden** fájlját törli (listázással: bejegyzésképek, profilképek, félbemaradt feltöltések), és ha ez nem sikerül, a fiókot sem törli. Ha mégis maradna fájl, a megmaradt fájlt a 0004 óta senki más nem olvashatja (semmi nem hivatkozik rá).
- **Adatvédelem és visszaélés (0005)**: a profil privát oszlopai (értesítési beállítás, tiltás) másnak nem olvashatók (oszloponkénti `select` jog, a sajátot a `my_settings()` adja);
  a `security definer` segédfüggvények (`is_blocked`, `can_see_author`, `can_see_post`, `can_see_image`) csak a hívóról válaszolnak (`asks_self`); a követési lista csak akkor látszik, ha mindkét fél látható;
  a fogás szöveges mezőiben sincs koordináta (`catch_values_ok`); legfeljebb 2 link, ismételt szöveg 10 percen belül nem, kedvelés-értesítés naponta egyszer; egy ember egyszer jelenthet egy tartalmat,
  3 különböző jelentőnél a tartalom a moderátori döntésig rejtve (`mod_queue()`, `review_target()`).
- **Javítások (0007)**: a jogok név szerint, teljes listával (a Supabase alapjogai nélkül is, velük is ugyanaz az eredmény); a belső függvényeket (köztük a `notify_user`-t) kérésből senki nem hívhatja;
  a feltöltés idejét a szerver adja; a rejtésnél látszik, ki rejtette el (`hidden_by`), és a csoportmoderátor csak azt hozhatja vissza, amit csoportmoderátor rejtett el; a szószűrő a profil szövegeire is fut;
  a csoport névsorát csak a tagok, a kedvelést csak a kedvelő látja; a moderátor neve az értesítésből nem derül ki; ugyanaz az értesítés naponta egyszer.
- **Adatexport**: `export_my_data()` – minden, ami a szerveren a felhasználóé (0007: mentések, letiltások, jelentések, értesítések, csoportok, kihívások is) JSON-ban; Androidon fájlba menthető.
- **Session**: Supabase JWT (1 óra) + egyszer használatos frissítő token, a WebView app-privát tárolójában; kijelentkezéskor a szerveren is visszavonva (csak ezé a telefoné).
  Egyszerre egy megújítás megy; a szerver túlterheltsége vagy a hálózat hibája nem léptet ki. Android-mentésből áttelepített telefonon újra be kell lépni.

## 5. Tesztelés

`tests/db/run.sh`: valódi PostgreSQL 16-on (helyben) a Supabase szerepkörei (`anon`, `authenticated`) és JWT-beállításai (`request.jwt.claims`)
utánzatával futtatja a migrációkat és a jogosultsági teszteket, kétszer: alapjogok nélkül és a Supabase alapjogaival. Ami nem fut itt: a Supabase Auth (e-mail kódküldés) és a Storage szolgáltatás –
ezek a tulajdonos saját projektjén próbálhatók ki (`docs/KOZOSSEG-BEALLITAS.md`).

## 6. Kliens

- `app/src/main/assets/community.js`, a Közösség fül első megnyitásakor töltődik be (mint a Leaflet).
- Feed fülek: Neked (követettek + a csoportjaid + népszerű), Követettek, Népszerű, Legújabb. Kurzoros lapozás (`created_at`, `id` alapján), 20-asával.
- Fogásmegosztás a napló fogásából: a felhasználó pipálja ki, mi legyen nyilvános; hely alapból kikapcsolva, és akkor is csak vízterület / megye.
- Minden más felhasználótól jövő szöveg `textContent`-ként kerül az oldalba (soha nem HTML), a CSP a távoli szkriptet tiltja.
