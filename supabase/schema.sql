-- =====================================================================
--  Image Rating — database setup
--  Paste this whole file into Supabase → SQL Editor → New query → Run.
--  It is safe to run more than once.
--
--  BEFORE RUNNING: change replace-me@example.invalid in the "admins"
--  section at the bottom to your own Google email. That account will be
--  able to upload images and see results.
-- =====================================================================

-- ---------- Tables ----------------------------------------------------

-- Rater profiles, created automatically when someone signs in for the first time.
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  full_name   text,
  created_at  timestamptz not null default now()
);

-- Emails allowed to use the admin pages (upload images, see results).
create table if not exists public.admins (
  email text primary key
);

create table if not exists public.images (
  id            uuid primary key default gen_random_uuid(),
  storage_path  text not null unique,
  filename      text not null,
  active        boolean not null default true,   -- hidden images are not shown to raters
  content_hash  text,                            -- SHA-256 of the original file, to block duplicate uploads
  created_at    timestamptz not null default now()
);

create table if not exists public.ratings (
  id          uuid primary key default gen_random_uuid(),
  image_id    uuid not null references public.images (id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  score       smallint not null check (score between 1 and 5),   -- 1 = very poor, 5 = excellent
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (image_id, user_id)                      -- one rating per person per image
);

create index if not exists ratings_user_idx  on public.ratings (user_id);
create index if not exists ratings_image_idx on public.ratings (image_id);

-- ---------- Duplicate detection --------------------------------------
-- Each upload stores a SHA-256 fingerprint of the original file.
-- The same file can't be added twice (images uploaded before this
-- feature have no fingerprint and are not checked).

alter table public.images add column if not exists content_hash text;
create unique index if not exists images_content_hash_key
  on public.images (content_hash)
  where content_hash is not null;

-- ---------- Upgrade from the earlier 4-question version -------------
-- Does nothing on a fresh install. On a database set up with the old
-- version, it replaces distortion/harmony/lighting/layout with one
-- "score" column. Old ratings keep their rounded average as the score.

drop view if exists public.image_stats;

alter table public.ratings add column if not exists score smallint;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ratings' and column_name = 'distortion'
  ) then
    execute 'update public.ratings
             set score = round((distortion + harmony + lighting + layout) / 4.0)
             where score is null';
    alter table public.ratings
      drop column distortion,
      drop column harmony,
      drop column lighting,
      drop column layout;
  end if;
end $$;

alter table public.ratings drop constraint if exists ratings_score_check;
alter table public.ratings add constraint ratings_score_check check (score between 1 and 5);
alter table public.ratings alter column score set not null;

-- ---------- Helpers ---------------------------------------------------

-- True when the signed-in user's email is in the admins table.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admins a
    where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- Keep updated_at current when someone changes a rating.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists ratings_touch on public.ratings;
create trigger ratings_touch
  before update on public.ratings
  for each row execute function public.touch_updated_at();

-- Create a profile row for every new sign-in.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Pick the next image for the signed-in rater:
-- an active image they haven't rated, with the fewest ratings overall
-- (ties broken at random). Images in `skip` are only offered last.
-- Always returns exactly one row; id is null when nothing is left.
create or replace function public.next_image(skip uuid[] default '{}')
returns table (
  id            uuid,
  storage_path  text,
  filename      text,
  rated_count   int,
  total_count   int
)
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in';
  end if;

  return query
  with mine as (
    select r.image_id from public.ratings r where r.user_id = uid
  ),
  counts as (
    select r.image_id, count(*) as n from public.ratings r group by r.image_id
  ),
  pick as (
    select i.id, i.storage_path, i.filename
    from public.images i
    left join counts c on c.image_id = i.id
    where i.active
      and i.id not in (select m.image_id from mine m)
    order by (i.id = any (coalesce(skip, '{}'))), coalesce(c.n, 0), random()
    limit 1
  )
  select p.id, p.storage_path, p.filename,
         (select count(*) from mine m join public.images i on i.id = m.image_id and i.active)::int,
         (select count(*) from public.images i where i.active)::int
  from (select 1) as one
  left join pick p on true;
end;
$$;

revoke all on function public.next_image(uuid[]) from public, anon;
grant execute on function public.next_image(uuid[]) to authenticated;

-- Per-image average score (admins only, enforced by the ratings policies below).
create view public.image_stats
with (security_invoker = true)
as
select
  i.id,
  i.filename,
  i.storage_path,
  i.active,
  i.created_at,
  count(r.id)::int                  as n_ratings,
  round(avg(r.score), 3)            as avg_score,
  round(stddev_samp(r.score), 3)    as stddev_score
from public.images i
left join public.ratings r on r.image_id = i.id
group by i.id;

-- ---------- Row Level Security ---------------------------------------

alter table public.profiles enable row level security;
alter table public.admins   enable row level security;   -- no policies: not readable from the site
alter table public.images   enable row level security;
alter table public.ratings  enable row level security;

drop policy if exists "profiles: own or admin read" on public.profiles;
create policy "profiles: own or admin read" on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists "images: raters see active, admin sees all" on public.images;
create policy "images: raters see active, admin sees all" on public.images
  for select to authenticated
  using (active or public.is_admin());

drop policy if exists "images: admin insert" on public.images;
create policy "images: admin insert" on public.images
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists "images: admin update" on public.images;
create policy "images: admin update" on public.images
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "images: admin delete" on public.images;
create policy "images: admin delete" on public.images
  for delete to authenticated
  using (public.is_admin());

drop policy if exists "ratings: own or admin read" on public.ratings;
create policy "ratings: own or admin read" on public.ratings
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "ratings: insert own" on public.ratings;
create policy "ratings: insert own" on public.ratings
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.images i where i.id = image_id and i.active)
  );

drop policy if exists "ratings: update own" on public.ratings;
create policy "ratings: update own" on public.ratings
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select on public.image_stats to authenticated;

-- ---------- Image storage --------------------------------------------

insert into storage.buckets (id, name, public)
values ('images', 'images', true)
on conflict (id) do update set public = true;

drop policy if exists "images bucket: admin upload" on storage.objects;
create policy "images bucket: admin upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'images' and public.is_admin());

drop policy if exists "images bucket: admin delete" on storage.objects;
create policy "images bucket: admin delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'images' and public.is_admin());

-- ---------- Admins ----------------------------------------------------
-- >>> CHANGE THIS to the Google email you will sign in with. <<<
-- Add more lines to give other people admin access.

insert into public.admins (email) values
  ('replace-me@example.invalid')
on conflict (email) do nothing;
