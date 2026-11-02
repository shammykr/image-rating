-- =====================================================================
--  Upgrade: block duplicate image uploads
--  Adds a fingerprint (SHA-256 of the original file) to each image and
--  makes the database refuse a second image with the same fingerprint.
--  Paste into Supabase -> SQL Editor -> New query -> Run.
--  Safe to run more than once. Does not touch the admins table.
-- =====================================================================

-- ---------- Duplicate detection --------------------------------------
-- Each upload stores a SHA-256 fingerprint of the original file.
-- The same file can't be added twice (images uploaded before this
-- feature have no fingerprint and are not checked).

alter table public.images add column if not exists content_hash text;
create unique index if not exists images_content_hash_key
  on public.images (content_hash)
  where content_hash is not null;

