-- Tests of 0005 (private profile columns, helpers that answer only about the caller, follow lists, catch text values, spam limits,
-- one report per person, auto-hide after 3 reporters, the moderation queue, roles). Runs after rls.test.sql in the same database.
\set QUIET on
\set as1 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-000000000051","role":"authenticated"}'', false); set role authenticated;'
\set as2 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-000000000052","role":"authenticated"}'', false); set role authenticated;'
\set as3 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-000000000053","role":"authenticated"}'', false); set role authenticated;'
\set as4 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-000000000054","role":"authenticated"}'', false); set role authenticated;'
\set as5 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-000000000055","role":"authenticated"}'', false); set role authenticated;'
\set asmod 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000005ee","role":"authenticated"}'', false); set role authenticated;'
\set asadm 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000005ad","role":"authenticated"}'', false); set role authenticated;'
reset role;
-- s1 posts, s2 is blocked by s1, s3 has a private profile, s4 and s5 are ordinary users, smod a moderator, sadm an admin
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000051'), ('00000000-0000-0000-0000-000000000052'), ('00000000-0000-0000-0000-000000000053'),
  ('00000000-0000-0000-0000-000000000054'), ('00000000-0000-0000-0000-000000000055'), ('00000000-0000-0000-0000-0000000005ee'),
  ('00000000-0000-0000-0000-0000000005ad') on conflict do nothing;
insert into public.profiles (id, username, is_private, role) values
  ('00000000-0000-0000-0000-000000000051', 'szoc_egy', false, 'user'), ('00000000-0000-0000-0000-000000000052', 'szoc_ketto', false, 'user'),
  ('00000000-0000-0000-0000-000000000053', 'szoc_privat', true, 'user'), ('00000000-0000-0000-0000-000000000054', 'szoc_negy', false, 'user'),
  ('00000000-0000-0000-0000-000000000055', 'szoc_ot', false, 'user'), ('00000000-0000-0000-0000-0000000005ee', 'szoc_mod', false, 'moderator'),
  ('00000000-0000-0000-0000-0000000005ad', 'szoc_admin', false, 'admin');

