import { handle } from '@astrojs/cloudflare/handler';

import { buildAllSitemaps } from './lib/sitemapStore';

/*
 * The Worker's entry: Astro's own request handler, plus a nightly job.
 *
 * wrangler.jsonc points `main` here instead of at the adapter's default entry
 * so the Worker can have a `scheduled` handler as well as `fetch`. The cron
 * itself is in wrangler.jsonc (triggers.crons).
 *
 * 02:30 UTC: rebuild every sitemap file into KV (lib/sitemapStore.ts), so the
 * place table is read once a night rather than once per crawler per data
 * centre (owner, 2026-12-31).
 */
type Ctx = { waitUntil(promise: Promise<unknown>): void };

export default {
  fetch: handle,
  async scheduled(_controller: unknown, _env: unknown, ctx: Ctx) {
    ctx.waitUntil(
      buildAllSitemaps().catch((error) => {
        console.error('Nightly sitemap build failed', error);
      })
    );
  },
};
