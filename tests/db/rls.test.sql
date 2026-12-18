-- Row level security and trigger tests for the community schema, as real users (role authenticated + JWT sub claim, like PostgREST).
-- Each check prints "OK …" or stops the run with "FAIL …".
\set QUIET on
create schema test;
create function test.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if coalesce(cond, false) then raise notice 'OK   %', msg; else raise exception 'FAIL %', msg; end if; end $$;
-- runs a statement that must be refused (any error); the error text may be checked
create function test.refused(stmt text, msg text, expect text default null) returns void language plpgsql as $$
begin
  begin execute stmt; exception when others then
    if expect is not null and position(expect in sqlerrm) = 0 then raise exception 'FAIL % (más hiba: %)', msg, sqlerrm; end if;
    raise notice 'OK   %', msg; return;
  end;
  raise exception 'FAIL % (nem utasította el)', msg;
end $$;
grant usage on schema test to anon, authenticated;
grant execute on all functions in schema test to anon, authenticated;

-- users: alice, bob (private profile), carol, mod (moderator), xavier (to be banned), dave (makes his own profile)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'alice@example.com'), ('00000000-0000-0000-0000-00000000000b', 'bob@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carol@example.com'), ('00000000-0000-0000-0000-00000000000d', 'dave@example.com'),
  ('00000000-0000-0000-0000-0000000000ee', 'mod@example.com'), ('00000000-0000-0000-0000-0000000000ff', 'xavier@example.com');
insert into public.profiles (id, username, is_private, role) values
  ('00000000-0000-0000-0000-00000000000a', 'alice', false, 'user'), ('00000000-0000-0000-0000-00000000000b', 'bob', true, 'user'),
  ('00000000-0000-0000-0000-00000000000c', 'carol', false, 'user'), ('00000000-0000-0000-0000-0000000000ee', 'moderator1', false, 'moderator'),
  ('00000000-0000-0000-0000-0000000000ff', 'xavier', false, 'user');
update public.profiles set notify = notify || '{"followed_post":true}' where username = 'carol';

-- ---------- anon: nothing ----------
set role anon;
select test.refused('select count(*) from public.posts', 'anon kulccsal nem olvasható a posts tábla');
select test.refused('select count(*) from public.profiles', 'anon kulccsal nem olvashatók a profilok');
reset role;

-- ---------- profiles ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}', false); set role authenticated;
select test.refused($$insert into public.profiles (id, username, role) values ('00000000-0000-0000-0000-00000000000d', 'dave', 'admin')$$, 'saját profil nem jöhet létre admin szereppel');
select test.refused($$insert into public.profiles (id, username) values ('00000000-0000-0000-0000-00000000000a', 'fake')$$, 'más nevében nem lehet profilt létrehozni');
select test.refused($$insert into public.profiles (id, username) values ('00000000-0000-0000-0000-00000000000d', 'Dave Bad!')$$, 'érvénytelen felhasználónév elutasítva');
insert into public.profiles (id, username) values ('00000000-0000-0000-0000-00000000000d', 'dave');
select test.ok((select count(*) from public.profiles where username = 'dave') = 1, 'saját profil létrehozható');
select test.refused($$insert into public.profiles (id, username) values ('00000000-0000-0000-0000-00000000000d', 'ALICE')$$, 'a felhasználónév kis-nagybetűtől függetlenül egyedi');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false); set role authenticated;
select test.refused($$update public.profiles set role = 'admin' where id = auth.uid()$$, 'a saját szerep nem írható át');
select test.refused($$update public.profiles set banned_until = null where id = auth.uid()$$, 'a saját tiltás nem írható át');
update public.profiles set bio = 'Balinozom a Tiszán.' where id = auth.uid();
update public.profiles set bio = 'feltörve' where username = 'carol';
reset role; select test.ok((select bio from public.profiles where username = 'carol') is null, 'más profilja nem írható át');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false); set role authenticated;