-- ---------- private profile columns ----------
:as2
select test.refused($$select notify from public.profiles where id = '00000000-0000-0000-0000-000000000051'$$, 'profil: más értesítési beállítása nem olvasható', 'permission');
select test.refused($$select banned_until from public.profiles limit 1$$, 'profil: a tiltás ideje nem olvasható', 'permission');
select test.refused($$select * from public.profiles limit 1$$, 'profil: select * sem adja ki a privát oszlopokat', 'permission');
select test.ok((select username from public.profiles where id = '00000000-0000-0000-0000-000000000051') = 'szoc_egy', 'profil: a nyilvános kártya olvasható');
select test.ok((public.my_settings() -> 'notify' ->> 'like')::boolean, 'profil: a saját értesítési beállítás a my_settings()-ből jön');
reset role;
:as1
select test.refused($$update public.profiles set fav_lures = array['a','b','c','d','e','f'] where id = auth.uid()$$, 'kedvenc csalik: legfeljebb 5');
select test.refused($$update public.profiles set fav_lures = array[repeat('x', 41)] where id = auth.uid()$$, 'kedvenc csalik: legfeljebb 40 karakter');
update public.profiles set fav_lures = array['Wobbler 7 cm', 'Gumihal'] where id = auth.uid();
select test.ok((select cardinality(fav_lures) from public.profiles where id = auth.uid()) = 2, 'kedvenc csalik: menthetők');
insert into public.blocks (blocked_id) values ('00000000-0000-0000-0000-000000000052');
select test.ok(public.is_blocked('00000000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-000000000052'), 'segédfüggvény: a saját letiltásról választ ad');
select test.ok((select username from public.profiles where id = '00000000-0000-0000-0000-000000000052') = 'szoc_ketto', 'tiltólista: a letiltó látja, kit tiltott le');
reset role;
:as2
select test.ok(not exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-000000000051'), 'tiltólista: a letiltott nem látja a letiltó profilját');
reset role;

-- ---------- helpers answer only about the caller ----------
:as4
select test.ok(not public.is_blocked('00000000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-000000000052'), 'segédfüggvény: más letiltását nem lehet kifürkészni');
select test.ok(not public.can_see_author('00000000-0000-0000-0000-000000000052', '00000000-0000-0000-0000-000000000054'), 'segédfüggvény: más nevében nem kérdezhető');
select test.ok(public.can_see_author('00000000-0000-0000-0000-000000000054', '00000000-0000-0000-0000-000000000051'), 'segédfüggvény: a saját láthatóságról választ ad');
-- s4 follows s1 and the private s3 (pending, then accepted)
insert into public.follows (followee_id) values ('00000000-0000-0000-0000-000000000051');
insert into public.follows (followee_id, status) values ('00000000-0000-0000-0000-000000000053', 'pending');
reset role;
:as3
update public.follows set status = 'accepted' where follower_id = '00000000-0000-0000-0000-000000000054';
insert into public.follows (followee_id) values ('00000000-0000-0000-0000-000000000055');
reset role;

-- ---------- follow lists: both ends must be visible ----------
:as2
select test.ok((select count(*) from public.follows where followee_id = '00000000-0000-0000-0000-000000000051') = 0, 'követések: aki letiltott, annak követői nem látszanak');
select test.ok((select count(*) from public.follows where follower_id = '00000000-0000-0000-0000-000000000053') = 0, 'követések: privát horgász kapcsolatai nem látszanak');
reset role;
:as5
select test.ok((select count(*) from public.follows where followee_id = '00000000-0000-0000-0000-000000000051') = 1, 'követések: a látható követés megszámolható');
reset role;
:as4
select test.ok((select count(*) from public.follows where follower_id = '00000000-0000-0000-0000-000000000053') = 1, 'követések: az elfogadott követő látja a privát horgász kapcsolatát');
reset role;

-- ---------- catch values: no place or coordinate in the text fields ----------
:as1
select test.refused($$insert into public.posts (kind, body, catch) values ('catch', 'x', '{"species":"Süllő","water":"Tisza 46"}')$$, 'fogás: szám a víz nevében', 'koordinátát');
select test.refused($$insert into public.posts (kind, body, catch) values ('catch', 'x', '{"species":"Süllő","lure":"46.2530, 20.1414"}')$$, 'fogás: koordinátaszerű szöveg a csali mezőben', 'koordinátát');
select test.refused($$insert into public.posts (kind, body, catch) values ('catch', 'x', '{"species":"Süllő","method":"46°15′ É"}')$$, 'fogás: fokjel a szövegben', 'koordinátát');
select test.refused($$insert into public.posts (kind, body, catch) values ('catch', 'x', '{"species":"Süllő","length_cm":"55"}')$$, 'fogás: a hossz szám legyen', 'koordinátát');
select test.refused($$insert into public.posts (kind, body, catch) values ('catch', 'x', $$ || quote_literal(jsonb_build_object('species', repeat('a', 41))) || $$)$$, 'fogás: túl hosszú halfajnév');
insert into public.posts (kind, body, catch) values ('catch', 'Esti süllő a gumihalra', '{"species":"Süllő","length_cm":55,"water":"Tisza","lure":"Gumihal 10 cm"}');
select test.ok((select count(*) from public.posts where author_id = auth.uid()) = 1, 'fogás: érvényes adatokkal megosztható');

-- ---------- spam limits ----------
select test.refused($$insert into public.posts (kind, body) values ('tip', 'Nézd: https://a.hu https://b.hu www.c.hu')$$, 'spam: legfeljebb 2 link', 'link');
insert into public.posts (kind, body) values ('tip', 'Hajnalban a sodorvonal szélén próbáld');
select test.refused($$insert into public.posts (kind, body) values ('tip', 'Hajnalban a sodorvonal szélén próbáld')$$, 'spam: ugyanaz a szöveg 10 percen belül nem', 'imént');
update public.posts set body = 'Hajnalban a sodorvonal szélén próbáld, lassan vezetve' where body = 'Hajnalban a sodorvonal szélén próbáld';
select test.ok(exists (select 1 from public.posts where body like '%lassan vezetve'), 'spam: a saját bejegyzés szövege szerkeszthető');
select id as p1 from public.posts where author_id = auth.uid() and kind = 'catch' \gset
reset role;
:as4
insert into public.comments (post_id, body) values (:p1, 'Szép hal, gratulálok!');
select test.refused($$insert into public.comments (post_id, body) values ($$ || :p1 || $$, 'Szép hal, gratulálok!')$$, 'spam: ismételt hozzászólás', 'imént');
insert into public.likes (post_id) values (:p1);
delete from public.likes where post_id = :p1;
insert into public.likes (post_id) values (:p1);
reset role;
select test.ok((select count(*) from public.notifications where kind = 'like' and post_id = :p1 and actor_id = '00000000-0000-0000-0000-000000000054') = 1,
  'spam: kedvelés–visszavonás–kedvelés egy értesítést ad naponta');
select test.ok((select like_count from public.posts where id = :p1) = 1, 'kedvelés: a számláló pontos marad');

-- ---------- reports: once per person, auto-hide after 3 reporters, moderation queue ----------
:as4
insert into public.reports (target_type, target_id, reason) values ('post', :'p1', 'false_record');
select test.refused($$insert into public.reports (target_type, target_id, reason) values ('post', '$$ || :p1 || $$', 'spam')$$, 'jelentés: egy ember egyszer jelenthet egy tartalmat');
select test.refused('select * from public.mod_queue()', 'moderációs sor: csak moderátornak', 'jogosultság');
select test.refused($$select public.review_target('post', '$$ || :p1 || $$', false)$$, 'moderációs döntés: csak moderátornak', 'jogosultság');
reset role;
:as5
insert into public.reports (target_type, target_id, reason) values ('post', :'p1', 'false_record');
reset role;
select test.ok(not (select hidden from public.posts where id = :p1), 'jelentés: két jelentés még nem rejt el');
:as3
insert into public.reports (target_type, target_id, reason, note) values ('post', :'p1', 'spam', 'Ez nem az ő hala.');
reset role;
select test.ok((select hidden from public.posts where id = :p1), 'jelentés: 3 különböző jelentőnél a bejegyzés magától elrejtődik');
select test.ok(exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-000000000051' and kind = 'moderation' and post_id = :p1),
  'jelentés: a szerző értesítést kap az elrejtésről');
:as1
select test.ok((select hidden from public.feed where id = :p1), 'feed: a szerző a saját elrejtett bejegyzését jelölve látja');
reset role;
:as5
select test.ok(not exists (select 1 from public.feed where id = :p1), 'feed: az elrejtett bejegyzés másnak nem látszik');
reset role;
:asmod
select test.ok((select reporters from public.mod_queue() where target_type = 'post' and target_id = :'p1') = 3
               and (select hidden from public.mod_queue() where target_type = 'post' and target_id = :'p1'), 'moderációs sor: tartalmanként összevonva, jelentőszámmal');
select public.review_target('post', :'p1', false);
reset role;
select test.ok(not (select hidden from public.posts where id = :p1)
               and not exists (select 1 from public.reports where target_id = :'p1' and target_type = 'post' and status = 'open'), 'moderációs döntés: visszaállítva, a jelentések lezárva');

-- ---------- profile statistics: only what the caller may see ----------
:as4
select test.ok((public.profile_stats('00000000-0000-0000-0000-000000000051') ->> 'catches')::int = 1
               and (public.profile_stats('00000000-0000-0000-0000-000000000051') -> 'best' ->> 'length_cm')::numeric = 55, 'profilstatisztika: fogások és a legjobb hal');
reset role;
:as2
select test.ok((public.profile_stats('00000000-0000-0000-0000-000000000051') ->> 'posts')::int = 0, 'profilstatisztika: aki letiltott, annak adatai nem látszanak');
reset role;

-- ---------- roles ----------
:asmod
select test.refused($$select public.set_role('00000000-0000-0000-0000-000000000054', 'moderator')$$, 'szerep: moderátor nem adhat szerepet', 'admin');
reset role;
:asadm
select test.refused($$select public.set_role(auth.uid(), 'user')$$, 'szerep: a saját szerep nem módosítható', 'saját');
select test.refused($$select public.set_role('00000000-0000-0000-0000-000000000054', 'isten')$$, 'szerep: csak ismert szerep', 'Ismeretlen');
select public.set_role('00000000-0000-0000-0000-000000000054', 'moderator');
reset role;
select test.ok((select role from public.profiles where id = '00000000-0000-0000-0000-000000000054') = 'moderator', 'szerep: az admin moderátort nevezhet ki');

-- ---------- storage: at most 500 files per user ----------
:as5
insert into storage.objects (bucket_id, name) values ('post-images', '00000000-0000-0000-0000-000000000055/elso.jpg');
select test.ok(public.own_file_count(auth.uid()) = 1, 'tárhely: a saját mappába lehet feltölteni');
select test.refused($$insert into storage.objects (bucket_id, name) values ('post-images', '00000000-0000-0000-0000-000000000054/idegen.jpg')$$, 'tárhely: más mappájába nem');
reset role;
insert into storage.objects (bucket_id, name) select 'post-images', '00000000-0000-0000-0000-000000000055/k' || g || '.jpg' from generate_series(1, 499) g;
:as5
select test.refused($$insert into storage.objects (bucket_id, name) values ('post-images', '00000000-0000-0000-0000-000000000055/sok.jpg')$$, 'tárhely: 500 fájl fölött nem tölthet fel');
reset role;
:as3
select test.ok(public.own_file_count('00000000-0000-0000-0000-000000000055') = 0, 'tárhely: más fájljainak számát nem árulja el (neki 500 van)');
reset role;
:as4
select test.ok(public.own_file_count('00000000-0000-0000-0000-000000000055') = 500, 'tárhely: moderátor látja a számot');
reset role;
