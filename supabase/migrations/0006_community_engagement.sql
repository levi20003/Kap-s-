-- Kapás Közösség, 6. lépés: kihívások (globális és csoportos), átlátható ranglista, csoportkezelés, közösségi jelvények, kihívás-értesítés.
-- A 0001–0005 után fut; azokat nem írja át (néhány függvényt és egy policyt create or replace / drop + create cserél).
-- Elvek: XP nincs a szerveren; a rangsor és a kihívás csak látható, nem elrejtett, fotós fogás-bejegyzésből számol, szerzőnként
-- korlátozva; minden értesítés kikapcsolható, a kihívás-értesítés alapból ki van kapcsolva.

-- ---------- 1. a fogás dátuma: csak érvényes ÉÉÉÉ-HH-NN (különben a dátumra szűrő lekérdezések elhasalnának) ----------
create function public.safe_date(t text) returns date language plpgsql immutable as $$
begin
  if t is null or t !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return null; end if;
  return t::date;
exception when others then return null;
end $$;
create or replace function public.catch_values_ok(c jsonb) returns boolean language sql immutable as $$
  select c is null or (
        coalesce(char_length(c ->> 'species') <= 40, true)
    and coalesce(char_length(c ->> 'lure') <= 60, true)
    and coalesce(char_length(c ->> 'method') <= 40, true)
    and coalesce(char_length(c ->> 'water') <= 40 and (c ->> 'water') !~ '[0-9]', true)
    and coalesce(char_length(c ->> 'region') <= 40 and (c ->> 'region') !~ '[0-9]', true)
    and (c -> 'length_cm' is null or jsonb_typeof(c -> 'length_cm') = 'number')
    and (c -> 'weight_kg' is null or jsonb_typeof(c -> 'weight_kg') = 'number')
    and (c -> 'date' is null or public.safe_date(c ->> 'date') is not null)
    and not exists (select 1 from jsonb_each(c) e where jsonb_typeof(e.value) = 'string'
                    and ((e.value #>> '{}') ~ '[0-9][.,][0-9]{3,}' or (e.value #>> '{}') ~ '[°′″]'))) $$;
create or replace function public.check_catch() returns trigger language plpgsql as $$
begin
  if not public.catch_values_ok(new.catch) then
    raise exception 'A fogás adatai hibásak (pl. a dátum), vagy helyet, koordinátát tartalmaznak.' using errcode = 'P0001'; end if;
  return new;
end $$;
-- the day a shared catch counts for: its own date if valid, else the day it was posted
create function public.catch_day(c jsonb, posted timestamptz) returns date language sql immutable as $$
  select coalesce(public.safe_date(c ->> 'date'), (posted at time zone 'Europe/Budapest')::date) $$;

-- ---------- 2. értesítés: új kihívás (alapból kikapcsolva) ----------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('follow', 'follow_request', 'like', 'comment', 'followed_post', 'invite', 'moderation', 'challenge'));
alter table public.profiles alter column notify
  set default '{"follow":true,"like":true,"comment":true,"followed_post":false,"invite":true,"moderation":true,"challenge":false}';

-- ---------- 3. csoportok: víz, kitiltás, kezelés ----------
alter table public.communities add column water text check (water is null or (char_length(water) <= 40 and water !~ '[0-9]'));
create function public.is_group_mod(uid uuid, cid bigint) returns boolean language sql stable security definer set search_path = public as $$
  select uid is not null and exists (select 1 from community_members where community_id = cid and user_id = uid and role = 'moderator') $$;

create table public.community_bans (
  community_id bigint not null references public.communities(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  banned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (community_id, user_id)
);
alter table public.community_bans enable row level security;
create policy cbans_read on public.community_bans for select to authenticated
  using (user_id = auth.uid() or is_staff(auth.uid()) or is_group_mod(auth.uid(), community_id));
grant select on public.community_bans to authenticated;
-- a removed and banned member cannot join again
drop policy members_join on public.community_members;
create policy members_join on public.community_members for insert to authenticated
  with check (user_id = auth.uid() and role = 'member' and not is_banned(auth.uid())
              and not exists (select 1 from community_bans b where b.community_id = community_members.community_id and b.user_id = auth.uid()));

-- description and water: a moderator of the group (official groups: staff only); the name stays (no impersonation by renaming)
create function public.update_community(cid bigint, p_description text, p_water text default null) returns void
language plpgsql security definer set search_path = public as $$
declare d text := nullif(btrim(coalesce(p_description, '')), ''); w text := nullif(btrim(coalesce(p_water, '')), ''); off boolean;
begin
  select is_official into off from communities where id = cid;
  if off is null then raise exception 'Nincs ilyen csoport.' using errcode = 'P0001'; end if;
  if not (is_staff(auth.uid()) or (not off and is_group_mod(auth.uid(), cid))) then raise exception 'Nincs jogosultságod.' using errcode = '42501'; end if;
  if d is not null and char_length(d) > 500 then raise exception 'A leírás legfeljebb 500 karakter.' using errcode = 'P0001'; end if;
  if w is not null and (char_length(w) > 40 or w ~ '[0-9]') then raise exception 'A víz neve legfeljebb 40 karakter, szám nélkül.' using errcode = 'P0001'; end if;
  if (d is not null and not clean_text(d)) or (w is not null and not clean_text(w)) then
    raise exception 'A szöveg nem megengedett kifejezést tartalmaz.' using errcode = 'P0001'; end if;
  update communities set description = d, water = w where id = cid;
end $$;

-- roles: the founder (or staff) makes members moderators and back; the founder always stays moderator; never zero moderators
create function public.set_member_role(cid bigint, uid uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare owner uuid; nm text; cur text;
begin
  select created_by, name into owner, nm from communities where id = cid;
  if nm is null then raise exception 'Nincs ilyen csoport.' using errcode = 'P0001'; end if;
  if not (is_staff(auth.uid()) or (owner is not null and owner = auth.uid())) then raise exception 'Szerepet csak a csoport alapítója adhat.' using errcode = '42501'; end if;
  if p_role not in ('member', 'moderator') then raise exception 'Ismeretlen szerep.' using errcode = 'P0001'; end if;
  select role into cur from community_members where community_id = cid and user_id = uid;
  if cur is null then raise exception 'Ő nem tagja a csoportnak.' using errcode = 'P0001'; end if;
  if uid = owner and p_role <> 'moderator' then raise exception 'Az alapító mindig moderátor marad.' using errcode = 'P0001'; end if;
  if cur = 'moderator' and p_role = 'member'
     and (select count(*) from community_members where community_id = cid and role = 'moderator') <= 1 then
    raise exception 'Legalább egy moderátornak maradnia kell.' using errcode = 'P0001'; end if;
  if cur = p_role then return; end if;
  update community_members set role = p_role where community_id = cid and user_id = uid;
  perform notify_user(uid, 'moderation', auth.uid(), null, cid,
    case when p_role = 'moderator' then 'Moderátor lettél ebben a csoportban: ' || nm else 'Már nem vagy moderátor ebben a csoportban: ' || nm end);
end $$;

-- removing a member (optionally banning): a moderator of the group or staff; a moderator only by the founder or staff; never the founder
create function public.remove_member(cid bigint, uid uuid, p_ban boolean default false) returns void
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
  if cur is not null or p_ban then
    perform notify_user(uid, 'moderation', auth.uid(), null, cid, 'Eltávolítottak ebből a csoportból: ' || nm); end if;
end $$;
create function public.unban_member(cid bigint, uid uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (is_staff(auth.uid()) or is_group_mod(auth.uid(), cid)) then raise exception 'Nincs jogosultságod.' using errcode = '42501'; end if;
  delete from community_bans where community_id = cid and user_id = uid;
end $$;

-- ---------- 4. kihívások ----------
-- global (community_id null: staff) or a group's (its moderators). Metric: catches (photo catches, at most 3 a day count),
-- species (different species), longest (verified, measured catch). Short (at most 92 days), never backdated.
create table public.challenges (
  id bigint generated always as identity primary key,
  community_id bigint references public.communities(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 80),
  description text check (char_length(description) <= 300),
  species text check (species is null or (char_length(species) between 2 and 40 and species !~ '[0-9]')),
  metric text not null check (metric in ('catches', 'species', 'longest')),
  target numeric check (target is null or (target > 0 and target <= 500)),
  starts_on date not null,
  ends_on date not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on and ends_on - starts_on <= 92)
);
create index challenges_comm_idx on public.challenges (community_id, ends_on desc);
alter table public.challenges enable row level security;
create policy challenges_read on public.challenges for select to authenticated using (true);
grant select on public.challenges to authenticated;   -- writes only through the functions below

create function public.create_challenge(p_community bigint, p_title text, p_description text, p_species text, p_metric text,
  p_target numeric, p_starts date, p_ends date) returns bigint
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t text := btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g'));
        d text := nullif(btrim(coalesce(p_description, '')), ''); s text := nullif(btrim(coalesce(p_species, '')), ''); chid bigint; today date := current_date;
begin
  if uid is null then raise exception 'Nincs bejelentkezve.' using errcode = '42501'; end if;
  if is_banned(uid) then raise exception 'A fiókod ki van tiltva.' using errcode = '42501'; end if;
  if p_community is null and not is_staff(uid) then raise exception 'Közös kihívást csak a Kapás moderátorai indíthatnak.' using errcode = '42501'; end if;
  if p_community is not null and not (is_staff(uid) or is_group_mod(uid, p_community)) then
    raise exception 'Csoportkihívást a csoport moderátora indíthat.' using errcode = '42501'; end if;
  if char_length(t) not between 3 and 80 then raise exception 'A cím 3–80 karakter legyen.' using errcode = 'P0001'; end if;
  if d is not null and char_length(d) > 300 then raise exception 'A leírás legfeljebb 300 karakter.' using errcode = 'P0001'; end if;
  if not clean_text(t) or (d is not null and not clean_text(d)) or (s is not null and not clean_text(s)) then
    raise exception 'A szöveg nem megengedett kifejezést tartalmaz.' using errcode = 'P0001'; end if;
  if p_metric = 'longest' and s is null then raise exception 'A leghosszabb hal kihívásához halfaj kell.' using errcode = 'P0001'; end if;
  if p_starts is null or p_ends is null or p_starts < today - 1 or p_starts > today + 60 or p_ends < p_starts or p_ends - p_starts > 92 then
    raise exception 'A kihívás ma vagy később kezdődik (legfeljebb 60 napon belül), és legfeljebb 92 napig tart.' using errcode = 'P0001'; end if;
  if (select count(*) from challenges where community_id is not distinct from p_community and ends_on >= today) >= (case when p_community is null then 5 else 3 end) then
    raise exception 'Egyszerre legfeljebb 3 futó kihívás lehet egy csoportban (közös: 5).' using errcode = 'P0001'; end if;
  if exists (select 1 from challenges where community_id is not distinct from p_community and created_at > now() - interval '1 day') then
    raise exception 'Naponta legfeljebb egy új kihívás indítható.' using errcode = 'P0001'; end if;
  insert into challenges (community_id, title, description, species, metric, target, starts_on, ends_on, created_by)
  values (p_community, t, d, s, p_metric, p_target, p_starts, p_ends, uid) returning id into chid;
  -- only to those who switched it on (default off), never to someone who blocked the creator or whom the creator blocked
  insert into notifications (user_id, kind, actor_id, community_id, text)
  select p.id, 'challenge', uid, p_community, 'Új kihívás: ' || t
    from profiles p
   where p.id <> uid and coalesce((p.notify ->> 'challenge')::boolean, false) and not is_banned(p.id)
     and (p_community is null or exists (select 1 from community_members m where m.community_id = p_community and m.user_id = p.id))
     and not exists (select 1 from blocks b where (b.blocker_id = p.id and b.blocked_id = uid) or (b.blocker_id = uid and b.blocked_id = p.id));
  return chid;
end $$;

create function public.delete_challenge(chid bigint) returns void language plpgsql security definer set search_path = public as $$
declare c bigint; creator uuid;
begin
  select community_id, created_by into c, creator from challenges where id = chid;
  if not found then raise exception 'Nincs ilyen kihívás.' using errcode = 'P0001'; end if;
  if not (is_staff(auth.uid()) or creator = auth.uid() or (c is not null and is_group_mod(auth.uid(), c))) then
    raise exception 'Nincs jogosultságod.' using errcode = '42501'; end if;
  delete from challenges where id = chid;
end $$;

-- the standing of a challenge, counted only from what the caller may see (security invoker: posts RLS applies).
-- Counts: catch posts with a photo, not hidden, posted during the challenge (or 2 days after it), with a catch day inside it;
-- a group challenge only posts in that group; at most 3 catches per angler per day. Longest: only verified, measured catches.
-- Ties share a place. Returns the top 20 and the caller's own row.
create function public.challenge_board(chid bigint)
returns table (pos int, author_id uuid, username text, value numeric, entries int, me boolean)
language sql stable security invoker set search_path = public as $$
  with ch as (select * from challenges where id = chid),
  base as (
    select p.author_id, p.catch, p.created_at, catch_day(p.catch, p.created_at) as d
      from posts p, ch
     where p.kind = 'catch' and not p.hidden and cardinality(p.images) > 0
       and (p.created_at at time zone 'Europe/Budapest')::date between ch.starts_on and ch.ends_on + 2
       and catch_day(p.catch, p.created_at) between ch.starts_on and ch.ends_on
       and catch_day(p.catch, p.created_at) <= (p.created_at at time zone 'Europe/Budapest')::date
       and (ch.community_id is null or p.community_id = ch.community_id)
       and (ch.species is null or lower(p.catch ->> 'species') = lower(ch.species))
       and (ch.metric <> 'longest' or (p.record_verified and jsonb_typeof(p.catch -> 'length_cm') = 'number'))),
  capped as (select base.*, row_number() over (partition by base.author_id, base.d order by base.created_at) as rn from base),
  per as (
    select c.author_id, count(*)::int as entries,
           case (select metric from ch) when 'catches' then count(*)::numeric
                when 'species' then count(distinct lower(c.catch ->> 'species'))::numeric
                else max((c.catch ->> 'length_cm')::numeric) end as value
      from capped c where c.rn <= 3 group by c.author_id),
  ranked as (select per.*, pr.username, (rank() over (order by per.value desc))::int as pos from per join profiles pr on pr.id = per.author_id)
  select r.pos, r.author_id, r.username, r.value, r.entries, r.author_id = auth.uid() from ranked r
   where r.pos <= 20 or r.author_id = auth.uid() order by r.pos, r.username $$;

-- ---------- 5. ranglista: szerzőnként egy (a legjobb) ellenőrzött fogás, a hívó saját helyével ----------
-- Order: length, then weight, then the earlier catch. Ties (same length and weight) share a place. Only verified, measured,
-- photo catch posts (the leaderboard view); no catch day after the day it was posted; for a period, posted within it too.
create function public.rank_board(p_species text, p_since date default null, p_method text default null)
returns table (pos int, author_id uuid, username text, length_cm numeric, weight_kg numeric, method text, caught_on date, post_id bigint, me boolean)
language sql stable security invoker set search_path = public as $$
  with best as (
    select distinct on (l.author_id) l.*
      from leaderboard l
     where l.species = p_species
       and (p_since is null or (l.caught_on >= p_since and (l.created_at at time zone 'Europe/Budapest')::date >= p_since))
       and (p_method is null or l.method = p_method)
       and l.caught_on <= (l.created_at at time zone 'Europe/Budapest')::date
     order by l.author_id, l.length_cm desc, l.weight_kg desc nulls last, l.caught_on, l.created_at),
  ranked as (select b.*, (rank() over (order by b.length_cm desc, b.weight_kg desc nulls last))::int as pos from best b)
  select r.pos, r.author_id, r.username, r.length_cm, r.weight_kg, r.method, r.caught_on, r.id, r.author_id = auth.uid()
    from ranked r where r.pos <= 20 or r.author_id = auth.uid() order by r.pos, r.caught_on, r.created_at $$;

-- ---------- 6. közösségi jelvények: a profil statisztikája bővül (mások döntenek róla, nem a saját aktivitás mennyisége) ----------
create or replace function public.profile_stats(uid uuid) returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'posts', count(*),
    'catches', count(*) filter (where kind = 'catch'),
    'species', count(distinct catch ->> 'species') filter (where kind = 'catch'),
    'verified', count(*) filter (where record_verified),
    'released', count(*) filter (where catch ->> 'released' = 'true'),
    'likes', coalesce(sum(like_count), 0),
    'helpful', coalesce(sum(like_count) filter (where kind = 'tip'), 0),
    'months', count(distinct date_trunc('month', created_at)),
    'groups_founded', (select count(*) from communities c where c.created_by = uid and not c.is_official and c.member_count >= 5),
    'best', (select jsonb_build_object('species', b.catch ->> 'species', 'length_cm', (b.catch ->> 'length_cm')::numeric)
               from posts b where b.author_id = uid and b.kind = 'catch' and not b.hidden and (b.catch ->> 'length_cm') ~ '^[0-9]+(\.[0-9]+)?$'
              order by (b.catch ->> 'length_cm')::numeric desc limit 1),
    'top_species', (select coalesce(jsonb_agg(s.sp order by s.n desc, s.sp), '[]') from
                     (select catch ->> 'species' as sp, count(*) as n from posts t where t.author_id = uid and t.kind = 'catch' and not t.hidden
                       group by 1 order by 2 desc, 1 limit 3) s))
    from posts where author_id = uid and not hidden $$;

-- ---------- jogosultságok ----------
revoke execute on function public.safe_date(text), public.catch_day(jsonb, timestamptz), public.is_group_mod(uuid, bigint),
  public.update_community(bigint, text, text), public.set_member_role(bigint, uuid, text), public.remove_member(bigint, uuid, boolean),
  public.unban_member(bigint, uuid), public.create_challenge(bigint, text, text, text, text, numeric, date, date), public.delete_challenge(bigint),
  public.challenge_board(bigint), public.rank_board(text, date, text) from public, anon;
grant execute on function public.safe_date(text), public.catch_day(jsonb, timestamptz), public.is_group_mod(uuid, bigint),
  public.update_community(bigint, text, text), public.set_member_role(bigint, uuid, text), public.remove_member(bigint, uuid, boolean),
  public.unban_member(bigint, uuid), public.create_challenge(bigint, text, text, text, text, numeric, date, date), public.delete_challenge(bigint),
  public.challenge_board(bigint), public.rank_board(text, date, text) to authenticated;
