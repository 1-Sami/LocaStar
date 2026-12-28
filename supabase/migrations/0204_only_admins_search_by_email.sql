-- Ambassadors search people by username only; only admins may find an account
-- by its email (owner, 2026-12-28, website review point 8). The function never
-- returned an email, but an exact match still told an ambassador which account
-- an address belongs to. Same function otherwise.

create or replace function public.moderator_search_users(search_query text)
returns table(id uuid, username text, display_name text, role user_role)
language sql
stable security definer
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
  select p.id, p.username, p.display_name, p.role
  from profiles p
  join auth.users u on u.id = p.id
  cross join q
  where is_moderator()
    and length(q.raw) >= 2
    and (
      p.username ilike '%' || q.escaped || '%' escape E'\\'
      or p.display_name ilike '%' || q.escaped || '%' escape E'\\'
      or (is_admin() and lower(u.email) = lower(q.raw))
    )
  limit 25;
$function$;
