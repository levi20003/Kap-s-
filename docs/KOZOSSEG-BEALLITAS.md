# A Közösség bekapcsolása (a tulajdonos teendői)

Amíg ez nincs meg, az appban a Közösség fül nem is látszik (4 fül van), és az app semmit nem küld sehová. A napló mindkét esetben ugyanúgy működik.
Semmi nem fizetős ezekben a lépésekben; a Supabase ingyenes csomagja indulásnak elég. A keretek a supabase.com/pricing oldalon vannak, a regisztrációkor nézd meg.

## 1. Supabase-projekt
1. supabase.com → Sign up → **New project**.
   - Név: `kapas`. Régió: **Central EU (Frankfurt)**, az EU-s adatkezelés miatt.
   - Erős adatbázis-jelszó: jelszókezelőbe, ne a repóba.
2. **SQL Editor** → New query → futtasd sorban, egyenként a `supabase/migrations/` fájljait (teljes tartalom → Run):
   `0001_community.sql`, `0002_groups_avatars.sql`, `0003_home_water.sql`, `0004_image_visibility.sql`,
   `0005_community_social.sql`, `0006_community_engagement.sql`, `0007_community_fixes.sql`. Az app ehhez a hét migrációhoz készült: a 0005 nélkül a profil betöltése hibát ad.
   Ez létrehozza a táblákat, a jogosultsági szabályokat (RLS), a 10 alap-közösséget és a képtárolót; a 0004 nélkül
   minden bejelentkezett felhasználó minden képet olvashatna, a 0007 nélkül pedig bárki más nevében küldhetne értesítést, ezért **egyik se maradjon ki**.
   Később új migrációt csak a még nem futtatottakból kell.
   A Supabase alapból minden új táblára és függvényre jogot ad a felhasználóknak; a 0007 ezt kikapcsolja, és minden jogot név szerint oszt ki.
   Ha a felületen kézzel hozol létre táblát vagy függvényt, az app addig nem éri el, amíg egy új migráció jogot nem ad rá.
3. Ellenőrzés: **Table Editor** → minden tábla mellett „RLS enabled”.

## 2. Bejelentkezés e-mail-kóddal
1. **Authentication → Providers → Email**: Enable. A „Confirm email” maradhat bekapcsolva.
2. **Authentication → Email Templates → Magic Link**: a levél törzsébe kerüljön bele a 6 jegyű kód: `{{ .Token }}`.
   Magyar példa: „A Kapás belépési kódod: {{ .Token }} (10 percig érvényes)”.
3. **SMTP**: a Supabase beépített levélküldője csak próbára való (óránként néhány levél). Élesben: **Project Settings → Auth → SMTP**.
   Itt egy saját levélküldő kell, például a domained levelezője vagy egy ingyenes keretű levélküldő szolgáltatás; ez a te döntésed.
4. **Authentication → Rate Limits**: az alapértékek rendben vannak.

## 3. Az app beállítása
1. **Project Settings → API**: a „Project URL” és a **publishable / anon** kulcs.
   - Ez a kettő nyilvános, az appba kerül.
   - A **service_role** kulcsot soha ne másold be sehova: minden jogosultságot megkerül.
2. `app/src/main/assets/index.html` → `const SUPABASE_URL="",SUPABASE_ANON_KEY="";` → a két érték az idézőjelek közé.
3. A Content-Security-Policy már engedi a `https://*.supabase.co` címet, mást nem kell módosítani.
4. Tesztapp-build, aztán telefonon: Közösség fül → belépés → profil → bejegyzés → fogás megosztása (`store/TELEFONOS-TESZT.md`).

## 4. Az első admin
Belépés és profil után **SQL Editor**:
```sql
update public.profiles set role = 'admin' where username = 'a_te_felhasznaloneved';
```
Moderátort ezután az appból nem, csak SQL-ből vagy a `set_role` függvénnyel lehet kinevezni (admin hívhatja).

## 5. Publikálás előtt (kötelező)
- Felhasználási feltételek és adatkezelési tájékoztató a közösséggel kiegészítve (`docs/FELHASZNALASI-FELTETELEK-VAZLAT.md`, `docs/adatvedelem.html` közösségi rész). **Jogász nézze át.**
- Google Play → Data safety: a „Közösség” sor (`store/play-aruhaz.md`).
- Play-irányelv a felhasználói tartalomra (UGC): jelentés, letiltás, moderáció, és a feltételek elfogadása – ez az appban megvan; a moderátoroknak naponta át kell nézniük a jelentéseket.
- Legyen legalább két aktív moderátor (szabadság, betegség idejére is). A moderálás az appban: Profil → Moderálás.
- Az elrejtés okát a szerző a bejegyzésén látja (a Kapás moderátora, a csoport moderátora vagy jelentések), és azt is, hogy tévedésnél a „Visszajelzés küldése” gombbal írhat. Ezekre a levelekre valakinek válaszolnia kell.
- Fióktörlés: az appban van (Profil → Közösségi fiók törlése). A Play ezen felül egy **weboldalt** is kér, ahol app nélkül kérhető a törlés: ez a `docs/fiok-torles.html` (`https://levi20003.github.io/Kap-s-/fiok-torles.html`). A kapcsolattartó cím ki van töltve mindkét oldalon; ha megváltozik, mindkettőben és az appban (`FEEDBACK_EMAIL`) is cseréld, a teszt és a kiadási workflow figyeli.
