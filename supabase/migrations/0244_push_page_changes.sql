-- The database sends what changed to the website, so no page has to ask
-- (owner, 2027-01-01: "save the time in the Cloudflare store when something
-- changes, so that the pages don't need to ask the database"). Until now each
-- Cloudflare data centre asked once a minute: about 4,000 requests a day.
--
-- Every minute pg_cron runs push_page_changes(). If something changed since
-- the last send (the `dirty` mark the content triggers set), it posts the
-- site-wide time and the places changed in the last thirteen hours to
-- https://locastar.se/api/page-changes, which keeps them in KV for every data
-- centre (apps/web/src/lib/placeChanges.ts). Once an hour it sends even when
-- nothing changed, so the site can tell a quiet database from a broken
-- sender: a state more than 90 minutes old makes the site ask for itself.
--
-- One send per batch, not per row (owner: "a big change, like renaming 300
-- places, counts as one write and not 300"). The mark is a flag, not a time:
-- the send reads and clears it while holding the row's lock, and a content
-- change updates that same row, so a change either commits before the send
-- reads the places, or waits and marks the row again after it. Comparing
-- times instead would need an overlap and sent every change twice.
--
-- Free Cloudflare KV takes 1,000 writes a day, shared with the rest of the
-- site (lib/sharedData.ts, the nightly sitemap). Changes every minute all day
-- would be 1,440, so past 600 sends in a UTC day it sends at most every ten
-- minutes. A failed send writes nothing there and is retried the next minute.
--
-- The secret is in Vault (site_push_secret) and in the Worker's secrets
-- (SITE_PUSH_SECRET), nowhere in this repo. Without it the website answers
-- 401 and stores nothing.
alter table public.site_content_changes
  add column dirty boolean not null default true,
  add column pushed_at timestamptz,
  add column push_request bigint,
  add column push_ok boolean,
  add column pushes_on date,
  add column pushes_that_day integer not null default 0;

-- greatest(): a long transaction that started earlier must not move the time
-- backwards, or copies drawn after the later change would look safe.
create or replace function public.note_site_content_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.site_content_changes
  set changed_at = greatest(changed_at, now()), dirty = true
  where id = 1 and (changed_at < now() or not dirty);
  return null;
end;
$$;

create or replace function public.push_page_changes()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.site_content_changes%rowtype;
  code integer;
  secret text;
  req bigint;
  today date := (now() at time zone 'UTC')::date;
begin
  select * into s from public.site_content_changes where id = 1 for update;

  -- How the last send went, once pg_net has the answer.
  if s.push_request is not null and s.push_ok is null then
    select r.status_code into code from net._http_response r where r.id = s.push_request;
    if found then
      s.push_ok := coalesce(code between 200 and 299, false);
    elsif s.pushed_at < now() - interval '5 minutes' then
      s.push_ok := false;
    end if;
  end if;

  if s.pushes_on is distinct from today then
    s.pushes_on := today;
    s.pushes_that_day := 0;
  end if;

  if (s.dirty or s.push_ok is false or s.pushed_at is null or s.pushed_at < now() - interval '1 hour')
     and (s.pushes_that_day < 600 or s.pushed_at < now() - interval '10 minutes') then
    select d.decrypted_secret into secret from vault.decrypted_secrets d where d.name = 'site_push_secret';
    if secret is not null then
      select net.http_post(
        url := 'https://locastar.se/api/page-changes',
        body := jsonb_build_object(
          'pushedAt', now(),
          'site', s.changed_at,
          'places', coalesce((
            select jsonb_agg(jsonb_build_object('location_id', c.location_id, 'changed_at', c.changed_at))
            from (
              select p.location_id, p.changed_at from public.place_page_changes p
              where p.changed_at > now() - interval '13 hours'
              order by p.changed_at desc
              limit 5000
            ) c
          ), '[]'::jsonb)
        ),
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret),
        timeout_milliseconds := 10000
      ) into req;
      s.dirty := false;
      s.pushed_at := now();
      s.push_request := req;
      s.push_ok := null;
      s.pushes_that_day := s.pushes_that_day + 1;
    end if;
  end if;

  update public.site_content_changes
  set dirty = s.dirty, pushed_at = s.pushed_at, push_request = s.push_request, push_ok = s.push_ok,
      pushes_on = s.pushes_on, pushes_that_day = s.pushes_that_day
  where id = 1;
end;
$$;

revoke all on function public.push_page_changes() from public, anon, authenticated;
grant execute on function public.push_page_changes() to service_role;

select cron.schedule('push-page-changes', '* * * * *', 'select public.push_page_changes()');
