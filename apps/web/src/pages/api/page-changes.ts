import { env } from 'cloudflare:workers';
import type { APIRoute } from 'astro';

import { fromRows, storeState } from '../../lib/placeChanges';

export const prerender = false;

/*
 * Where the database sends what changed (push_page_changes(), migration 0244),
 * so no page has to ask it (lib/placeChanges.ts). Called by pg_net at most
 * once a minute, and once an hour when nothing changed.
 *
 * The secret is in the Worker's secrets (SITE_PUSH_SECRET) and in Supabase
 * Vault (site_push_secret), nowhere else. Without it this answers 401 and
 * stores nothing: a forged state could make kept pages look current.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function digest(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const POST: APIRoute = async ({ request }) => {
  const reply = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

  const secret = (env as Record<string, unknown>).SITE_PUSH_SECRET;
  if (typeof secret !== 'string' || secret.length < 32) return reply(503);
  // Compared as digests so the time taken says nothing about the secret.
  const given = request.headers.get('authorization') ?? '';
  if ((await digest(given)) !== (await digest(`Bearer ${secret}`))) return reply(401);

  let body: { pushedAt?: unknown; site?: unknown; places?: unknown };
  try {
    body = await request.json();
  } catch {
    return reply(400);
  }
  const pushedAt = typeof body.pushedAt === 'string' ? Date.parse(body.pushedAt) : NaN;
  const site = typeof body.site === 'string' ? body.site : null;
  const places = Array.isArray(body.places) ? body.places : null;
  if (!Number.isFinite(pushedAt) || !site || !places || places.length > 5000) return reply(400);
  const rows = places.filter(
    (p): p is { location_id: string; changed_at: string } =>
      typeof p?.location_id === 'string' && UUID.test(p.location_id) && typeof p?.changed_at === 'string'
  );

  try {
    await storeState(fromRows(pushedAt, site, rows));
  } catch (error) {
    console.error('Could not store pushed page changes', error);
    return reply(500);
  }
  return reply(204);
};
