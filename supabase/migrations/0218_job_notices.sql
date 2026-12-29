-- When a job last emailed support about a given problem (owner, 2026-12-29).
-- The photo mover runs every five minutes, and a problem that lasts — more
-- than 20 photos waiting, or a stop — would otherwise send an email every
-- five minutes. With this it sends one, then at most one every six hours
-- while the problem lasts. Service role only.

create table if not exists public.job_notices (
  notice text primary key,
  last_sent timestamptz not null default now()
);
alter table public.job_notices enable row level security;
revoke all on public.job_notices from anon, authenticated;
grant select, insert, update on public.job_notices to service_role;
