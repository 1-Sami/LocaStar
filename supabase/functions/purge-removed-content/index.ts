// Empties the moderation trash: content removed more than thirty days ago.
//
// The database decides what is due — expired_removed_content() is the only
// place the retention window and the "removed, and stamped, and not already
// disappearing by cascade" rules live. This function carries out what it is
// told, with one exception: it never deletes a file still in use (below).
//
// Order matters and is the whole reason this is not a cron DELETE. Storage
// objects go first, rows second. The media bucket is public, so a row deleted
// while its object survives leaves the picture fetchable by anyone holding its
// URL — for something removed *because* it was inappropriate, that is the
// failure worth designing against. Doing storage first means a crash in the
// middle leaves rows that are still due, and the next run repeats the work;
// removing an object twice is a no-op.
//
// It also deletes left-over files: photos and profile pictures that no row
// names any more (leftover_media, 0214), mostly because whoever deleted the
// row was not allowed to delete someone else's file. Same stop, same check.

import { SUPPORT_EMAIL, sendMail } from '../_shared/brevo.ts';

const RETENTION_NOTE = '30 days, enforced in expired_removed_content()';

// Two safety rules from the owner (2026-12-29). A run that would delete more
// files than this deletes nothing and emails support: on a site this size a
// big batch means something upstream is wrong, not a busy month. And a file
// still in use on a live place or review (media_paths_in_use, 0212) is never
// deleted, whatever expired_removed_content() said.
const MAX_FILES_PER_RUN = 20;

// Every photo has a small copy next to it (packages/shared/src/thumbnails.ts,
// mirrored here because edge functions cannot import the shared package), and
// it goes with the photo. make-thumbnails also deletes any small copy whose
// photo is gone, so this is the first line, not the only one.
const withThumbnails = (paths: string[]) =>
  paths.flatMap((p) =>
    p.startsWith('avatars/') || p.endsWith('.thumb.jpg') ? [p] : [p, p.replace(/\.[a-z0-9]+$/i, '') + '.thumb.jpg']
  );

// A row whose file sits in the private bucket says so with this mark in front
// of storage_path (migration 0216; packages/shared/src/media.ts, mirrored).
// leftover_media returns private left-overs marked the same way.
const PRIVATE_PREFIX = 'private:';

type Expired = {
  kind: 'location' | 'review' | 'location_photo' | 'review_photo';
  row_id: string;
  storage_paths: string[];
};

const TABLE_BY_KIND: Record<Expired['kind'], string> = {
  location: 'locations',
  review: 'reviews',
  location_photo: 'location_photos',
  review_photo: 'review_photos',
};

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  // {"dryRun": true} reports what would go and deletes nothing.
  let dryRun = false;
  try {
    dryRun = (await req.json())?.dryRun === true;
  } catch {
    // An empty body is the nightly call.
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return json({ error: 'missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' }, 500);
  }

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
  };

  const dueRes = await fetch(`${supabaseUrl}/rest/v1/rpc/expired_removed_content`, {
    method: 'POST',
    headers,
    body: '{}',
  });
  if (!dueRes.ok) {
    return json({ error: 'could not read what is due', status: dueRes.status, body: await dueRes.text() }, 502);
  }

  const due = (await dueRes.json()) as Expired[];

  const leftoverRes = await fetch(`${supabaseUrl}/rest/v1/rpc/leftover_media`, { method: 'POST', headers, body: '{}' });
  if (!leftoverRes.ok) {
    return json({ error: 'could not read left-over files', status: leftoverRes.status, body: await leftoverRes.text() }, 502);
  }
  const leftovers = ((await leftoverRes.json()) as { name: string }[]).map((row) => row.name);

  if (due.length === 0 && leftovers.length === 0) {
    return json({ retention: RETENTION_NOTE, due: 0, leftovers: 0, objects: 0, rows: 0, dryRun }, 200);
  }

  // Every path under everything due, including what would go by cascade, and
  // every left-over file, each with its small copy.
  const wanted = [
    ...new Set(withThumbnails([...due.flatMap((row) => row.storage_paths ?? []), ...leftovers].filter(Boolean))),
  ];

  const inUseRes = await fetch(`${supabaseUrl}/rest/v1/rpc/media_paths_in_use`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_paths: wanted }),
  });
  if (!inUseRes.ok) {
    return json({ error: 'could not check which files are in use', status: inUseRes.status }, 502);
  }
  const inUse = new Set((await inUseRes.json()) as string[]);
  const paths = wanted.filter((p) => !inUse.has(p));

  if (dryRun) {
    return json({ dryRun: true, retention: RETENTION_NOTE, due, leftovers, wouldDeleteFiles: paths, keptBecauseInUse: [...inUse] }, 200);
  }

  if (paths.length > MAX_FILES_PER_RUN) {
    const text =
      `The nightly trash-emptying job would have deleted ${paths.length} files, more than its limit of ${MAX_FILES_PER_RUN}, so it deleted nothing.\n\n` +
      `Look at what is due before letting it run: call purge-removed-content with {"dryRun": true}.\n\nFirst files:\n${paths.slice(0, 30).join('\n')}`;
    const mailed = await sendMail({ to: SUPPORT_EMAIL, subject: 'LocaStar: trash job stopped itself', text, html: `<pre>${text.replace(/</g, '&lt;')}</pre>` });
    return json({ stopped: true, wouldDelete: paths.length, limit: MAX_FILES_PER_RUN, mailed: mailed.ok }, 409);
  }

  let objectsRemoved = 0;
  const byBucket: [string, string[]][] = [
    ['media', paths.filter((p) => !p.startsWith(PRIVATE_PREFIX))],
    ['media-private', paths.filter((p) => p.startsWith(PRIVATE_PREFIX)).map((p) => p.slice(PRIVATE_PREFIX.length))],
  ];
  for (const [bucket, names] of byBucket) {
    if (names.length === 0) continue;
    const storageRes = await fetch(`${supabaseUrl}/storage/v1/object/${bucket}`, {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ prefixes: names }),
    });
    if (!storageRes.ok) {
      // Deliberately fatal. Deleting the rows now would strand the objects
      // permanently: nothing would remember they were ever due.
      return json(
        { error: 'storage delete failed, rows left intact', status: storageRes.status, body: (await storageRes.text()).slice(0, 300) },
        502
      );
    }
    objectsRemoved += names.length;
  }

  let rowsDeleted = 0;
  const failures: string[] = [];
  // Photos before reviews before locations, so a cascade never removes a row
  // this loop is about to ask for by id.
  const order: Expired['kind'][] = ['review_photo', 'location_photo', 'review', 'location'];
  for (const kind of order) {
    const ids = due.filter((row) => row.kind === kind).map((row) => row.row_id);
    if (ids.length === 0) continue;
    const res = await fetch(
      `${supabaseUrl}/rest/v1/${TABLE_BY_KIND[kind]}?id=in.(${ids.join(',')})`,
      { method: 'DELETE', headers }
    );
    if (res.ok) rowsDeleted += ids.length;
    else failures.push(`${kind}: ${res.status} ${(await res.text()).slice(0, 120)}`);
  }

  return json(
    { retention: RETENTION_NOTE, due: due.length, leftovers: leftovers.length, objects: objectsRemoved, rows: rowsDeleted, failures },
    failures.length > 0 ? 500 : 200
  );
});
