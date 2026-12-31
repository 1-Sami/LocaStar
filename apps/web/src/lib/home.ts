import {
  categoryName,
  fetchLocationsByIds,
  fetchMostLikedPlaces,
  fetchNearbyLocations,
  fetchPublicLists,
  fetchSavedLocations,
  fetchTownCentre,
  fetchUpcomingEvents,
  mediaUrl,
  placeholderImageUrl,
  thumbnailUrl,
  type NearbyLocation,
  type PublicList,
  type SavedLocation,
} from '@locastar/shared';
import type { AstroCookies } from 'astro';
import type { SupabaseClient } from '@supabase/supabase-js';

import { sharedCategoryCounts, sharedTownlessKommun } from './sharedData';
import { townCase } from './address';
import { formatKm } from './format';

/*
 * Everything Home needs (website mockup: Main / HomeIn), decided in one place.
 *
 * Where the visitor is comes from one of three places, in this order:
 *   ls_near  — set by "Use my location", the browser's own position, rounded
 *              to about a kilometre before it is ever stored;
 *   ls_town  — set by "Change town";
 *   neither  — Stockholm, as the mockup draws it for a visitor.
 * Both are cookies the visitor set themselves; nothing is guessed from the IP.
 *
 * Every row is its own question to the database, as in the app, and a row
 * that comes back empty is left out rather than drawn empty (owner,
 * 2026-12-29: "Hide empty sections, and tell me which ones are hidden").
 * `hidden` names them, so the page can say so in development.
 */

export const DEFAULT_TOWN = 'Stockholm';
const NEARBY_RADIUS_M = 30_000;
const ROW_LIMIT = 15;
// Winter picks drawn from the best 15 were nearly all ice rinks with the same
// drawing (owner, 2026-12-30), so the row picks from a wider pool and mixes.
const SEASON_POOL = 60;
// And no more than this many of one kind: near Stockholm the winter tag is
// 26 rinks, 5 slopes and little else (2026-12-30), so mixing alone still
// ended in a run of rinks. A shorter row beats a repetitive one.
const SEASON_PER_CATEGORY = 5;
const HERO_COUNT = 4;

export type Season = 'summer' | 'winter';

/** Summer is April to September, as the season filter counts it. */
export function currentSeason(now = new Date()): Season {
  const month = now.getMonth() + 1;
  return month >= 4 && month <= 9 ? 'summer' : 'winter';
}

export type Tile = {
  id: string;
  name: string;
  categorySlug: string | null;
  categoryLabel: string;
  /** The small copy where there is a photo, else the category drawing. */
  image: string | null;
  rating: number;
  reviews: number;
  place: string;
};

export type Hero = Tile & { big: string | null; label: 'pick' | 'ad' | null; free: boolean | null };

export type EventCard = { id: string; name: string; categorySlug: string | null; image: string | null; startsAt: string | null; expiresAt: string | null };

export type HomeData = {
  /** How many of the rows failed to load; see pages/index.astro. */
  failures: number;
  where: { kind: 'near'; lat: number; lng: number } | { kind: 'town'; town: string; chosen: boolean };
  /** The town the rows are about: the chosen one, or the one the visitor stands in. */
  town: string;
  season: Season;
  heroes: Hero[];
  events: EventCard[];
  bookmarks: Tile[] | null;
  top10: Tile[];
  popular: Tile[];
  seasonal: Tile[];
  lists: PublicList[];
  categories: { slug: string; name: string; count: number }[];
  moreCategories: number;
  hidden: string[];
};

