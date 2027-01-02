-- An hourly safety net for public.spatial_ref_sys (owner, 2027-01-01/02:
-- "save a copy of the table in a schema that the API can't reach. Once an
-- hour, compare them. If they differ, restore the table and send a notice.
-- It must not move the 'last changed' time").
--
-- The table is PostGIS's list of coordinate systems. It holds no Locastar
-- data, but anon and authenticated can insert, update and delete in it
-- (granted by supabase_admin, so we cannot take that away ourselves; Support
-- is to move PostGIS out of public before launch), and wiping it would break every
-- distance in the app and on the website. Until Support moves PostGIS out of
-- public, this puts the list back within the hour.
--
-- guard is a schema of its own: not in the Data API's exposed schemas and no
-- usage granted to anon or authenticated, so nothing from outside can reach
-- the copy. spatial_ref_sys has no triggers, so restoring it moves neither
-- site_content_changes nor place_page_changes.
--
-- The notice: guard_spatial_ref_sys() writes a row to guard.pending_notices
-- and pokes the job-notices edge function, which claims the row with the
-- service role and emails support@. The claim is service-role only, so an
-- outsider who changed the table cannot also swallow the email.
create schema if not exists guard;
revoke all on schema guard from public, anon, authenticated;

create table if not exists guard.spatial_ref_sys as table public.spatial_ref_sys;
revoke all on guard.spatial_ref_sys from public, anon, authenticated;

create table if not exists guard.pending_notices (
  id bigint generated always as identity primary key,
  subject text not null,
  body text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
revoke all on guard.pending_notices from public, anon, authenticated;

create or replace function guard.reference_fingerprint(p_schema text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare fp text;
begin
  execute format(
    'select md5(coalesce(string_agg(concat_ws(%L, srid, auth_name, auth_srid, srtext, proj4text), %L order by srid), %L)) from %I.spatial_ref_sys',
    '|', E'\n', '', p_schema)
  into fp;
  return fp;
end;
$$;

create or replace function public.guard_spatial_ref_sys()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  live_fp text := guard.reference_fingerprint('public');
  copy_fp text := guard.reference_fingerprint('guard');
  live_n bigint;
  copy_n bigint;
begin
  if live_fp = copy_fp then return 'same'; end if;
  select count(*) into live_n from public.spatial_ref_sys;
  select count(*) into copy_n from guard.spatial_ref_sys;
  delete from public.spatial_ref_sys;
  insert into public.spatial_ref_sys select * from guard.spatial_ref_sys;
  insert into guard.pending_notices (subject, body) values (
    'LocaStar: the map coordinate list was changed and has been put back',
    format(E'At %s the hourly check found public.spatial_ref_sys different from its protected copy (%s rows, the copy has %s).\n'
           'It has been restored from the copy, so distances and "near you" work again.\n\n'
           'Someone with the public API key changed it: anon and authenticated can still write to it until Supabase Support moves PostGIS out of public.\n'
           'Nothing else is affected; the table holds no Locastar data.',
           to_char(now() at time zone 'Europe/Stockholm', 'YYYY-MM-DD HH24:MI'), live_n, copy_n)
  );
  perform net.http_post(
    url := 'https://qjhyxbfdmkegpjetnpbo.supabase.co/functions/v1/job-notices',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 10000
  );
  return 'restored';
end;
$$;
revoke all on function public.guard_spatial_ref_sys() from public, anon, authenticated;
grant execute on function public.guard_spatial_ref_sys() to service_role;

-- For the edge function only: the notices not yet sent, and marking one sent.
create or replace function public.claim_job_notices()
returns table (id bigint, subject text, body text)
language sql
security definer
set search_path = ''
as $$
  select n.id, n.subject, n.body from guard.pending_notices n where n.sent_at is null order by n.id limit 20
$$;
create or replace function public.mark_job_notice_sent(p_id bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  update guard.pending_notices set sent_at = now() where id = p_id
$$;
revoke all on function public.claim_job_notices() from public, anon, authenticated;
revoke all on function public.mark_job_notice_sent(bigint) from public, anon, authenticated;
grant execute on function public.claim_job_notices() to service_role;
grant execute on function public.mark_job_notice_sent(bigint) to service_role;

select cron.schedule('guard-spatial-ref-sys', '17 * * * *', 'select public.guard_spatial_ref_sys()');