-- ---------- posts and the location rule ----------
select test.refused($$insert into public.posts (kind, body, catch) values ('catch', 'x', '{"species":"Balin","lat":46.25,"lng":20.15}')$$, 'koordináta (lat/lng) nem kerülhet fogás-bejegyzésbe');
select test.refused($$insert into public.posts (kind, body, catch) values ('catch', 'x', '{"species":"Balin","place":{"name":"titkos hely"}}')$$, 'a pontos hely (place) sem kerülhet bele');
select test.refused($$insert into public.posts (author_id, kind, body) values ('00000000-0000-0000-0000-00000000000c', 'talk', 'más nevében')$$, 'más nevében nem lehet posztolni');
select test.refused($$insert into public.posts (kind, body, hidden) values ('talk', 'rejtett', true)$$, 'moderációs mező beküldéskor nem állítható');
select test.refused($$insert into public.posts (kind, body, record_verified) values ('catch', 'x', true)$$, 'a rekord ellenőrzését nem állíthatja a szerző');
insert into public.posts (kind, body, images, catch) values ('catch', 'Hajnali balin a kőszórásnál', array['00000000-0000-0000-0000-00000000000a/p1.jpg'],
  '{"species":"Balin","length_cm":62,"weight_kg":2.4,"date":"2026-11-10","lure":"Wobbler","method":"pergetés","water":"Tisza"}');
insert into public.posts (kind, body) values ('tip', 'Szeles napon a szél felőli part.');
select test.ok((select count(*) from public.posts where author_id = auth.uid()) = 2, 'saját bejegyzés (fogás és tipp) létrehozható');
select test.refused($$update public.posts set hidden = true where author_id = auth.uid()$$, 'a szerző nem írhatja a moderációs mezőt');
select test.refused($$update public.posts set like_count = 999 where author_id = auth.uid()$$, 'a számláló nem írható át');
update public.posts set body = 'Hajnali balin a kőszórásnál (62 cm)' where kind = 'catch' and author_id = auth.uid();
select test.ok((select body from public.posts where kind = 'catch' and author_id = auth.uid()) like '%62 cm%', 'a saját szöveg szerkeszthető');
reset role;

-- bob (private) posts too
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', false); set role authenticated;
insert into public.posts (kind, body) values ('question', 'Milyen csalival süllőzzek ősszel?');
reset role;

-- ---------- visibility, following a private profile ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', false); set role authenticated;
select test.ok((select count(*) from public.posts where author_id = '00000000-0000-0000-0000-00000000000a') = 2, 'nyilvános profil bejegyzései láthatók');
select test.ok((select count(*) from public.posts where author_id = '00000000-0000-0000-0000-00000000000b') = 0, 'privát profil bejegyzései követés nélkül rejtve');
select test.refused($$insert into public.follows (followee_id, status) values ('00000000-0000-0000-0000-00000000000b', 'accepted')$$, 'privát profilt nem lehet azonnal követni (csak kérelem)');
insert into public.follows (followee_id, status) values ('00000000-0000-0000-0000-00000000000b', 'pending');
insert into public.follows (followee_id) values ('00000000-0000-0000-0000-00000000000a');
select test.ok((select count(*) from public.posts where author_id = '00000000-0000-0000-0000-00000000000b') = 0, 'függő kérelemmel még rejtve');
update public.follows set status = 'accepted' where followee_id = '00000000-0000-0000-0000-00000000000b';
select test.ok((select status from public.follows where followee_id = '00000000-0000-0000-0000-00000000000b') = 'pending', 'a kérelmet nem a kérő fogadja el (a frissítése hatástalan)');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', false); set role authenticated;
select test.ok((select count(*) from public.notifications where kind = 'follow_request') = 1, 'követési kérelemről értesítés');
update public.follows set status = 'accepted' where follower_id = '00000000-0000-0000-0000-00000000000c';
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', false); set role authenticated;
select test.ok((select count(*) from public.posts where author_id = '00000000-0000-0000-0000-00000000000b') = 1, 'elfogadott kérelem után a privát profil bejegyzése látható');

