-- Counts for the 2027 website's municipality and town pages (website
-- mockup: One municipality, One town; owner approved 2026-12-29).
--
-- Read-only and public: they count what anyone can already see (active,
-- public, published places and events), so they run as the caller and RLS
-- applies as it would to the rows themselves.

-- The towns in a municipality, with how many places and events each has, and
-- roughly where each one is (the middle of its places), so a town page can
-- name the towns closest to it.
create or replace function public.kommun_towns(p_code text)
returns table (city text, places integer, lat double precision, lng double precision)
language sql
stable
set search_path = ''
as $function$
  select btrim(l.city) as city, count(*)::integer as places, avg(l.lat) as lat, avg(l.lng) as lng
  from public.locations l
  where l.kommun_code = p_code
    and l.status = 'active' and l.visibility = 'public' and l.publish_at <= now()
    and l.city is not null and btrim(l.city) <> ''
  group by btrim(l.city)
  order by btrim(l.city);
$function$;

-- The organisation that looks after the most places in a municipality, and
-- how many ("Botkyrka kommun looks after 38 of them"). Nothing when no
-- organisation manages any.
create or replace function public.kommun_top_organisation(p_code text)
returns table (slug text, name text, places integer)
language sql
stable
set search_path = ''
as $function$
  select o.slug, o.name, count(*)::integer
  from public.locations l
  join public.organisations o on o.id = l.organisation_id
  where l.kommun_code = p_code
    and l.status = 'active' and l.visibility = 'public' and l.publish_at <= now()
  group by o.slug, o.name
  order by count(*) desc, o.name
  limit 1;
$function$;

-- The categories in one town of a municipality, most common first.
create or replace function public.town_category_counts(p_code text, p_city text)
returns table (slug text, name text, places integer)
language sql
stable
set search_path = ''
as $function$
  select c.slug, c.name, count(distinct l.id)::integer
  from public.locations l
  join public.location_categories lc on lc.location_id = l.id
  join public.categories c on c.id = lc.category_id
  where l.kommun_code = p_code and lower(btrim(l.city)) = lower(btrim(p_city))
    and l.status = 'active' and l.visibility = 'public' and l.publish_at <= now()
  group by c.slug, c.name
  order by count(distinct l.id) desc, c.name;
$function$;

grant execute on function public.kommun_towns(text) to anon, authenticated, service_role;
grant execute on function public.kommun_top_organisation(text) to anon, authenticated, service_role;
grant execute on function public.town_category_counts(text, text) to anon, authenticated, service_role;
