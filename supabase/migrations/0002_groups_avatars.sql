-- Kapás Közösség, 2. lépés: saját csoportok és profilkép.
-- A 0001 után fut; azt nem módosítja.

-- ---------- user groups ----------
-- Anyone signed in (not banned) may start a group: at most 3 of their own, never "official". The creator becomes its moderator.
-- Writing the table directly stays staff-only (communities_admin); users go through these functions.
create function public.create_community(p_name text, p_description text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); n text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
        d text := nullif(btrim(coalesce(p_description, '')), ''); s text; cid bigint;
begin
  if uid is null then raise exception 'Nincs bejelentkezve.' using errcode = '42501'; end if;
  if is_banned(uid) then raise exception 'A fiókod ki van tiltva.' using errcode = '42501'; end if;
  if char_length(n) not between 3 and 60 then raise exception 'A csoport neve 3–60 karakter legyen.' using errcode = 'P0001'; end if;
  if d is not null and char_length(d) > 500 then raise exception 'A leírás legfeljebb 500 karakter.' using errcode = 'P0001'; end if;
  if not clean_text(n) or (d is not null and not clean_text(d)) then
    raise exception 'A szöveg nem megengedett kifejezést tartalmaz.' using errcode = 'P0001'; end if;
  if (select count(*) from communities where created_by = uid and not is_official) >= 3 then
    raise exception 'Legfeljebb 3 saját csoportod lehet.' using errcode = 'P0001'; end if;
  if exists (select 1 from communities where lower(name) = lower(n)) then
    raise exception 'Ilyen nevű csoport már van.' using errcode = 'P0001'; end if;
  -- slug: Hungarian letters folded, the rest to dashes; a number on a clash
  s := lower(translate(n, 'áéíóöőúüűÁÉÍÓÖŐÚÜŰ', 'aeiooouuuAEIOOOUUU'));
  s := btrim(regexp_replace(s, '[^a-z0-9]+', '-', 'g'), '-');
  if char_length(s) < 3 then s := 'csoport-' || s; end if;
  s := left(s, 34);
  if exists (select 1 from communities where slug = s) then s := s || '-' || (floor(random() * 90000) + 10000)::int; end if;
  insert into communities (slug, name, description, is_official, created_by) values (s, n, d, false, uid) returning id into cid;
  insert into community_members (community_id, user_id, role) values (cid, uid, 'moderator');
  return cid;
end $$;

-- the creator (or staff) may delete their own, non-official group; its posts stay, without a group (posts.community_id: on delete set null)
create function public.delete_community(cid bigint) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from communities where id = cid and not is_official and (created_by = auth.uid() or is_staff(auth.uid()))) then
    raise exception 'Nincs jogosultságod.' using errcode = '42501'; end if;
  delete from communities where id = cid;
end $$;

revoke execute on function public.create_community(text, text), public.delete_community(bigint) from public, anon;
grant execute on function public.create_community(text, text), public.delete_community(bigint) to authenticated;

-- ---------- profile picture ----------
-- the picture lives in the user's own folder of the post-images bucket (the bucket policies already allow only that folder);
-- the profile may only point into its own folder
alter table public.profiles add constraint profiles_avatar_own check (avatar_path is null or split_part(avatar_path, '/', 1) = id::text);