export function readNear(cookies: AstroCookies): { lat: number; lng: number } | null {
  const raw = cookies.get('ls_near')?.value;
  if (!raw) return null;
  const [lat, lng] = raw.split(',').map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

function readTown(cookies: AstroCookies): string | null {
  const raw = cookies.get('ls_town')?.value?.trim();
  return raw && raw.length >= 2 && raw.length <= 60 ? raw : null;
}

function image(client: SupabaseClient, path: string | null, slug: string | null): string | null {
  if (!path) return placeholderImageUrl(slug);
  const url = mediaUrl(client, path);
  return thumbnailUrl(url) ?? url;
}

/**
 * Places with a photo first, and within each half the categories taken in
 * turn — a rink, a slope, a trail, a rink — keeping each category's own order
 * (best rated, or nearest), and at most perCategory of any one.
 */
function mixCategories<T extends { category_slug: string | null; cover_photo_path: string | null }>(rows: T[], perCategory: number): T[] {
  const photoFirst = [...rows.filter((r) => r.cover_photo_path), ...rows.filter((r) => !r.cover_photo_path)];
  const taken = new Map<string, number>();
  const kept = photoFirst.filter((row) => {
    const key = row.category_slug ?? '';
    const n = taken.get(key) ?? 0;
    taken.set(key, n + 1);
    return n < perCategory;
  });
  const turnTaking = (half: T[]) => {
    const queues = new Map<string, T[]>();
    for (const row of half) {
      const key = row.category_slug ?? '';
      if (!queues.has(key)) queues.set(key, []);
      queues.get(key)!.push(row);
    }
    const out: T[] = [];
    while (out.length < half.length) for (const queue of queues.values()) if (queue.length) out.push(queue.shift()!);
    return out;
  };
  return [...turnTaking(kept.filter((r) => r.cover_photo_path)), ...turnTaking(kept.filter((r) => !r.cover_photo_path))];
}

/**
 * One card per name and town in a row. Some places were added twice
 * (Väsjöbacken showed twice in Winter picks, 2026-12-30); the data is left
 * alone, the row just skips the second.
 */
function oncePerNameAndTown<T extends { name: string; place: string }>(tiles: T[]): T[] {
  const seen = new Set<string>();
  return tiles.filter((t) => {
    const key = `${t.name.trim().toLowerCase()}|${t.place.split(' · ')[0].trim().toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function fromNearby(client: SupabaseClient, row: NearbyLocation, lang: 'en' | 'sv', withKm: boolean, towns: Record<string, string>): Tile {
  const label = categoryName(row.category_slug, lang) ?? row.category_label ?? '';
  return {
    id: row.id,
    name: row.name,
    categorySlug: row.category_slug,
    categoryLabel: label,
    image: image(client, row.cover_photo_path, row.category_slug),
    rating: row.avg_rating,
    reviews: row.review_count,
    place: [townCase(row.city) || towns[row.id], withKm ? formatKm(row.distance_m, lang) : null].filter(Boolean).join(' · '),
  };
}

function fromSaved(client: SupabaseClient, row: SavedLocation, lang: 'en' | 'sv', towns: Record<string, string>): Tile {
  return {
    id: row.location_id,
    name: row.name,
    categorySlug: row.category_slug,
    categoryLabel: categoryName(row.category_slug, lang) ?? '',
    image: image(client, row.cover_photo_path, row.category_slug),
    rating: row.avg_rating,
    reviews: row.review_count,
    place: townCase(row.city) || towns[row.location_id] || '',
  };
}

export async function loadHome(
  client: SupabaseClient,
  cookies: AstroCookies,
  lang: 'en' | 'sv',
  viewer: { id: string; client: SupabaseClient } | null,
  today: string
): Promise<HomeData> {
  const season = currentSeason();
  const near = readNear(cookies);
  const chosenTown = readTown(cookies);
  const town = chosenTown ?? DEFAULT_TOWN;
  const hidden: string[] = [];
  let failures = 0;
  const fail = (what: string) => (error: unknown) => {
    console.error(`Home: ${what} failed to load`, error);
    failures++;
    return null;
  };

  // Where the rows are measured from: the visitor, or the middle of the town.
  const centre = near ?? (await fetchTownCentre(client, town).catch(fail('the town centre')));
  const point = centre ? { lat: centre.lat, lng: centre.lng } : null;
  const nearby = (o: { kind?: 'place' | 'activity'; sort: 'distance' | 'rating'; season?: Season; max?: number }) =>
    point
      ? fetchNearbyLocations(client, {
          ...point,
          radiusM: NEARBY_RADIUS_M,
          sort: o.sort,
          kind: o.kind,
          season: o.season,
          maxResults: o.max ?? ROW_LIMIT,
        }).catch(fail('a nearby row'))
      : Promise.resolve(null);
  const sort = near ? 'distance' : 'rating';

  const [picked, bestRated, eventsNear, eventsSoon, popularRows, seasonRows, topIds, lists, counts, saved, townlessMap] = await Promise.all([
    Promise.resolve(client.rpc('home_heroes', { p_today: today, p_season: season, p_limit: HERO_COUNT })).then(({ data, error }) => {
      if (error) throw error;
      return (data ?? []) as { location_id: string; label: 'pick' | 'season'; is_ad: boolean }[];
    }).catch(fail('the pick of the week')),
    point
      ? fetchNearbyLocations(client, { ...point, radiusM: NEARBY_RADIUS_M, sort: 'rating', kind: 'place', maxResults: ROW_LIMIT }).catch(fail('the best rated near'))
      : fetchMostLikedPlaces(client, 12).catch(fail('the best rated')),
    near ? fetchNearbyLocations(client, { ...near, radiusM: 20_000_000, sort: 'distance', kind: 'activity', maxResults: 8 }).catch(fail('events near')) : Promise.resolve(null),
    near ? Promise.resolve(null) : fetchUpcomingEvents(viewer?.client ?? client, 8, viewer?.id ?? null).catch(fail('events')),
    nearby({ kind: 'place', sort }),
    nearby({ kind: 'place', sort, season, max: SEASON_POOL }),
    Promise.resolve(client.rpc('top_places_in_town', { p_city: town, p_limit: 10 })).then(({ data, error }) => {
      if (error) throw error;
      return ((data ?? []) as { id: string }[]).map((r) => r.id);
    }).catch(fail('Top 10')),
    fetchPublicLists(client, viewer?.id ?? null, 'most_liked').catch(fail('lists')),
    sharedCategoryCounts(client).catch(fail('category counts')),
    viewer ? fetchSavedLocations(viewer.client, viewer.id, 'bucket_list').catch(fail('bookmarks')) : Promise.resolve(null),
    sharedTownlessKommun(client).catch(fail('municipalities for places without a town')),
  ]);
  // A place with no town shows its municipality there instead.
  const townless = townlessMap ?? {};

  // The big cards: the picks (or the season's most liked), then the best
  // rated with a photo, as the app fills them.
  const pickRows = picked ?? [];
  const pickLocations = pickRows.length ? await fetchLocationsByIds(client, pickRows.map((r) => r.location_id)).catch(fail('pick places')) : [];
  const heroes: Hero[] = [];
  for (const [i, row] of (pickLocations ?? []).entries()) {
    const t = fromSaved(client, row, lang, townless);
    heroes.push({ ...t, big: row.cover_photo_path ? mediaUrl(client, row.cover_photo_path) : null, label: pickRows[i]?.is_ad ? 'ad' : 'pick', free: null });
  }
  const fill = (bestRated ?? []) as (NearbyLocation | Awaited<ReturnType<typeof fetchMostLikedPlaces>>[number])[];
  for (const row of fill) {
    if (heroes.length >= HERO_COUNT) break;
    const isNearby = 'cover_photo_path' in row;
    const path = isNearby ? row.cover_photo_path : row.coverPhotoPath;
    const id = row.id;
    const town = townCase(row.city) || townless[row.id] || '';
    const twin = (h: Hero) => h.id === id || (h.name.trim().toLowerCase() === row.name.trim().toLowerCase() && h.place.toLowerCase() === town.toLowerCase());
    if (!path || heroes.some(twin)) continue;
    const slug = (isNearby ? row.category_slug : row.categorySlug) ?? null;
    heroes.push({
      id,
      name: row.name,
      categorySlug: slug,
      categoryLabel: categoryName(slug, lang) ?? (isNearby ? row.category_label : row.categoryName) ?? '',
      image: image(client, path, slug),
      big: mediaUrl(client, path),
      rating: isNearby ? row.avg_rating : row.avgRating,
      reviews: isNearby ? row.review_count : row.reviewCount,
      place: town,
      label: null,
      free: null,
    });
  }
  if (heroes.length === 0) hidden.push('pick');

  const events: EventCard[] = eventsNear
    ? eventsNear.map((e) => ({ id: e.id, name: e.name, categorySlug: e.category_slug, image: image(client, e.cover_photo_path, e.category_slug), startsAt: e.starts_at, expiresAt: null }))
    : (eventsSoon ?? []).map((e) => ({ id: e.id, name: e.name, categorySlug: e.categorySlug ?? null, image: image(client, e.coverPhotoPath, e.categorySlug ?? null), startsAt: e.startsAt, expiresAt: e.expiresAt }));
  if (events.length === 0) hidden.push('events');

  const top10Rows = topIds && topIds.length >= 5 ? await fetchLocationsByIds(client, topIds).catch(fail('Top 10 places')) : null;
  const top10 = oncePerNameAndTown((top10Rows ?? []).map((r) => fromSaved(client, r, lang, townless)));
  if (top10.length < 5) hidden.push('top10');

  const popular = oncePerNameAndTown((popularRows ?? []).map((r) => fromNearby(client, r, lang, Boolean(near), townless)));
  if (popular.length === 0) hidden.push('popular');
  const seasonal = oncePerNameAndTown(mixCategories(seasonRows ?? [], SEASON_PER_CATEGORY).map((r) => fromNearby(client, r, lang, Boolean(near), townless))).slice(0, ROW_LIMIT);
  if (seasonal.length === 0) hidden.push('seasonal');

  const bookmarks = saved ? saved.map((r) => fromSaved(client, r, lang, townless)) : null;
  if (viewer && (!bookmarks || bookmarks.length === 0)) hidden.push('bookmarks');

  const publicLists = (lists ?? []).filter((l) => l.itemCount > 0).slice(0, 6);
  if (publicLists.length === 0) hidden.push('lists');

  const withPlaces = (counts ?? []).filter((c) => c.count > 0).sort((a, b) => b.count - a.count);
  const categories = withPlaces.slice(0, 9).map((c) => ({ slug: c.slug, name: categoryName(c.slug, lang) ?? c.name, count: c.count }));

  return {
    failures,
    where: near ? { kind: 'near', ...near } : { kind: 'town', town, chosen: Boolean(chosenTown) },
    town,
    season,
    heroes,
    events,
    bookmarks,
    top10,
    popular,
    seasonal,
    lists: publicLists,
    categories,
    moreCategories: Math.max(withPlaces.length - categories.length, 0),
    hidden,
  };
}
