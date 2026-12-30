-- The town rule for new and moved places (owner, 2026-12-30).
--
-- The app fills in the town from the phone's reverse geocoding, so nothing
-- says whether a person typed it. A given town is kept only if it is a real
-- town or village within 5 km of the place and in the same municipality;
-- otherwise the town comes from where the place lies:
--   1. a town or village named in the place's own name, within 5 km, same municipality
--   2. the SCB tätort the place lies in (its own municipality's)
--   3. inside a tätort of another municipality (Stockholm reaching into Botkyrka):
--      the nearest town, suburb or village within 2.5 km, same municipality
--   4. the SCB småort it lies in (named by the OSM village inside it)
--   5. a tätort of the same municipality within 2 km of its edge
--      (4 and 5 give way to the address's post town when that is a real place)
--   6. otherwise the municipality's short name ("Göteborgs Stad" -> Göteborg)
-- It never blocks a save: any error leaves the town as it was given.
--
-- The data: SCB tätorter and småorter 2023 (CC0), simplified to ~30 m with
-- coordinates rounded to 1 m (6.1 million corners -> 240,000), plus
-- OpenStreetMap place points (ODbL). tools/town-data/towndata.mjs builds the
-- file; on 2026-12-30 it was served once from the website and read with
-- pg_net into these tables (the statements are at the end, commented out —
-- a rebuild from this folder has to repeat that). With the tables empty the
-- rule changes nothing.

create table public.town_areas (
  id serial primary key,
  kind char(1) not null check (kind in ('t', 's')),  -- t = tätort, s = småort
  name text not null,
  parts text[] not null,                             -- "Grönskan, Vedhamn och Baldersnäs" in parts
  kommun_code text not null,
  population integer,
  geom geometry(MultiPolygon, 4326) not null
);
create index town_areas_geom on public.town_areas using gist (geom);
create index town_areas_kommun on public.town_areas (kommun_code);

create table public.town_points (
  id serial primary key,
  name text not null,
  kind text not null,                                -- OSM place=*
  known boolean not null default false,              -- has a Swedish Wikipedia article
  kommun_code text,
  geom geometry(Point, 4326) not null
);
create index town_points_geom on public.town_points using gist (geom);
create index town_points_name on public.town_points (lower(name));

-- Bookkeeping, like location_city_corrections: nobody reads these over the API.
alter table public.town_areas enable row level security;
alter table public.town_points enable row level security;
revoke all on public.town_areas, public.town_points from anon, authenticated;

-- The canonical spelling of p_city if it is a real town or village within
-- 5 km and in p_kommun, else null.
create or replace function public.town_real_name(p_city text, g geometry, p_kommun text)
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select x from town_areas a, unnest(a.parts) x
      where a.kommun_code = p_kommun and lower(x) = lower(btrim(p_city))
        and a.geom && ST_Expand(g, 0.15)
        and ST_DWithin(a.geom::geography, g::geography, 5000)
      limit 1),
    (select p.name from town_points p
      where lower(p.name) = lower(btrim(p_city)) and p.kommun_code = p_kommun
        and p.geom && ST_Expand(g, 0.15)
        and ST_DWithin(p.geom::geography, g::geography, 5000)
      limit 1));
$$;

-- One part of a joint tätort name: the municipality's own name when it is a
-- part, the part the place's name carries (Vedhamnsvägen -> Vedhamn), else
-- the part whose place point is nearest within 10 km.
create or replace function public.town_pick_part(p_parts text[], g geometry, p_kname text, p_name text)
returns text
language sql stable security definer set search_path = public
as $$
  select case when cardinality(p_parts) = 1 then p_parts[1] else coalesce(
    (select p_kname from unnest(p_parts) x where lower(x) = lower(p_kname) limit 1),
    (select x from unnest(p_parts) x where strpos(lower(coalesce(p_name, '')), lower(x)) > 0
      order by length(x) desc limit 1),
    (select x from unnest(p_parts) x
      cross join lateral (
        select min(ST_Distance(tp.geom::geography, g::geography)) d from town_points tp
         where lower(tp.name) = lower(x) and tp.geom && ST_Expand(g, 0.25)) m
      where m.d < 10000 order by m.d limit 1)) end;
$$;

create or replace function public.town_for_place(p_geom geography, p_kommun text, p_city text, p_name text, p_address text)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  g geometry := p_geom::geometry;
  v_kname text;
  v_official text;
  v_city text := nullif(btrim(coalesce(p_city, '')), '');
  v_own text;
  v_to text;
  v_doubtful boolean := false;
  v_post text;
  v_in_tat boolean := false;
  a record;
