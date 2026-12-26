-- Tests of 0007 (rights that do not depend on the project's defaults, the time of a post, notices that cannot be used for spam, who hid a post,
-- forbidden words in the profile, who sees the members and the likes, the complete export). Runs after rls, social and engage in the same database.
\set QUIET on
\set as1 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-000000000071","role":"authenticated"}'', false); set role authenticated;'
\set as2 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-000000000072","role":"authenticated"}'', false); set role authenticated;'
\set as3 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-000000000073","role":"authenticated"}'', false); set role authenticated;'
\set as4 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-000000000074","role":"authenticated"}'', false); set role authenticated;'
\set as5 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-000000000075","role":"authenticated"}'', false); set role authenticated;'
\set as6 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-000000000076","role":"authenticated"}'', false); set role authenticated;'
\set as7 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-000000000077","role":"authenticated"}'', false); set role authenticated;'
\set asmod 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000007ee","role":"authenticated"}'', false); set role authenticated;'
\set asserver 'reset role; select set_config(''request.jwt.claims'', '''', false);'
:asserver
-- 1 founds a group, 2 (member) writes the posts, 3 (member) has a private profile, 4 is an outsider, 5 and 6 are ordinary users, 7 has no profile yet, mod is staff
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || n)::uuid, 'jav' || n || '@example.com' from unnest(array['71','72','73','74','75','76','77']) n;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000007ee', 'javmod@example.com');
insert into public.profiles (id, username, is_private, role) values
  ('00000000-0000-0000-0000-000000000071', 'jav_alapito', false, 'user'), ('00000000-0000-0000-0000-000000000072', 'jav_szerzo', false, 'user'),
  ('00000000-0000-0000-0000-000000000073', 'jav_privat', true, 'user'), ('00000000-0000-0000-0000-000000000074', 'jav_kulso', false, 'user'),
  ('00000000-0000-0000-0000-000000000075', 'jav_ot', false, 'user'), ('00000000-0000-0000-0000-000000000076', 'jav_hat', false, 'user'),
  ('00000000-0000-0000-0000-0000000007ee', 'jav_mod', false, 'moderator');

-- ---------- rights: only what the migrations give, whatever the project gives by itself ----------
select test.ok(n = '', 'jogok: belépés nélkül egyetlen függvény sem hívható' || n) from (select coalesce(' – hívható: ' || string_agg(p.oid::regprocedure::text, ', '), '') as n
  from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')) t;
select test.ok(n = '', 'jogok: belépés nélkül egyetlen tábla vagy nézet sem érhető el' || n) from (select coalesce(' – elérhető: ' || string_agg(distinct c.relname, ', '), '') as n
  from pg_class c, unnest(array['select', 'insert', 'update', 'delete', 'truncate']) x
 where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and has_table_privilege('anon', c.oid, x)) t;
-- these read or write past the row rules, so each one must check the caller itself. A new one: check it, then add it here (or take the right away).
select test.ok(n = '', 'jogok: a belépett felhasználó csak az átnézett security definer függvényeket hívhatja' || n) from (
  select coalesce(' – ezt is: ' || string_agg(p.oid::regprocedure::text, ', '), '') as n from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute') and p.proname <> all (array[
     'is_staff', 'is_banned', 'is_blocked', 'is_group_mod', 'is_member', 'asks_self', 'can_see_author', 'can_see_post', 'can_see_image', 'clean_text', 'own_file_count',
     'my_settings', 'export_my_data', 'delete_my_account', 'create_community', 'update_community', 'delete_community', 'set_member_role', 'remove_member', 'unban_member',
     'create_challenge', 'delete_challenge', 'moderate_post', 'moderate_comment', 'resolve_report', 'review_target', 'mod_queue', 'ban_user', 'set_role'])) t;
select test.ok(n = '', 'jogok: teljes táblát a belépett felhasználó sem üríthet (a soronkénti szabály erre nem vonatkozik)' || n) from (
  select coalesce(' – üríthető: ' || string_agg(c.relname, ', '), '') as n from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and has_table_privilege('authenticated', c.oid, 'truncate')) t;
:as4
select test.refused($$select public.notify_user('00000000-0000-0000-0000-000000000071', 'moderation', null, null, null, 'A fiókod megszűnik, itt lépj be: www.hamis.example')$$,
  'értesítés: felhasználó nem küldhet közvetlenül, más nevében sem', 'permission denied');
select test.refused($$insert into public.notifications (user_id, kind, text) values ('00000000-0000-0000-0000-000000000071', 'moderation', 'hamis')$$, 'értesítés: a táblába sem írhat', 'permission denied');
reset role;
-- a function made later gets no right by itself either
create function public.jovobeli() returns int language sql security definer as $$ select 1 $$; revoke execute on function public.jovobeli() from public;
create table public.jovobeli_tabla (x int);
select test.ok(not has_function_privilege('authenticated', 'public.jovobeli()', 'execute') and not has_table_privilege('authenticated', 'public.jovobeli_tabla', 'select')
  and not has_table_privilege('anon', 'public.jovobeli_tabla', 'select'), 'jogok: ami később készül, az sem kap jogot magától');
drop function public.jovobeli(); drop table public.jovobeli_tabla;

-- ---------- the time of a post is the server's ----------
:as2
insert into public.posts (kind, body, created_at) values ('talk', 'Tegnapelőttre dátumozott bejegyzés', now() - interval '2 days');
insert into public.posts (kind, body, images, catch, created_at) values ('catch', 'Jövő évi csuka', array['00000000-0000-0000-0000-000000000072/k1.jpg'], '{"species":"Csuka","length_cm":81}', now() + interval '300 days');
select test.ok((select count(*) from public.posts where author_id = auth.uid() and created_at between now() - interval '1 minute' and now()) = 2, 'idő: a bejegyzés ideje a szerveré, a küldött dátum nem számít');
select id as talk from public.posts where author_id = auth.uid() and kind = 'talk' \gset
select id as fogas from public.posts where author_id = auth.uid() and kind = 'catch' \gset
reset role;
:as6
insert into public.posts (kind, body, created_at) select 'talk', 'sorozat ' || n, now() - interval '1 day' from generate_series(1, 5) n;
select test.refused($$insert into public.posts (kind, body, created_at) values ('talk', 'sorozat 6', now() - interval '1 day')$$, 'idő: régi dátummal sem kerülhető ki a percenkénti korlát', 'Túl sok');
insert into public.follows (followee_id, created_at) values ('00000000-0000-0000-0000-000000000071', now() - interval '1 year');
insert into public.likes (post_id, created_at) values (:talk, now() - interval '1 year');
insert into public.comments (post_id, body, created_at) values (:talk, 'Régi hozzászólás', now() - interval '1 year');
insert into public.reports (target_type, target_id, reason, created_at) values ('profile', '00000000-0000-0000-0000-000000000075', 'spam', now() - interval '1 year');
select test.ok((select min(t) from (select created_at as t from public.follows where follower_id = auth.uid() union all select created_at from public.likes where user_id = auth.uid()
  union all select created_at from public.comments where author_id = auth.uid() union all select created_at from public.reports where reporter_id = auth.uid()) x) > now() - interval '1 minute',
  'idő: követésnél, kedvelésnél, hozzászólásnál és jelentésnél is a szerveré');
reset role;
:as7
insert into public.profiles (id, username, created_at) values (auth.uid(), 'jav_het', '2020-01-01');
select test.ok((select created_at from public.profiles where id = auth.uid()) > now() - interval '1 minute', 'idő: a regisztráció ideje sem írható vissza');
reset role;
:asserver
insert into public.posts (author_id, kind, body, created_at) values ('00000000-0000-0000-0000-000000000075', 'talk', 'átvett régi bejegyzés', '2026-01-01 10:00+01');
select test.ok(exists (select 1 from public.posts where body = 'átvett régi bejegyzés' and created_at = '2026-01-01 10:00+01'), 'idő: a szerver maga (migráció, átvétel) adhat régi dátumot');

-- ---------- notices cannot be used to flood someone ----------
:as4
insert into public.follows (followee_id) values ('00000000-0000-0000-0000-000000000071');
delete from public.follows where follower_id = auth.uid(); insert into public.follows (followee_id) values ('00000000-0000-0000-0000-000000000071');
delete from public.follows where follower_id = auth.uid(); insert into public.follows (followee_id) values ('00000000-0000-0000-0000-000000000071');
do $$ declare p bigint := (select id from public.posts where body = 'Tegnapelőttre dátumozott bejegyzés'); begin
  for i in 1..15 loop insert into public.comments (post_id, body) values (p, 'zaklatás ' || i); delete from public.comments where author_id = auth.uid(); end loop; end $$;
insert into public.follows (followee_id, status) values ('00000000-0000-0000-0000-000000000073', 'pending');
reset role;
select test.ok((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-000000000071' and kind = 'follow' and actor_id = '00000000-0000-0000-0000-000000000074') = 1,
  'értesítés: követés–kikövetés–követés naponta egy értesítés');
select test.ok((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-000000000072' and kind = 'comment' and actor_id = '00000000-0000-0000-0000-000000000074') = 10,
  'értesítés: egy ember egy bejegyzésre naponta legfeljebb 10 hozzászólás-értesítést okozhat');
select test.ok((select comment_count from public.posts where id = :talk) = 1, 'hozzászólás: törlés után a számláló pontos');
:as3
update public.follows set status = 'accepted' where follower_id = '00000000-0000-0000-0000-000000000074';
reset role;
select test.ok((select text from public.notifications where user_id = '00000000-0000-0000-0000-000000000074' and kind = 'follow' and actor_id = '00000000-0000-0000-0000-000000000073') = 'elfogadta a követési kérelmedet',
  'értesítés: az elfogadott kérelem nem „követni kezdett”');

-- ---------- a group: who sees the members ----------
:as1
select public.create_community('Javított csoport', 'Teszt.') as gid \gset
reset role;
:as2
insert into public.community_members (community_id) values (:gid);
insert into public.posts (kind, body, community_id) values ('talk', 'Bejegyzés a csoportban', :gid);
select id as cp from public.posts where author_id = auth.uid() and community_id = :gid \gset
reset role;
:as3
insert into public.community_members (community_id) values (:gid);
reset role;
:as4
select test.ok((select count(*) from public.community_members where community_id = :gid) = 0, 'tagok: kívülálló nem látja, ki a tag');
select test.ok((select member_count from public.communities where id = :gid) = 3, 'tagok: a létszámot mindenki látja');
select test.ok(not public.is_member('00000000-0000-0000-0000-000000000072', :gid) and not public.is_group_mod('00000000-0000-0000-0000-000000000071', :gid), 'tagok: a segédfüggvény másról nem árulja el, hogy tag-e');
reset role;
:as2
select test.ok((select count(*) from public.community_members where community_id = :gid) = 2, 'tagok: a tag látja a tagtársakat, a privát profilút nem');
reset role;
:as3
select test.ok((select count(*) from public.community_members where community_id = :gid) = 3, 'tagok: a privát profilú tag magát is látja');
reset role;
:as1
select test.ok((select count(*) from public.community_members where community_id = :gid) = 3, 'tagok: a csoport moderátora mindenkit lát');
reset role;
:asmod
select test.ok((select count(*) from public.community_members where community_id = :gid) = 3, 'tagok: a Kapás moderátora is');
reset role;

-- ---------- who liked what ----------
:as5
insert into public.likes (post_id) values (:cp);
select test.ok((select count(*) from public.likes) = 1 and (select liked and like_count = 1 from public.feed where id = :cp), 'kedvelés: a saját látszik, a szám is');
reset role;
:as2
select test.ok((select count(*) from public.likes) = 0 and (select like_count from public.posts where id = :cp) = 1, 'kedvelés: hogy ki kedvelt, másnak nem olvasható; a szám igen');
select test.ok((select count(*) from public.notifications where kind = 'like' and actor_id = '00000000-0000-0000-0000-000000000075') = 1, 'kedvelés: a szerző az értesítésből megtudja');
reset role;

-- ---------- who hid a post, and who may bring it back ----------
:as4
select test.refused($$select public.moderate_post($$ || :cp || $$, true)$$, 'elrejtés: kívülálló nem rejthet el', 'jogosultság');
reset role;
:as2
select test.refused($$select public.moderate_post($$ || :cp || $$, true)$$, 'elrejtés: egyszerű tag sem', 'jogosultság');
reset role;
:as1
select public.moderate_post(:cp, true);
select test.ok((select hidden and hidden_by = 'group' from public.feed where id = :cp), 'elrejtés: a csoport moderátora elrejti, és ezután is látja (jelölve)');
reset role;
:as5
select test.ok(not exists (select 1 from public.feed where id = :cp), 'elrejtés: másnak nem látszik');
reset role;
:as2
select test.ok((select hidden and hidden_by = 'group' from public.feed where id = :cp), 'elrejtés: a szerző látja, ki rejtette el');
select test.ok((select actor_id is null and text like '%a csoport moderátora%' from public.notifications where kind = 'moderation' and post_id = :cp), 'elrejtés: a szerző értesítést kap, a moderátor neve nélkül');
select test.refused($$select public.moderate_post($$ || :cp || $$, false)$$, 'elrejtés: a szerző maga nem hozhatja vissza', 'jogosultság');
reset role;
:as1
select public.moderate_post(:cp, false);
select test.ok((select not hidden and hidden_by is null from public.posts where id = :cp), 'visszahozás: amit a csoport moderátora rejtett el, visszahozhatja');
select test.refused($$select public.moderate_post($$ || :fogas || $$, true)$$, 'elrejtés: a csoport moderátora csak a saját csoportjában', 'jogosultság');
reset role;
-- hidden by staff
:asmod
select public.moderate_post(:cp, true);
reset role;
:as1
select test.ok(not exists (select 1 from public.feed where id = :cp), 'elrejtés: amit a Kapás moderátora rejtett el, azt a csoporté nem látja');
select test.refused($$select public.moderate_post($$ || :cp || $$, false)$$, 'visszahozás: a Kapás moderátorának döntését a csoport moderátora nem írhatja felül', 'csak a Kapás moderátorai');
select public.moderate_post(:cp, true);
select test.refused($$select public.moderate_post($$ || :cp || $$, false)$$, 'visszahozás: előbb újra elrejtve sem', 'csak a Kapás moderátorai');
reset role;
select test.ok((select hidden and hidden_by = 'staff' from public.posts where id = :cp), 'elrejtés: a Kapás moderátorának döntése marad');
:asmod
select public.moderate_post(:cp, false);
reset role;
select test.ok((select not hidden and hidden_by is null from public.posts where id = :cp), 'visszahozás: a Kapás moderátora visszahozhatja');
-- hidden by three reports, also when the group had already hidden it
:as1
select public.moderate_post(:cp, true);
reset role;
insert into public.reports (reporter_id, target_type, target_id, reason) values ('00000000-0000-0000-0000-000000000074', 'post', :'cp', 'offensive'),
  ('00000000-0000-0000-0000-000000000075', 'post', :'cp', 'offensive'), ('00000000-0000-0000-0000-000000000076', 'post', :'cp', 'offensive');
select test.ok((select hidden and hidden_by = 'reports' from public.posts where id = :cp), 'jelentések: három jelentő után már a Kapás moderátorai döntenek');
:as1
select test.refused($$select public.moderate_post($$ || :cp || $$, false)$$, 'jelentések: a csoport moderátora nem hozhatja vissza', 'csak a Kapás moderátorai');
reset role;
:asmod
select public.review_target('post', :'cp', true);
reset role;
select test.ok((select hidden and hidden_by = 'staff' from public.posts where id = :cp), 'jelentések: az elrejtve hagyott bejegyzés a Kapás döntése lesz');
:asmod
select public.review_target('post', :'cp', false);
reset role;
select test.ok((select not hidden and hidden_by is null from public.posts where id = :cp), 'jelentések: a visszaállított bejegyzés újra látható');
-- a post hidden before 0007 (nobody noted who did it) counts as hidden by staff
update public.posts set hidden = true, hidden_by = null where id = :cp;
:as1
select test.refused($$select public.moderate_post($$ || :cp || $$, false)$$, 'visszahozás: a régi, jelöletlen elrejtést csak a Kapás moderátora oldhatja fel', 'csak a Kapás moderátorai');
reset role;
update public.posts set hidden = false where id = :cp;
select test.refused($$update public.posts set hidden = false, hidden_by = 'group' where kind = 'talk'$$, 'elrejtés: látható bejegyzéshez nem tartozhat elrejtő');

-- ---------- removing people, roles, challenges: no messages to strangers, no name of the moderator ----------
:as1
select public.remove_member(:gid, '00000000-0000-0000-0000-000000000074', true);
select test.ok(exists (select 1 from public.community_bans where community_id = :gid and user_id = '00000000-0000-0000-0000-000000000074'), 'kitiltás: előre is lehet, aki még nem tag');
select public.set_member_role(:gid, '00000000-0000-0000-0000-000000000072', 'moderator'); select public.set_member_role(:gid, '00000000-0000-0000-0000-000000000072', 'member');
select public.set_member_role(:gid, '00000000-0000-0000-0000-000000000072', 'moderator'); select public.set_member_role(:gid, '00000000-0000-0000-0000-000000000072', 'member');
reset role;
select test.ok(not exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-000000000074' and community_id = :gid), 'kitiltás: idegennek nem megy üzenet (így nem lehet a csoport nevével üzengetni)');
select test.ok((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-000000000072' and community_id = :gid and text like 'Moderátor lettél%') = 1,
  'szerep: oda-vissza kapcsolgatva naponta egy értesítés');
select test.ok(not exists (select 1 from public.notifications where kind = 'moderation' and actor_id is not null and community_id = :gid), 'szerep: az értesítésben nincs benne, ki döntött');
update public.profiles set notify = notify || '{"challenge":true}' where username = 'jav_szerzo';
:as1
select public.create_challenge(:gid, 'Törölt kihívás', null, null, 'catches', null, current_date, current_date + 7) as chid \gset
reset role;
select test.ok((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-000000000072' and kind = 'challenge' and text = 'Új kihívás: Törölt kihívás') = 1, 'kihívás: aki kérte, értesül róla');
:as1
select public.delete_challenge(:chid);
reset role;
select test.ok(not exists (select 1 from public.notifications where text = 'Új kihívás: Törölt kihívás'), 'kihívás: törléskor az értesítése is eltűnik');

-- ---------- forbidden words in the profile ----------
:as5
select test.refused($$update public.profiles set username = 'kurva1' where id = auth.uid()$$, 'profil: tiltott szó a felhasználónévben', 'felhasználónév');
select test.refused($$update public.profiles set username = 'a_fasz_99' where id = auth.uid()$$, 'profil: aláhúzással, számmal elválasztva is', 'felhasználónév');
select test.refused($$update public.profiles set display_name = 'Geci Béla' where id = auth.uid()$$, 'profil: tiltott szó a megjelenő névben', 'megjelenő név');
select test.refused($$update public.profiles set bio = 'Itt mindenki buzi.' where id = auth.uid()$$, 'profil: tiltott szó a bemutatkozásban', 'bemutatkozás');
select test.refused($$update public.profiles set fav_method = 'fuck' where id = auth.uid()$$, 'profil: tiltott szó a kedvenc módszerben', 'kedvencek');
select test.refused($$update public.profiles set fav_species = array['Süllő', 'picsa'] where id = auth.uid()$$, 'profil: tiltott szó a kedvenc halak között', 'kedvencek');
select test.refused($$update public.profiles set fav_lures = array['Gumihal', 'kurva jó wobbler'] where id = auth.uid()$$, 'profil: tiltott szó a kedvenc csalik között', 'kedvencek');
update public.profiles set username = 'faszenes_99', display_name = 'Balinos Béla', bio = 'Faszénen sütöm a keszeget.', fav_species = array['Balin'], fav_lures = array['Wobbler 7 cm'] where id = auth.uid();
select test.ok((select display_name from public.profiles where id = auth.uid()) = 'Balinos Béla', 'profil: ami csak hasonlít (faszén), menthető');
reset role;
:asserver
insert into public.banned_words (word) values ('balinos');
:as5
update public.profiles set is_private = true, notify = '{"like":false}' where id = auth.uid();
select test.ok((select is_private from public.profiles where id = auth.uid()), 'profil: később tiltott szó mellett is állítható az adatvédelem és az értesítés');
select test.refused($$update public.profiles set display_name = display_name where id = auth.uid()$$, 'profil: a szöveg újramentésekor viszont szól', 'megjelenő név');
reset role;
:asserver
delete from public.banned_words where word = 'balinos';

-- ---------- the export: everything about the user, nothing about others beyond their public name ----------
insert into storage.objects (bucket_id, name) values ('post-images', '00000000-0000-0000-0000-000000000072/k1.jpg'), ('post-images', '00000000-0000-0000-0000-000000000071/mase.jpg');
insert into public.community_bans (community_id, user_id, banned_by) select id, '00000000-0000-0000-0000-000000000072', '00000000-0000-0000-0000-0000000007ee' from public.communities where slug = 'duna';
:as2
insert into public.blocks (blocked_id) values ('00000000-0000-0000-0000-000000000076');
insert into public.likes (post_id) values (:talk);
insert into public.saves (post_id) values (:cp);
insert into public.follows (followee_id) values ('00000000-0000-0000-0000-000000000071');
insert into public.reports (target_type, target_id, reason, note) values ('profile', '00000000-0000-0000-0000-000000000076', 'spam', 'sok üzenet');
select public.create_community('A szerző csoportja', 'Leírás.') as sajat \gset
select public.create_challenge(:sajat, 'A szerző kihívása', null, 'Csuka', 'catches', null, current_date, current_date + 7) as sajatkih \gset
insert into public.comments (post_id, body) values (:cp, 'Saját hozzászólás');
select public.export_my_data() as adat \gset
reset role;
\set d 'select :''adat''::jsonb as d'
select test.ok((select d -> 'account' ->> 'email' = 'jav72@example.com' and d -> 'profile' ->> 'username' = 'jav_szerzo' and not (d -> 'profile') ? 'role' from (:d) x), 'adatkivitel: fiók és profil');
select test.ok((select jsonb_array_length(d -> 'posts') = 3 and jsonb_array_length(d -> 'comments') = 1 and d -> 'comments' -> 0 ->> 'body' = 'Saját hozzászólás' from (:d) x), 'adatkivitel: bejegyzések, hozzászólások');
select test.ok((select d -> 'likes' -> 0 ? 'created_at' and d -> 'saves' -> 0 ->> 'post_id' = :'cp' from (:d) x), 'adatkivitel: kedvelések és mentések, dátummal');
select test.ok((select d -> 'following' -> 0 ->> 'username' = 'jav_alapito' and d -> 'blocked' -> 0 ->> 'username' = 'jav_hat' from (:d) x), 'adatkivitel: követettek és letiltottak, névvel');
select test.ok((select d -> 'groups' @> '[{"name":"Javított csoport","role":"member"},{"name":"A szerző csoportja","role":"moderator"}]' and d -> 'groups_founded' -> 0 ->> 'name' = 'A szerző csoportja'
  and d -> 'group_bans' -> 0 ->> 'group' = 'Duna horgászai' from (:d) x), 'adatkivitel: csoportok, alapított csoport, kitiltás');
select test.ok((select d -> 'challenges' -> 0 ->> 'title' = 'A szerző kihívása' and d -> 'reports' -> 0 ->> 'note' = 'sok üzenet' from (:d) x), 'adatkivitel: indított kihívás, beküldött jelentés');
select test.ok((select jsonb_array_length(d -> 'notifications') >= 3 and d -> 'files' = jsonb_build_array(jsonb_build_object('name', '00000000-0000-0000-0000-000000000072/k1.jpg',
  'created_at', d -> 'files' -> 0 -> 'created_at')) from (:d) x), 'adatkivitel: értesítések, és csak a saját fájlok listája');
select test.ok((select position('7ee' in d::text) = 0 and position('jav_mod' in d::text) = 0 and position('jav71@' in d::text) = 0 and position('handled_by' in d::text) = 0 from (:d) x),
  'adatkivitel: nincs benne moderátor és más e-mail-címe');
-- complete: every table that belongs to a user is in the export (a new table has to be added to it, or here with the reason)
select test.ok(n = '', 'adatkivitel: minden felhasználóhoz kötött tábla benne van' || n) from (select coalesce(' – kimaradt: ' || string_agg(distinct c.relname, ', '), '') as n
  from pg_constraint k join pg_class c on c.oid = k.conrelid
 where k.contype = 'f' and k.confrelid = 'public.profiles'::regclass and c.relnamespace = 'public'::regnamespace
   and position(' ' || c.relname || ' ' in regexp_replace(pg_get_functiondef('public.export_my_data()'::regprocedure), '\s+', ' ', 'g')) = 0) t;
:asserver
select test.ok(public.export_my_data() is null, 'adatkivitel: bejelentkezés nélkül üres');
