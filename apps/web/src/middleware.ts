import { defineMiddleware } from 'astro:middleware';

import { CHANGE_OVERLAP_MS, placeChangedAt, siteChangedAt, siteChangedAtIfKnown } from './lib/placeChanges';
import { signPrivatePhotos } from './lib/privateMedia';
import { PRIVATE_PATHS } from './lib/site';

/*
 * Swedish lives under /sv/, English stays where it is.
 *
 * Agreed with the owner. Google indexes addresses, not language variants behind
 * one address — a cookie or an Accept-Language switch would mean one URL and
 * therefore one indexed language, which defeats the point of translating a site
 * whose whole purpose is Swedish search traffic.
 *
 * /sv/search is rewritten onto the same page file as /search rather than
 * duplicating every route into a src/pages/sv/ tree. One file, two languages,
 * no chance of the two drifting apart.
 *
 * Nothing in English moves. /location/<id> and /legal/privacy are frozen URLs
 * that Apple, Google and every share link already point at.
 */
export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;

  /*
   * One hostname, not two.
   *
   * Both www and the apex are attached to this Worker as custom domains, so
   * without this they answer 200 each and every page exists at two addresses.
   * The canonical tags already name the apex, so Google was never going to be
   * confused — but anything people link, paste or share to www stays split
   * from the apex otherwise, and a 301 is what pools it back.
   *
   * Done here rather than as a Cloudflare redirect rule so it lives with the
   * code that depends on it, and so the deploy carries it.
   */
  const host = context.url.hostname;
  if (host.startsWith('www.')) {
    const apex = new URL(context.url);
    apex.hostname = host.slice(4);
    return context.redirect(apex.href, 301);
  }

  const gone = retiredRoute(pathname);
  if (gone) return context.redirect(gone, 301);

  const pageCache = sharedPageCache(context.request, context.url);
  let kept: Response | undefined;
  if (pageCache) {
    kept = await pageCache.cache.match(pageCache.key).catch(() => undefined);
    if (kept && isFresh(kept, pageCache.placeId) && (await stillCurrent(kept, pageCache.placeId))) {
      return servedCopy(kept);
    }
  }

  let response: Response;

  if (pathname === '/sv' || pathname.startsWith('/sv/')) {
    context.locals.lang = 'sv';
    const rest = pathname === '/sv' ? '/' : pathname.slice(3);
    /*
     * next(path) rather than rewrite(path): rewrite re-enters this middleware
     * on the new path, which no longer starts with /sv, so the language was
     * reset to English before the page ever rendered. next() rewrites without
     * running the chain again, so locals.lang survives.
     */
    response = await next(rest + context.url.search);
  } else {
    context.locals.lang = 'en';
    response = await next();
  }

  /*
   * The database did not answer (owner, 2026-12-31: Supabase may restrict the
   * free project, and then every request it gets fails). Serve the last kept
   * copy of the page instead of an error, to anyone, signed in or not: it is
   * the stranger's copy and holds nothing personal — but only if nothing on
   * the site changed after it was drawn (safeWhileDown). Otherwise, or with
   * no copy, a short notice in the site's look rather than a bare line.
   */
  if (response.status >= 500 && context.request.method === 'GET' && !isPrivatePath(context.url)) {
    const key = pageKey(context.url);
    const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
    const old = kept ?? (cache ? await cache.match(key).catch(() => undefined) : undefined);
    if (old && (await safeWhileDown(old))) {
      const served = servedCopy(old);
      served.headers.set('x-locastar-saved-copy', '1');
      return served;
    }
    if (!pathname.includes('/api/')) return unavailablePage(context.locals.lang);
  }

  // Private photos become signed links, for signed-in visitors only.
  response = await signPrivatePhotos(context.request, response);

  applyHeaders(context.url, context.request, response);

  if (
    pageCache &&
    response.status === 200 &&
    response.headers.get('content-type')?.includes('text/html') &&
    // A page that sets a cookie was made for one visitor, whoever they are.
    !response.headers.has('set-cookie')
  ) {
    const stored = new Response(response.clone().body, response);
    // Held a week, though fresh only for its five minutes or twelve hours
    // (isFresh): the rest is the copy served if the database stops answering.
    stored.headers.set('Cache-Control', `public, max-age=${SAVED_COPY_SECONDS}`);
    stored.headers.set(KEPT_AT, String(Date.now()));
    stored.headers.delete('Vary');
    const put = pageCache.cache.put(pageCache.key, stored).catch((error) => {
      console.error('Could not cache the page', error);
    });
    // Stored after the page is on its way; see cachedXml in lib/sitemap.ts.
    if (!inBackground(context.locals, put)) await put;
  }

  return response;
});

