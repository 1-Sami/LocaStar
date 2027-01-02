// Emails support@ the notices that database jobs leave in guard.pending_notices
// (migration 0247). The first is the hourly spatial_ref_sys safety net: when it
// has to put the coordinate list back, it writes a notice and pokes this.
//
// verify_jwt is off because pg_net calls it with no key, like notify-feedback
// and backup-reminder. That makes it callable by anyone, which costs nothing:
// the notices are read and marked sent with the service role, which only this
// function holds, the recipient is a constant, and a call with nothing pending
// sends nothing. An outsider cannot read or swallow a notice.
//
// A notice is marked sent only after Brevo took it, so a failed send is tried
// again on the next poke.

import { SUPPORT_EMAIL, sendMail } from '../_shared/brevo.ts';

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return json({ error: 'not configured' }, 500);
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

  const claimed = await fetch(`${url}/rest/v1/rpc/claim_job_notices`, { method: 'POST', headers, body: '{}' });
  if (!claimed.ok) return json({ error: `claim ${claimed.status}` }, 502);
  const notices = (await claimed.json()) as { id: number; subject: string; body: string }[];

  let sent = 0;
  for (const notice of notices) {
    // Plain, like the feedback digest: a note to ourselves.
    const mailed = await sendMail({
      to: SUPPORT_EMAIL,
      subject: notice.subject,
      text: notice.body,
      html: `<pre style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.55;white-space:pre-wrap">${escape(notice.body)}</pre>`,
    });
    if (!mailed.ok) {
      console.error('job-notices: send failed', notice.id, mailed.reason);
      continue;
    }
    await fetch(`${url}/rest/v1/rpc/mark_job_notice_sent`, { method: 'POST', headers, body: JSON.stringify({ p_id: notice.id }) }).then(
      (r) => r.body?.cancel()
    );
    sent++;
  }
  return json({ pending: notices.length, sent }, 200);
});
