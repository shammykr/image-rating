-- =====================================================================
--  Upgrade: 4 questions -> one 1-5 score
--  For a database that was set up with the earlier version of schema.sql.
--  Paste into Supabase -> SQL Editor -> New query -> Run.
--  Safe to run more than once. Does not touch the admins table.
-- =====================================================================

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

grant select on public.image_stats to authenticated;
