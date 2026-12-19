-- Kapás Közösség, 5. lépés: adatvédelem, visszaélés elleni védelem, moderációs sor, profilstatisztika.
-- A 0001–0004 után fut; azokat nem írja át (néhány függvényt és policyt create or replace / drop + create cserél).
-- Lényeg:
--   * a profil privát oszlopai (értesítési beállítás, tiltás) másnak nem olvashatók: oszloponkénti select jog + my_settings();
--   * a security definer segédfüggvények csak a hívóról adnak választ (más letiltásait, követéseit nem lehet kifürkészni);
--   * a fogás-bejegyzés szöveges mezőiben sincs hely vagy koordináta;
--   * spam ellen: legfeljebb 2 link, ugyanaz a szöveg 10 percen belül nem, egy kedvelés-értesítés naponta;
--   * jelentés: egy ember egyszer jelenthet egy tartalmat; 3 különböző jelentőnél a tartalom magától elrejtődik a moderátori döntésig.

-- ---------- 1. rövid listák, kedvenc csalik ----------
create function public.short_items(a text[], n int, len int) returns boolean language sql immutable as $$
  select a is null or (cardinality(a) <= n and not exists (select 1 from unnest(a) x where x is null or char_length(x) not between 1 and len))
$$;
alter table public.profiles add column fav_lures text[] not null default '{}' check (public.short_items(fav_lures, 5, 40));
alter table public.profiles add constraint profiles_fav_species_short check (public.short_items(fav_species, 5, 40));
grant update (fav_lures) on public.profiles to authenticated;

-- ---------- 2. a profil privát oszlopai ----------
-- mások csak a nyilvános kártyát látják; a saját értesítési beállítás és tiltás a my_settings()-ből jön
revoke select on public.profiles from authenticated;
grant select (id, username, display_name, bio, avatar_path, fav_method, fav_species, fav_lures, home_water, is_private, catches_public, role, created_at)
  on public.profiles to authenticated;
create function public.my_settings() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('notify', notify, 'banned_until', banned_until) from profiles where id = auth.uid() $$;

-- ---------- 3. a segédfüggvények csak a hívóról válaszolnak ----------
-- (a policyk mindig auth.uid()-dal hívják őket; közvetlen RPC-hívással így nem lehet más kapcsolatait lekérdezni)
create function public.asks_self(viewer uuid) returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is null or viewer is not distinct from auth.uid() or is_staff(auth.uid()) $$;
create or replace function public.is_blocked(a uuid, b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select (auth.uid() is null or auth.uid() in (a, b) or is_staff(auth.uid()))
     and exists (select 1 from blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)) $$;
create or replace function public.can_see_author(viewer uuid, author uuid, is_catch boolean default false) returns boolean
language sql stable security definer set search_path = public as $$
  select asks_self(viewer) and (viewer = author or (
    not is_banned(author) and not (viewer is not null and is_blocked(viewer, author)) and exists (
      select 1 from profiles p where p.id = author and (
        (not p.is_private and (not is_catch or p.catches_public))
        or exists (select 1 from follows f where f.follower_id = viewer and f.followee_id = author and f.status = 'accepted')))))
$$;
create or replace function public.can_see_post(viewer uuid, pid bigint) returns boolean language sql stable security definer set search_path = public as $$
  select asks_self(viewer) and exists (select 1 from posts p where p.id = pid
    and (p.author_id = viewer or (not p.hidden and can_see_author(viewer, p.author_id, p.kind = 'catch')))) $$;
create or replace function public.can_see_image(viewer uuid, path text) returns boolean language sql stable security definer set search_path = public as $$
  select viewer is not null and asks_self(viewer) and (
    split_part(path, '/', 1) = viewer::text
    or exists (select 1 from posts p where p.images @> array[path] and (can_see_post(viewer, p.id) or is_staff(viewer)))
    or exists (select 1 from profiles pr where pr.avatar_path = path
               and (pr.id = viewer or (not is_banned(pr.id) and not is_blocked(viewer, pr.id)) or is_staff(viewer)))) $$;

