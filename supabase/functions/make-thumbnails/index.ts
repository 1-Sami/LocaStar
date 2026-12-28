// Keeps the small copies of photos in step with the photos (owner, 2026-12-29;
// see packages/shared/src/thumbnails.ts). Run nightly by pg_cron, and by hand
// a few times to make copies of the photos that existed before.
//
// Two jobs, both read from thumbnail_work() (0211):
//   orphan:  a small copy whose photo is gone is deleted, so "deleted for
//            good" holds even when whoever deleted the photo could not delete
//            the copy (storage lets only the uploader delete a file).
//   missing: a photo without a small copy gets one: downloaded, shrunk to
//            480 px, saved next to it as <name>.thumb.jpg.
//
// It never changes or deletes a photo itself: it only reads them, and only
// ever writes or deletes names ending in .thumb.jpg. A few photos per run,
// because decoding a 1600 px JPEG is the expensive part and an edge function
// has a small CPU budget per request.

import { Image, decode } from 'https://deno.land/x/imagescript@1.3.0/mod.ts';

// Mirrors packages/shared/src/thumbnails.ts: edge functions are deployed on
// their own and cannot import the shared package.
const THUMB_SUFFIX = '.thumb.jpg';
const THUMB_MAX_EDGE = 480;
const THUMB_QUALITY = 75;
const DEFAULT_PER_RUN = 3;
const MAX_PER_RUN = 10;

const thumbnailPath = (path: string) => path.replace(/\.[a-z0-9]+$/i, '') + THUMB_SUFFIX;
const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) return json({ error: 'missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' }, 500);

  let perRun = DEFAULT_PER_RUN;
  try {
    const body = await req.json();
    if (typeof body?.limit === 'number') perRun = Math.max(0, Math.min(MAX_PER_RUN, Math.floor(body.limit)));
  } catch {
    // An empty body is the nightly call: use the default.
  }

  const auth = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };

  const workRes = await fetch(`${supabaseUrl}/rest/v1/rpc/thumbnail_work`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_limit: perRun }),
  });
  if (!workRes.ok) return json({ error: 'could not read the work', status: workRes.status, body: await workRes.text() }, 502);
  const work = (await workRes.json()) as { kind: 'missing' | 'orphan'; name: string }[];

  // ---- orphans ----------------------------------------------------------------
  const orphans = work.filter((w) => w.kind === 'orphan' && w.name.endsWith(THUMB_SUFFIX)).map((w) => w.name);
  let orphansDeleted = 0;
  if (orphans.length > 0) {
    const res = await fetch(`${supabaseUrl}/storage/v1/object/media`, {
      method: 'DELETE',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: orphans }),
    });
    if (res.ok) orphansDeleted = orphans.length;
  }

  // ---- missing ----------------------------------------------------------------
  let made = 0;
  const failures: string[] = [];
  for (const { name } of work.filter((w) => w.kind === 'missing')) {
    try {
      const original = await fetch(`${supabaseUrl}/storage/v1/object/media/${encodePath(name)}`, { headers: auth });
      if (!original.ok) throw new Error(`download ${original.status}`);
      const decoded = await decode(new Uint8Array(await original.arrayBuffer()));
      if (!(decoded instanceof Image)) throw new Error('not a still image');

      const { width, height } = decoded;
      if (Math.max(width, height) > THUMB_MAX_EDGE) {
        if (width >= height) decoded.resize(THUMB_MAX_EDGE, Image.RESIZE_AUTO);
        else decoded.resize(Image.RESIZE_AUTO, THUMB_MAX_EDGE);
      }
      const small = await decoded.encodeJPEG(THUMB_QUALITY);

      const target = thumbnailPath(name);
      if (!target.endsWith(THUMB_SUFFIX) || target === name) throw new Error('refusing to write over a photo');
      const up = await fetch(`${supabaseUrl}/storage/v1/object/media/${encodePath(target)}`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'image/jpeg', 'x-upsert': 'true' },
        body: small,
      });
      if (!up.ok) throw new Error(`upload ${up.status} ${(await up.text()).slice(0, 120)}`);
      made++;
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return json({ made, orphansDeleted, failures }, failures.length > 0 ? 207 : 200);
});