/*
 * Pages kept for five minutes, for strangers only.
 *
 * The Cache-Control header below has always said s-maxage=300, but a Worker
 * builds its own responses and nothing sits in front of it to honour that, so
 * every visit rendered the page afresh and asked the database again. Each of
 * those questions is also a line in Supabase's logs, and the free log quota was
 * nearly used up (2026-12-05) — so the five minutes the header promised are now
 * kept here, with the Cache API, the same way the sitemap already does.
 *
 * Crawlers mostly fetch a page once a day, so this helps least where traffic is
 * largest; it is the home page and shared lists, fetched again and again, that
 * it collapses.
 *
 * The same two tests as the header itself: no Supabase session cookie, nothing
 * under a private path. A signed-in visitor never reads from or writes to this,
 * so nobody's name or saved places can reach a stranger, and anyone who has
 * just posted a review or edited a place sees it at once. A stranger may see a
 * change — a removed photo included — up to five minutes late.
 *
 * Keyed by the address alone, cookies and headers dropped, so /sv/ and English
 * are separate entries and every visitor without a session shares one copy.
 */
const PAGE_CACHE_SECONDS = 300;
const PUBLIC_CACHE_CONTROL = `public, max-age=0, s-maxage=${PAGE_CACHE_SECONDS}, stale-while-revalidate=86400`;

/*
 * Place pages are kept for twelve hours instead (owner, 2026-12-30). There are
 * sixteen thousand of them and crawlers fetch them again and again, each time
 * one request to the database, and the free plan's egress is the limit. What
 * makes twelve hours safe is that a kept place page is checked against the
 * database's list of changed places (lib/placeChanges.ts, migration 0226)
 * before it is served: a removed photo, a hidden review or a place made
 * private is gone within a minute, not twelve hours.
 */
const PLACE_PAGE_CACHE_SECONDS = 12 * 3600;
const PLACE_PAGE = /^\/(?:sv\/)?location\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
// When a kept copy was drawn. Stripped before the page is served.
const KEPT_AT = 'x-locastar-kept-at';

function sharedPageCache(
  request: Request,
  url: URL
): { cache: Cache; key: Request; placeId: string | null } | null {
  // Absent under `astro dev`, which runs on Node.
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  if (!cache || request.method !== 'GET') return null;
  if (isPrivate(url, request)) return null;
  return { cache, key: pageKey(url), placeId: placeIdOf(url) };
}

// Only the bare page: ?remove=why and the like are not kept for long.
const placeIdOf = (url: URL) =>
  url.search === '' ? (PLACE_PAGE.exec(url.pathname)?.[1]?.toLowerCase() ?? null) : null;

function pageKey(url: URL): Request {
  const key = new URL(url.href);
  key.searchParams.set('__v', pageVersion(stripLocale(url.pathname)));
  return new Request(key.href);
}

const SAVED_COPY_SECONDS = 7 * 24 * 3600;
/*
 * A change is stamped when its transaction starts and committed a moment
 * later. Twenty seconds covers that for the everyday writes; the two minutes
 * of CHANGE_OVERLAP_MS, used for place pages and outages, would stop every
 * other page being kept for two minutes after each change.
 */
const SITE_OVERLAP_MS = 20_000;

/* Within its five minutes, or twelve hours for a place page. */
function isFresh(hit: Response, placeId: string | null): boolean {
  const keptAt = Number(hit.headers.get(KEPT_AT));
  if (!keptAt) return false;
  return Date.now() - keptAt < (placeId ? PLACE_PAGE_CACHE_SECONDS : PAGE_CACHE_SECONDS) * 1000;
}

function servedCopy(hit: Response): Response {
  const served = new Response(hit.body, hit);
  served.headers.set('Cache-Control', PUBLIC_CACHE_CONTROL);
  served.headers.append('Vary', 'Cookie');
  served.headers.delete(KEPT_AT);
  return served;
}

/*
 * Whether an old copy may be served while the database is down (owner,
 * 2027-01-01: something deleted, hidden or made private, or a deleted
 * account, must not come back; if not sure, show the notice).
 *
 * One rule for every page: the copy must be newer than the last change to
 * anything a stranger can see, anywhere on the site (migration 0242). Working
 * out which pages one change touches — a list made private is on its own
 * page, on Community, on Home and in a place's "in these lists" — would be a
 * map that quietly goes out of date. The time is the last one the database
 * sent to KV (lib/placeChanges.ts); with none known at all, the notice.
 *
 * What it cannot see: a change made in the last minute or so before the
 * database stopped answering, before it was sent.
 */
async function safeWhileDown(hit: Response): Promise<boolean> {
  const keptAt = Number(hit.headers.get(KEPT_AT));
  if (!keptAt) return false;
  const changedAt = await siteChangedAtIfKnown();
  if (changedAt === undefined) return false;
  return changedAt + CHANGE_OVERLAP_MS < keptAt;
}