begin
  if g is null or p_kommun is null or not exists (select 1 from town_areas) then
    return p_city;
  end if;
  select name, regexp_replace(coalesce(official_name, name), ' (kommun|stad)$', '')
    into v_kname, v_official from kommuner where code = p_kommun;
  if v_kname is null then return p_city; end if;

  -- A given town that is real, near and in the same municipality stays.
  if v_city is not null then
    v_to := town_real_name(v_city, g, p_kommun);
    if v_to is not null then return v_to; end if;
  end if;

  -- 1. A town or village in the place's own name. The municipality's own name
  --    there proves nothing ("Malung-Sälens IP").
  v_own := coalesce(p_name, '');
  v_own := regexp_replace(v_own, regexp_replace(v_official, '([.*+?^${}()|\[\]\\])', '\\\1', 'g'), ' ', 'gi');
  v_own := regexp_replace(v_own, regexp_replace(v_kname, '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || 's?', ' ', 'gi');
  select n into v_to from (
    select x as n from town_areas ta, unnest(ta.parts) x
     where ta.kommun_code = p_kommun and ta.geom && ST_Expand(g, 0.15)
       and ST_DWithin(ta.geom::geography, g::geography, 5000)
    union
    select tp.name from town_points tp
     where tp.kommun_code = p_kommun and tp.geom && ST_Expand(g, 0.15)
       and ST_DWithin(tp.geom::geography, g::geography, 5000)
  ) c
  where length(n) >= 4
    and v_own ~* ('(^|[^[:alpha:]])' || regexp_replace(n, '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || '([^[:alpha:]]|$)')
  order by length(n) desc limit 1;

  -- 2 and 3. Inside a tätort.
  if v_to is null then
    select * into a from town_areas ta
     where ta.kind = 't' and ST_Contains(ta.geom, g)
     order by (ta.kommun_code = p_kommun) desc limit 1;
    v_in_tat := found;
    if v_in_tat and a.kommun_code = p_kommun then
      v_to := town_pick_part(a.parts, g, v_kname, p_name);
    elsif v_in_tat then
      select tp.name into v_to from town_points tp
       where tp.kommun_code = p_kommun
         and (tp.kind in ('town', 'suburb', 'village') or (tp.known and tp.kind = 'neighbourhood'))
         and tp.geom && ST_Expand(g, 0.08)
         and ST_DWithin(tp.geom::geography, g::geography, 2500)
       order by tp.geom::geography <-> g::geography limit 1;
    end if;
  end if;

  -- 4. Inside a småort.
  if v_to is null and not v_in_tat then
    select ta.name into v_to from town_areas ta
     where ta.kind = 's' and ta.kommun_code = p_kommun and ST_Contains(ta.geom, g) limit 1;
    v_doubtful := v_to is not null;
  end if;

  -- 5. A tätort of the same municipality within 2 km.
  if v_to is null and not v_in_tat then
    select town_pick_part(ta.parts, g, v_kname, p_name) into v_to from town_areas ta
     where ta.kind = 't' and ta.kommun_code = p_kommun and ta.geom && ST_Expand(g, 0.06)
       and ST_DWithin(ta.geom::geography, g::geography, 2000)
     order by ST_Distance(ta.geom::geography, g::geography) limit 1;
    v_doubtful := v_to is not null;
  end if;

  -- The address's post town settles the doubtful ones when it is a real place.
  if v_doubtful then
    v_post := btrim(substring(coalesce(p_address, '') from '\d{3} ?\d{2} ([^,\d]+)$'));
    if v_post is not null and lower(v_post) <> lower(v_kname) then
      v_post := town_real_name(v_post, g, p_kommun);
      if v_post is not null then v_to := v_post; end if;
    end if;
  end if;

  return coalesce(v_to, v_kname);
end;
$$;

-- BEFORE INSERT/UPDATE, named to run after locations_set_kommun and
-- locations_restrict_creator_update (triggers fire in name order), so it sees
-- the final position and municipality.
create or replace function public.set_location_town()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if coalesce(current_setting('locastar.town_rule', true), 'on') = 'off'
     or new.geom is null or new.kommun_code is null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.geom is not distinct from old.geom
       and new.kommun_code is not distinct from old.kommun_code then
      if new.city is not distinct from old.city then
        return new;
      end if;
      -- A town changed by hand, without moving the place, is a correction
      -- when a moderator or a migration makes it (Lindvallen -> Sälen).
      if auth.uid() is null or is_moderator() then
        return new;
      end if;
    end if;
  end if;
  begin
    new.city := coalesce(town_for_place(new.geom, new.kommun_code, new.city, new.name, new.address), new.city);
  exception when others then
    -- Never block a save over the town.
    null;
  end;
  return new;
end;
$$;

create trigger locations_set_town
  before insert or update on public.locations
  for each row execute function public.set_location_town();

revoke execute on function public.town_real_name(text, geometry, text) from public, anon, authenticated;
revoke execute on function public.town_pick_part(text[], geometry, text, text) from public, anon, authenticated;
revoke execute on function public.town_for_place(geography, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.set_location_town() from public, anon, authenticated;

-- The load of 2026-12-30 (run by hand; <id> is the pg_net request id):
--   select net.http_get('https://locastar.se/tmp/towndata-q7f3k.json');
--   insert into town_areas (kind, name, parts, kommun_code, population, geom)
--   select a->>'k', a->>'n', array(select jsonb_array_elements_text(a->'p')), a->>'c', (a->>'pop')::int,
--          ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(
--            jsonb_build_object('type', 'MultiPolygon', 'coordinates', a->'g')::text), 4326)), 3))
--     from (select content::jsonb j from net._http_response where id = <id>) r, jsonb_array_elements(r.j->'areas') a;
--   insert into town_points (name, kind, known, geom)
--   select p->>2, p->>3, (p->>4)::int = 1, ST_SetSRID(ST_MakePoint((p->>0)::float8, (p->>1)::float8), 4326)
--     from (select content::jsonb j from net._http_response where id = <id>) r, jsonb_array_elements(r.j->'points') p;
--   update town_points set kommun_code = kommun_for_point(geom::geography);
--   update town_points set name = 'Norsborg' where name = 'Brunna' and kommun_code = '0127';
--   delete from net._http_response where id = <id>;
