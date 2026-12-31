import { env } from 'cloudflare:workers';

/*
 * The Worker's KV store (binding SHARED in wrangler.jsonc): one copy that
 * every Cloudflare data centre reads, and that a deploy leaves alone.
 *
 * Added 2026-12-31 for the Supabase free plan. The Cache API alone kept a copy
 * per data centre and the build's name was in every key, so each deploy and
 * each new data centre asked the database again: on 30 December, a day of
 * deploys, that was 275 MB against a quota of 5 GB a month.
 *
 * Free plan limits: 100,000 reads and 1,000 writes a day. Reads stay low
 * because the Cache API still sits in front (lib/sharedData.ts); writes are a
 * few hundred a day at most. Over the limit, KV calls fail and every caller
 * falls back to the database, so the cost of a mistake is data, not an outage.
 *
 * Clear an entry by hand with `npm run clear-cache` (scripts/clear-cache.mjs).
 */
export type Kv = {
  get(key: string, type: 'text'): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
};

export function sharedKv(): Kv | null {
  return ((env as Record<string, unknown> | undefined)?.SHARED as Kv | undefined) ?? null;
}
