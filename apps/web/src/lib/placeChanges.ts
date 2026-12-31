/*
 * When each place page last changed, so a place page can be kept for twelve
 * hours and still be thrown away the moment its place, a review or a photo
 * changes (owner, 2026-12-30). See migration 0226 for the database half.
 *
 * Each Cloudflare data centre keeps its own pages and nothing can empty them
 * all at once, so each one asks the database what changed — at most once a
 * minute, and only for what is new since it last asked, which is nearly always
 * nothing. The answer is shared between the Worker's copies in that data
 * centre through the Cache API, and kept in memory for the copy that asked.
 */

const ASK_EVERY_MS = 60_000;
/*
 * A change is stamped when its transaction starts and seen when it commits,
 * so a page drawn in between would look newer than the change it missed.
 * Two minutes of overlap, both when asking and when comparing, covers that.
 */
export const CHANGE_OVERLAP_MS = 120_000;
const KEEP_MS = 13 * 3600_000;
// The site's own host, as in lib/sharedData.ts: the Cache API keeps entries per zone.
const STATE_KEY = 'https://locastar.se/__shared/place-page-changes-v1';

type State = { askedAt: number; changes: Record<string, number> };

let memory: State | null = null;

async function ask(state: State | null, cache: Cache | undefined): Promise<State> {
  const url = import.meta.env.PUBLIC_SUPABASE_URL?.trim();
  const key = import.meta.env.PUBLIC_SUPABASE_ANON_KEY?.trim();
  const now = Date.now();
  const since = state ? state.askedAt - CHANGE_OVERLAP_MS : now - KEEP_MS;
  const response = await fetch(`${url}/rest/v1/rpc/place_page_changes_since`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_since: new Date(since).toISOString() }),
  });
  if (!response.ok) throw new Error(`place_page_changes_since ${response.status}`);
  const rows = (await response.json()) as { location_id: string; changed_at: string }[];

  const changes: Record<string, number> = {};
  for (const [id, at] of Object.entries(state?.changes ?? {})) if (at > now - KEEP_MS) changes[id] = at;
  for (const row of rows) changes[row.location_id] = Date.parse(row.changed_at);
  const next = { askedAt: now, changes };

  if (cache) {
    await cache
      .put(STATE_KEY, new Response(JSON.stringify(next), { headers: { 'Cache-Control': `max-age=${KEEP_MS / 1000}` } }))
      .catch(() => {});
  }
  return next;
}

async function current(): Promise<State> {
  if (memory && Date.now() - memory.askedAt < ASK_EVERY_MS) return memory;
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  if (cache) {
    const kept = await cache.match(STATE_KEY).catch(() => undefined);
    const state = kept ? ((await kept.json().catch(() => null)) as State | null) : null;
    if (state && (!memory || state.askedAt > memory.askedAt)) memory = state;
    if (memory && Date.now() - memory.askedAt < ASK_EVERY_MS) return memory;
  }
  /*
   * Not shared between visitors arriving together: a Worker must not wait on
   * a request started for someone else's visit. Two asking at once costs one
   * small extra request.
   */
  memory = await ask(memory, cache);
  return memory;
}

/**
 * When this place's page last changed, as far as this data centre knows, or
 * null if not in the last twelve hours. Throws if the database cannot be
 * asked; the caller then draws the page afresh rather than trust an old copy.
 */
export async function placeChangedAt(placeId: string): Promise<number | null> {
  return (await current()).changes[placeId] ?? null;
}

/**
 * The same answer from what this data centre already knows, without asking
 * the database: for serving an old copy while the database is down
 * (middleware.ts). undefined when nothing is known here at all.
 */
export async function placeChangedAtIfKnown(placeId: string): Promise<number | null | undefined> {
  if (!memory) {
    const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
    const kept = cache ? await cache.match(STATE_KEY).catch(() => undefined) : undefined;
    const state = kept ? ((await kept.json().catch(() => null)) as State | null) : null;
    if (state) memory = state;
  }
  if (!memory) return undefined;
  return memory.changes[placeId] ?? null;
}
