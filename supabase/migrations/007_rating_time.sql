-- =====================================================================
--  Upgrade: time per rating
--  Saves how long each image was on screen before Submit, and adds the
--  median time per image to the results. Ratings saved before this have
--  no time (the Raters page estimates it from the gaps between ratings).
--  Paste into Supabase -> SQL Editor -> New query -> Run.
--  Safe to run more than once. Deletes nothing.
-- =====================================================================

-- ---------- Rating time ----------------------------------------------
-- How long each image was on screen before the rater submitted, in
-- milliseconds (paused while the browser tab is hidden). Empty for
-- ratings saved before this was added.

alter table public.ratings add column if not exists duration_ms integer;
alter table public.ratings drop constraint if exists ratings_duration_ms_check;
alter table public.ratings add constraint ratings_duration_ms_check check (duration_ms >= 0);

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
  round(stddev_samp(r.photo_quality), 3)          as photo_quality_sd,
  round((percentile_cont(0.5) within group (order by r.duration_ms) / 1000.0)::numeric, 1)
                                                  as median_seconds
from public.images i
left join public.ratings r on r.image_id = i.id
group by i.id;

grant select on public.image_stats to authenticated;
