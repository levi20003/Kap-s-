-- Tests of 0006 (group management, bans, challenges and their standings, the ranking with one entry per angler, catch dates,
-- the challenge notification, community badges). Runs after rls.test.sql and social.test.sql in the same database, with its own users.
\set QUIET on
\set as1 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-000000000061","role":"authenticated"}'', false); set role authenticated;'
\set as2 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-000000000062","role":"authenticated"}'', false); set role authenticated;'
\set as3 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-000000000063","role":"authenticated"}'', false); set role authenticated;'
\set as4 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-000000000064","role":"authenticated"}'', false); set role authenticated;'
\set asmod 'select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000006ee","role":"authenticated"}'', false); set role authenticated;'
reset role;
-- e1 founds a group, e2 and e3 join, e4 stays outside, emod is a Kapás moderator
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000061'), ('00000000-0000-0000-0000-000000000062'), ('00000000-0000-0000-0000-000000000063'),
  ('00000000-0000-0000-0000-000000000064'), ('00000000-0000-0000-0000-0000000006ee') on conflict do nothing;
insert into public.profiles (id, username, role) values
  ('00000000-0000-0000-0000-000000000061', 'alapito', 'user'), ('00000000-0000-0000-0000-000000000062', 'tag_egy', 'user'),
  ('00000000-0000-0000-0000-000000000063', 'tag_ketto', 'user'), ('00000000-0000-0000-0000-000000000064', 'kivulallo', 'user'),
  ('00000000-0000-0000-0000-0000000006ee', 'mod6', 'moderator');
select test.ok((select (notify ->> 'challenge')::boolean from public.profiles where id = '00000000-0000-0000-0000-000000000063') = false,
  'értesítés: új profilnál a kihívás-értesítés alapból ki van kapcsolva');
update public.profiles set notify = notify || '{"challenge":true}' where id = '00000000-0000-0000-0000-000000000062';

-- ---------- group management ----------
:as1
select public.create_community('Engage próbacsoport', 'Eredeti leírás') as gid \gset
reset role;
:as2
insert into public.community_members (community_id) values (:gid);
select test.refused($$select public.update_community($$ || :gid || $$, 'Átírom', null)$$, 'csoport: tag nem szerkesztheti a leírást', 'jogosultság');
reset role;
:as3
insert into public.community_members (community_id) values (:gid);
reset role;
:as1
select public.update_community(:gid, 'Szegedi pergetők', 'Tisza – Szeged');
select test.ok((select description = 'Szegedi pergetők' and water = 'Tisza – Szeged' from public.communities where id = :gid), 'csoport: a moderátor szerkeszti a leírást és a vizet');
select test.refused($$select public.update_community($$ || :gid || $$, 'x', 'Tisza 46.25')$$, 'csoport: a víz neve nem tartalmazhat számot');
select test.refused($$select public.update_community((select id from public.communities where is_official limit 1), 'x', null)$$, 'csoport: hivatalos csoportot csak a staff szerkeszthet');
select public.set_member_role(:gid, '00000000-0000-0000-0000-000000000063', 'moderator');
select test.ok((select role from public.community_members where community_id = :gid and user_id = '00000000-0000-0000-0000-000000000063') = 'moderator', 'csoport: az alapító moderátort nevez ki');
select test.refused($$select public.set_member_role($$ || :gid || $$, '00000000-0000-0000-0000-000000000061', 'member')$$, 'csoport: az alapító mindig moderátor marad');
select test.refused($$select public.set_member_role($$ || :gid || $$, '00000000-0000-0000-0000-000000000062', 'admin')$$, 'csoport: ismeretlen szerep nem adható');
select test.refused($$select public.set_member_role($$ || :gid || $$, '00000000-0000-0000-0000-000000000064', 'moderator')$$, 'csoport: nem tag nem lehet moderátor');
reset role;
select test.ok(exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-000000000063' and kind = 'moderation' and text like 'Moderátor lettél%'),
  'csoport: a kinevezett moderátor értesítést kap');
