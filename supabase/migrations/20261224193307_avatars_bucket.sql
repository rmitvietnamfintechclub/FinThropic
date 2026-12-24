-- 20261224193307_avatars_bucket.sql
-- PBI-048.4 (#365): the private Storage bucket that holds profile pictures.
-- One object per person, named exactly their user id, so a new picture replaces
-- the old one and nobody can fill the bucket.
-- The app reads and writes with the person's own token, never the secret key
-- (ADR 0005), so the policy below is what keeps people apart. It also holds for
-- someone who calls Storage directly instead of our route.
-- The size limit is the most a 200,000 character data URL can carry
-- (AVATAR_MAX_CHARACTERS in web/src/contracts/accounts.dto.ts). Storage checks
-- only the type the sender names; the route checks the bytes.
-- Re-running the insert resets the bucket to these settings.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 150000, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public             = excluded.public,
  file_size_limit    = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- An active person reads, adds, replaces and removes their own picture, and
-- nobody else's, not even as an Admin. One rule for all four, so they cannot
-- drift apart: without a "with check", Postgres applies "using" to new rows too.
-- current_user_level() is null for a deactivated account (0005_read_by_level.sql).
create policy avatars_own_picture
  on storage.objects
  for all
  to authenticated
  using (
    bucket_id = 'avatars'
    and name = (select auth.uid())::text
    and (select public.current_user_level()) is not null
  );
