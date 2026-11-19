-- Kapás Közösség: schema, row level security, triggers, moderation, account deletion and export.
-- Apply on a Supabase project (SQL editor or `supabase db push`). Every table has RLS; the client only ever holds the anon key.
-- The fishing log itself never lives here: only what a user chooses to post.

-- ---------- profiles ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (username ~ '^[a-z0-9_.]{3,20}$'),
  display_name text check (char_length(display_name) <= 40),
  bio text check (char_length(bio) <= 300),
  avatar_path text check (avatar_path is null or avatar_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]+\.jpg$'),
  fav_method text check (char_length(fav_method) <= 40),
  fav_species text[] not null default '{}' check (cardinality(fav_species) <= 5),
  is_private boolean not null default false,          -- followers must be approved
  catches_public boolean not null default true,       -- catch posts visible to non-followers
  role text not null default 'user' check (role in ('user', 'moderator', 'admin')),
  banned_until timestamptz,
  notify jsonb not null default '{"follow":true,"like":true,"comment":true,"followed_post":false,"invite":true,"moderation":true}',
  created_at timestamptz not null default now()
);
create unique index profiles_username_key on public.profiles (lower(username));

-- ---------- communities ----------
create table public.communities (
  id bigint generated always as identity primary key,
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  name text not null check (char_length(name) between 3 and 60),
  description text check (char_length(description) <= 500),
  is_official boolean not null default false,
  member_count int not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.community_members (
  community_id bigint not null references public.communities(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('member', 'moderator')),
  joined_at timestamptz not null default now(),
  primary key (community_id, user_id)
);

-- ---------- posts ----------
-- a shared catch: only these keys, so no coordinates or exact place can ever be stored
create function public.catch_ok(c jsonb) returns boolean language sql immutable as $$
  select jsonb_typeof(c) = 'object'
     and not exists (select 1 from jsonb_object_keys(c) k
                      where k not in ('species', 'length_cm', 'weight_kg', 'date', 'lure', 'method', 'water', 'region', 'released')) $$;
create table public.posts (
  id bigint generated always as identity primary key,
  author_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  community_id bigint references public.communities(id) on delete set null,
  kind text not null check (kind in ('catch', 'tip', 'gear', 'question', 'talk')),
  body text not null default '' check (char_length(body) <= 2000),
  images text[] not null default '{}' check (cardinality(images) <= 4),
  -- a catch from the log, only the fields the user ticked; never coordinates
  catch jsonb check (catch is null or public.catch_ok(catch)),
  record_verified boolean not null default false,    -- set by a moderator only (leaderboard)
  like_count int not null default 0,
  comment_count int not null default 0,
  hidden boolean not null default false,            -- moderation
  created_at timestamptz not null default now(),
  check (kind <> 'catch' or catch is not null),
  check (char_length(body) > 0 or cardinality(images) > 0 or catch is not null)
);
create index posts_feed_idx on public.posts (created_at desc, id desc);
create index posts_author_idx on public.posts (author_id, created_at desc);
create index posts_community_idx on public.posts (community_id, created_at desc);

create table public.comments (
  id bigint generated always as identity primary key,
  post_id bigint not null references public.posts(id) on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index comments_post_idx on public.comments (post_id, created_at);

create table public.likes (
  post_id bigint not null references public.posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create table public.saves (
  post_id bigint not null references public.posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create table public.follows (
  follower_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  followee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'accepted' check (status in ('accepted', 'pending')),
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index follows_followee_idx on public.follows (followee_id, status);
create table public.blocks (
  blocker_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create table public.reports (
  id bigint generated always as identity primary key,
  reporter_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('post', 'comment', 'profile')),
  target_id text not null check (char_length(target_id) <= 64),
  reason text not null check (reason in ('spam', 'offensive', 'illegal_fishing', 'false_record', 'privacy', 'other')),
  note text check (char_length(note) <= 500),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  handled_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('follow', 'follow_request', 'like', 'comment', 'followed_post', 'invite', 'moderation')),
  actor_id uuid references public.profiles(id) on delete cascade,
  post_id bigint references public.posts(id) on delete cascade,
  community_id bigint references public.communities(id) on delete cascade,
  text text check (char_length(text) <= 300),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
-- words a post or comment may not contain (a moderator extends it)
create table public.banned_words (word text primary key check (word = lower(word) and char_length(word) between 3 and 40));

-- ---------- helpers (security definer: they read past RLS, so they only ever answer yes/no) ----------
create function public.is_staff(uid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = uid and role in ('moderator', 'admin')) $$;
create function public.is_banned(uid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = uid and banned_until is not null and banned_until > now()) $$;
create function public.is_blocked(a uuid, b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)) $$;
-- may the viewer see this author's content at all, and their catch posts?
create function public.can_see_author(viewer uuid, author uuid, is_catch boolean default false) returns boolean
language sql stable security definer set search_path = public as $$
  select viewer = author or (
    not is_banned(author) and not (viewer is not null and is_blocked(viewer, author)) and exists (
      select 1 from profiles p where p.id = author and (
        (not p.is_private and (not is_catch or p.catches_public))
        or exists (select 1 from follows f where f.follower_id = viewer and f.followee_id = author and f.status = 'accepted'))))
$$;
create function public.can_see_post(viewer uuid, pid bigint) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from posts p where p.id = pid and (p.author_id = viewer or (not p.hidden and can_see_author(viewer, p.author_id, p.kind = 'catch')))) $$;
create function public.clean_text(t text) returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from banned_words w where lower(coalesce(t, '')) ~ ('(^|[^[:alnum:]])' || w.word || '([^[:alnum:]]|$)')) $$;

-- ---------- row level security ----------
alter table public.profiles enable row level security;
alter table public.communities enable row level security;
alter table public.community_members enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.likes enable row level security;
alter table public.saves enable row level security;
alter table public.follows enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
alter table public.notifications enable row level security;
alter table public.banned_words enable row level security;

-- profiles: anyone signed in sees the public card of a non-banned, non-blocking user; the owner edits theirs (not role / ban)
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or (not is_banned(id) and not is_blocked(auth.uid(), id)) or is_staff(auth.uid()));
create policy profiles_insert on public.profiles for insert to authenticated with check (id = auth.uid() and role = 'user' and banned_until is null);
create policy profiles_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.profiles from authenticated;
grant update (username, display_name, bio, avatar_path, fav_method, fav_species, is_private, catches_public, notify) on public.profiles to authenticated;

create policy communities_read on public.communities for select to authenticated using (true);
create policy communities_admin on public.communities for all to authenticated using (is_staff(auth.uid())) with check (is_staff(auth.uid()));
create policy members_read on public.community_members for select to authenticated using (true);
create policy members_join on public.community_members for insert to authenticated with check (user_id = auth.uid() and role = 'member' and not is_banned(auth.uid()));
create policy members_leave on public.community_members for delete to authenticated using (user_id = auth.uid() or is_staff(auth.uid()));

create policy posts_read on public.posts for select to authenticated using (can_see_post(auth.uid(), id) or is_staff(auth.uid()));
create policy posts_insert on public.posts for insert to authenticated
  with check (author_id = auth.uid() and not is_banned(auth.uid()) and not hidden and not record_verified and like_count = 0 and comment_count = 0
              and (community_id is null or exists (select 1 from community_members m where m.community_id = posts.community_id and m.user_id = auth.uid())));
create policy posts_delete on public.posts for delete to authenticated using (author_id = auth.uid() or is_staff(auth.uid()));
-- authors edit only the text (moderation fields go through the moderate_* functions)
create policy posts_update on public.posts for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid());
revoke update on public.posts from authenticated;
grant update (body) on public.posts to authenticated;