-- ---------- likes, comments, notifications ----------
insert into public.likes (post_id) select id from public.posts where author_id = '00000000-0000-0000-0000-00000000000a' and kind = 'catch';
select test.refused($$insert into public.likes (post_id, user_id) select id, '00000000-0000-0000-0000-00000000000d' from public.posts where kind = 'tip'$$, 'más nevében nem lehet kedvelni');
select test.ok((select like_count from public.posts where author_id = '00000000-0000-0000-0000-00000000000a' and kind = 'catch') = 1, 'a kedvelés számlálója nő');
select test.ok((select liked from public.feed where author_id = '00000000-0000-0000-0000-00000000000a' and kind = 'catch'), 'a feed jelzi, hogy kedvelted');
select test.refused($$insert into public.comments (post_id, body) select id, 'te fasz' from public.posts where kind = 'tip'$$, 'trágár hozzászólás nem menthető', 'nem megengedett');
insert into public.comments (post_id, body) select id, 'Szép hal! Milyen színű wobbler?' from public.posts where kind = 'catch' and author_id = '00000000-0000-0000-0000-00000000000a';
select test.ok((select comment_count from public.posts where kind = 'catch' and author_id = '00000000-0000-0000-0000-00000000000a') = 1, 'a hozzászólás számlálója nő');
select test.ok((select count(*) from public.notifications where user_id <> auth.uid()) = 0 and (select count(*) from public.notifications) = 1, 'csak a saját értesítései láthatók (más értesítése nem)');
insert into public.saves (post_id) select id from public.posts where kind = 'tip';
select test.ok((select saved from public.feed where kind = 'tip'), 'bejegyzés menthető');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false); set role authenticated;
select test.ok((select count(*) from public.notifications where kind in ('like', 'comment', 'follow')) = 3, 'értesítés kedvelésről, hozzászólásról, követésről');
select test.ok((select count(*) from public.saves) = 0, 'más mentései nem láthatók');
-- a new post reaches the follower who asked for it (carol has followed_post on)
insert into public.posts (kind, body) values ('gear', 'Új orsó, első benyomások.');
reset role;
select test.ok((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-00000000000c' and kind = 'followed_post') = 1, 'követett felhasználó új bejegyzéséről értesítés');

-- ---------- rate limit ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}', false); set role authenticated;
insert into public.posts (kind, body) values ('talk', '1'), ('talk', '2'), ('talk', '3'), ('talk', '4'), ('talk', '5');
select test.refused($$insert into public.posts (kind, body) values ('talk', '6')$$, 'percenként legfeljebb 5 bejegyzés', 'Túl sok');
reset role;

-- ---------- blocking ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false); set role authenticated;
insert into public.blocks (blocked_id) values ('00000000-0000-0000-0000-00000000000d');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}', false); set role authenticated;
select test.ok((select count(*) from public.posts where author_id = '00000000-0000-0000-0000-00000000000a') = 0, 'a letiltó bejegyzései a letiltottnak rejtve');
select test.ok((select count(*) from public.profiles where username = 'alice') = 0, 'a letiltó profilja is rejtve');
select test.refused($$insert into public.follows (followee_id) values ('00000000-0000-0000-0000-00000000000a')$$, 'letiltott nem követheti a letiltót');
reset role;

