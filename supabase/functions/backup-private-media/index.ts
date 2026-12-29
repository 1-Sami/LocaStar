// Gives the monthly backup (tools/backup.ps1) a way into the private photo
// bucket (owner, 2026-12-29: "the backup must also handle the private area").
//
// Private files cannot be downloaded by address, and the script holds only
// the database password, never a service key. So it proves itself through
// the database: it writes a random one-time token into backup_tokens (only
// the database owner and the service role can), then sends it here. This
// takes the token out again — a token works once, and only for ten minutes —
// and answers with a signed ten-minute link for every file in media-private.
//
// Anyone may call it; without a fresh token it answers 403 and does nothing.

const LINK_SECONDS = 600;

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  let token = '';
  try {
    token = String((await req.json())?.token ?? '');
  } catch {
    // No body, no token.
  }
  if (!/^[0-9a-f-]{32,64}$/i.test(token)) return json({ error: 'no token' }, 403);

  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return json({ error: 'missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' }, 500);
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

  // Delete-and-return in one step, so two calls with one token cannot both pass.
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const used = await fetch(
    `${url}/rest/v1/backup_tokens?token=eq.${encodeURIComponent(token)}&created_at=gte.${encodeURIComponent(since)}`,
    { method: 'DELETE', headers: { ...headers, Prefer: 'return=representation' } }
  );
  if (!used.ok || ((await used.json()) as unknown[]).length !== 1) return json({ error: 'token not valid' }, 403);

  const namesRes = await fetch(`${url}/rest/v1/rpc/private_media_names`, { method: 'POST', headers, body: '{}' });
  if (!namesRes.ok) return json({ error: 'could not list the private files', status: namesRes.status }, 502);
  const names = (await namesRes.json()) as string[];
  if (names.length === 0) return json({ files: [] }, 200);

  const signRes = await fetch(`${url}/storage/v1/object/sign/media-private`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ expiresIn: LINK_SECONDS, paths: names }),
  });
  if (!signRes.ok) return json({ error: 'could not sign the links', status: signRes.status }, 502);
  const signed = (await signRes.json()) as { path: string | null; signedURL: string | null; error: string | null }[];

  return json(
    {
      files: signed.map((s, i) => ({
        name: s.path ?? names[i],
        url: s.signedURL ? `${url}/storage/v1${s.signedURL}` : null,
      })),
    },
    200
  );
});