type Locals = { cfContext?: { waitUntil?: (p: Promise<unknown>) => void } };

/* Finishes the promise after the response is sent. false where that is not possible. */
function inBackground(locals: unknown, promise: Promise<unknown>): boolean {
  const ctx = (locals as Locals).cfContext;
  if (!ctx?.waitUntil) return false;
  ctx.waitUntil(promise);
  return true;
}

/*
 * When the database fails and there is no copy to show. Self-contained on
 * purpose: drawing the site's own layout could itself need the database.
 */
function unavailablePage(lang: 'en' | 'sv'): Response {
  const sv = lang === 'sv';
  const title = sv ? 'Locastar kan inte visa sidan just nu' : "Locastar can't show this page right now";
  const body = sv
    ? 'Något hos oss svarar inte. Försök igen om en liten stund.'
    : 'Something on our side is not answering. Please try again in a little while.';
  const home = sv ? 'Till startsidan' : 'Go to Home';
  const html = `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#f4f6f5;color:#14202a;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px;box-sizing:border-box}main{max-width:480px;text-align:center}h1{font-size:26px;line-height:32px;margin:0 0 12px}p{font-size:17px;line-height:25px;color:#4b5a63;margin:0 0 24px}a{display:inline-block;background:#14747a;color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:12px}@media (prefers-color-scheme:dark){body{background:#0b090e;color:#f4f6f5}p{color:#a9b4ba}}</style></head><body><main><h1>${title}</h1><p>${body}</p><a href="${sv ? '/sv/' : '/'}">${home}</a></main></body></html>`;
  return new Response(html, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '60', 'Cache-Control': 'no-store' },
  });
}

/*
 * Kept pages survive a deploy (owner, 2026-12-31). Until then the build's name
 * was in the key, so every deploy re-drew every page from the database, and a
 * day of deploys cost 275 MB of the free plan's egress.
 *
 * Now a deploy that changes how a kind of page looks bumps that kind's number
 * here, and only those pages are drawn again. A change to the header or
 * anything else on every page means bumping all of them, or accepting that
 * strangers see the old header until their copy runs out (five minutes; twelve
 * hours for place pages). A change to a place's own content needs nothing:
 * lib/placeChanges.ts throws that one page away within a minute.
 *
 * A kept page still names the CSS and JS files of the build that drew it, and
 * those carry the build's hash in their names. tools/keep-old-assets.mjs puts
 * the last fortnight's files back into every deploy so such a page never loses
 * its styles.
 */
const PAGE_VERSIONS = {
  place: 1,
  kommun: 1,
  activity: 1,
  list: 1,
  home: 2,
  other: 1,
} as const;

function pageVersion(path: string): string {
  const kind: keyof typeof PAGE_VERSIONS =
    path === '/' || path === ''
      ? 'home'
      : path.startsWith('/location/')
        ? 'place'
        : path.startsWith('/municipality') || path.startsWith('/kommun')
          ? 'kommun'
          : path.startsWith('/activity')
            ? 'activity'
            : path.startsWith('/lists/')
              ? 'list'
              : 'other';
  return `${kind}-${PAGE_VERSIONS[kind]}`;
}

/*
 * Whether a kept page may still be served. A place page is served only if its
 * place has not changed since it was drawn, and if that cannot be found out it
 * is drawn again: a stale copy of a page someone just made private is the one
 * thing this must never serve.
 *
 * Any other page (category, municipality, search, Home, lists, organisations)
 * lives five minutes, and since 2027-01-02 only while nothing on the site has
 * changed since it was drawn (owner: a reported photo must be hidden
 * everywhere at once, saved copies included). Which of those pages one change
 * touches is not worked out, for the reason given at safeWhileDown. Changes
 * are a few dozen a day, so the copies still do their work. The time comes
 * from KV (lib/placeChanges.ts): no request to the database.
 */
async function stillCurrent(hit: Response, placeId: string | null): Promise<boolean> {
  const keptAt = Number(hit.headers.get(KEPT_AT));
  if (!keptAt) return false;
  if (!placeId) {
    try {
      const changedAt = await siteChangedAt();
      return changedAt === null || changedAt + SITE_OVERLAP_MS < keptAt;
    } catch (error) {
      console.error('Could not check the site for changes', error);
      return false;
    }
  }
  try {
    const changedAt = await placeChangedAt(placeId);
    return changedAt === null || changedAt + CHANGE_OVERLAP_MS < keptAt;
  } catch (error) {
    console.error('Could not check the place for changes', error);
    return false;
  }
}

const isSignedIn = (request: Request) => (request.headers.get('cookie') ?? '').includes('sb-');