-- ---------- reports and moderation ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', false); set role authenticated;
insert into public.reports (target_type, target_id, reason) select 'post', id::text, 'false_record' from public.posts where kind = 'catch' and author_id = '00000000-0000-0000-0000-00000000000a';
select test.refused($$select public.resolve_report(1, 'dismissed')$$, 'felhasználó nem zárhat le jelentést', 'jogosultság');
select test.refused($$select public.moderate_post(1, true)$$, 'felhasználó nem rejthet el bejegyzést', 'jogosultság');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false); set role authenticated;
select test.ok((select count(*) from public.reports) = 0, 'más jelentése nem látható (a bejelentett szerzőnek sem)');
select test.refused($$select public.moderate_post((select id from public.posts where kind = 'catch' and author_id = auth.uid()), null, true)$$, 'saját rekordot nem lehet ellenőrzöttnek jelölni', 'jogosultság');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ee","role":"authenticated"}', false); set role authenticated;
select test.ok((select count(*) from public.reports where status = 'open') = 1, 'a moderátor látja a jelentést');
select public.resolve_report((select id from public.reports limit 1), 'actioned');
select public.moderate_post((select id from public.posts where kind = 'catch' and author_id = '00000000-0000-0000-0000-00000000000a'), false, true);
select public.moderate_post((select id from public.posts where kind = 'gear'), true);
select public.ban_user('00000000-0000-0000-0000-0000000000ff', now() + interval '7 days');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', false); set role authenticated;
select test.ok((select count(*) from public.leaderboard) = 1 and (select length_cm from public.leaderboard) = 62, 'ranglista: csak az ellenőrzött, fotós fogás');
select test.ok((select count(*) from public.posts where kind = 'gear') = 0, 'a moderátor által elrejtett bejegyzés másnak rejtve');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false); set role authenticated;
select test.ok((select count(*) from public.posts where kind = 'gear') = 1, 'a szerző a saját elrejtett bejegyzését látja');
select test.ok((select count(*) from public.notifications where kind = 'moderation') = 1, 'a szerző moderációs értesítést kap');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ff","role":"authenticated"}', false); set role authenticated;
select test.refused($$insert into public.posts (kind, body) values ('talk', 'tiltva vagyok')$$, 'kitiltott felhasználó nem posztolhat');
select test.refused($$insert into public.comments (post_id, body) select id, 'hello' from public.posts limit 1$$, 'kitiltott felhasználó nem írhat hozzászólást');
reset role;

-- ---------- communities ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', false); set role authenticated;
select test.ok((select count(*) from public.communities where is_official) = 10, '10 hivatalos közösség');
select test.refused($$insert into public.posts (kind, body, community_id) select 'talk', 'tag sem vagyok', id from public.communities where slug = 'tisza'$$, 'csak tagként lehet a közösségbe posztolni');
insert into public.community_members (community_id) select id from public.communities where slug = 'tisza';
insert into public.posts (kind, body, community_id) select 'talk', 'Hogy áll ma a víz Szegednél?', id from public.communities where slug = 'tisza';
select test.ok((select member_count from public.communities where slug = 'tisza') = 1, 'csatlakozás: taglétszám nő');
select test.refused($$insert into public.community_members (community_id, role) select id, 'moderator' from public.communities where slug = 'duna'$$, 'magát nem teheti meg csoport-moderátornak');
select test.refused($$insert into public.communities (slug, name) values ('sajat', 'Saját csoport')$$, 'csoport közvetlenül nem írható a táblába (csak create_community)');
-- user groups (0002)
select test.ok(public.create_community('Tiszai éjszakai süllőzők', 'Gumihal, sötétben.') > 0, 'saját csoport létrehozható');
select test.ok((select slug from public.communities where name = 'Tiszai éjszakai süllőzők') = 'tiszai-ejszakai-sullozok', 'a csoport azonosítója ékezet nélkül készül');
select test.ok((select is_official = false and member_count = 1 and created_by = auth.uid() from public.communities where name = 'Tiszai éjszakai süllőzők'), 'saját csoport: nem hivatalos, a létrehozó az első tag');
select test.ok((select role from public.community_members m join public.communities c on c.id = m.community_id where c.name = 'Tiszai éjszakai süllőzők' and m.user_id = auth.uid()) = 'moderator', 'a létrehozó a csoport moderátora');
select test.refused($$select public.create_community('tiszai ÉJSZAKAI süllőzők')$$, 'azonos nevű csoport nem lehet kétszer', 'már van');
select test.refused($$select public.create_community('Ez egy kurva jó csoport')$$, 'tiltott szó a csoport nevében elutasítva', 'nem megengedett');
select test.refused($$select public.create_community('ab')$$, 'túl rövid csoportnév elutasítva', '3–60');
select public.create_community('Második csoport'); select public.create_community('Harmadik csoport');
select test.refused($$select public.create_community('Negyedik csoport')$$, 'legfeljebb 3 saját csoport', 'Legfeljebb 3');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ff","role":"authenticated"}', false); set role authenticated;
select test.refused($$select public.create_community('Kitiltott csoportja')$$, 'kitiltott felhasználó nem hozhat létre csoportot', 'ki van tiltva');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', false); set role authenticated;
select test.refused($$select public.delete_community((select id from public.communities where slug = 'masodik-csoport'))$$, 'más csoportját nem törölheti', 'jogosultság');
select test.refused($$select public.delete_community((select id from public.communities where slug = 'tisza'))$$, 'hivatalos csoport nem törölhető', 'jogosultság');
reset role;
set role anon;
select test.refused($$select public.create_community('Névtelen csoport')$$, 'anon kulccsal nem hozható létre csoport');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', false); set role authenticated;
select public.delete_community((select id from public.communities where slug = 'masodik-csoport'));
select test.ok(not exists (select 1 from public.communities where slug = 'masodik-csoport'), 'a saját csoport törölhető');
-- profile picture only from the own folder
update public.profiles set avatar_path = '00000000-0000-0000-0000-00000000000c/avatar-1.jpg' where id = auth.uid();
select test.ok((select avatar_path from public.profiles where id = auth.uid()) like '%/avatar-1.jpg', 'profilkép a saját mappából beállítható');
select test.refused($$update public.profiles set avatar_path = '00000000-0000-0000-0000-00000000000a/p1.jpg' where id = auth.uid()$$, 'profilkép nem mutathat más mappájára');
-- the own water (0003)
update public.profiles set home_water = 'tisza-szeged' where id = auth.uid();
select test.ok((select home_water from public.profiles where id = auth.uid()) = 'tisza-szeged', 'a saját vize beállítható');
select test.refused($$update public.profiles set home_water = 'Tisza; drop table x' where id = auth.uid()$$, 'a víz csak azonosító lehet');
update public.profiles set home_water = 'duna-baja' where id = '00000000-0000-0000-0000-00000000000b';
select test.ok((select home_water from public.profiles where id = '00000000-0000-0000-0000-00000000000b') is distinct from 'duna-baja', 'más vizét nem írhatja át');

