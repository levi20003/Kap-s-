-- Kapás Közösség, 7. lépés: javítások a bekapcsolás előtt.
-- A 0001–0006 után fut; azokat nem írja át (néhány függvényt, nézetet és policyt create or replace / drop + create cserél).
-- Lényeg:
--   * értesítést közvetlenül senki nem küldhet: a Supabase minden új függvényre futtatási jogot ad a belépett felhasználóknak is, a 0001 ezt
--     csak a public és az anon szereptől vette vissza, így a notify_user() bárki nevében, bárkinek, tetszőleges szöveggel hívható volt;
--   * a táblák jogai egy helyen, teljes listával: pontosan ennyi, akármit ad a Supabase magától (a tests/db/run.sh mindkét esetet nézi);
--   * a feltöltés idejét a szerver adja: a kérésben küldött created_at-tel kijátszható volt a gyakorisági korlát és a kihívás ideje;
--   * oda-vissza kapcsolgatással (követés, szerep, kitiltás, hozzászólás törlése és újraírása) senki nem árasztható el értesítéssel;
--   * amit a Kapás moderátorai vagy a jelentések rejtettek el, azt a csoport moderátora nem hozhatja vissza;
--   * a tiltott szavak szűrője a profil szövegeire is lefut;
--   * hogy ki melyik csoport tagja, csak a tagtársak látják; hogy ki mit kedvelt, csak az, aki kedvelte;
--   * az adatkivitel teljes.

-- ---------- 1. jogok ----------
-- a belső függvényeket csak az adatbázis hívja (a triggerek futtatásához a felhasználónak nem kell jog a trigger-függvényre)
revoke execute on function public.notify_user(uuid, text, uuid, bigint, bigint, text), public.guard_write(), public.check_catch(), public.on_like(),
  public.on_comment(), public.on_follow(), public.on_post(), public.on_member(), public.on_block(), public.on_report() from public, anon, authenticated;
-- a táblák és nézetek: belépés nélkül semmi; belépve ennyi, és ezen belül a soronkénti szabályok döntenek
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant select on public.posts, public.comments, public.likes, public.saves, public.follows, public.blocks, public.reports, public.notifications, public.communities,
  public.community_members, public.community_bans, public.challenges, public.banned_words, public.feed, public.leaderboard to authenticated;
grant insert on public.profiles, public.posts, public.comments, public.likes, public.saves, public.follows, public.blocks, public.reports,
  public.community_members, public.communities, public.banned_words to authenticated;
grant delete on public.posts, public.comments, public.likes, public.saves, public.follows, public.blocks, public.notifications,
  public.community_members, public.communities, public.banned_words to authenticated;
grant update on public.communities, public.banned_words to authenticated;           -- a policyk miatt csak a Kapás moderátorai
grant update (body) on public.posts to authenticated;
grant update (status) on public.follows to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant select (id, username, display_name, bio, avatar_path, fav_method, fav_species, fav_lures, home_water, is_private, catches_public, role, created_at),
  update (username, display_name, bio, avatar_path, fav_method, fav_species, fav_lures, home_water, is_private, catches_public, notify) on public.profiles to authenticated;
-- ami ezután készül, az se kapjon jogot magától: a kellő jogot mindegyik migráció kiírja (a függvényeknél a public szereptől is vissza kell venni)
alter default privileges in schema public revoke execute on functions from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