/*
 * A visitor who chose a town or shared their location gets a Home made for
 * them (lib/home.ts), so it must neither come from nor go into the shared
 * copy every stranger gets. The same goes for a theme choice, which is
 * written into the HTML (layouts/Base.astro). Until 2026-12-30 those pages
 * were shared, and strangers got the first visitor's light or dark.
 */
const isPersonal = (request: Request) => /(?:^|;\s*)(?:ls_town|ls_near|theme)=/.test(request.headers.get('cookie') ?? '');

const isPrivatePath = (url: URL) => PRIVATE_PATHS.some((prefix) => stripLocale(url.pathname).startsWith(prefix));

const isPrivate = (url: URL, request: Request) => isSignedIn(request) || isPersonal(request) || isPrivatePath(url);

/*
 * Routes the old site had and this one does not.
 *
 * locastar.se used to serve the Expo web export, where the whole app ran in
 * the browser — so /profile, /favorites, /lists and /settings were real pages.
 * This site deliberately does not reimplement the app; that material lives in
 * one place, /account, under its four sections.
 *
 * Without these, every one of those addresses becomes a 404 the moment the
 * domain moves. They are 301s because the old routes are not coming back, and
 * a permanent redirect is what retires a URL cleanly rather than leaving it in
 * the index as a dead end.
 *
 * Both languages, because the switch is in the header of every page and there
 * is no reason a Swedish visitor should land in English for following a stale
 * link.
 */
const RETIRED: Record<string, string> = {
  '/profile': '/account',
  '/favorites': '/account?show=saved',
  '/lists': '/account?show=lists',
  '/settings': '/account',
  // No language page here — the EN · SV switch sits in the header of every
  // page, so the home page is where that intention is already satisfied.
  '/settings/language': '/',
  /*
   * The old export served this; the request form now lives under /auth with
   * the rest of it. Note the *reset* page is not in this map and must not be:
   * /reset-password is a real page here, because that exact URL is compiled
   * into every installed app and is where reset emails land.
   */
  '/forgot-password': '/auth/forgot-password',
};

function retiredRoute(pathname: string): string | null {
  const sv = pathname === '/sv' || pathname.startsWith('/sv/');
  const bare = sv ? pathname.slice(3) || '/' : pathname;

  /*
   * Trailing slash stripped first: the old site answered /lists with a 307 to
   * /lists/, so both spellings are in circulation and both have to land.
   */
  const key = bare.length > 1 && bare.endsWith('/') ? bare.slice(0, -1) : bare;

  /*
   * Only the bare route. /lists/<id> is a live page on this site — a public
   * list's share link — and redirecting that to the account area would break
   * the one URL the app has been handing out.
   */
  const target = RETIRED[key];
  if (!target) return null;

  return sv ? (target === '/' ? '/sv/' : `/sv${target}`) : target;
}

/*
 * Headers for rendered pages.
 *
 * public/_headers cannot do this job: Cloudflare applies that file to static
 * assets, and every page here is rendered by the Worker. So the whole site was
 * being served with no cache policy and no security headers at all.
 */
function applyHeaders(url: URL, request: Request, response: Response) {
  const headers = response.headers;
  if (!headers.get('content-type')?.includes('text/html')) return;

  /*
   * Only locastar.se is the site. The workers.dev preview serves the same
   * pages, and robots.txt asking nicely is weaker than the header saying so.
   */
  if (url.host !== new URL(import.meta.env.SITE ?? url.origin).host) {
    headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  /*
   * Nothing here belongs in a search result. robots.txt already asks crawlers
   * not to fetch these, but a disallowed URL can still be indexed as a bare
   * address when something links to it — the header is the part that says do
   * not list it, for anything that does fetch the page.
   */
  if (
    PRIVATE_PATHS.some((prefix) => stripLocale(url.pathname).startsWith(prefix)) ||
    // The edit form hangs off a public place page rather than sitting under a
    // private prefix, so it needs saying separately.
    url.pathname.endsWith('/edit')
  ) {
    headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  // The account area has a delete-account flow; nothing here belongs in a frame.
  headers.set('Content-Security-Policy', "frame-ancestors 'none'");

  /*
   * Cached at the edge, but only for a stranger.
   *
   * A signed-in page carries somebody's name and their saved places, and a
   * shared cache holding that would hand one person's account to the next
   * visitor. The cookie is the tell, and it also has to go in Vary so a cached
   * anonymous copy is never served to a request that has one.
   */
  // The same test decides what sharedPageCache() may keep.
  headers.set('Cache-Control', isPrivate(url, request) ? 'private, no-store' : PUBLIC_CACHE_CONTROL);
  headers.append('Vary', 'Cookie');
}



const stripLocale = (pathname: string) =>
  pathname === '/sv' ? '/' : pathname.startsWith('/sv/') ? pathname.slice(3) : pathname;
