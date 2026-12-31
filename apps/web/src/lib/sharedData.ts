import {
  fetchAllCategories,
  fetchCategoryCityCounts,
  fetchCategoryCounts,
  fetchKommunSummaries,
  fetchLocationTotal,
  type CategorySummary,
} from '@locastar/shared';
import type { SupabaseClient } from '@supabase/supabase-js';

import { sharedKv } from './kv';

/*
 * Figures that are the same for every visitor, kept in the Worker's cache.
 *
 * Every place page asked the database how many places its category has in each
 * town, only to decide whether to link the town page; the home, browse, search
 * and category pages each re-counted every category. Crawlers fetch a few
 * thousand pages a day, so these identical questions were a large share of all
 * database requests — and every request is a line in Supabase's logs, whose
 * free quota is what this exists to protect (2026-12-05).
 *
 * Twelve hours (an hour until 2026-12-30). This cache is per Cloudflare data
 * centre, so crawlers arriving through many of them kept missing it: town
 * counts per category (5-10 KB) and municipality counts (51 KB) were about a
 * fifth of the data the project sends out a day, over the free quota. The
 * counts move slowly; a new town page appearing half a day late costs
 * nothing.
 *
 * Only for the anonymous client. A signed-in reader can see places a stranger
 * cannot, so their counts are theirs and must not be stored as everyone's —
 * which is why the list page, which reads as the visitor, does not use this.
 *
 * A failure is thrown, not cached: storing an empty answer would hide every
 * town link for an hour because of one blip.
 */
const SHARED_DATA_SECONDS = 12 * 3600;

/*
 * Two layers since 2026-12-31: this data centre's Cache API for fifteen
 * minutes, then the KV store every data centre shares (lib/kv.ts) for twelve
 * hours, then the database. A deploy no longer empties either (owner,
 * 2026-12-31: a day of deploys had cost 275 MB). To see a change sooner,
 * clear just that entry: `npm run clear-cache -- data/kommun-summaries`, or
 * `-- data/` for all of them. Data centres keep their own copy up to fifteen
 * minutes after that.
 *
 * The name is the key, so a change to what an entry holds — a new field, a
 * different shape — must come with a new name (kommun-summaries-v2). Old code
 * and new would otherwise read each other's copies.
 *
 * KV holds each entry for a week with the time it was made, though it counts
 * as current only for twelve hours. The rest is a fallback: if the database
 * stops answering (Supabase may restrict the free project), the last good
 * figures are served instead of an error (owner, 2026-12-31).
 */
const LOCAL_SECONDS = 15 * 60;
const FALLBACK_SECONDS = 7 * 24 * 3600;

async function cached<T>(name: string, build: () => Promise<T>): Promise<T> {
  // Absent under `astro dev`, which runs on Node: there it simply asks every time.
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  // Never served to anyone: a Worker-built response does not pass through the
  // CDN cache, so only cache.match below can ever read these entries.
  const key = new Request(`https://locastar.se/__shared/kv/${name}`);
  const kv = sharedKv();
  const keep = async (json: string) => {
    if (!cache) return;
    await cache
      .put(
        key,
        new Response(json, {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${LOCAL_SECONDS}` },
        })
      )
      .catch(() => {});
  };

  if (cache) {
    const hit = await cache.match(key).catch(() => undefined);
    if (hit) return (await hit.json()) as T;
  }
  let old: { at: number; v: T } | null = null;
  if (kv) {
    const stored = await kv.get(`data/${name}`, 'text').catch(() => null);
    const parsed = stored === null ? null : (JSON.parse(stored) as { at?: number; v: T });
    // Entries written before 31 December hold the bare value and no time: rebuilt once.
    old = parsed && typeof parsed.at === 'number' ? { at: parsed.at, v: parsed.v } : null;
    if (old && Date.now() - old.at < SHARED_DATA_SECONDS * 1000) {
      await keep(JSON.stringify(old.v));
      return old.v;
    }
  }

  let value: T;
  try {
    value = await build();
  } catch (error) {
    // The database did not answer: last week's figures beat an error page.
    if (old) return old.v;
    throw error;
  }
  const json = JSON.stringify(value);
  if (kv) {
    await kv
      .put(`data/${name}`, JSON.stringify({ at: Date.now(), v: value }), { expirationTtl: FALLBACK_SECONDS })
      .catch(() => {});
  }
  await keep(json);
  return value;
}

export const sharedCategoryCounts = (anon: SupabaseClient) =>
  cached('category-counts', () => fetchCategoryCounts(anon));

export const sharedLocationTotal = (anon: SupabaseClient) =>
  cached('location-total', () => fetchLocationTotal(anon));

export const sharedAllCategories = (anon: SupabaseClient) =>
  cached('all-categories', () => fetchAllCategories(anon));

export const sharedCategoryCityCounts = (anon: SupabaseClient, slug: string) =>
  cached(`category-city-counts/${encodeURIComponent(slug)}`, () => fetchCategoryCityCounts(anon, slug));

/*
 * Every kommun with its place count: 290 rows that every kommun page asked for
 * afresh. On 2026-12-28 that was about 4,400 calls a day, nearly all of them
 * crawlers, and at some 60 KB each it was the bulk of the data that took the
 * project over its free egress quota (from 19 Dec, the day after the kommun
 * pages went into the sitemap).
 */
export const sharedKommunSummaries = (anon: SupabaseClient) =>
  cached('kommun-summaries', () => fetchKommunSummaries(anon));

/*
 * A category by its slug, from the cached list of all of them rather than a
 * query of its own (another ~4,300 calls a day). Null when there is no such
 * slug, as fetchCategoryBySlug did; matched exactly, as the database did.
 */
export const sharedCategoryBySlug = async (anon: SupabaseClient, slug: string): Promise<CategorySummary | null> =>
  (await sharedAllCategories(anon)).find((c) => c.slug === slug) ?? null;

/*
 * The municipality's name for every place that has no town (about 54 on
 * 2026-12-30), keyed by place id. A card shows it in the town's spot rather
 * than nothing (owner, 2026-12-30). One small list for everyone, so a page of
 * cards costs no extra query.
 */
export const sharedTownlessKommun = (anon: SupabaseClient) =>
  cached('townless-kommun', async (): Promise<Record<string, string>> => {
    const { data, error } = await anon
      .from('locations')
      .select('id, kommun_code')
      .or('city.is.null,city.eq.')
      .eq('status', 'active')
      .eq('visibility', 'public')
      .not('kommun_code', 'is', null)
      .limit(2000);
    if (error) throw error;
    const names = new Map((await sharedKommunSummaries(anon)).map((k) => [k.code, k.name]));
    const out: Record<string, string> = {};
    for (const row of (data ?? []) as { id: string; kommun_code: string }[]) {
      const name = names.get(row.kommun_code);
      if (name) out[row.id] = name;
    }
    return out;
  });
