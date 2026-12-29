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
//
// {"selftest": true} proves the cycle on a dummy image under selftest/ and
// cleans up after itself; no real photo is involved. {"selftest": "stop"}
// proves the 20-file stop the same way, and {"dryRun": true} lists what a run
// would delete and create without doing either.

import { Image, decode } from 'https://deno.land/x/imagescript@1.3.0/mod.ts';
import { SUPPORT_EMAIL, sendMail } from '../_shared/brevo.ts';

// Mirrors packages/shared/src/thumbnails.ts: edge functions are deployed on
// their own and cannot import the shared package.
const THUMB_SUFFIX = '.thumb.jpg';
const THUMB_MAX_EDGE = 480;
const THUMB_QUALITY = 75;
const DEFAULT_PER_RUN = 3;
const MAX_PER_RUN = 10;
// The owner's stop (2026-12-29): a run that would delete more files than this
// deletes nothing and emails support. Orphaned small copies come one or two at
// a time; dozens at once means something is wrong.
const MAX_DELETES_PER_RUN = 20;

const thumbnailPath = (path: string) => path.replace(/\.[a-z0-9]+$/i, '') + THUMB_SUFFIX;
const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

type Ctx = { url: string; auth: Record<string, string> };

async function upload(ctx: Ctx, path: string, bytes: Uint8Array) {
  const res = await fetch(`${ctx.url}/storage/v1/object/media/${encodePath(path)}`, {
    method: 'POST',
    // The same hour the app's uploads get (the supabase-js default). Without
    // it storage answers no-cache, and every view of a list goes back to
    // Supabase instead of the CDN: the egress quota the copies exist to save.
    headers: { ...ctx.auth, 'Content-Type': 'image/jpeg', 'x-upsert': 'true', 'cache-control': 'max-age=3600' },
    body: bytes,
  });
  if (!res.ok) throw new Error(`upload ${res.status} ${(await res.text()).slice(0, 120)}`);
}

async function remove(ctx: Ctx, paths: string[]) {
  if (paths.length === 0) return true;
  const res = await fetch(`${ctx.url}/storage/v1/object/media`, {
    method: 'DELETE',
    headers: { ...ctx.auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: paths }),
  });
  return res.ok;
}

async function exists(ctx: Ctx, path: string) {
  const res = await fetch(`${ctx.url}/storage/v1/object/media/${encodePath(path)}`, { headers: ctx.auth });
  await res.body?.cancel();
  return res.ok;
}

/** Reads the photo, writes its small copy. Never writes anything but a .thumb.jpg name. */
async function makeThumbnail(ctx: Ctx, name: string) {
  const original = await fetch(`${ctx.url}/storage/v1/object/media/${encodePath(name)}`, { headers: ctx.auth });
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
  await upload(ctx, target, small);
  return { target, bytes: small.byteLength, width: decoded.width, height: decoded.height };
}

async function work(ctx: Ctx, perRun: number) {
  const res = await fetch(`${ctx.url}/rest/v1/rpc/thumbnail_work`, {
    method: 'POST',
    headers: { ...ctx.auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_limit: perRun }),
  });
  if (!res.ok) throw new Error(`thumbnail_work ${res.status} ${await res.text()}`);
  return (await res.json()) as { kind: 'missing' | 'orphan'; name: string }[];
}

async function pathsInUse(ctx: Ctx, paths: string[]) {
  if (paths.length === 0) return new Set<string>();
  const res = await fetch(`${ctx.url}/rest/v1/rpc/media_paths_in_use`, {
    method: 'POST',
    headers: { ...ctx.auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_paths: paths }),
  });
  if (!res.ok) throw new Error(`media_paths_in_use ${res.status} ${await res.text()}`);
  return new Set((await res.json()) as string[]);
}

async function stopAndAlert(orphans: string[], limit: number) {
  const text =
    `The nightly small-copy job would have deleted ${orphans.length} small copies, more than its limit of ${limit}, so it deleted nothing.\n\n` +
    `Check with make-thumbnails {"dryRun": true}.\n\nFirst files:\n${orphans.slice(0, 30).join('\n')}`;
  const mailed = await sendMail({ to: SUPPORT_EMAIL, subject: 'LocaStar: small-copy job stopped itself', text, html: `<pre>${text.replace(/</g, '&lt;')}</pre>` });
  return { stopped: true, wouldDelete: orphans.length, limit, mailed: mailed.ok };
}