-- ---------- storage: one folder per user ----------
insert into storage.objects (bucket_id, name, owner) values ('post-images', '00000000-0000-0000-0000-00000000000c/k1.jpg', auth.uid());
select test.refused($$insert into storage.objects (bucket_id, name, owner) values ('post-images', '00000000-0000-0000-0000-00000000000a/hamis.jpg', auth.uid())$$, 'képet csak a saját mappájába tölthet');
select test.refused($$insert into public.posts (kind, body, images) values ('talk', 'lopott kép', array['00000000-0000-0000-0000-00000000000a/p1.jpg'])$$, 'bejegyzés csak a saját mappájából mutathat képet (0004)');
reset role;

-- ---------- storage: who may read a picture (0004) ----------
-- pub: public profile · pri: private · blk: blocks the viewer · vw: the viewer
select set_config('request.jwt.claims', '', false);
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'pub@example.com'), ('00000000-0000-0000-0000-0000000000a2', 'pri@example.com'),
  ('00000000-0000-0000-0000-0000000000a3', 'blk@example.com'), ('00000000-0000-0000-0000-0000000000a4', 'vw@example.com');
insert into public.profiles (id, username, is_private, avatar_path) values
  ('00000000-0000-0000-0000-0000000000a1', 'kep_pub', false, '00000000-0000-0000-0000-0000000000a1/av.jpg'),
  ('00000000-0000-0000-0000-0000000000a2', 'kep_pri', true, '00000000-0000-0000-0000-0000000000a2/av.jpg'),
  ('00000000-0000-0000-0000-0000000000a3', 'kep_blk', false, '00000000-0000-0000-0000-0000000000a3/av.jpg'),
  ('00000000-0000-0000-0000-0000000000a4', 'kep_vw', false, null);