-- ---------- 2. a feltöltés ideje a szerveré ----------
-- a 0005 függvénye, egyetlen új sorral (new.created_at)
create or replace function public.guard_write() returns trigger language plpgsql security definer set search_path = public as $$
declare n int; lim int; win interval; who uuid := auth.uid();
begin
  if who is null then return new; end if;                          -- service role / migrations
  if is_banned(who) then raise exception 'A fiókod ki van tiltva.' using errcode = 'P0001'; end if;
  if tg_op = 'INSERT' then new.created_at := now(); end if;        -- the limits, the feed and the challenges all count from this
  if tg_table_name in ('posts', 'comments') then          -- (nested: plpgsql does not short-circuit, other tables have no body)
    if not clean_text(new.body) then raise exception 'A szöveg nem megengedett kifejezést tartalmaz.' using errcode = 'P0001'; end if;
    if (select count(*) from regexp_matches(coalesce(new.body, ''), '(https?://|www\.)', 'gi')) > 2 then
      raise exception 'Legfeljebb 2 link lehet egy szövegben.' using errcode = 'P0001'; end if;
    if char_length(coalesce(new.body, '')) >= 8 then
      if tg_table_name = 'posts' then
        select count(*) into n from posts where author_id = who and body = new.body and id <> new.id and created_at > now() - interval '10 minutes';
      else
        select count(*) into n from comments where author_id = who and body = new.body and created_at > now() - interval '10 minutes';
      end if;
      if n > 0 then raise exception 'Ezt a szöveget az imént már elküldted.' using errcode = 'P0001'; end if;
    end if;
  end if;
  if tg_op = 'UPDATE' then return new; end if;             -- editing the text is not a new write
  if tg_table_name = 'posts' then lim := 5; win := interval '1 minute';
    select count(*) into n from posts where author_id = who and created_at > now() - win;
  elsif tg_table_name = 'comments' then lim := 20; win := interval '1 minute';
    select count(*) into n from comments where author_id = who and created_at > now() - win;
  elsif tg_table_name = 'likes' then lim := 60; win := interval '1 minute';
    select count(*) into n from likes where user_id = who and created_at > now() - win;
  elsif tg_table_name = 'reports' then lim := 10; win := interval '1 hour';
    select count(*) into n from reports where reporter_id = who and created_at > now() - win;
  elsif tg_table_name = 'follows' then lim := 60; win := interval '1 hour';
    select count(*) into n from follows where follower_id = who and created_at > now() - win;
  end if;
  if lim is not null and n >= lim then raise exception 'Túl sok művelet rövid idő alatt. Próbáld újra kicsit később.' using errcode = 'P0001'; end if;
  return new;
end $$;

-- ---------- 3. értesítések: ugyanaz ugyanattól naponta egyszer, és a moderátor neve nem derül ki ----------
create or replace function public.notify_user(target uuid, k text, actor uuid, pid bigint default null, cid bigint default null, txt text default null)
returns void language plpgsql security definer set search_path = public as $$
declare who uuid := case when k = 'moderation' then null else actor end;   -- who moderated is not shown to the other side
begin
  if target is null or target = actor then return; end if;
  if not coalesce((select (notify ->> (case when k = 'follow_request' then 'follow' else k end))::boolean from profiles where id = target), true) then return; end if;
  -- the Kapás moderators are not limited; a comment on the same post is announced at most ten times a day per person, anything else once
  if actor is not null and not is_staff(actor) and (
       select count(*) from (select 1 from notifications n where n.user_id = target and n.created_at > now() - interval '1 day' and n.kind = k
                                and n.actor_id is not distinct from who and n.post_id is not distinct from pid
                                and n.community_id is not distinct from cid and n.text is not distinct from txt limit 10) x)
     >= (case when k = 'comment' then 10 else 1 end) then return; end if;
  insert into notifications (user_id, kind, actor_id, post_id, community_id, text) values (target, k, who, pid, cid, txt);
end $$;
-- an accepted request is not "started to follow you"
create or replace function public.on_follow() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform notify_user(new.followee_id, case when new.status = 'pending' then 'follow_request' else 'follow' end, new.follower_id);
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'accepted' then
    perform notify_user(new.follower_id, 'follow', new.followee_id, null, null, 'elfogadta a követési kérelmedet');
  end if;
  return new;