:as3
select test.refused($$select public.set_member_role($$ || :gid || $$, '00000000-0000-0000-0000-000000000062', 'moderator')$$, 'csoport: szerepet csak az alapító ad, a moderátor nem');
select test.refused($$select public.remove_member($$ || :gid || $$, '00000000-0000-0000-0000-000000000061')$$, 'csoport: az alapító nem távolítható el');
select public.remove_member(:gid, '00000000-0000-0000-0000-000000000062', true);
select test.ok(not exists (select 1 from public.community_members where community_id = :gid and user_id = '00000000-0000-0000-0000-000000000062'), 'csoport: a moderátor eltávolít egy tagot');
select test.ok((select count(*) from public.community_bans where community_id = :gid) = 1, 'csoport: a moderátor látja a kitiltottakat');
reset role;
:as4
select test.ok((select count(*) from public.community_bans) = 0, 'csoport: kívülálló nem látja a kitiltási listát');
reset role;
:as2
select test.refused($$insert into public.community_members (community_id) values ($$ || :gid || $$)$$, 'csoport: kitiltott tag nem léphet be újra');
select test.ok((select count(*) from public.community_bans where user_id = auth.uid()) = 1, 'csoport: a kitiltott a saját kitiltását látja');
reset role;
:as3
select public.unban_member(:gid, '00000000-0000-0000-0000-000000000062');
reset role;
:as2
insert into public.community_members (community_id) values (:gid);
select test.ok(exists (select 1 from public.community_members where community_id = :gid and user_id = auth.uid()), 'csoport: feloldás után újra beléphet');
select test.refused($$select public.remove_member($$ || :gid || $$, '00000000-0000-0000-0000-000000000063')$$, 'csoport: sima tag senkit nem távolíthat el', 'jogosultság');
reset role;
:as1
select public.set_member_role(:gid, '00000000-0000-0000-0000-000000000063', 'member');
select test.ok((select role from public.community_members where community_id = :gid and user_id = '00000000-0000-0000-0000-000000000063') = 'member', 'csoport: az alapító visszaveheti a moderátori jogot');
reset role;

-- ---------- challenges: who may start one, limits ----------
:as2
select test.refused($$select public.create_challenge(null, 'Közös próba', null, null, 'catches', 5, current_date, current_date + 7)$$, 'kihívás: közös kihívást csak a staff indíthat', 'moderátorai');
select test.refused($$select public.create_challenge($$ || :gid || $$, 'Csoport próba', null, null, 'catches', 5, current_date, current_date + 7)$$, 'kihívás: csoportkihívást csak a csoport moderátora indíthat');
select test.refused($$insert into public.challenges (title, metric, starts_on, ends_on) values ('kézzel', 'catches', current_date, current_date)$$, 'kihívás: a táblába közvetlenül nem lehet írni');
reset role;
:as1
select public.create_challenge(:gid, 'Decemberi süllő', 'Fotós süllőfogás a csoportban', 'Süllő', 'catches', 3, current_date, current_date + 30) as chid \gset
select test.refused($$select public.create_challenge($$ || :gid || $$, 'Még egy', null, null, 'species', 3, current_date, current_date + 7)$$, 'kihívás: naponta legfeljebb egy új kihívás csoportonként', 'Naponta');
reset role;
select test.ok(exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-000000000062' and kind = 'challenge' and text = 'Új kihívás: Decemberi süllő'),
  'kihívás: aki bekapcsolta, értesítést kap');
select test.ok(not exists (select 1 from public.notifications where user_id in ('00000000-0000-0000-0000-000000000063', '00000000-0000-0000-0000-000000000064') and kind = 'challenge'),
  'kihívás: alapból kikapcsolt és csoporton kívüli felhasználó nem kap értesítést');
:asmod
select test.refused($$select public.create_challenge(null, 'Visszadátumozott', null, null, 'catches', 5, current_date - 10, current_date + 7)$$, 'kihívás: nem kezdődhet a múltban');
select test.refused($$select public.create_challenge(null, 'Túl hosszú', null, null, 'catches', 5, current_date, current_date + 120)$$, 'kihívás: legfeljebb 92 napig tart');
select test.refused($$select public.create_challenge(null, 'Leghosszabb', null, null, 'longest', null, current_date, current_date + 7)$$, 'kihívás: a leghosszabb hal kihívásához halfaj kell', 'halfaj');
select public.create_challenge(null, 'Téli csuka', 'A leghosszabb ellenőrzött csuka', 'Csuka', 'longest', null, current_date, current_date + 20) as gch \gset
reset role;

