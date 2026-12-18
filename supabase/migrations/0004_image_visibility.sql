-- Community pictures: who may read (list, sign, download) a file in the post-images bucket.
-- 0001 let every signed-in user read every file, so pictures of private accounts, of authors who blocked the viewer,
-- of hidden (moderated) and of deleted posts stayed readable and the bucket could be listed. From here a file is readable when
--   * it is in the viewer's own folder (the client uploads before it creates the post, and deletes its own files), or
--   * a post the viewer may see lists it (the same rule as posts_read: can_see_post, or staff), or
--   * it is the avatar of a profile the viewer may see (the same rule as profiles_read).
-- A file nothing points to any more (deleted post, deleted account, replaced avatar) is readable only by its owner, if at all.

-- a post may only list pictures from its author's own folder (otherwise a public post could expose someone else's file)
create function public.images_own(author uuid, imgs text[]) returns boolean language sql immutable as $$
  select coalesce(bool_and(split_part(x, '/', 1) = author::text and x ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]+\.jpg$'), true) from unnest(imgs) x $$;
alter table public.posts add constraint posts_images_own check (public.images_own(author_id, images));

create index posts_images_idx on public.posts using gin (images);
create index profiles_avatar_idx on public.profiles (avatar_path) where avatar_path is not null;

create function public.can_see_image(viewer uuid, path text) returns boolean language sql stable security definer set search_path = public as $$
  select viewer is not null and (
    split_part(path, '/', 1) = viewer::text
    or exists (select 1 from posts p where p.images @> array[path] and (can_see_post(viewer, p.id) or is_staff(viewer)))
    or exists (select 1 from profiles pr where pr.avatar_path = path
               and (pr.id = viewer or (not is_banned(pr.id) and not is_blocked(viewer, pr.id)) or is_staff(viewer)))) $$;
revoke execute on function public.can_see_image(uuid, text), public.images_own(uuid, text[]) from public, anon;
grant execute on function public.can_see_image(uuid, text), public.images_own(uuid, text[]) to authenticated;

drop policy post_images_read on storage.objects;
create policy post_images_read on storage.objects for select to authenticated
  using (bucket_id = 'post-images' and public.can_see_image(auth.uid(), name));
