import type { APIRoute } from 'astro';

import { cachedXml, isSitemapPart } from '../lib/sitemap';
import { storedSitemap } from '../lib/sitemapStore';

export const prerender = false;

/*
 * One child of the sitemap index. Which URLs belong to which part is in
 * lib/sitemap.ts, so the index and the children cannot name different things.
 *
 * Built once a night, not per request (lib/sitemapStore.ts, 2026-12-31). An
 * activity that has ended is retired by an hourly job, and a place a moderator
 * removes stops being readable immediately; the file catches up that night.
 * Because the build runs as `anon`, RLS does the filtering: whatever it lists
 * is exactly what a stranger can open.
 *
 * cachedXml still keeps each file an hour per data centre, so serving it costs
 * one KV read an hour per data centre rather than one per crawler visit.
 */
export const GET: APIRoute = async ({ params, site, url, request, locals }) => {
  const part = params.part;
  // An unknown part is a page that does not exist, not an empty sitemap. An
  // empty urlset would tell Google these pages are gone.
  if (!part || !isSitemapPart(part)) return new Response(null, { status: 404 });

  const origin = (site ?? new URL(url.origin)).origin;

  return cachedXml(request, locals, async () => {
    try {
      return await storedSitemap(part, origin);
    } catch (error) {
      console.error(`Failed to build sitemap-${part}.xml`, error);
      return null;
    }
  });
};