insert into public.posts (author_id, kind, body, images, hidden) values
  ('00000000-0000-0000-0000-0000000000a1', 'talk', 'nyilvános', array['00000000-0000-0000-0000-0000000000a1/x1.jpg'], false),
  ('00000000-0000-0000-0000-0000000000a1', 'talk', 'elrejtett', array['00000000-0000-0000-0000-0000000000a1/x2.jpg'], true),
  ('00000000-0000-0000-0000-0000000000a2', 'talk', 'privát', array['00000000-0000-0000-0000-0000000000a2/y1.jpg'], false),
  ('00000000-0000-0000-0000-0000000000a3', 'talk', 'letiltó', array['00000000-0000-0000-0000-0000000000a3/z1.jpg'], false);
insert into public.blocks (blocker_id, blocked_id) values ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a4');
insert into storage.objects (bucket_id, name) select 'post-images', n from unnest(array[
  '00000000-0000-0000-0000-0000000000a1/x1.jpg', '00000000-0000-0000-0000-0000000000a1/x2.jpg', '00000000-0000-0000-0000-0000000000a1/av.jpg',
  '00000000-0000-0000-0000-0000000000a1/arva.jpg', '00000000-0000-0000-0000-0000000000a2/y1.jpg', '00000000-0000-0000-0000-0000000000a2/av.jpg',
  '00000000-0000-0000-0000-0000000000a3/z1.jpg', '00000000-0000-0000-0000-0000000000a3/av.jpg', '00000000-0000-0000-0000-0000000000a4/sajat.jpg']) n;
create function test.sees(f text) returns boolean language sql as $$ select exists (select 1 from storage.objects where bucket_id = 'post-images' and name like '%' || f) $$;
grant execute on function test.sees(text) to authenticated;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}', false); set role authenticated;
select test.ok(test.sees('a1/x1.jpg') and test.sees('a1/av.jpg'), 'kép: nyilvános bejegyzés képe és profilkép látható');
select test.ok(test.sees('a4/sajat.jpg'), 'kép: a saját mappa (még bejegyzés nélkül is) látható');
select test.ok(not test.sees('a1/x2.jpg'), 'kép: elrejtett (moderált) bejegyzés képe nem látható');
select test.ok(not test.sees('a2/y1.jpg'), 'kép: privát fiók bejegyzésének képe követés nélkül nem látható');
select test.ok(not test.sees('a3/z1.jpg') and not test.sees('a3/av.jpg'), 'kép: aki letiltott, annak képei és profilképe nem láthatók');
select test.ok(not test.sees('a1/arva.jpg'), 'kép: semmihez nem tartozó (törölt bejegyzésből maradt) fájl nem látható');
select test.ok((select count(*) from storage.objects where bucket_id = 'post-images' and name like '%-0000000000a_/%') = 4, 'kép: a tároló listázása csak a látható fájlokat adja');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ee","role":"authenticated"}', false); set role authenticated;
select test.ok(test.sees('a1/x2.jpg'), 'kép: moderátor látja az elrejtett bejegyzés képét');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', false); set role authenticated;
delete from public.posts where body = 'nyilvános' and author_id = auth.uid();
select test.ok(test.sees('a1/x1.jpg') and test.sees('a1/arva.jpg'), 'kép: a tulajdonos a saját fájljait (törlés után is) látja');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}', false); set role authenticated;
select test.ok(not test.sees('a1/x1.jpg'), 'kép: törölt bejegyzés képe másnak már nem látható');
reset role;

-- ---------- export and account deletion ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false); set role authenticated;
select test.ok(jsonb_array_length(public.export_my_data() -> 'posts') = 3 and (public.export_my_data() -> 'profile' ->> 'username') = 'alice'
               and not (public.export_my_data() -> 'profile') ? 'role', 'adatexport: a saját bejegyzések és profil');
select public.delete_my_account();
reset role;
select test.ok(not exists (select 1 from auth.users where email = 'alice@example.com') and not exists (select 1 from public.posts where author_id = '00000000-0000-0000-0000-00000000000a')
               and not exists (select 1 from public.comments c join public.posts p on p.id = c.post_id where p.author_id = '00000000-0000-0000-0000-00000000000a')
               and not exists (select 1 from public.follows where followee_id = '00000000-0000-0000-0000-00000000000a'), 'fióktörlés: a fiók és minden tartalma törlődik');
