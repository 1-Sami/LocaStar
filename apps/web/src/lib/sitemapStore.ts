import {
  fetchKommunSummaries,
  fetchOrganisationSlugsWithPlaces,
  fetchSitemapEntries,
} from '@locastar/shared';

import { sharedKv } from './kv';
import {
  isKommunPart,
  kommunUrls,
  organisationUrls,
  partUrls,
  renderUrlset,
  SITEMAP_PARTS,
  type SitemapPart,
} from './sitemap';
import { anonClient } from './supabase';

/*
 * Every sitemap file, built once a night and kept in KV (owner, 2026-12-31).
 *
 * Each file used to be built on request and kept an hour per Cloudflare data
 * centre, and each of the six place-based files read the whole location table
 * (about 2 MB) to do it: 39 builds on 30-31 December, some 80 MB of Supabase's
 * egress quota. Now the Worker's cron (src/worker.ts, 02:30 UTC) reads the
 * table once, renders all ten files and stores them where every data centre
 * reads the same copy.
 *
 * The cost is freshness: a place added today reaches the sitemap tonight, and
 * a removed one leaves it tonight. Its own page answers 404 at once either
 * way, and Google reads sitemaps far less often than daily.
 *
 * Kept three days, not one, so a cron that fails one night leaves yesterday's
 * files in place rather than none. If they are missing altogether (the first
 * deploy, or three bad nights), the first request builds them all.
 */
const KEEP_SECONDS = 3 * 24 * 3600;
const kvKey = (part: SitemapPart) => `sitemap/${part}`;

export async function buildAllSitemaps(origin = 'https://locastar.se'): Promise<Map<SitemapPart, string>> {
  const client = anonClient();
  // One read of each source for all ten files.
  const [entries, kommuner, organisations] = await Promise.all([
    fetchSitemapEntries(client),
    fetchKommunSummaries(client),
    fetchOrganisationSlugsWithPlaces(client),
  ]);
  const files = new Map<SitemapPart, string>();
  for (const part of SITEMAP_PARTS) {
    const urls = isKommunPart(part)
      ? kommunUrls(part, kommuner)
      : part === 'organisations'
        ? organisationUrls(organisations)
        : partUrls(part, entries);
    files.set(part, renderUrlset(origin, urls));
  }

  const kv = sharedKv();
  if (kv) {
    await Promise.all(
      [...files].map(([part, xml]) =>
        kv.put(kvKey(part), xml, { expirationTtl: KEEP_SECONDS }).catch((error) => {
          console.error(`Could not store sitemap-${part}.xml`, error);
        })
      )
    );
  }
  return files;
}

/** The stored file, or a fresh build of all of them if it is missing. */
export async function storedSitemap(part: SitemapPart, origin: string): Promise<string> {
  const kv = sharedKv();
  if (kv) {
    const stored = await kv.get(kvKey(part), 'text').catch(() => null);
    if (stored !== null) return stored;
  }
  const files = await buildAllSitemaps(origin);
  return files.get(part) as string;
}
