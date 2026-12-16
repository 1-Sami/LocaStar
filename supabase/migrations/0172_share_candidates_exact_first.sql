-- The person you typed comes first.
--
-- search_share_candidates returns ten rows in no particular order. With ten
-- users that is everyone; with thousands, typing "sam" exactly can fail to
-- return the account called "sam" behind ten others that merely contain it.
-- The website's invite box (0171) takes an exact username or email and looks
-- for it in these ten, so an exact match — username or email — is ranked
-- first, then the closest usernames. Same filter, same columns, same limit.

create or replace function public.search_share_candidates(search_query text, exclude_user_id uuid)
returns table(id uuid, username text, display_name text, avatar_url text)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with q as (
    select
      btrim(search_query) as raw,
      replace(
        replace(
          replace(btrim(search_query), E'\\', E'\\\\'),
          '%', E'\\%'
        ),
        '_', E'\\_'
      ) as escaped
  )
  select p.id, p.username, p.display_name, p.avatar_url
  from profiles p
  join auth.users u on u.id = p.id
  cross join q
  where length(q.raw) >= 2
    and p.id <> coalesce(exclude_user_id, '00000000-0000-0000-0000-000000000000'::uuid)
    and p.id <> auth.uid()
    and (
      p.username ilike '%' || q.escaped || '%' escape E'\\'
      or lower(u.email) = lower(q.raw)
    )
  order by
    (lower(p.username) = lower(q.raw) or lower(u.email) = lower(q.raw)) desc,
    (p.username ilike q.escaped || '%' escape E'\\') desc,
    length(p.username),
    p.username
  limit 10;
$function$;