create policy comments_read on public.comments for select to authenticated
  using ((author_id = auth.uid() or (not hidden and can_see_author(auth.uid(), author_id))) and can_see_post(auth.uid(), post_id) or is_staff(auth.uid()));
create policy comments_insert on public.comments for insert to authenticated
  with check (author_id = auth.uid() and not is_banned(auth.uid()) and not hidden and can_see_post(auth.uid(), post_id)
              and not is_blocked(auth.uid(), (select author_id from posts where id = post_id)));
create policy comments_delete on public.comments for delete to authenticated
  using (author_id = auth.uid() or is_staff(auth.uid()) or exists (select 1 from posts p where p.id = post_id and p.author_id = auth.uid()));
revoke update on public.comments from authenticated;

create policy likes_read on public.likes for select to authenticated using (user_id = auth.uid() or can_see_post(auth.uid(), post_id));
create policy likes_insert on public.likes for insert to authenticated with check (user_id = auth.uid() and not is_banned(auth.uid()) and can_see_post(auth.uid(), post_id));
create policy likes_delete on public.likes for delete to authenticated using (user_id = auth.uid());
create policy saves_own on public.saves for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and can_see_post(auth.uid(), post_id));

-- follows: you see your own both ways and other people's accepted ones (follower counts); you only create your own
create policy follows_read on public.follows for select to authenticated
  using (follower_id = auth.uid() or followee_id = auth.uid() or (status = 'accepted' and can_see_author(auth.uid(), followee_id)));