// {"recache": [names]}: saves existing small copies again, unchanged, so they
// get the cache header above. For the first 57, made before it was there.
async function recache(ctx: Ctx, names: unknown) {
  if (!Array.isArray(names) || names.length > 100) throw new Error('recache wants a list of at most 100 names');
  let done = 0;
  const failures: string[] = [];
  for (const name of names) {
    if (typeof name !== 'string' || !name.endsWith(THUMB_SUFFIX)) {
      failures.push(`${String(name)}: not a small copy`);
      continue;
    }
    try {
      const res = await fetch(`${ctx.url}/storage/v1/object/media/${encodePath(name)}`, { headers: ctx.auth });
      if (!res.ok) throw new Error(`download ${res.status}`);
      await upload(ctx, name, new Uint8Array(await res.arrayBuffer()));
      done++;
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { recached: done, failures };
}

// {"selftest": "stop"}: the same dummy cycle, but the sweep runs with a limit
// of 0, so the stop must trigger, email support and leave the copy alone;
// then the copy is cleaned up.
async function selftestStop(ctx: Ctx) {
  const name = `selftest/${Date.now()}.jpg`;
  const steps: Record<string, unknown> = { name };
  try {
    await upload(ctx, name, await new Image(1200, 900).fill(0x97462aff).encodeJPEG(80));
    const made = await makeThumbnail(ctx, name);
    await remove(ctx, [name]);
    const orphans = (await work(ctx, 0)).filter((w) => w.kind === 'orphan').map((w) => w.name);
    steps.orphanFound = orphans.includes(made.target);
    steps.stop = orphans.length > 0 ? await stopAndAlert(orphans, 0) : 'no orphan to stop on';
    steps.copyLeftAloneByStop = await exists(ctx, made.target);
    await remove(ctx, [made.target]);
    steps.cleanedUp = !(await exists(ctx, made.target));
  } catch (error) {
    steps.error = error instanceof Error ? error.message : String(error);
    await remove(ctx, [name, thumbnailPath(name)]);
  }
  return steps;
}

async function selftest(ctx: Ctx) {
  const name = `selftest/${Date.now()}.jpg`;
  const steps: Record<string, unknown> = { name };
  try {
    const dummy = new Image(1200, 900).fill(0x2a6f97ff);
    await upload(ctx, name, await dummy.encodeJPEG(80));
    const made = await makeThumbnail(ctx, name);
    steps.thumbnailMade = made;
    steps.thumbnailExists = await exists(ctx, made.target);

    // The photo goes, as a user deleting it whose own delete missed the copy.
    await remove(ctx, [name]);
    steps.photoGone = !(await exists(ctx, name));
    const orphans = (await work(ctx, 0)).filter((w) => w.kind === 'orphan').map((w) => w.name);
    steps.orphanFound = orphans.includes(made.target);
    await remove(ctx, orphans.filter((o) => o.endsWith(THUMB_SUFFIX)));
    steps.thumbnailGoneAfterSweep = !(await exists(ctx, made.target));
  } catch (error) {
    steps.error = error instanceof Error ? error.message : String(error);
    await remove(ctx, [name, thumbnailPath(name)]);
  }
  return steps;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) return json({ error: 'missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' }, 500);
  const ctx: Ctx = { url: supabaseUrl, auth: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } };

  let perRun = DEFAULT_PER_RUN;
  let body: { limit?: unknown; selftest?: unknown; dryRun?: unknown; recache?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    // An empty body is the nightly call: use the defaults.
  }
  if (body?.selftest === true) return json(await selftest(ctx), 200);
  if (body?.selftest === 'stop') return json(await selftestStop(ctx), 200);
  if (body?.recache !== undefined) {
    try {
      return json(await recache(ctx, body.recache), 200);
    } catch (error) {
      return json({ error: String(error) }, 400);
    }
  }
  if (typeof body?.limit === 'number') perRun = Math.max(0, Math.min(MAX_PER_RUN, Math.floor(body.limit)));

  let items: { kind: 'missing' | 'orphan'; name: string }[];
  try {
    // A dry run lists everything; a real run works through a few at a time.
    items = await work(ctx, body?.dryRun === true ? 1000 : perRun);
  } catch (error) {
    return json({ error: String(error) }, 502);
  }

  const candidates = items.filter((w) => w.kind === 'orphan' && w.name.endsWith(THUMB_SUFFIX)).map((w) => w.name);
  const missing = items.filter((w) => w.kind === 'missing').map((w) => w.name);

  // The owner's rule: never delete a file still in use. A small copy whose
  // photo is gone from storage but still named on a visible place or review
  // (0212 checks a copy's original) is kept, and the same check as
  // purge-removed-content decides it.
  let inUse = new Set<string>();
  try {
    inUse = await pathsInUse(ctx, candidates);
  } catch (error) {
    return json({ error: String(error) }, 502);
  }
  const orphans = candidates.filter((o) => !inUse.has(o));

  // {"dryRun": true}: what would be deleted and created, and nothing done.
  if (body?.dryRun === true) {
    return json({ dryRun: true, wouldDelete: orphans, keptBecauseInUse: [...inUse], wouldCreate: missing.map((m) => ({ from: m, to: thumbnailPath(m) })) }, 200);
  }

  if (orphans.length > MAX_DELETES_PER_RUN) {
    return json(await stopAndAlert(orphans, MAX_DELETES_PER_RUN), 409);
  }
  const orphansDeleted = (await remove(ctx, orphans)) ? orphans.length : 0;

  let made = 0;
  const failures: string[] = [];
  for (const name of missing) {
    try {
      await makeThumbnail(ctx, name);
      made++;
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return json({ made, orphansDeleted, failures }, failures.length > 0 ? 207 : 200);
});
