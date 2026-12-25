-- What the redesign's 37 badges and new points are counted from.
--
-- achievement_counts_of() (the 1.3.x badges) stays as it is: the live app
-- calls it. achievement_counts_v2_of() is new, and differs in three ways:
--   * it adds contribution_credits (0190): points that outlived what earned
--     them — an ended event deleted after 30 days, a report that got fixed;
--   * it counts what the new badges need: bookmarks on a place you added, likes
--     on your lists and reviews, shares, the four seasons, weeks in a row, the
--     six category groups;
--   * extra photos count at most three per place, as the points table says.
--
-- The six groups are the owner's table (notes doc, 2026-12-25), stored on the
-- categories themselves so a new category can be put in a group without a
-- code change. Events and Others belong to none.

alter table categories add column if not exists badge_group text;
alter table categories add constraint categories_badge_group_check
  check (badge_group is null or badge_group in ('sport', 'nature', 'family', 'water', 'culture', 'action'));

update categories set badge_group = 'sport' where slug in (
  'football', 'basketball', 'volleyball', 'baseball', 'amerikan-fotball', 'cricket', 'tennis',
  'track-and-field-stadium', 'gyms-outside', 'golf', 'disc-golf-frisbee', 'shooting-range',
  'archery-ranges', 'riding-school', 'horse-track', 'ice-skating', 'skiing');
update categories set badge_group = 'nature' where slug in (
  'nature-reserves', 'hiking', 'jogging-trails', 'bike-trails', 'camping', 'grill-sites',
  'birdwatching', 'outdoor', 'scenic-place');
update categories set badge_group = 'family' where slug in (
  'playgrounds', 'picknick-parks', 'dog-parks', 'mini-golf', 'boule', 'bowling', '4h-farms');
update categories set badge_group = 'water' where slug in (
  'water-activities', 'beaches', 'swimming', 'fishing', 'diving-spots');
update categories set badge_group = 'culture' where slug in (
  'museums-free', 'library', 'public-art', 'historical-ruins-places', 'festival');
update categories set badge_group = 'action' where slug in (
  'skatepark', 'bmx', 'parkour', 'climbing', 'paintball', 'action-parks', 'obstacle-course',
  'race-tracks-vehicle', 'motocross-atv-tracks', 'rc-race-track', 'roads');