create policy follows_insert on public.follows for insert to authenticated
  with check (follower_id = auth.uid() and not is_banned(auth.uid()) and not is_blocked(follower_id, followee_id)
              and status = case when (select is_private from profiles where id = followee_id) then 'pending' else 'accepted' end);
create policy follows_delete on public.follows for delete to authenticated using (follower_id = auth.uid() or followee_id = auth.uid());
-- only the followed person accepts a request
create policy follows_accept on public.follows for update to authenticated using (followee_id = auth.uid()) with check (followee_id = auth.uid() and status = 'accepted');
revoke update on public.follows from authenticated;
grant update (status) on public.follows to authenticated;

create policy blocks_own on public.blocks for all to authenticated using (blocker_id = auth.uid()) with check (blocker_id = auth.uid());
create policy reports_insert on public.reports for insert to authenticated with check (reporter_id = auth.uid() and status = 'open' and handled_by is null);
create policy reports_read on public.reports for select to authenticated using (reporter_id = auth.uid() or is_staff(auth.uid()));
create policy notifications_own on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_read_mark on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_delete on public.notifications for delete to authenticated using (user_id = auth.uid());
create policy banned_words_staff on public.banned_words for all to authenticated using (is_staff(auth.uid())) with check (is_staff(auth.uid()));

grant usage on schema public to authenticated;
grant select, insert, delete on public.posts, public.comments, public.likes, public.saves, public.follows, public.blocks to authenticated;
grant select, insert on public.profiles, public.reports, public.community_members to authenticated;
grant delete on public.community_members, public.notifications to authenticated;
grant select on public.communities, public.notifications to authenticated;
grant select, insert, update, delete on public.communities, public.banned_words to authenticated;
-- the anon key alone reads nothing
revoke all on all tables in schema public from anon;

-- ---------- triggers: rate limits, clean text, counters, notifications ----------
create function public.guard_write() returns trigger language plpgsql security definer set search_path = public as $$
declare n int; lim int; win interval; who uuid := auth.uid();
begin
  if who is null then return new; end if;                          -- service role / migrations
  if is_banned(who) then raise exception 'A fiókod ki van tiltva.' using errcode = 'P0001'; end if;
  if tg_table_name in ('posts', 'comments') then          -- (nested: plpgsql does not short-circuit, other tables have no body)
    if not clean_text(new.body) then raise exception 'A szöveg nem megengedett kifejezést tartalmaz.' using errcode = 'P0001'; end if;
  end if;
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
create trigger posts_guard before insert or update of body on public.posts for each row execute function guard_write();
create trigger comments_guard before insert on public.comments for each row execute function guard_write();
create trigger likes_guard before insert on public.likes for each row execute function guard_write();
create trigger reports_guard before insert on public.reports for each row execute function guard_write();
create trigger follows_guard before insert on public.follows for each row execute function guard_write();

create function public.notify_user(target uuid, k text, actor uuid, pid bigint default null, cid bigint default null, txt text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if target is null or target = actor then return; end if;
  if not coalesce((select (notify ->> (case when k = 'follow_request' then 'follow' else k end))::boolean from profiles where id = target), true) then return; end if;
  insert into notifications (user_id, kind, actor_id, post_id, community_id, text) values (target, k, actor, pid, cid, txt);
end $$;

create function public.on_like() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update posts set like_count = like_count + 1 where id = new.post_id;
    perform notify_user((select author_id from posts where id = new.post_id), 'like', new.user_id, new.post_id);
    return new;
  end if;
  update posts set like_count = greatest(0, like_count - 1) where id = old.post_id;
  return old;
end $$;
create trigger likes_count after insert or delete on public.likes for each row execute function on_like();

create function public.on_comment() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update posts set comment_count = comment_count + 1 where id = new.post_id;
    perform notify_user((select author_id from posts where id = new.post_id), 'comment', new.author_id, new.post_id);
    return new;
  end if;
  update posts set comment_count = greatest(0, comment_count - 1) where id = old.post_id;
  return old;
end $$;
create trigger comments_count after insert or delete on public.comments for each row execute function on_comment();

create function public.on_follow() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform notify_user(new.followee_id, case when new.status = 'pending' then 'follow_request' else 'follow' end, new.follower_id);
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'accepted' then
    perform notify_user(new.follower_id, 'follow', new.followee_id);
  end if;
  return new;
end $$;
create trigger follows_notify after insert or update on public.follows for each row execute function on_follow();

-- a new post tells the followers who asked for it (notify.followed_post), at most 500
create function public.on_post() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, kind, actor_id, post_id)
  select f.follower_id, 'followed_post', new.author_id, new.id from follows f join profiles p on p.id = f.follower_id
   where f.followee_id = new.author_id and f.status = 'accepted' and coalesce((p.notify ->> 'followed_post')::boolean, false) limit 500;
  return new;
