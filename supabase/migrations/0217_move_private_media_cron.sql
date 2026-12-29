-- Runs the move-private-media edge function every five minutes (owner,
-- 2026-12-29; see 0216). The check happens here, in the database, so the
-- function is only called when a switch is on and a photo is actually in the
-- wrong bucket: on a quiet day that is never, and a call that is never made
-- costs no invocation and no log line.
--
-- private_media_back is the way back: while it is on, the mover returns every
-- private photo to the public bucket. Both start off.
-- The anon key in the header is the public one every cron here uses.

insert into public.app_flags (flag, enabled, note)
values ('private_media_back', false,
        'While on, move-private-media returns every private photo to the public bucket (0217). The undo for private_media.')
on conflict (flag) do nothing;

select cron.schedule(
  'move-private-media',
  '*/5 * * * *',
  $cron$
    select net.http_post(
      url := 'https://qjhyxbfdmkegpjetnpbo.supabase.co/functions/v1/move-private-media',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFqaHl4YmZkbWtlZ3BqZXRucGJvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODM5NDYxODAsImV4cCI6MjA5OTUyMjE4MH0.pVPwVbEfh_kipmpBg60niW-eAcevowLFJ-OqkIWS60E'
      ),
      body := '{}'::jsonb
    )
    where (
      (select enabled from public.app_flags where flag = 'private_media')
      and exists (select 1 from public.private_media_work(false))
    ) or (
      (select enabled from public.app_flags where flag = 'private_media_back')
      and exists (select 1 from public.private_media_work(true))
    );
  $cron$
);
