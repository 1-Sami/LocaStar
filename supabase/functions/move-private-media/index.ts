// Moves photo files between the public "media" bucket and the private
// "media-private" one (owner, 2026-12-29; see migration 0216). Run every five
// minutes by pg_cron, and only when private_media_work() has something to do.
//
// The database decides what moves: private_media_work() lists every photo
// whose file is in the wrong bucket. Private-event, hidden and trashed photos
// go in; a photo that is restored, unhidden or put back comes out again. This
// function carries that out and nothing else. It never deletes a file.
//
// For each photo: the small copy moves first, then the photo, then the row's
// storage_path gains or loses its "private:" mark — only if it still says
// what it said when the run began, so a row someone changed meanwhile is left
// for the next run. Moving keeps the file's owner, so the uploader can still
// delete their own photo.
//
// Off while the private_media flag is off. The way back — every private photo
// returned to public — runs only while the private_media_back flag is on: a
// switch in the database rather than a request option, because anyone holding
// the public key can call this function.
//
// {"dryRun": true} lists what a run would move and moves nothing.
// {"selftest": "put" | "in" | "out" | "clean"} proves the moving on a dummy
// file under selftest/, one step per call so the owner of the file can be
// checked in between; no real photo and no row is involved.
// {"selftest": "copy", "from": "<a .thumb.jpg in media>"} puts a real small
// picture at selftest/mover.jpg in the private bucket instead, for testing
// signed links in the app and on the website.

import { SUPPORT_EMAIL, sendMail } from '../_shared/brevo.ts';

const PUBLIC = 'media';
const PRIVATE = 'media-private';
const PREFIX = 'private:';

// At most this many photos per run (owner, 2026-12-29). The two directions
// are treated differently, on purpose:
//   into private: never stopped. A private event can have more than 20
//   photos, and staff can hide more than 20 at once; they must not stay
//   public because the job stopped. They go in groups of 20, one group every
//   five minutes, and support is told while more than 20 wait.
//   out to public: stopped above 20, moving nothing, and support is told.
//   That is the direction that would expose photos if something upstream
//   went wrong. The undo switch (private_media_back) is the exception: it
//   is meant to move everything, so it goes in groups of 20 too.
// A lasting problem emails support once, then at most every six hours
// (job_notices, 0218), not every five minutes.
const MAX_MOVES_PER_RUN = 20;
const NOTICE_EVERY_MS = 6 * 60 * 60 * 1000;

// Mirrors packages/shared/src/thumbnails.ts: edge functions cannot import it.
const thumbnailPath = (path: string) => path.replace(/\.[a-z0-9]+$/i, '') + '.thumb.jpg';
const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

