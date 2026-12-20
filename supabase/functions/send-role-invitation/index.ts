// Emails someone their invitation to become a LocaStar Ambassador (0169; the
// role is 'superuser' in the database, "Ambassador" everywhere people read it
// since 2026-12-19).
//
// The invitation itself — the row, the in-app notification and its push — is
// made by invite_to_superuser(), called by the Admin's own client. This only
// adds the email, which has to come from a trusted context for the same reason
// delete-account's does: the address must come from the database, never from
// the request, or this is an open relay for "you're invited" mail to
// strangers. The request names an invitation; the database says who it is for.
//
// Who may ask: an Admin, checked by calling is_admin() as the caller, with the
// caller's own token. What gets sent: decided by claim_role_invitation_email(),
// which only answers for a pending invitation that has not been emailed yet and
// marks it emailed in the same statement — so a double click sends one mail.
// A failed send hands the claim back, so trying again works.
//
// A missing email is not a missing invitation: the person still sees it in the
// app and on the website. So the client treats a failure here as a warning.

import { sendMail } from '../_shared/brevo.ts';
import { escapeHtml } from '../_shared/email/layout.mjs';
import { renderRoleInvitation } from '../_shared/email/render.mjs';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Rows matching a PostgREST filter, counted without fetching them. */
async function countRows(base: string, headers: Record<string, string>, query: string): Promise<number | null> {
  const res = await fetch(`${base}/rest/v1/${query}`, {
    headers: { ...headers, Prefer: 'count=exact', Range: '0-0' },
  });
  if (!res.ok) return null;
  const total = Number((res.headers.get('content-range') ?? '').split('/')[1]);
  return Number.isFinite(total) ? total : null;
}

/**
 * The invitee's name and [added, reviews, total], counted the way their own
 * Profile tiles count them (fetchProfileStats): imports are not theirs.
 * Null when anything is missing, so the mail simply goes without.
 */
async function loadInvitee(
  base: string,
  headers: Record<string, string>,
  invitationId: string
): Promise<{ name: string; numbers?: [number, number, number] } | null> {
  try {
    const inv = await fetch(`${base}/rest/v1/role_invitations?id=eq.${invitationId}&select=user_id`, { headers });
    const userId = ((await inv.json()) as { user_id: string }[])[0]?.user_id;
    if (!userId || !UUID.test(userId)) return null;
    const prof = await fetch(
      `${base}/rest/v1/profiles?id=eq.${userId}&select=username,display_name,contribution_count`,
      { headers }
    );
    const p = ((await prof.json()) as { username: string | null; display_name: string | null; contribution_count: number | null }[])[0];
    if (!p) return null;
    const name = p.username ?? p.display_name ?? '';
    const [added, reviews] = await Promise.all([
      countRows(base, headers, `locations?select=id&created_by=eq.${userId}&import_batch=is.null`),
      countRows(base, headers, `reviews?select=id&user_id=eq.${userId}`),
    ]);
    const total = p.contribution_count;
    return {
      name,
      numbers: added !== null && reviews !== null && typeof total === 'number' ? [added, reviews, total] : undefined,
    };
  } catch (err) {
    console.error('Could not load the invitee for the mail', err);
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json({ error: 'Not signed in' }, 401);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
    return json({ error: 'Server misconfigured' }, 500);
  }

  let invitationId: unknown;
  try {
    invitationId = ((await req.json()) as { invitationId?: unknown }).invitationId;
  } catch {
    return json({ error: 'Expected a JSON body' }, 400);
  }
  if (typeof invitationId !== 'string' || !UUID.test(invitationId)) {
    return json({ error: 'invitationId must be an invitation id' }, 400);
  }

  // Is the caller an Admin? Asked as them, so the answer is the database's:
  // the apikey only gets the request through the gateway, and the caller's
  // token in Authorization is who PostgREST runs it as. Not the anon key,
  // which Supabase is retiring (see delete-account's publishableKey()).
  const adminCheck = await fetch(`${supabaseUrl}/rest/v1/rpc/is_admin`, {
    method: 'POST',
    headers: { Authorization: authHeader, apikey: serviceKey, 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!adminCheck.ok || (await adminCheck.json()) !== true) {
    return json({ error: 'Only admins can send invitations' }, 403);
  }

  const asService = {
    Authorization: `Bearer ${serviceKey}`,
    apikey: serviceKey,
    'Content-Type': 'application/json',
  };

  const claimRes = await fetch(`${supabaseUrl}/rest/v1/rpc/claim_role_invitation_email`, {
    method: 'POST',
    headers: asService,
    body: JSON.stringify({ invitation: invitationId }),
  });
  if (!claimRes.ok) {
    console.error('claim_role_invitation_email failed', claimRes.status, await claimRes.text());
    return json({ error: 'Could not read the invitation' }, 502);
  }
  const rows = (await claimRes.json()) as { email: string | null; inviter: string; locale: string }[];
  const row = rows[0];
  // Already emailed, answered, withdrawn, or never existed: nothing to send,
  // and nothing wrong either.
  if (!row) return json({ sent: false, reason: 'not pending or already emailed' }, 200);
  if (!row.email) return json({ sent: false, reason: 'the account has no email address' }, 200);

  // Who they are and what they have added, for the mail's opening line and its
  // three numbers: the reason they were asked, in their own figures. Every
  // part is optional — a mail without the numbers is still the invitation.
  const invitee = await loadInvitee(supabaseUrl, asService, invitationId);
  const mail = renderRoleInvitation({
    inviter: escapeHtml(row.inviter),
    name: escapeHtml(invitee?.name ?? (row.locale === 'sv' ? 'Hej' : 'Hello')),
    numbers: invitee?.numbers,
    locale: row.locale,
  });
  const sent = await sendMail({ to: row.email, subject: mail.subject, html: mail.html, text: mail.text });

  if (!sent.ok) {
    console.error('Invitation email did not send:', sent.reason);
    await fetch(`${supabaseUrl}/rest/v1/rpc/release_role_invitation_email`, {
      method: 'POST',
      headers: asService,
      body: JSON.stringify({ invitation: invitationId }),
    }).catch(() => {});
    return json({ sent: false, reason: 'the email could not be sent' }, 502);
  }

  return json({ sent: true }, 200);
});