end $$;
create trigger posts_notify after insert on public.posts for each row execute function on_post();

create function public.on_member() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then update communities set member_count = member_count + 1 where id = new.community_id; return new; end if;
  update communities set member_count = greatest(0, member_count - 1) where id = old.community_id; return old;
end $$;
create trigger members_count after insert or delete on public.community_members for each row execute function on_member();

-- blocking removes the follows both ways
create function public.on_block() returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from follows where (follower_id = new.blocker_id and followee_id = new.blocked_id) or (follower_id = new.blocked_id and followee_id = new.blocker_id);
  return new;
end $$;
create trigger blocks_unfollow after insert on public.blocks for each row execute function on_block();

-- ---------- moderation (moderator / admin; a community moderator inside their community) ----------
create function public.moderate_post(pid bigint, hide boolean, verify boolean default null) returns void
language plpgsql security definer set search_path = public as $$
declare c bigint; a uuid;
begin
  select community_id, author_id into c, a from posts where id = pid;
  if not (is_staff(auth.uid()) or exists (select 1 from community_members m where m.community_id = c and m.user_id = auth.uid() and m.role = 'moderator')) then
    raise exception 'Nincs jogosultságod.' using errcode = '42501';
  end if;
  if verify is not null and not is_staff(auth.uid()) then raise exception 'Rekordot csak moderátor ellenőrizhet.' using errcode = '42501'; end if;
  update posts set hidden = coalesce(hide, hidden), record_verified = coalesce(verify, record_verified) where id = pid;
  if hide then perform notify_user(a, 'moderation', auth.uid(), pid, null, 'Egy bejegyzésedet a moderátor elrejtette.'); end if;
