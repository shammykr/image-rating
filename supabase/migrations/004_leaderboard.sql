-- =====================================================================
--  Upgrade: public leaderboard
--  Adds a "show my name" setting and two functions the site uses:
--  leaderboard() (first name + last initial, counts, activity; never
--  emails or scores) and set_show_name().
--  Paste into Supabase -> SQL Editor -> New query -> Run.
--  Safe to run more than once. Does not touch the admins table.
-- =====================================================================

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

