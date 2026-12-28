-- An organisation's web address (/org/<slug>) cannot change for now (owner,
-- 2026-12-28). Nothing sends old links on to a new address yet, so a change
-- would break every link to the page: in search results, in shared messages,
-- on the organisation's own website. The lock goes when the rebuild adds the
-- redirect. Enforced here rather than only by hiding the field, so no screen
-- or direct request can get round it; the admin page shows the error.

create or replace function public.lock_organisation_slug()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if new.slug is distinct from old.slug then
    raise exception 'The web address is locked until old links can be sent on to a new one'
      using errcode = '42501';
  end if;
  return new;
end;
$function$;

revoke execute on function public.lock_organisation_slug() from public, anon, authenticated;

create trigger organisations_lock_slug
  before update of slug on public.organisations
  for each row execute function public.lock_organisation_slug();