end $$;
create function public.moderate_comment(cid bigint, hide boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff(auth.uid()) then raise exception 'Nincs jogosultságod.' using errcode = '42501'; end if;
  update comments set hidden = hide where id = cid;
end $$;
create function public.resolve_report(rid bigint, outcome text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff(auth.uid()) then raise exception 'Nincs jogosultságod.' using errcode = '42501'; end if;
  if outcome not in ('actioned', 'dismissed') then raise exception 'Ismeretlen döntés.'; end if;
  update reports set status = outcome, handled_by = auth.uid() where id = rid;
end $$;
create function public.ban_user(uid uuid, until timestamptz) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff(auth.uid()) then raise exception 'Nincs jogosultságod.' using errcode = '42501'; end if;
  if is_staff(uid) and (select role from profiles where id = auth.uid()) <> 'admin' then raise exception 'Moderátort csak admin tilthat ki.' using errcode = '42501'; end if;
  update profiles set banned_until = until where id = uid;
  perform notify_user(uid, 'moderation', auth.uid(), null, null, case when until is null then 'A tiltásod lejárt.' else 'A fiókod ideiglenesen ki van tiltva.' end);
end $$;
create function public.set_role(uid uuid, r text) returns void language plpgsql security definer set search_path = public as $$
begin
  if (select role from profiles where id = auth.uid()) <> 'admin' then raise exception 'Csak admin.' using errcode = '42501'; end if;
  update profiles set role = r where id = uid;
end $$;

-- ---------- the user's own data: export and account deletion ----------
create function public.export_my_data() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'profile', (select to_jsonb(p) - 'role' from profiles p where id = auth.uid()),
    'posts', coalesce((select jsonb_agg(to_jsonb(x)) from posts x where author_id = auth.uid()), '[]'),
    'comments', coalesce((select jsonb_agg(to_jsonb(x)) from comments x where author_id = auth.uid()), '[]'),
    'likes', coalesce((select jsonb_agg(post_id) from likes where user_id = auth.uid()), '[]'),
    'saves', coalesce((select jsonb_agg(post_id) from saves where user_id = auth.uid()), '[]'),
    'following', coalesce((select jsonb_agg(followee_id) from follows where follower_id = auth.uid()), '[]'),
    'followers', coalesce((select jsonb_agg(follower_id) from follows where followee_id = auth.uid()), '[]'),
    'exported_at', now())
$$;
-- deletes the login itself; profile, posts, comments, likes, follows, notifications go with it (on delete cascade).
-- The client deletes the user's pictures from Storage first (the files are not rows in this database).
create function public.delete_my_account() returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'Nincs bejelentkezve.' using errcode = '42501'; end if;
  delete from auth.users where id = auth.uid();
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.moderate_post, public.moderate_comment, public.resolve_report, public.ban_user, public.set_role,
  public.export_my_data, public.delete_my_account, public.can_see_post, public.can_see_author to authenticated;
-- the policies call these as the signed-in user, so they need EXECUTE (they only answer yes/no)
grant execute on function public.is_staff, public.is_banned, public.is_blocked, public.clean_text, public.catch_ok to authenticated;

-- ---------- feeds and the leaderboard ----------
-- the feed rows with the author's card; RLS of posts and profiles applies (security_invoker)
create view public.feed with (security_invoker = true) as
  select p.id, p.author_id, p.community_id, p.kind, p.body, p.images, p.catch, p.record_verified, p.like_count, p.comment_count, p.created_at,
         pr.username, pr.display_name, pr.avatar_path,
         exists (select 1 from likes l where l.post_id = p.id and l.user_id = auth.uid()) as liked,
         exists (select 1 from saves s where s.post_id = p.id and s.user_id = auth.uid()) as saved,
         exists (select 1 from follows f where f.follower_id = auth.uid() and f.followee_id = p.author_id and f.status = 'accepted') as following
    from posts p join profiles pr on pr.id = p.author_id;
grant select on public.feed to authenticated;

-- verified records only (a moderator checked the photo and the size); filter by species / period / method on the client
create view public.leaderboard with (security_invoker = true) as
  select p.id, p.author_id, pr.username, p.catch ->> 'species' as species, (p.catch ->> 'length_cm')::numeric as length_cm,
         (p.catch ->> 'weight_kg')::numeric as weight_kg, (p.catch ->> 'method') as method, coalesce((p.catch ->> 'date')::date, p.created_at::date) as caught_on,
         p.images[1] as image, p.created_at
    from posts p join profiles pr on pr.id = p.author_id
   where p.kind = 'catch' and p.record_verified and not p.hidden and cardinality(p.images) > 0
     and (p.catch ->> 'length_cm') ~ '^[0-9]+(\.[0-9]+)?$';
grant select on public.leaderboard to authenticated;

-- ---------- storage: post pictures, one folder per user ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-images', 'post-images', false, 2097152, array['image/jpeg']) on conflict (id) do nothing;
create policy post_images_read on storage.objects for select to authenticated using (bucket_id = 'post-images');
create policy post_images_write on storage.objects for insert to authenticated
  with check (bucket_id = 'post-images' and (storage.foldername(name))[1] = auth.uid()::text and not public.is_banned(auth.uid()));
create policy post_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'post-images' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- starting communities (official) and a first word list ----------
insert into public.communities (slug, name, description, is_official) values
  ('tisza', 'Tisza horgászai', 'Fogások, vízállás és helyi hírek a Tiszáról.', true),
  ('duna', 'Duna horgászai', 'A Duna magyar szakaszának horgászai.', true),
  ('szegedi-pergetok', 'Szegedi pergetők', 'Szeged környéki pergetés: Tisza, Maros, holtágak.', true),
  ('balinozas', 'Balinozás', 'Balin felszínen és mélyben: csalik, időzítés, helyek.', true),
  ('sullohorgaszat', 'Süllőhorgászat', 'Gumihal, jig, éjszakai süllőzés.', true),
  ('csukahorgaszat', 'Csukahorgászat', 'Csuka pergetéssel, a tilalmi idők betartásával.', true),
  ('pontyhorgaszat', 'Pontyhorgászat', 'Feeder, bojli, method.', true),
  ('ultralight', 'Ultralight fishing', 'Könnyű cuccal, apró csalikkal.', true),
  ('felszereles', 'Horgászfelszerelések', 'Bot, orsó, zsinór, csali: tapasztalatok és tanácsok.', true),
  ('kezdok', 'Kezdő horgászok', 'Kérdezz bátran, itt mindenki kezdte valahol.', true);
insert into public.banned_words (word) values ('kurva'), ('geci'), ('fasz'), ('picsa'), ('buzi'), ('nigger'), ('fuck'), ('cunt');