-- a profilkártya: aki letiltott valakit, a saját tiltólistáján látja a nevét (különben nem tudná, kit old fel); fordítva továbbra sem
drop policy profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or (not is_banned(id) and not is_blocked(auth.uid(), id)) or is_staff(auth.uid())
         or exists (select 1 from blocks b where b.blocker_id = auth.uid() and b.blocked_id = profiles.id));

-- a követési lista: mindkét fél legyen látható (különben egy letiltó vagy privát horgász kapcsolatai kiolvashatók lennének)
drop policy follows_read on public.follows;
create policy follows_read on public.follows for select to authenticated
  using (follower_id = auth.uid() or followee_id = auth.uid()
         or (status = 'accepted' and can_see_author(auth.uid(), followee_id) and can_see_author(auth.uid(), follower_id)));

-- ---------- 4. a megosztott fogás szöveges mezői: hossz, és se szám a víz nevében, se koordinátaszerű szöveg ----------
create function public.catch_values_ok(c jsonb) returns boolean language sql immutable as $$
  select c is null or (
        coalesce(char_length(c ->> 'species') <= 40, true)
    and coalesce(char_length(c ->> 'lure') <= 60, true)
    and coalesce(char_length(c ->> 'method') <= 40, true)
    and coalesce(char_length(c ->> 'water') <= 40 and (c ->> 'water') !~ '[0-9]', true)
    and coalesce(char_length(c ->> 'region') <= 40 and (c ->> 'region') !~ '[0-9]', true)
    and (c -> 'length_cm' is null or jsonb_typeof(c -> 'length_cm') = 'number')
    and (c -> 'weight_kg' is null or jsonb_typeof(c -> 'weight_kg') = 'number')
    and not exists (select 1 from jsonb_each(c) e where jsonb_typeof(e.value) = 'string'
                    and ((e.value #>> '{}') ~ '[0-9][.,][0-9]{3,}' or (e.value #>> '{}') ~ '[°′″]'))) $$;
create function public.check_catch() returns trigger language plpgsql as $$
begin
  if not public.catch_values_ok(new.catch) then
    raise exception 'A fogás adatai hibásak, vagy helyet, koordinátát tartalmaznak.' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger posts_catch_values before insert or update of catch on public.posts for each row execute function check_catch();

-- ---------- 5. indexek a szűrőkhöz és a mentettekhez ----------
create index posts_species_idx on public.posts ((catch ->> 'species'), created_at desc) where kind = 'catch';
create index posts_water_idx on public.posts ((catch ->> 'water'), created_at desc) where kind = 'catch';
create index saves_user_idx on public.saves (user_id, created_at desc);
create index likes_user_idx on public.likes (user_id);
create index reports_target_idx on public.reports (target_type, target_id) where status = 'open';

-- ---------- 6. a feed: a szerző a saját elrejtett bejegyzését jelölve látja ----------
create or replace view public.feed with (security_invoker = true) as
  select p.id, p.author_id, p.community_id, p.kind, p.body, p.images, p.catch, p.record_verified, p.like_count, p.comment_count, p.created_at,
         pr.username, pr.display_name, pr.avatar_path,
         exists (select 1 from likes l where l.post_id = p.id and l.user_id = auth.uid()) as liked,
         exists (select 1 from saves s where s.post_id = p.id and s.user_id = auth.uid()) as saved,
         exists (select 1 from follows f where f.follower_id = auth.uid() and f.followee_id = p.author_id and f.status = 'accepted') as following,
         p.hidden
    from posts p join profiles pr on pr.id = p.author_id;

-- ---------- 7. profilstatisztika: csak abból, amit a hívó is láthat (security invoker) ----------
create function public.profile_stats(uid uuid) returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'posts', count(*),
    'catches', count(*) filter (where kind = 'catch'),
    'species', count(distinct catch ->> 'species') filter (where kind = 'catch'),
    'verified', count(*) filter (where record_verified),
    'released', count(*) filter (where catch ->> 'released' = 'true'),
    'likes', coalesce(sum(like_count), 0),
    'best', (select jsonb_build_object('species', b.catch ->> 'species', 'length_cm', (b.catch ->> 'length_cm')::numeric)
               from posts b where b.author_id = uid and b.kind = 'catch' and not b.hidden and (b.catch ->> 'length_cm') ~ '^[0-9]+(\.[0-9]+)?$'
              order by (b.catch ->> 'length_cm')::numeric desc limit 1),
    'top_species', (select coalesce(jsonb_agg(s.sp order by s.n desc, s.sp), '[]') from
                     (select catch ->> 'species' as sp, count(*) as n from posts t where t.author_id = uid and t.kind = 'catch' and not t.hidden
                       group by 1 order by 2 desc, 1 limit 3) s))
    from posts where author_id = uid and not hidden $$;

-- ---------- 8. spam: kedvelés-értesítés naponta egyszer, legfeljebb 2 link, ismételt szöveg ----------
create or replace function public.on_like() returns trigger language plpgsql security definer set search_path = public as $$
declare a uuid;
begin
  if tg_op = 'INSERT' then
    update posts set like_count = like_count + 1 where id = new.post_id returning author_id into a;
    -- kedvelés–visszavonás–kedvelés ne árassza el a szerzőt
    if not exists (select 1 from notifications n where n.user_id = a and n.kind = 'like' and n.actor_id = new.user_id and n.post_id = new.post_id
                    and n.created_at > now() - interval '1 day') then
      perform notify_user(a, 'like', new.user_id, new.post_id);
    end if;
    return new;
  end if;
  update posts set like_count = greatest(0, like_count - 1) where id = old.post_id;
  return old;
end $$;

create or replace function public.guard_write() returns trigger language plpgsql security definer set search_path = public as $$
declare n int; lim int; win interval; who uuid := auth.uid();
begin
  if who is null then return new; end if;                          -- service role / migrations
  if is_banned(who) then raise exception 'A fiókod ki van tiltva.' using errcode = 'P0001'; end if;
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

-- ---------- 9. jelentések: egyszer tartalmanként, 3 jelentőnél automatikus elrejtés ----------
create unique index reports_once_idx on public.reports (reporter_id, target_type, target_id);
create function public.on_report() returns trigger language plpgsql security definer set search_path = public as $$
declare n int; a uuid;
begin
  if new.target_type not in ('post', 'comment') or new.target_id !~ '^[0-9]{1,18}$' then return new; end if;
  select count(distinct reporter_id) into n from reports where target_type = new.target_type and target_id = new.target_id and status = 'open';
  if n < 3 then return new; end if;
  if new.target_type = 'post' then
    update posts set hidden = true where id = new.target_id::bigint and not hidden returning author_id into a;
    if a is not null then perform notify_user(a, 'moderation', null, new.target_id::bigint, null,
      'Egy bejegyzésedet többen jelentették, ezért a moderátor döntéséig rejtve van.'); end if;
  else
    update comments set hidden = true where id = new.target_id::bigint and not hidden returning author_id into a;
    if a is not null then perform notify_user(a, 'moderation', null, null, null,
      'Egy hozzászólásodat többen jelentették, ezért a moderátor döntéséig rejtve van.'); end if;
  end if;
  return new;
end $$;
create trigger reports_autohide after insert on public.reports for each row execute function on_report();

-- ---------- 10. moderációs sor: tartalmanként összevonva ----------
create function public.mod_queue() returns table (target_type text, target_id text, reporters int, reasons text[], notes text[], first_at timestamptz,
  hidden boolean, preview text, author_id uuid, author text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_staff(auth.uid()) then raise exception 'Nincs jogosultságod.' using errcode = '42501'; end if;
  return query
  with r as (
    select x.target_type, x.target_id, count(distinct x.reporter_id)::int as reporters, array_agg(distinct x.reason) as reasons,
           array_remove(array_agg(x.note order by x.created_at), null) as notes, min(x.created_at) as first_at
      from reports x where x.status = 'open' group by x.target_type, x.target_id)
  select r.target_type, r.target_id, r.reporters, r.reasons, r.notes[1:5], r.first_at,
         coalesce(p.hidden, c.hidden, false),
         left(coalesce(p.body, c.body, pr.bio, ''), 200),
         coalesce(p.author_id, c.author_id, pr.id),
         coalesce(pa.username, ca.username, pr.username)
    from r
    left join posts p on r.target_type = 'post' and r.target_id ~ '^[0-9]{1,18}$' and p.id = r.target_id::bigint
    left join profiles pa on pa.id = p.author_id
    left join comments c on r.target_type = 'comment' and r.target_id ~ '^[0-9]{1,18}$' and c.id = r.target_id::bigint
    left join profiles ca on ca.id = c.author_id
    left join profiles pr on r.target_type = 'profile' and pr.id::text = r.target_id
   order by r.reporters desc, r.first_at
   limit 100;
end $$;

-- a döntés: elrejtve marad (actioned) vagy visszakerül (dismissed); a tartalom összes nyitott jelentése lezárul
create function public.review_target(ttype text, tid text, keep_hidden boolean) returns void
language plpgsql security definer set search_path = public as $$
declare a uuid;
begin
  if not is_staff(auth.uid()) then raise exception 'Nincs jogosultságod.' using errcode = '42501'; end if;
  if ttype not in ('post', 'comment', 'profile') then raise exception 'Ismeretlen tartalomtípus.' using errcode = 'P0001'; end if;
  if ttype = 'post' and tid ~ '^[0-9]{1,18}$' then
    update posts set hidden = keep_hidden where id = tid::bigint returning author_id into a;
    if keep_hidden and a is not null then perform notify_user(a, 'moderation', auth.uid(), tid::bigint, null, 'Egy bejegyzésedet a moderátor elrejtette.'); end if;
  elsif ttype = 'comment' and tid ~ '^[0-9]{1,18}$' then
    update comments set hidden = keep_hidden where id = tid::bigint;
  end if;
  update reports set status = case when keep_hidden then 'actioned' else 'dismissed' end, handled_by = auth.uid()
   where target_type = ttype and target_id = tid and status = 'open';
end $$;

-- szerep: csak admin, a sajátját nem, és csak ismert szerepre
create or replace function public.set_role(uid uuid, r text) returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce((select role from profiles where id = auth.uid()), '') <> 'admin' then raise exception 'Csak admin.' using errcode = '42501'; end if;
  if uid = auth.uid() then raise exception 'A saját szerepedet nem módosíthatod.' using errcode = 'P0001'; end if;
  if r not in ('user', 'moderator', 'admin') then raise exception 'Ismeretlen szerep.' using errcode = 'P0001'; end if;
  update profiles set role = r where id = uid;
end $$;

-- ---------- 11. tárhely: felhasználónként legfeljebb 500 fájl (a fájlméretet és a típust a tároló már korlátozza) ----------
create function public.own_file_count(uid uuid) returns int language sql stable security definer set search_path = public, storage as $$
  select count(*)::int from storage.objects where bucket_id = 'post-images' and split_part(name, '/', 1) = uid::text
     and asks_self(uid) $$;  -- only about the caller (nobody learns how many files someone else has)
drop policy post_images_write on storage.objects;
create policy post_images_write on storage.objects for insert to authenticated
  with check (bucket_id = 'post-images' and (storage.foldername(name))[1] = auth.uid()::text and not public.is_banned(auth.uid())
              and public.own_file_count(auth.uid()) < 500);

-- ---------- jogosultságok ----------
revoke execute on function public.short_items(text[], int, int), public.my_settings(), public.asks_self(uuid), public.catch_values_ok(jsonb),
  public.profile_stats(uuid), public.mod_queue(), public.review_target(text, text, boolean), public.on_report(), public.check_catch(),
  public.own_file_count(uuid) from public, anon;
grant execute on function public.short_items(text[], int, int), public.my_settings(), public.asks_self(uuid), public.catch_values_ok(jsonb),
  public.profile_stats(uuid), public.mod_queue(), public.review_target(text, text, boolean), public.own_file_count(uuid) to authenticated;