create or replace function public.achievement_counts_v2_of(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
with
my_places as (
  select l.id, l.created_at, l.city from locations l
  where l.created_by = p_user and l.import_batch is null and l.visibility = 'public'
    and l.kind = 'place' and l.status = 'active'
),
my_events as (
  select l.id, l.created_at, l.city from locations l
  where l.created_by = p_user and l.import_batch is null and l.visibility = 'public'
    and l.kind = 'activity' and l.status in ('active', 'past') and l.cancelled_at is null
),
my_photos as (
  select p.location_id, p.created_at,
         p.id = (
           select e.id from location_photos e
           where e.location_id = p.location_id and e.hidden_at is null and e.removed_at is null
           order by e.created_at, e.id limit 1
         ) as is_first
  from location_photos p
  join locations l on l.id = p.location_id
  where p.user_id = p_user and p.hidden_at is null and p.removed_at is null
    and l.visibility = 'public' and l.status in ('active', 'past')
),
my_reviews as (
  select r.id, r.location_id, r.created_at,
         r.id = (
           select e.id from reviews e
           where e.location_id = r.location_id and e.status = 'visible'
           order by e.created_at, e.id limit 1
         ) as is_first,
         exists (
           select 1 from review_photos rp
           where rp.review_id = r.id and rp.hidden_at is null and rp.removed_at is null
         ) as has_photo
  from reviews r
  join locations l on l.id = r.location_id
  where r.user_id = p_user and r.status = 'visible'
    and length(btrim(coalesce(r.body, ''))) >= 20
    and l.visibility = 'public' and l.status in ('active', 'past')
),
credits as (
  select * from contribution_credits where user_id = p_user
),
-- Everything the person added, with where and when: towns, seasons, weeks.
contributions as (
  select id as location_id, created_at as at, city from my_places
  union all select id, created_at, city from my_events
  union all select mp.location_id, mp.created_at, l.city from my_photos mp join locations l on l.id = mp.location_id
  union all select mr.location_id, mr.created_at, l.city from my_reviews mr join locations l on l.id = mr.location_id
  union all select c.location_id, c.earned_at, c.city from credits c
    where c.kind in ('event_added', 'review', 'photo', 'first_photo')
),
by_town as (
  select lower(btrim(city)) as town, count(*) as n from contributions
  where nullif(btrim(city), '') is not null group by 1
),
-- Places added or reviewed ("Add or review 15 places …"), each counted once.
touched as (
  select t.location_id, c.slug, c.badge_group
  from (select id as location_id from my_places union select location_id from my_reviews) t
  join location_categories lc on lc.location_id = t.location_id
  join categories c on c.id = lc.category_id
  union
  select cr.location_id, s.slug, c.badge_group
  from credits cr
  cross join lateral unnest(cr.category_slugs) as s(slug)
  left join categories c on c.slug = s.slug
  where cr.kind in ('review', 'event_added')
),
by_category as (select slug, count(distinct location_id) as n from touched group by slug),
by_group as (
  select badge_group, count(distinct location_id) as n from touched
  where badge_group is not null group by badge_group
),
-- At most three extra photos per place earn points.
extra_photos as (
  select coalesce(sum(least(n, 3)), 0) as n from (
    select location_id, count(*) as n from (
      select location_id from my_photos where not is_first
      union all
      select location_id from credits where kind = 'photo'
    ) x group by location_id
  ) y
),
seasons as (
  select
    count(*) filter (where m in (3, 4, 5))   as spring,
    count(*) filter (where m in (6, 7, 8))   as summer,
    count(*) filter (where m in (9, 10, 11)) as autumn,
    count(*) filter (where m in (12, 1, 2))  as winter
  from (select extract(month from at at time zone 'Europe/Stockholm')::int as m from contributions) s
),
-- The longest run of consecutive weeks with something added.
weeks as (
  select distinct date_trunc('week', at at time zone 'Europe/Stockholm')::date as w from contributions
),
islands as (
  select w - (row_number() over (order by w) * 7)::int as grp from weeks
),
streak as (
  select coalesce(max(n), 0) as n from (select count(*) as n from islands group by grp) x
)
select jsonb_build_object(
  'placesAdded', (select count(*) from my_places),
  'eventsAdded', (select count(*) from my_events)
                 + (select count(*) from credits where kind = 'event_added'),
  'firstPhotos', (select count(*) from my_photos where is_first)
                 + (select count(*) from credits where kind = 'first_photo'),
  'extraPhotos', (select n from extra_photos),
  'photos', (select count(*) from my_photos)
            + (select count(*) from credits where kind in ('photo', 'first_photo')),
  'reviews', (select count(*) from my_reviews)
             + (select count(*) from credits where kind = 'review'),
  'firstReviews', (select count(*) from my_reviews where is_first)
                  + (select count(*) from credits where kind = 'first_review'),
  'reviewsWithPhoto', (select count(*) from my_reviews where has_photo)
                      + (select count(*) from credits where kind = 'review_with_photo'),
  'reportsFixed', (select count(*) from credits where kind in ('report_fixed', 'report_place_gone')),
  'towns', (select count(*) from by_town),
  'bestTown', coalesce((select max(n) from by_town), 0),
  'bestCategory', coalesce((select max(n) from by_category), 0),
  'groups', coalesce((select jsonb_object_agg(badge_group, n) from by_group), '{}'::jsonb),
  'maxBookmarksOnMyPlace', coalesce((
    select max(n) from (
      select count(*) as n from saves s join my_places mp on mp.id = s.location_id
      where s.kind = 'bucket_list' and s.user_id <> p_user
      group by s.location_id
    ) x), 0),
  'publicLists', (select count(*) from lists where user_id = p_user and is_public and removed_at is null),
  'maxListLikes', coalesce((
    select max(n) from (
      select count(*) as n from list_likes ll join lists li on li.id = ll.list_id
      where li.user_id = p_user and li.removed_at is null and ll.user_id <> p_user
      group by ll.list_id
    ) x), 0),
  'reviewLikes', (
    select count(*) from review_likes rl join my_reviews mr on mr.id = rl.review_id
    where rl.user_id <> p_user),
  'shares', (
    select count(*) from location_shares ls join locations l on l.id = ls.location_id
    where ls.sender_id = p_user and l.visibility = 'public')
    + (select count(*) from list_shares where sender_id = p_user),
  'springContributions', (select spring from seasons),
  'summerContributions', (select summer from seasons),
  'autumnContributions', (select autumn from seasons),
  'winterContributions', (select winter from seasons),
  'longestWeekStreak', (select n from streak),
  'memberSince', (select created_at from profiles where id = p_user)
);
$function$;

create or replace function public.my_achievement_counts_v2()
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select achievement_counts_v2_of(auth.uid()) where auth.uid() is not null;
$$;

-- Another person's counts are not anyone's business; only their own, via my_.
revoke execute on function public.achievement_counts_v2_of(uuid) from public, anon, authenticated;
revoke execute on function public.my_achievement_counts_v2() from public, anon;
grant execute on function public.my_achievement_counts_v2() to authenticated;
