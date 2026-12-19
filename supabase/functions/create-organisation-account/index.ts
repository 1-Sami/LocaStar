// Opens an organisation together with its account, and emails the activation
// link (owner's change list, 2026-12-19).
//
// Until now an organisation's admin had to sign up as an ordinary member first,
// and a LocaStar admin then typed that username into the create form. That put
// the hardest step — making an account with a shared, official mailbox — on
// the organisation, before anything had been explained to it. Now LocaStar
// enters the name, address, type, kommun and email; the organisation gets one
// email that thanks it, says what to do if nobody there asked, and leads to a
// page where it chooses a password. LocaStar never sees or sets that password.
//
// Two actions:
//   create — new account + organisation + email
//   resend — a fresh link for an organisation's admin account (links expire)
//
// Who may call: a LocaStar Admin, checked with the caller's own token. The
// organisation row is created by admin_create_organisation() called AS the
// caller, so the database's own permission check and audit log apply exactly
// as they do for the form that takes a username.
//
// The account is made with generate_link rather than invite: generate_link
// creates the user and hands back the token without Supabase sending its own
// invite template, so the welcome can come from our layout, in the
// organisation's language, through Brevo like every other mail we send.

import { SUPPORT_EMAIL, sendMail } from '../_shared/brevo.ts';
import { escapeHtml } from '../_shared/email/layout.mjs';
import { renderOrganisationWelcome } from '../_shared/email/render.mjs';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const SITE = 'https://locastar.se';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const KINDS = ['kommun', 'company', 'association', 'other'];

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

/*
 * The link goes to the website's password page with the token hash, not to
 * Supabase's verify endpoint: that page spends the token only when the form is
 * submitted, so a mail scanner that opens every link (Microsoft Safe Links
 * does) cannot use it up first. Same reasoning as the password reset.
 */
function activationUrl(hashedToken: string, type: 'invite' | 'recovery', locale: string) {
  const query = new URLSearchParams({ token_hash: hashedToken, type, welcome: '1' });
  return `${SITE}${locale === 'sv' ? '/sv' : ''}/reset-password?${query.toString()}`;
}

/** generate_link answers with the link fields at the top level on some
    versions and under `properties` on others; read both. */
