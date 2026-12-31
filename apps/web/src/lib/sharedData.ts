import {
  fetchAllCategories,
  fetchCategoryCityCounts,
  fetchCategoryCounts,
  fetchKommunSummaries,
  fetchLocationTotal,
  fetchSitemapEntries,
  type CategorySummary,
} from '@locastar/shared';
import type { SupabaseClient } from '@supabase/supabase-js';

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

async function cached<T>(name: string, build: () => Promise<T>): Promise<T> {
  // Absent under `astro dev`, which runs on Node: there it simply asks every time.
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  // Never served to anyone: a Worker-built response does not pass through the
  // CDN cache, so only cache.match below can ever read these entries.
  // The build's name in the key: every deploy starts with fresh counts, so a
  // big change to towns or names is seen at once by deploying, not after
  // twelve hours of town pages answering from old counts (owner, 2026-12-30).
  const key = new Request(`https://locastar.se/__shared/${__BUILD_ID__}/${name}`);

  if (cache) {
    const hit = await cache.match(key).catch(() => undefined);
    if (hit) return (await hit.json()) as T;
  }

  const value = await build();

  if (cache) {
    await cache
      .put(
        key,
        new Response(JSON.stringify(value), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${SHARED_DATA_SECONDS}` },
        })
      )
      .catch(() => {});
  }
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

/*
 * What the sitemap lists, read once for all six of its parts. Each part used
 * to read the whole location table itself (about 2 MB a time), and crawlers
 * fetching every part through several data centres rebuilt it 39 times on
 * 30-31 December: some 80 MB of a 275 MB day. Twelve hours like the rest: a
 * removed place still answers 404 at once on its own page, and the sitemap
 * catching up half a day later costs nothing.
 */
export const sharedSitemapEntries = (anon: SupabaseClient) =>
  cached('sitemap-entries', () => fetchSitemapEntries(anon));
