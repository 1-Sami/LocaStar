-- Three of the owner's fixes after step 3 (2026-12-30).
--
-- 1. "Finns den redan?" on the add form: the same category within 200 m was
--    not enough — Muninparken's pin is more than 200 m from where its own
--    address geocodes. Now also the same category with the same street and
--    number within 20 km. Signed-in only, like the address lookup.
create or replace function public.possible_duplicates(p_lat double precision, p_lng double precision, p_category text, p_street text default null)
returns table (id uuid, name text, address text, distance_m double precision, category_slug text, cover_photo_path text)
language sql stable set search_path = public
as $$
  with here as (select ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography as g)
  select l.id, l.name, l.address, ST_Distance(l.geom, here.g) as distance_m, c.slug,
         (select lp.storage_path from location_photos lp where lp.location_id = l.id
           order by lp.sort_order, lp.created_at limit 1)
    from locations l
    cross join here
    join location_categories lc on lc.location_id = l.id
    join categories c on c.id = lc.category_id and c.slug = p_category
   where (select auth.uid()) is not null
     and l.status = 'active' and l.visibility = 'public'
     and (ST_DWithin(l.geom, here.g, 200)
          or (nullif(btrim(p_street), '') is not null
              and ST_DWithin(l.geom, here.g, 20000)
              and lower(regexp_replace(btrim(split_part(l.address, ',', 1)), '\s+', ' ', 'g'))
                = lower(regexp_replace(btrim(p_street), '\s+', ' ', 'g'))))
   order by distance_m
   limit 3;
$$;
revoke execute on function public.possible_duplicates(double precision, double precision, text, text) from public, anon;
grant execute on function public.possible_duplicates(double precision, double precision, text, text) to authenticated;

-- 2. The privacy policy now says the feedback counter (one row per account
--    per day, the 5-a-day limit) is deleted within two days. This makes it
--    true: every night, rows from before yesterday go. The limit only needs today's.
delete from public.feedback_throttle where sent_on < current_date - 1;
select cron.schedule(
  'delete-old-feedback-counts',
  '55 3 * * *',
  $$ delete from public.feedback_throttle where sent_on < current_date - 1; $$
);

-- 3. Towns (owner): Alnö stays Alnö (the 0235 run had made it Vi, Ås and
--    Slädaviken), and Göteborg's island places get their island names. The
--    other "Göteborgs Stad" places stay Göteborg. Old values kept as before.
--    Two points on the island make "Alnö" count as a real place for new
--    places too (town_real_name looks 5 km around the spot).
insert into public.town_points (name, kind, known, kommun_code, geom)
select 'Alnö', 'island', true, kommun_for_point(ST_SetSRID(ST_MakePoint(x, y), 4326)::geography), ST_SetSRID(ST_MakePoint(x, y), 4326)
  from (values (17.44, 62.455), (17.43, 62.395)) as v(x, y);

with t as (
  select l.id, l.city, l.address,
         case when c.old_city = 'Alnö' then 'Alnö' else town_for_place(l.geom, l.kommun_code, null, l.name, l.address) end as new_city
    from location_city_corrections c
    join locations l on l.id = c.location_id
   where c.reason = 'town rule 0235' and c.old_city in ('Alnö', 'Göteborgs Stad')
), picked as (
  select * from t
   where new_city is distinct from city
     and (new_city = 'Alnö' or new_city in ('Asperö', 'Brännö', 'Donsö', 'Styrsö', 'Vrångö'))
), saved as (
  insert into location_city_corrections (location_id, old_city, new_city, old_address, new_address, reason)
  select id, city, new_city, address, address, 'owner 0237: Alnö and Göteborg islands' from picked
  returning location_id, new_city
)
update locations l set city = s.new_city from saved s where l.id = s.location_id;
