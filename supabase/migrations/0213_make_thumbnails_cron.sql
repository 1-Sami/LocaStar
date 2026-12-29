-- Nightly run of the make-thumbnails edge function (owner, 2026-12-29).
-- 04:35, after purge-removed-content at 04:15, so a photo the trash job
-- deletes loses its small copy the same night. Ten copies a night covers
-- website uploads (the app makes its own); anything more waits a night.
-- The anon key in the header is the public one every cron here uses.
select cron.schedule(
  'make-thumbnails',
  '35 4 * * *',
  $cron$
    select net.http_post(
      url := 'https://qjhyxbfdmkegpjetnpbo.supabase.co/functions/v1/make-thumbnails',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFqaHl4YmZkbWtlZ3BqZXRucGJvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODM5NDYxODAsImV4cCI6MjA5OTUyMjE4MH0.pVPwVbEfh_kipmpBg60niW-eAcevowLFJ-OqkIWS60E'
      ),
      body := '{"limit": 10}'::jsonb
    );
  $cron$
);
