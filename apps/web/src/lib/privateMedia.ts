import { signPrivateMediaUrls } from '@locastar/shared';

import { readOnlySessionClient } from './auth';

/*
 * Private photos on the website (owner, 2026-12-29; see
 * packages/shared/src/media.ts).
 *
 * Pages write a private photo as a placeholder, "locastar-private://<name>",
 * through mediaUrl() — the same call that gives a public photo its address.
 * Here, once the page is built, every placeholder is swapped for a link signed
 * for the signed-in visitor, valid for an hour, or for an empty address when
 * they may not see the photo: a blank box, never a public link. One request
 * per page however many photos it has.
 *
 * Only for signed-in visitors. A stranger can never see a private photo, and
 * their pages are the ones kept in the shared five-minute cache, so a signed
 * link could not end up there even by mistake: a signed-in page is never
 * cached (middleware.ts).
 *
 * Signed links are made of letters, digits and "-_.~/?=", so they drop into
 * HTML attributes, CSS url("…") and JSON alike without escaping.
 */
const PLACEHOLDER = /locastar-private:\/\/[A-Za-z0-9._\/-]+/g;

export async function signPrivatePhotos(request: Request, response: Response): Promise<Response> {
  if (!(request.headers.get('cookie') ?? '').includes('sb-')) return response;
  if (!response.headers.get('content-type')?.includes('text/html')) return response;

  const html = await response.text();
  const found = html.match(PLACEHOLDER);
  if (!found) return new Response(html, response);

  const signed = await signPrivateMediaUrls(readOnlySessionClient(request.headers), [...new Set(found)]).catch(
    () => new Map<string, string>()
  );
  const out = html.replace(PLACEHOLDER, (placeholder) => signed.get(placeholder) ?? '');
  const res = new Response(out, response);
  res.headers.delete('content-length');
  return res;
}