type Work = { kind: 'location_photo' | 'review_photo'; row_id: string; storage_path: string; to_private: boolean };
const TABLE = { location_photo: 'location_photos', review_photo: 'review_photos' } as const;

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  let dryRun = false;
  let selftest: string | null = null;
  let copyFrom = '';
  try {
    const body = await req.json();
    dryRun = body?.dryRun === true;
    if (typeof body?.selftest === 'string') selftest = body.selftest;
    if (typeof body?.from === 'string') copyFrom = body.from;
  } catch {
    // An empty body is the scheduled call.
  }

  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return json({ error: 'missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' }, 500);
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

  const move = (from: string, to: string, name: string) =>
    fetch(`${url}/storage/v1/object/move`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ bucketId: from, sourceKey: name, destinationBucket: to, destinationKey: name }),
    }).then(async (res) => ({ ok: res.ok, status: res.status, body: (await res.text()).slice(0, 200) }));

  const exists = (bucket: string, name: string) =>
    fetch(`${url}/storage/v1/object/authenticated/${bucket}/${encodePath(name)}`, {
      headers: { ...headers, Range: 'bytes=0-0' },
    }).then(async (res) => {
      await res.body?.cancel();
      return res.ok;
    });

  if (selftest) {
    const name = 'selftest/mover.jpg';
    const thumb = thumbnailPath(name);
    // Any bytes do: nothing decodes them. Tagged JPEG because both buckets
    // accept only images.
    const put = (path: string) =>
      fetch(`${url}/storage/v1/object/${PUBLIC}/${encodePath(path)}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'image/jpeg', 'x-upsert': 'true' },
        body: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
      }).then((res) => res.status);
    const where = async () => ({
      public: [await exists(PUBLIC, name), await exists(PUBLIC, thumb)],
      private: [await exists(PRIVATE, name), await exists(PRIVATE, thumb)],
    });
    if (selftest === 'put') return json({ put: [await put(name), await put(thumb)], where: await where() }, 200);
    if (selftest === 'in') return json({ thumb: await move(PUBLIC, PRIVATE, thumb), photo: await move(PUBLIC, PRIVATE, name), where: await where() }, 200);
    if (selftest === 'out') return json({ thumb: await move(PRIVATE, PUBLIC, thumb), photo: await move(PRIVATE, PUBLIC, name), where: await where() }, 200);
    if (selftest === 'copy') {
      if (!copyFrom.endsWith('.thumb.jpg')) return json({ error: 'from must be a small copy' }, 400);
      const res = await fetch(`${url}/storage/v1/object/copy`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ bucketId: PUBLIC, sourceKey: copyFrom, destinationBucket: PRIVATE, destinationKey: name }),
      });
      return json({ copy: res.status, body: (await res.text()).slice(0, 200), where: await where() }, 200);
    }
    if (selftest === 'clean') {
      for (const bucket of [PUBLIC, PRIVATE]) {
        await fetch(`${url}/storage/v1/object/${bucket}`, { method: 'DELETE', headers, body: JSON.stringify({ prefixes: [name, thumb] }) }).then((r) => r.body?.cancel());
      }
      return json({ where: await where() }, 200);
    }
    return json({ error: 'selftest is put, in, out, copy or clean' }, 400);
  }

  const flags = await fetch(`${url}/rest/v1/app_flags?select=flag,enabled&flag=in.(private_media,private_media_back)`, { headers });
  if (!flags.ok) return json({ error: 'could not read the switches', status: flags.status }, 502);
  const on = new Set(((await flags.json()) as { flag: string; enabled: boolean }[]).filter((f) => f.enabled).map((f) => f.flag));
  const back = on.has('private_media_back');
  if (!on.has('private_media') && !back) return json({ off: true, moved: 0 }, 200);

  const workRes = await fetch(`${url}/rest/v1/rpc/private_media_work`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_all_public: back }),
  });
  if (!workRes.ok) return json({ error: 'could not read what to move', status: workRes.status }, 502);
  const work = (await workRes.json()) as Work[];

  const intoPrivate = work.filter((w) => w.to_private);
  const outToPublic = work.filter((w) => !w.to_private);
  const publicStopped = !back && outToPublic.length > MAX_MOVES_PER_RUN;
  const batch = [
    ...intoPrivate.slice(0, MAX_MOVES_PER_RUN),
    ...(publicStopped ? [] : outToPublic.slice(0, MAX_MOVES_PER_RUN)),
  ];

  if (dryRun || work.length === 0) {
    return json({ dryRun, back, waiting: { intoPrivate: intoPrivate.length, outToPublic: outToPublic.length }, publicStopped, thisRun: batch }, 200);
  }

  // Tells support, at most once every six hours per kind of problem.
  const notices: Record<string, boolean> = {};
  const notify = async (notice: string, subject: string, text: string) => {
    const seen = await fetch(`${url}/rest/v1/job_notices?notice=eq.${notice}&select=last_sent`, { headers });
    const last = seen.ok ? ((await seen.json()) as { last_sent: string }[])[0]?.last_sent : undefined;
    if (last && Date.now() - new Date(last).getTime() < NOTICE_EVERY_MS) return (notices[notice] = false);
    const mailed = await sendMail({ to: SUPPORT_EMAIL, subject, text, html: `<pre>${text.replace(/</g, '&lt;')}</pre>` });
    await fetch(`${url}/rest/v1/job_notices`, {
      method: 'POST',
      headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ notice, last_sent: new Date().toISOString() }),
    }).then((r) => r.body?.cancel());
    return (notices[notice] = mailed.ok);
  };
  const list = (rows: Work[]) => rows.slice(0, 30).map((w) => `${w.to_private ? 'to private' : 'to public'}  ${w.storage_path}`).join('\n');

  if (publicStopped) {
    await notify(
      'move-private-media-public-stop',
      'LocaStar: photo mover stopped moving photos to public',
      `${outToPublic.length} photos are due to go back to the public area, more than the limit of ${MAX_MOVES_PER_RUN}, so none of them moved. ` +
        `They stay private, which exposes nothing. Look before letting them go: call move-private-media with {"dryRun": true}.\n\nFirst photos:\n${list(outToPublic)}`
    );
  }
  if (intoPrivate.length > MAX_MOVES_PER_RUN || (back && outToPublic.length > MAX_MOVES_PER_RUN)) {
    await notify(
      'move-private-media-backlog',
      'LocaStar: many photos waiting to move',
      `${work.length} photos are waiting to move between the public and private areas. They go ${MAX_MOVES_PER_RUN} every five minutes, so this clears by itself; ` +
        `this is only so a sudden flood does not go unnoticed.\n\nFirst photos:\n${list(work)}`
    );
  }

  const moved: string[] = [];
  const failures: string[] = [];
  for (const item of batch) {
    const name = item.storage_path.startsWith(PREFIX) ? item.storage_path.slice(PREFIX.length) : item.storage_path;
    const [from, to] = item.to_private ? [PUBLIC, PRIVATE] : [PRIVATE, PUBLIC];

    // Not every photo has a small copy yet; a failed move here is normal.
    await move(from, to, thumbnailPath(name));

    // A photo already in place (a run that stopped before renaming the row,
    // or a file that never existed) still gets its row put right, so the
    // same photo is not retried every five minutes for ever.
    if (!(await move(from, to, name)).ok && (await exists(from, name))) {
      failures.push(`move ${from} -> ${to}: ${name}`);
      continue;
    }

    const newPath = item.to_private ? PREFIX + name : name;
    const patch = await fetch(
      `${url}/rest/v1/${TABLE[item.kind]}?id=eq.${item.row_id}&storage_path=eq.${encodeURIComponent(item.storage_path)}`,
      { method: 'PATCH', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify({ storage_path: newPath }) }
    );
    if (patch.ok) moved.push(`${item.to_private ? 'to private' : 'to public'}  ${name}`);
    else failures.push(`row ${item.kind} ${item.row_id}: ${patch.status} ${(await patch.text()).slice(0, 120)}`);
  }

  return json(
    { back, moved, failures, waitingAfter: work.length - moved.length, publicStopped, mailed: notices },
    failures.length > 0 ? 500 : 200
  );
});
