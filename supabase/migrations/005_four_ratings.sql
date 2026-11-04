-- =====================================================================
--  Upgrade: four ratings per image
--  Overall design, Color combination, Layout and function, Photo quality.
--
--  WARNING: this DELETES ALL EXISTING RATINGS (the earlier single-score
--  ratings). Images, raters and the leaderboard setup are kept.
--  Download the raw ratings CSV from the Results page first if you want
--  a copy.
--
--  Paste into Supabase -> SQL Editor -> New query -> Run.
--  Safe to run more than once: once the four columns exist, running it
--  again deletes nothing.
-- =====================================================================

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