function linkParts(body: Record<string, unknown>) {
  const props = (body.properties ?? body) as Record<string, unknown>;
  const user = (body.user ?? body) as Record<string, unknown>;
  return {
    hashedToken: typeof props.hashed_token === 'string' ? props.hashed_token : null,
    userId: typeof user.id === 'string' ? user.id : null,
  };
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

  let input: Record<string, unknown>;
  try {
    input = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: 'Expected a JSON body' }, 400);
  }

  // Asked as the caller, so the answer is the database's.
  const adminCheck = await fetch(`${supabaseUrl}/rest/v1/rpc/is_admin`, {
    method: 'POST',
    headers: { Authorization: authHeader, apikey: serviceKey, 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!adminCheck.ok || (await adminCheck.json()) !== true) {
    return json({ error: 'Only admins can open organisation accounts' }, 403);
  }

  const asService = {
    Authorization: `Bearer ${serviceKey}`,
    apikey: serviceKey,
    'Content-Type': 'application/json',
  };
  const locale = input.locale === 'en' ? 'en' : 'sv';

  async function generateLink(type: 'invite' | 'recovery', email: string, data?: Record<string, string>) {
    const res = await fetch(`${supabaseUrl}/auth/v1/admin/generate_link`, {
      method: 'POST',
      headers: asService,
      body: JSON.stringify({ type, email, ...(data ? { data } : {}) }),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, body };
  }

  async function sendWelcome(email: string, organisation: string, url: string) {
    const mail = renderOrganisationWelcome({ organisation: escapeHtml(organisation), actionUrl: url, locale });
    const sent = await sendMail({ to: email, subject: mail.subject, html: mail.html, text: mail.text });
    if (!sent.ok) console.error('Welcome email did not send:', sent.reason);
    return sent.ok;
  }

  // ---------------------------------------------------------------- resend
  if (input.action === 'resend') {
    const orgId = input.organisationId;
    if (typeof orgId !== 'string' || !UUID.test(orgId)) return json({ error: 'organisationId is required' }, 400);

    const orgRes = await fetch(
      `${supabaseUrl}/rest/v1/organisations?id=eq.${orgId}&select=name,organisation_members(user_id,role,removed_at)`,
      { headers: asService },
    );
    const orgs = (await orgRes.json().catch(() => [])) as {
      name: string;
      organisation_members: { user_id: string; role: string; removed_at: string | null }[];
    }[];
    const org = orgs[0];
    const adminMember = org?.organisation_members.find((m) => m.role === 'admin' && m.removed_at === null);
    if (!org || !adminMember) return json({ error: 'That organisation has no admin account' }, 404);

    const userRes = await fetch(`${supabaseUrl}/auth/v1/admin/users/${adminMember.user_id}`, { headers: asService });
    const user = (await userRes.json().catch(() => ({}))) as { email?: string; email_confirmed_at?: string | null };
    if (!user.email) return json({ error: 'The admin account has no email address' }, 404);

    // Never confirmed: the original invitation again. Confirmed: a password
    // link, which is what someone who lost theirs needs anyway.
    const type = user.email_confirmed_at ? 'recovery' : 'invite';
    const link = await generateLink(type, user.email);
    const { hashedToken } = linkParts(link.body);
    if (!link.ok || !hashedToken) {
      console.error('generate_link failed', link.status, JSON.stringify(link.body).slice(0, 300));
      return json({ error: 'Could not make a new link' }, 502);
    }
    const emailed = await sendWelcome(user.email, org.name, activationUrl(hashedToken, type, locale));
    return json({ emailed }, emailed ? 200 : 502);
  }

  // ---------------------------------------------------------------- create
  if (input.action !== 'create') return json({ error: 'Unknown action' }, 400);

  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const slug = typeof input.slug === 'string' ? input.slug.trim().toLowerCase() : '';
  const kind = typeof input.kind === 'string' && KINDS.includes(input.kind) ? input.kind : 'other';
  const kommunCode = typeof input.kommunCode === 'string' ? input.kommunCode.trim() : '';
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';

  if (name.length < 2 || name.length > 120) return json({ error: 'name' }, 400);
  if (!SLUG.test(slug) || slug.length > 80) return json({ error: 'slug' }, 400);
  if (!EMAIL.test(email) || email.length > 254) return json({ error: 'email' }, 400);

  // The address first: an account made for an organisation that then cannot
  // be created would be left behind for nobody.
  const taken = await fetch(`${supabaseUrl}/rest/v1/organisations?slug=eq.${encodeURIComponent(slug)}&select=id`, {
    headers: asService,
  });
  if (((await taken.json().catch(() => [])) as unknown[]).length > 0) return json({ error: 'slug-taken' }, 409);

  // A readable username from the name; handle_new_user strips what usernames
  // cannot hold and adds a number if it is taken. They can change it later.
  const username = name.replace(/\s+/g, '_');
  const link = await generateLink('invite', email, { username, display_name: name });
  const { hashedToken, userId } = linkParts(link.body);
  if (!link.ok || !hashedToken || !userId) {
    const message = JSON.stringify(link.body);
    if (link.status === 422 || /already been registered|already exists/i.test(message)) {
      return json({ error: 'email-exists' }, 409);
    }
    console.error('generate_link failed', link.status, message.slice(0, 300));
    return json({ error: 'Could not create the account' }, 502);
  }

  const createRes = await fetch(`${supabaseUrl}/rest/v1/rpc/admin_create_organisation`, {
    method: 'POST',
    headers: { Authorization: authHeader, apikey: serviceKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      p_name: name,
      p_slug: slug,
      p_kind: kind,
      p_kommun_code: kommunCode,
      p_admin_user_id: userId,
    }),
  });
  if (!createRes.ok) {
    const detail = await createRes.text();
    console.error('admin_create_organisation failed', createRes.status, detail.slice(0, 300));
    // The account exists only because of this request and nobody has seen it:
    // take it away again rather than leave an orphan holding the address.
    await fetch(`${supabaseUrl}/auth/v1/admin/users/${userId}`, { method: 'DELETE', headers: asService }).catch(() => {});
    return json({ error: 'Could not create the organisation', detail: detail.slice(0, 200) }, 502);
  }
  const organisationId = (await createRes.json()) as string;

  const emailed = await sendWelcome(email, name, activationUrl(hashedToken, 'invite', locale));
  return json({ organisationId, emailed, support: SUPPORT_EMAIL }, 200);
});
