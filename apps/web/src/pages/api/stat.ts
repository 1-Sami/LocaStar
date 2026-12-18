import { recordPlaceEvent, type PlaceEvent } from '@locastar/shared';
import type { APIRoute } from 'astro';

import { sessionClient } from '../../lib/auth';
import { anonClient } from '../../lib/supabase';

export const prerender = false;

/*
 * Counts a website view, or a tap on directions or the website link, for one
 * place (migration 0180). The place page sends it with navigator.sendBeacon.
 *
 * From the browser rather than while the page renders, because strangers are
 * served place pages from a five-minute cache (middleware.ts): counting on
 * render would count once per five minutes, not once per visitor. A browser
 * beacon also leaves out most crawlers, which do not run scripts — and the
 * user-agent test below drops the ones that do.
 *
 * Always answers 204, whatever happened. Nothing on the page waits for it, and
 * telling a caller which ids exist or were counted would only help someone
 * trying to inflate a number.
 */
const EVENTS: ReadonlySet<string> = new Set(['web_view', 'directions', 'website']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|embedly|monitor/i;

export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const done = new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

  const ua = request.headers.get('user-agent') ?? '';
  if (!ua || BOT.test(ua)) return done;

  let id = '';
  let event = '';
  try {
    const form = new URLSearchParams(await request.text());
    id = form.get('id') ?? '';
    event = form.get('e') ?? '';
  } catch {
    return done;
  }
  if (!UUID.test(id) || !EVENTS.has(event)) return done;

  /*
   * The visitor's own session when there is one, so the database can leave out
   * the owner and creator looking at their own place. Strangers — nearly
   * everyone — go through the anonymous client and cost no auth lookup.
   */
  const signedIn = (request.headers.get('cookie') ?? '').includes('sb-');
  const client = signedIn ? sessionClient(cookies, request.headers) : anonClient();
  const work = recordPlaceEvent(client, id, event as PlaceEvent);

  // Answered at once; the count finishes after the response has gone.
  const ctx = (locals as { cfContext?: { waitUntil?: (p: Promise<unknown>) => void } }).cfContext;
  if (ctx?.waitUntil) ctx.waitUntil(work);
  else await work;
  return done;
};
