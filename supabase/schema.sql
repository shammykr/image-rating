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
  metadata      jsonb not null default '{}'::jsonb, -- extra info imported from a CSV (room type, source, author, license…)
  created_at    timestamptz not null default now()
);

create table if not exists public.ratings (
  id          uuid primary key default gen_random_uuid(),
  image_id    uuid not null references public.images (id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  overall_design     smallint not null check (overall_design     between 1 and 5),  -- 1 = very poor, 5 = excellent
  color_combination  smallint not null check (color_combination  between 1 and 5),
  layout_function    smallint not null check (layout_function    between 1 and 5),
  photo_quality      smallint not null check (photo_quality      between 1 and 5),
  duration_ms        integer check (duration_ms >= 0),  -- time the image was on screen before Submit (tab hidden = paused)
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

-- ---------- Rating time ----------------------------------------------
-- How long each image was on screen before the rater submitted, in
-- milliseconds (paused while the browser tab is hidden). Empty for
-- ratings saved before this was added.

alter table public.ratings add column if not exists duration_ms integer;
alter table public.ratings drop constraint if exists ratings_duration_ms_check;
alter table public.ratings add constraint ratings_duration_ms_check check (duration_ms >= 0);

-- ---------- Image metadata -------------------------------------------
-- Extra columns per image (room type, source, author, license, title…),
-- imported from a CSV on the Images page and matched by file name.
-- Included in the CSV downloads.

alter table public.images add column if not exists metadata jsonb not null default '{}'::jsonb;

-- ---------- Upgrade to the four ratings ------------------------------
-- Does nothing on a fresh install or a database already on four ratings.
-- On a database set up with an earlier version (one "score" column, or the
-- original distortion/harmony/lighting/layout columns) it DELETES ALL
-- RATINGS and switches to the four ratings below. Images are kept.

drop view if exists public.image_stats;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ratings'
      and column_name in ('score', 'distortion', 'harmony', 'lighting', 'layout')
  ) then
    delete from public.ratings;
    alter table public.ratings
      drop column if exists score,
      drop column if exists distortion,
      drop column if exists harmony,
      drop column if exists lighting,
      drop column if exists layout;
  end if;
end $$;

alter table public.ratings add column if not exists overall_design    smallint;
alter table public.ratings add column if not exists color_combination smallint;
alter table public.ratings add column if not exists layout_function   smallint;
alter table public.ratings add column if not exists photo_quality     smallint;

alter table public.ratings drop constraint if exists ratings_overall_design_check;
alter table public.ratings drop constraint if exists ratings_color_combination_check;
alter table public.ratings drop constraint if exists ratings_layout_function_check;
alter table public.ratings drop constraint if exists ratings_photo_quality_check;
alter table public.ratings add constraint ratings_overall_design_check    check (overall_design    between 1 and 5);
alter table public.ratings add constraint ratings_color_combination_check check (color_combination between 1 and 5);
alter table public.ratings add constraint ratings_layout_function_check   check (layout_function   between 1 and 5);
alter table public.ratings add constraint ratings_photo_quality_check     check (photo_quality     between 1 and 5);
alter table public.ratings alter column overall_design    set not null;
alter table public.ratings alter column color_combination set not null;
alter table public.ratings alter column layout_function   set not null;
alter table public.ratings alter column photo_quality     set not null;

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
-- Also returns the photo credit (author, license, source page) from the
-- image's metadata, so the rating page can attribute the photo.
drop function if exists public.next_image(uuid[]);
create function public.next_image(skip uuid[] default '{}')
returns table (
  id            uuid,
  storage_path  text,
  filename      text,
  rated_count   int,
  total_count   int,
  photo_author  text,
  photo_license text,
  photo_source  text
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
    select i.id, i.storage_path, i.filename, i.metadata
    from public.images i
    left join counts c on c.image_id = i.id
    where i.active
      and i.id not in (select m.image_id from mine m)
    order by (i.id = any (coalesce(skip, '{}'))), coalesce(c.n, 0), random()
    limit 1
  )
  select p.id, p.storage_path, p.filename,
         (select count(*) from mine m join public.images i on i.id = m.image_id and i.active)::int,
         (select count(*) from public.images i where i.active)::int,
         nullif(btrim(p.metadata ->> 'author'), ''),
         nullif(btrim(p.metadata ->> 'license'), ''),
         nullif(btrim(p.metadata ->> 'source_page'), '')
  from (select 1) as one
  left join pick p on true;
end;
$$;

revoke all on function public.next_image(uuid[]) from public, anon;
grant execute on function public.next_image(uuid[]) to authenticated;

-- Per-image averages and spread for each of the four ratings
-- (admins only, enforced by the ratings policies below).
create view public.image_stats
with (security_invoker = true)
as
select
  i.id,
  i.filename,
  i.storage_path,
  i.active,
  i.created_at,
  i.metadata,
  count(r.id)::int                                as n_ratings,
  round(avg(r.overall_design), 3)                 as overall_design_avg,
  round(avg(r.color_combination), 3)              as color_combination_avg,
  round(avg(r.layout_function), 3)                as layout_function_avg,
  round(avg(r.photo_quality), 3)                  as photo_quality_avg,
  round(stddev_samp(r.overall_design), 3)         as overall_design_sd,
  round(stddev_samp(r.color_combination), 3)      as color_combination_sd,
  round(stddev_samp(r.layout_function), 3)        as layout_function_sd,
  round(stddev_samp(r.photo_quality), 3)          as photo_quality_sd,
  round((percentile_cont(0.5) within group (order by r.duration_ms) / 1000.0)::numeric, 1)
                                                  as median_seconds
from public.images i
left join public.ratings r on r.image_id = i.id
group by i.id;

-- ---------- Public leaderboard ----------------------------------------
-- Everyone signed in can see a leaderboard: first name + last initial,
-- number of ratings and recent activity. Never emails, never scores.
-- People can hide their name (they then show as "Anonymous rater").

alter table public.profiles add column if not exists show_name boolean not null default true;

create or replace function public.leaderboard()
returns table (
  rank          int,
  display_name  text,     -- null when the person hid their name or has no name
  avatar_key    text,     -- opaque, only for picking an avatar colour
  is_me         boolean,
  ratings       int,      -- all ratings this person has given
  rated_active  int,      -- of the images currently shown to raters
  total_active  int,
  activity      int[]     -- ratings per day (UTC), last 14 days, oldest first
)
language plpgsql
stable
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
  with counts as (
    select r.user_id,
           count(*)::int                             as n,
           (count(*) filter (where i.active))::int   as n_active,
           max(greatest(r.created_at, r.updated_at)) as last_at
    from public.ratings r
    join public.images i on i.id = r.image_id
    group by r.user_id
  ),
  daily as (
    select r.user_id, (r.created_at at time zone 'utc')::date as day, count(*)::int as n
    from public.ratings r
    where r.created_at >= (now() at time zone 'utc')::date - 13
    group by r.user_id, (r.created_at at time zone 'utc')::date
  ),
  act as (
    select c.user_id,
           array_agg(coalesce(d.n, 0) order by g.k) as arr
    from counts c
    cross join generate_series(0, 13) as g(k)
    left join daily d
      on d.user_id = c.user_id
     and d.day = (now() at time zone 'utc')::date - (13 - g.k)
    group by c.user_id
  ),
  names as (
    select p.id,
           case
             when not p.show_name or coalesce(btrim(p.full_name), '') = '' then null
             else (regexp_split_to_array(btrim(p.full_name), '\s+'))[1]
                  || coalesce(' ' || left((regexp_split_to_array(btrim(p.full_name), '\s+'))[2], 1) || '.', '')
           end as display_name
    from public.profiles p
  )
  select (rank() over (order by c.n desc))::int,
         nm.display_name,
         left(md5(c.user_id::text), 10),
         c.user_id = uid,
         c.n,
         c.n_active,
         (select count(*) from public.images i where i.active)::int,
         a.arr
  from counts c
  join act a on a.user_id = c.user_id
  left join names nm on nm.id = c.user_id
  order by c.n desc, c.last_at asc;
end;
$$;

revoke all on function public.leaderboard() from public, anon;
grant execute on function public.leaderboard() to authenticated;

-- Lets a person show or hide their own name on the leaderboard (and nothing else).
create or replace function public.set_show_name(show boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  update public.profiles set show_name = coalesce(show, true) where id = auth.uid();
end;
$$;

revoke all on function public.set_show_name(boolean) from public, anon;
grant execute on function public.set_show_name(boolean) to authenticated;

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
