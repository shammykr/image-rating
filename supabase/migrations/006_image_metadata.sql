-- =====================================================================
--  Upgrade: image metadata
--  Lets you import a CSV of extra information per image (room type,
--  source, author, license, title…) on the Images page. It is matched to
--  images by file name and included in the CSV downloads. The rating page
--  also shows the photo credit (author and license).
--  Paste into Supabase -> SQL Editor -> New query -> Run.
--  Safe to run more than once. Deletes nothing.
-- =====================================================================

-- ---------- Image metadata -------------------------------------------
-- Extra columns per image (room type, source, author, license, title…),
-- imported from a CSV on the Images page and matched by file name.
-- Included in the CSV downloads.

alter table public.images add column if not exists metadata jsonb not null default '{}'::jsonb;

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

drop view if exists public.image_stats;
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
  round(stddev_samp(r.photo_quality), 3)          as photo_quality_sd
from public.images i
left join public.ratings r on r.image_id = i.id
group by i.id;

grant select on public.image_stats to authenticated;
