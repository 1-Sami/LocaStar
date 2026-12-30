import { categoryName, fetchPossibleDuplicates, mediaUrl, thumbnailUrl } from '@locastar/shared';
import type { APIRoute } from 'astro';

import { currentUser } from '../../lib/auth';

/*
 * "Finns den redan?" again after the category changes on the add form (owner,
 * 2026-12-30), without asking the address service a second time: the spot is
 * already known. Same answer shape as /api/geocode's `nearby`. Signed-in only.
 */
export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export const GET: APIRoute = async ({ request, cookies, url }) => {
  const { user, supabase } = await currentUser(cookies, request.headers);
  if (!user) return json({ ok: false, error: 'signed-out' }, 401);
  const lat = Number(url.searchParams.get('lat'));
  const lng = Number(url.searchParams.get('lng'));
  const category = url.searchParams.get('category')?.trim() || '';
  const street = url.searchParams.get('street')?.trim() || null;
  const lang = url.searchParams.get('lang') === 'sv' ? 'sv' : 'en';
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !category) return json({ ok: true, nearby: [] });
  const nearby = await fetchPossibleDuplicates(supabase, { lat, lng, categorySlug: category, street }).catch(() => []);
  return json({
    ok: true,
    nearby: nearby.map((place) => ({
      id: place.id,
      name: place.name,
      distance: Math.round(place.distanceM),
      category: categoryName(place.categorySlug, lang) ?? place.categorySlug,
      address: place.address,
      photo: place.coverPhotoPath ? thumbnailUrl(mediaUrl(supabase, place.coverPhotoPath)) : null,
    })),
  });
};
