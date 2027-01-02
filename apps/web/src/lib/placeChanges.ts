/*
 * What changed recently, so kept pages can be trusted or thrown away.
 *
 * Two answers in one state:
 * - which places changed in the last thirteen hours, so a place page can be
 *   kept for twelve hours and still be dropped once its place, a review or a
 *   photo changes (owner, 2026-12-30; migration 0226);
 * - when anything a stranger can see last changed, anywhere on the site, which
 *   decides whether an old copy may be shown while the database is down
 *   (owner, 2027-01-01; migrations 0242-0244, middleware.ts).
 *
 * The database sends the state here when something changes, at most once a
 * minute, and at least once an hour (push_page_changes(), 0244, into
 * pages/api/page-changes.ts), and it is kept in KV, which every data centre
 * reads. Until 2027-01-01 each data centre asked the database itself once a
 * minute: about 4,000 requests a day, each a line in the log quota, and a
 * quiet data centre could go hours without asking and then know nothing
 * current when the database stopped answering.
 *
 * A data centre reads KV at most once a minute (memory, then the Cache API).
 * If KV is empty or the last state is more than 90 minutes old, the database
 * has stopped sending; then this asks it directly and puts the answer in KV
 * for everyone, so a broken sender costs a request every 90 minutes, not
 * every minute in every data centre.
 */
import { sharedKv } from './kv';

/*
 * A change is stamped when its transaction starts and seen when it commits,
 * so a page drawn in between would look newer than the change it missed.
 * Two minutes of overlap when comparing covers that.
 */
export const CHANGE_OVERLAP_MS = 120_000;
const KEEP_MS = 13 * 3600_000;
const READ_EVERY_MS = 60_000;
const STALE_MS = 90 * 60_000;
const KV_KEY = 'changes/state';
// The site's own host, as in lib/sharedData.ts: the Cache API keeps entries per zone.
const MEMO_KEY = 'https://locastar.se/__shared/page-changes-v3';

export type ChangeState = { pushedAt: number; site: number | null; changes: Record<string, number> };

let memory: { state: ChangeState | null; readAt: number } | null = null;

const localCache = () => (globalThis as { caches?: { default?: Cache } }).caches?.default;

function parse(text: string | null | undefined): ChangeState | null {
  if (!text) return null;
  try {
    const s = JSON.parse(text) as ChangeState;
    return typeof s?.pushedAt === 'number' && s.changes && typeof s.changes === 'object' ? s : null;
  } catch {
    return null;
  }
}

async function remember(state: ChangeState | null): Promise<void> {
  const readAt = Date.now();
  memory = { state, readAt };
  await localCache()
    ?.put(
      MEMO_KEY,
      new Response(JSON.stringify({ state, readAt }), { headers: { 'Cache-Control': `max-age=${READ_EVERY_MS / 1000}` } })
    )
    .catch(() => {});
}

/* The last state this data centre can get without asking the database. */
async function read(): Promise<ChangeState | null> {
  if (memory && Date.now() - memory.readAt < READ_EVERY_MS) return memory.state;
  const memo = await localCache()?.match(MEMO_KEY).catch(() => undefined);
  const kept = memo ? ((await memo.json().catch(() => null)) as { state: ChangeState | null; readAt: number } | null) : null;
  if (kept && Date.now() - kept.readAt < READ_EVERY_MS) {
    memory = kept;
    return kept.state;
  }
  const state = parse(await sharedKv()?.get(KV_KEY, 'text').catch(() => null));
  await remember(state);
  return state;
}

async function askDatabase(): Promise<ChangeState> {
  const url = import.meta.env.PUBLIC_SUPABASE_URL?.trim();
  const key = import.meta.env.PUBLIC_SUPABASE_ANON_KEY?.trim();
  const now = Date.now();
  const response = await fetch(`${url}/rest/v1/rpc/page_changes_since`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_since: new Date(now - KEEP_MS).toISOString() }),
  });
  if (!response.ok) throw new Error(`page_changes_since ${response.status}`);
  const answer = (await response.json()) as { site: string | null; places: { location_id: string; changed_at: string }[] };
  return fromRows(now, answer.site, answer.places ?? []);
}

export function fromRows(
  pushedAt: number,
  site: string | null,
  places: { location_id: string; changed_at: string }[]
): ChangeState {
  const changes: Record<string, number> = {};
  for (const row of places) {
    const at = Date.parse(row.changed_at);
    if (Number.isFinite(at)) changes[row.location_id.toLowerCase()] = at;
  }
  const siteAt = site ? Date.parse(site) : NaN;
  return { pushedAt, site: Number.isFinite(siteAt) ? siteAt : null, changes };
}

/* Stores a state for every data centre: from the database's push, or asked here. */
export async function storeState(state: ChangeState): Promise<void> {
  await sharedKv()?.put(KV_KEY, JSON.stringify(state), { expirationTtl: 14 * 24 * 3600 });
  await remember(state);
}

/* The state, asking the database only if nothing current has been sent. Throws if it cannot be had. */
async function current(): Promise<ChangeState> {
  const state = await read();
  if (state && Date.now() - state.pushedAt < STALE_MS) return state;
  const asked = await askDatabase();
  await storeState(asked).catch((error) => console.error('Could not store the change state', error));
  return asked;
}

/**
 * When this place's page last changed, or null if not in the last thirteen
 * hours. Throws if that cannot be found out; the caller then draws the page
 * afresh rather than trust an old copy.
 */
export async function placeChangedAt(placeId: string): Promise<number | null> {
  return (await current()).changes[placeId] ?? null;
}

/**
 * When anything a stranger can see last changed, asking the database only if
 * nothing current has been sent, like placeChangedAt. Throws if it cannot be
 * had; the caller then draws the page afresh.
 */
export async function siteChangedAt(): Promise<number | null> {
  return (await current()).site;
}

/**
 * When anything a stranger can see last changed, from the last state sent,
 * without asking the database: for serving an old copy while the database is
 * down (middleware.ts). undefined when nothing is known.
 */
export async function siteChangedAtIfKnown(): Promise<number | undefined> {
  return (await read())?.site ?? undefined;
}