-- ---------- standings: only photo catches, posted during the challenge, at most 3 a day per angler ----------
alter table public.posts disable trigger posts_guard;
insert into public.posts (author_id, community_id, kind, body, images, catch) values
  ('00000000-0000-0000-0000-000000000062', :gid, 'catch', 'e2 süllő 1', array['00000000-0000-0000-0000-000000000062/s1.jpg'], jsonb_build_object('species', 'Süllő', 'date', current_date::text)),
  ('00000000-0000-0000-0000-000000000062', :gid, 'catch', 'e2 süllő 2', array['00000000-0000-0000-0000-000000000062/s2.jpg'], jsonb_build_object('species', 'Süllő', 'date', current_date::text)),
  ('00000000-0000-0000-0000-000000000062', :gid, 'catch', 'e2 süllő 3', array['00000000-0000-0000-0000-000000000062/s3.jpg'], jsonb_build_object('species', 'Süllő', 'date', current_date::text)),
  ('00000000-0000-0000-0000-000000000062', :gid, 'catch', 'e2 süllő 4', array['00000000-0000-0000-0000-000000000062/s4.jpg'], jsonb_build_object('species', 'Süllő', 'date', current_date::text)),
  ('00000000-0000-0000-0000-000000000062', :gid, 'catch', 'e2 süllő fotó nélkül', '{}', jsonb_build_object('species', 'Süllő', 'date', current_date::text)),
  ('00000000-0000-0000-0000-000000000063', :gid, 'catch', 'e3 süllő', array['00000000-0000-0000-0000-000000000063/s1.jpg'], jsonb_build_object('species', 'süllő', 'date', current_date::text)),
  ('00000000-0000-0000-0000-000000000063', :gid, 'catch', 'e3 régi süllő', array['00000000-0000-0000-0000-000000000063/s2.jpg'], jsonb_build_object('species', 'Süllő', 'date', (current_date - 5)::text)),
  ('00000000-0000-0000-0000-000000000063', null, 'catch', 'e3 süllő csoporton kívül', array['00000000-0000-0000-0000-000000000063/s3.jpg'], jsonb_build_object('species', 'Süllő', 'date', current_date::text));
insert into public.posts (author_id, community_id, kind, body, images, catch, hidden) values
  ('00000000-0000-0000-0000-000000000063', :gid, 'catch', 'e3 elrejtett süllő', array['00000000-0000-0000-0000-000000000063/s4.jpg'], jsonb_build_object('species', 'Süllő', 'date', current_date::text), true);
-- the global longest-pike challenge and the ranking: verified, measured catches
insert into public.posts (author_id, kind, body, images, catch, record_verified) values
  ('00000000-0000-0000-0000-000000000062', 'catch', 'e2 csuka 70', array['00000000-0000-0000-0000-000000000062/c1.jpg'], jsonb_build_object('species', 'Csuka', 'length_cm', 70, 'weight_kg', 2.1, 'date', current_date::text), true),
  ('00000000-0000-0000-0000-000000000062', 'catch', 'e2 csuka 75', array['00000000-0000-0000-0000-000000000062/c2.jpg'], jsonb_build_object('species', 'Csuka', 'length_cm', 75, 'date', current_date::text), true),
  ('00000000-0000-0000-0000-000000000063', 'catch', 'e3 csuka 80', array['00000000-0000-0000-0000-000000000063/c1.jpg'], jsonb_build_object('species', 'Csuka', 'length_cm', 80, 'weight_kg', 3, 'date', current_date::text), true),
  ('00000000-0000-0000-0000-000000000061', 'catch', 'e1 csuka 80', array['00000000-0000-0000-0000-000000000061/c1.jpg'], jsonb_build_object('species', 'Csuka', 'length_cm', 80, 'weight_kg', 3, 'date', current_date::text), true),
  ('00000000-0000-0000-0000-000000000064', 'catch', 'e4 csuka 95 ellenőrzés nélkül', array['00000000-0000-0000-0000-000000000064/c1.jpg'], jsonb_build_object('species', 'Csuka', 'length_cm', 95, 'date', current_date::text), false),
  ('00000000-0000-0000-0000-000000000064', 'catch', 'e4 csuka 99 jövőbeli dátummal', array['00000000-0000-0000-0000-000000000064/c2.jpg'], jsonb_build_object('species', 'Csuka', 'length_cm', 99, 'date', (current_date + 3)::text), true),
  ('00000000-0000-0000-0000-000000000064', 'catch', 'e4 csuka 90 régi', array['00000000-0000-0000-0000-000000000064/c3.jpg'], jsonb_build_object('species', 'Csuka', 'length_cm', 90, 'date', (current_date - 30)::text), true);
