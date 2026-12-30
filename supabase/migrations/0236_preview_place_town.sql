-- What the add form shows after "Check the address" (2027 design): the
-- municipality, and the town the rule (0234) will save, so the person sees
-- "141 32 Huddinge · Huddinge kommun" before they submit rather than after.
-- Signed-in only, like the address lookup it follows; town and municipality
-- names are public anyway.
create or replace function public.preview_place_town(p_lat double precision, p_lng double precision, p_city text default null, p_name text default null, p_address text default null)
returns table (kommun_code text, kommun_name text, town text)
language plpgsql stable security definer set search_path = public
as $$
declare
  g geography := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;
  k text;
begin
  if auth.uid() is null then return; end if;
  k := kommun_for_point(g);
  return query
    select k,
           (select coalesce(official_name, name) from kommuner where code = k),
           case when k is null then p_city else town_for_place(g, k, p_city, p_name, p_address) end;
end;
$$;
revoke execute on function public.preview_place_town(double precision, double precision, text, text, text) from public, anon;
grant execute on function public.preview_place_town(double precision, double precision, text, text, text) to authenticated;