end $$;
-- the 0006 function; banning someone who was never a member tells them nothing (a group anyone can start could be used to message strangers)
create or replace function public.remove_member(cid bigint, uid uuid, p_ban boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare owner uuid; nm text; cur text;
begin
  select created_by, name into owner, nm from communities where id = cid;
  if nm is null then raise exception 'Nincs ilyen csoport.' using errcode = 'P0001'; end if;
  if not (is_staff(auth.uid()) or is_group_mod(auth.uid(), cid)) then raise exception 'Nincs jogosultságod.' using errcode = '42501'; end if;
  if uid = auth.uid() then raise exception 'Magadat a Kilépés gombbal veheted ki.' using errcode = 'P0001'; end if;
  if uid = owner then raise exception 'Az alapító nem távolítható el.' using errcode = 'P0001'; end if;
  select role into cur from community_members where community_id = cid and user_id = uid;
  if cur = 'moderator' and not (is_staff(auth.uid()) or owner = auth.uid()) then
    raise exception 'Moderátort csak az alapító távolíthat el.' using errcode = '42501'; end if;
  delete from community_members where community_id = cid and user_id = uid;
  if p_ban then insert into community_bans (community_id, user_id, banned_by) values (cid, uid, auth.uid()) on conflict do nothing; end if;
  if cur is not null then perform notify_user(uid, 'moderation', auth.uid(), null, cid, 'Eltávolítottak ebből a csoportból: ' || nm); end if;
end $$;

-- a deleted challenge takes its notice with it (nobody is sent to a challenge that is gone, and starting it again does not pile up notices)
create or replace function public.delete_challenge(chid bigint) returns void language plpgsql security definer set search_path = public as $$
declare c bigint; creator uuid; t text;
begin
  select community_id, created_by, title into c, creator, t from challenges where id = chid;
  if not found then raise exception 'Nincs ilyen kihívás.' using errcode = 'P0001'; end if;
  if not (is_staff(auth.uid()) or creator = auth.uid() or (c is not null and is_group_mod(auth.uid(), c))) then
    raise exception 'Nincs jogosultságod.' using errcode = '42501'; end if;
  delete from challenges where id = chid;
  delete from notifications where kind = 'challenge' and community_id is not distinct from c and text = 'Új kihívás: ' || t;
end $$;

-- ---------- 4. ki rejtette el: a csoport moderátora csak azt hozhatja vissza, amit egy csoportmoderátor rejtett el ----------
-- staff: a Kapás moderátora döntött · reports: 3 jelentő miatt, a döntésig · group: a csoport moderátora · null: nem rejtett (vagy a 0007 előtti: mint a staff)
alter table public.posts add column hidden_by text check (hidden_by in ('staff', 'group', 'reports'));
alter table public.posts add constraint posts_hidden_by_ok check (hidden or hidden_by is null);

-- a csoport moderátora a csoportmoderátor által elrejtettet látja is (különben nem tudná visszahozni); a többi elrejtettet csak a szerző és a Kapás moderátorai
create or replace function public.can_see_post(viewer uuid, pid bigint) returns boolean language sql stable security definer set search_path = public as $$
  select asks_self(viewer) and exists (select 1 from posts p where p.id = pid and (p.author_id = viewer
    or ((not p.hidden or (p.hidden_by = 'group' and is_group_mod(viewer, p.community_id))) and can_see_author(viewer, p.author_id, p.kind = 'catch')))) $$;

create or replace function public.moderate_post(pid bigint, hide boolean, verify boolean default null) returns void
language plpgsql security definer set search_path = public as $$
declare c bigint; a uuid; was boolean; who text; staff boolean := is_staff(auth.uid());
begin
  select community_id, author_id, hidden, hidden_by into c, a, was, who from posts where id = pid for update;
  if not (staff or is_group_mod(auth.uid(), c)) then raise exception 'Nincs jogosultságod.' using errcode = '42501'; end if;
  if a is null then raise exception 'Nincs ilyen bejegyzés.' using errcode = 'P0001'; end if;
  if verify is not null and not staff then raise exception 'Rekordot csak moderátor ellenőrizhet.' using errcode = '42501'; end if;
  if hide is false and was and not staff and who is distinct from 'group' then
    raise exception 'Ezt a bejegyzést nem a csoport moderátora rejtette el, ezért csak a Kapás moderátorai hozhatják vissza.' using errcode = '42501'; end if;
  update posts set hidden = coalesce(hide, hidden), record_verified = coalesce(verify, record_verified),
    hidden_by = case when hide is null then hidden_by when not hide then null when staff then 'staff'
                     when was then coalesce(hidden_by, 'staff') else 'group' end        -- a group moderator never weakens an earlier decision
   where id = pid;
  if hide and (staff or not was) then
    perform notify_user(a, 'moderation', auth.uid(), pid, null,
      case when staff then 'Egy bejegyzésedet a moderátor elrejtette.' else 'Egy bejegyzésedet a csoport moderátora elrejtette.' end); end if;
end $$;

create or replace function public.on_report() returns trigger language plpgsql security definer set search_path = public as $$
declare n int; a uuid; was boolean;
begin
  if new.target_type not in ('post', 'comment') or new.target_id !~ '^[0-9]{1,18}$' then return new; end if;
  select count(distinct reporter_id) into n from reports where target_type = new.target_type and target_id = new.target_id and status = 'open';
  if n < 3 then return new; end if;
  if new.target_type = 'post' then
    -- also when the group had hidden it: from now on the Kapás moderators decide
    select author_id, hidden into a, was from posts where id = new.target_id::bigint for update;
    update posts set hidden = true, hidden_by = 'reports' where id = new.target_id::bigint and (not hidden or hidden_by = 'group');
    if a is not null and not was then perform notify_user(a, 'moderation', null, new.target_id::bigint, null,
      'Egy bejegyzésedet többen jelentették, ezért a moderátor döntéséig rejtve van.'); end if;
  else
    update comments set hidden = true where id = new.target_id::bigint and not hidden returning author_id into a;
    if a is not null then perform notify_user(a, 'moderation', null, null, null,
      'Egy hozzászólásodat többen jelentették, ezért a moderátor döntéséig rejtve van.'); end if;
  end if;
  return new;
end $$;

create or replace function public.review_target(ttype text, tid text, keep_hidden boolean) returns void
language plpgsql security definer set search_path = public as $$
declare a uuid;
begin
  if not is_staff(auth.uid()) then raise exception 'Nincs jogosultságod.' using errcode = '42501'; end if;
  if ttype not in ('post', 'comment', 'profile') then raise exception 'Ismeretlen tartalomtípus.' using errcode = 'P0001'; end if;
  if ttype = 'post' and tid ~ '^[0-9]{1,18}$' then
    update posts set hidden = keep_hidden, hidden_by = case when keep_hidden then 'staff' end where id = tid::bigint returning author_id into a;
    if keep_hidden and a is not null then perform notify_user(a, 'moderation', auth.uid(), tid::bigint, null, 'Egy bejegyzésedet a moderátor elrejtette.'); end if;
  elsif ttype = 'comment' and tid ~ '^[0-9]{1,18}$' then
    update comments set hidden = keep_hidden where id = tid::bigint;
  end if;
  update reports set status = case when keep_hidden then 'actioned' else 'dismissed' end, handled_by = auth.uid()
   where target_type = ttype and target_id = tid and status = 'open';
end $$;

-- a feed: a szerző azt is lássa, ki rejtette el a bejegyzését (moderátor, a csoport moderátora vagy a jelentések)
create or replace view public.feed with (security_invoker = true) as
  select p.id, p.author_id, p.community_id, p.kind, p.body, p.images, p.catch, p.record_verified, p.like_count, p.comment_count, p.created_at,
         pr.username, pr.display_name, pr.avatar_path,
         exists (select 1 from likes l where l.post_id = p.id and l.user_id = auth.uid()) as liked,
         exists (select 1 from saves s where s.post_id = p.id and s.user_id = auth.uid()) as saved,
         exists (select 1 from follows f where f.follower_id = auth.uid() and f.followee_id = p.author_id and f.status = 'accepted') as following,
         p.hidden, p.hidden_by
    from posts p join profiles pr on pr.id = p.author_id;

-- ---------- 5. a tiltott szavak a profilban sem ----------
create function public.guard_profile() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;                   -- service role / migrations
  if tg_op = 'INSERT' then new.created_at := now(); end if;
  -- digits and the two separators count as spaces: "szo1", "szo_ka" are caught, a longer word that only begins with it is not
  if not clean_text(regexp_replace(coalesce(new.username, ''), '[0-9_.]+', ' ', 'g')) then
    raise exception 'Ez a felhasználónév nem megengedett kifejezést tartalmaz.' using errcode = 'P0001'; end if;
  if not clean_text(new.display_name) then raise exception 'A megjelenő név nem megengedett kifejezést tartalmaz.' using errcode = 'P0001'; end if;
  if not clean_text(new.bio) then raise exception 'A bemutatkozás nem megengedett kifejezést tartalmaz.' using errcode = 'P0001'; end if;
  if not clean_text(concat_ws(' | ', new.fav_method, array_to_string(new.fav_species, ' | '), array_to_string(new.fav_lures, ' | '))) then
    raise exception 'A kedvencek között nem megengedett kifejezés van.' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger profiles_guard before insert or update of username, display_name, bio, fav_method, fav_species, fav_lures on public.profiles
  for each row execute function guard_profile();

-- ---------- 6. ki melyik csoport tagja, ki mit kedvelt ----------
create or replace function public.is_group_mod(uid uuid, cid bigint) returns boolean language sql stable security definer set search_path = public as $$
  select uid is not null and asks_self(uid) and exists (select 1 from community_members where community_id = cid and user_id = uid and role = 'moderator') $$;
create function public.is_member(uid uuid, cid bigint) returns boolean language sql stable security definer set search_path = public as $$
  select uid is not null and asks_self(uid) and exists (select 1 from community_members where community_id = cid and user_id = uid) $$;
-- the own rows; the group's moderators and the staff see everyone; a member sees the members whose profile is open to them
drop policy members_read on public.community_members;
create policy members_read on public.community_members for select to authenticated
  using (user_id = auth.uid() or is_staff(auth.uid()) or is_group_mod(auth.uid(), community_id)
         or (is_member(auth.uid(), community_id) and can_see_author(auth.uid(), user_id)));
-- the number of likes is on the post; the names are nobody else's business (the author is told in a notification)
drop policy likes_read on public.likes;
create policy likes_read on public.likes for select to authenticated using (user_id = auth.uid());

-- ---------- 7. az adatkivitel: minden, ami a felhasználóról vagy tőle van ----------
-- other people appear only with their public name; who handled a report or banned from a group is not in it
create or replace function public.export_my_data() returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'account', (select jsonb_build_object('id', u.id, 'email', u.email, 'created_at', u.created_at) from auth.users u where u.id = auth.uid()),
    'profile', (select to_jsonb(p) - 'role' from profiles p where id = auth.uid()),
    'posts', coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from posts x where author_id = auth.uid()), '[]'),
    'comments', coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from comments x where author_id = auth.uid()), '[]'),
    'likes', coalesce((select jsonb_agg(jsonb_build_object('post_id', post_id, 'created_at', created_at) order by created_at) from likes where user_id = auth.uid()), '[]'),
    'saves', coalesce((select jsonb_agg(jsonb_build_object('post_id', post_id, 'created_at', created_at) order by created_at) from saves where user_id = auth.uid()), '[]'),
    'following', coalesce((select jsonb_agg(jsonb_build_object('username', p.username, 'status', f.status, 'created_at', f.created_at) order by f.created_at)
                             from follows f join profiles p on p.id = f.followee_id where f.follower_id = auth.uid()), '[]'),
    'followers', coalesce((select jsonb_agg(jsonb_build_object('username', p.username, 'status', f.status, 'created_at', f.created_at) order by f.created_at)
                             from follows f join profiles p on p.id = f.follower_id where f.followee_id = auth.uid()), '[]'),
    'blocked', coalesce((select jsonb_agg(jsonb_build_object('username', p.username, 'created_at', b.created_at) order by b.created_at)
                           from blocks b join profiles p on p.id = b.blocked_id where b.blocker_id = auth.uid()), '[]'),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'role', m.role, 'joined_at', m.joined_at) order by m.joined_at)
                          from community_members m join communities c on c.id = m.community_id where m.user_id = auth.uid()), '[]'),
    'groups_founded', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'description', c.description, 'water', c.water, 'created_at', c.created_at) order by c.id)
                                  from communities c where c.created_by = auth.uid()), '[]'),
    'group_bans', coalesce((select jsonb_agg(jsonb_build_object('group', c.name, 'created_at', b.created_at) order by b.created_at)
                              from community_bans b join communities c on c.id = b.community_id where b.user_id = auth.uid()), '[]'),
    'challenges', coalesce((select jsonb_agg(to_jsonb(x) - 'created_by' order by x.id) from challenges x where created_by = auth.uid()), '[]'),
    'reports', coalesce((select jsonb_agg(to_jsonb(x) - 'handled_by' - 'reporter_id' order by x.id) from reports x where reporter_id = auth.uid()), '[]'),
    'notifications', coalesce((select jsonb_agg(jsonb_build_object('kind', n.kind, 'from', p.username, 'post_id', n.post_id, 'community_id', n.community_id, 'text', n.text,
                                 'read_at', n.read_at, 'created_at', n.created_at) order by n.id) from notifications n left join profiles p on p.id = n.actor_id where n.user_id = auth.uid()), '[]'),
    'files', coalesce((select jsonb_agg(jsonb_build_object('name', o.name, 'created_at', o.created_at) order by o.created_at)
                         from storage.objects o where o.bucket_id = 'post-images' and split_part(o.name, '/', 1) = auth.uid()::text), '[]'),
    'exported_at', now()) end $$;

-- ---------- jogosultságok ----------
revoke execute on function public.guard_profile() from public, anon, authenticated;
revoke execute on function public.is_member(uuid, bigint) from public, anon;
grant execute on function public.is_member(uuid, bigint) to authenticated;   -- the members_read policy calls it as the signed-in user