alter table public.posts enable trigger posts_guard;
:as2
select test.ok((select value from public.challenge_board(:chid) where me) = 3, 'kihívás: naponta legfeljebb 3 fogás számít, fotó nélküli nem');
select test.ok((select pos from public.challenge_board(:chid) where me) = 1, 'kihívás: a saját helyezés jelölve');
select test.ok((select value from public.challenge_board(:chid) where username = 'tag_ketto') = 1,
  'kihívás: elrejtett, csoporton kívüli és a kezdés előtti dátumú fogás nem számít; a halfaj kis- és nagybetűtől független');
select test.ok((select string_agg(username || ':' || value, ',' order by pos, username) from public.challenge_board(:gch)) = 'alapito:80,tag_ketto:80,tag_egy:75',
  'kihívás: leghosszabb hal csak ellenőrzött fogásból, szerzőnként a legjobb, holtversenyben azonos hely');
select test.ok((select count(distinct pos) from public.challenge_board(:gch)) = 2, 'kihívás: holtversenyben azonos helyezés');
-- ranking
select test.ok((select string_agg(username, ',' order by pos, caught_on, username) from public.rank_board('Csuka', current_date - 7, null)) in ('alapito,tag_ketto,tag_egy', 'tag_ketto,alapito,tag_egy'),
  'ranglista: szerzőnként egy fogás, a jövőbeli dátumú és a régi fogás kimarad, az ellenőrizetlen sem számít');
select test.ok((select pos from public.rank_board('Csuka', current_date - 7, null) where me) = 3 and (select length_cm from public.rank_board('Csuka', current_date - 7, null) where me) = 75,
  'ranglista: a saját sor a legjobb fogással és a helyezéssel');
select test.ok((select max(pos) from public.rank_board('Csuka', current_date - 7, null) where username in ('alapito', 'tag_ketto')) = 1, 'ranglista: azonos hossz és súly → azonos hely');
select test.ok((select length_cm from public.rank_board('Csuka', null, null) where username = 'kivulallo') = 90, 'ranglista: minden idők listáján a régi fogás is szerepel');
select test.ok(not exists (select 1 from public.rank_board('Csuka', null, null) where length_cm = 99), 'ranglista: a feltöltés napjánál későbbi fogásdátum nem számít');
reset role;
:as3
insert into public.blocks (blocked_id) values ('00000000-0000-0000-0000-000000000062');
select test.ok(not exists (select 1 from public.challenge_board(:chid) where username = 'tag_egy') and not exists (select 1 from public.rank_board('Csuka', null, null) where username = 'tag_egy'),
  'ranglista: letiltott horgász a listán sem látszik');
delete from public.blocks where blocker_id = auth.uid();
reset role;

-- ---------- catch dates ----------
:as2
select test.refused($$insert into public.posts (kind, body, catch) values ('catch', 'rossz dátum', '{"species":"Csuka","date":"2026-13-45"}')$$, 'fogás: érvénytelen dátum nem menthető', 'hibásak');
select test.refused($$insert into public.posts (kind, body, catch) values ('catch', 'szöveges dátum', '{"species":"Csuka","date":"tegnap"}')$$, 'fogás: csak ÉÉÉÉ-HH-NN dátum');
select test.ok(public.safe_date('2026-02-30') is null and public.safe_date('2026-02-28') = '2026-02-28', 'fogás: a dátum ellenőrzése');
-- deleting a challenge
select test.refused($$select public.delete_challenge($$ || :chid || $$)$$, 'kihívás: tag nem törölheti', 'jogosultság');
reset role;
:as1
select public.delete_challenge(:chid);
select test.ok(not exists (select 1 from public.challenges where id = :chid), 'kihívás: a csoport moderátora törölheti');
reset role;

-- ---------- community badges: the statistics others decide about ----------
:as4
select test.ok((select public.profile_stats('00000000-0000-0000-0000-000000000062') ?& array['helpful', 'months', 'groups_founded']), 'jelvény: a profil statisztikája a közösségi jelvények adataival');
select test.ok((select (public.profile_stats('00000000-0000-0000-0000-000000000061') ->> 'groups_founded')::int) = 0, 'jelvény: a Közösségépítőhöz legalább 5 tagú saját csoport kell');
reset role;
