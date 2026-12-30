import {
  CATEGORY_PAGE_SIZE,
  CITY_PAGE_MIN_PLACES,
  KOMMUN_PAGES_LIVE,
  KOMMUN_PAGE_MIN_PLACES,
  fetchCategoryPlaces,
  fetchKommunCategoryCounts,
  fetchMostLikedPlaces,
  fetchNewestPlaces,
  fetchUpcomingEvents,
  fetchKommunTowns,
  fetchKommunTopOrganisation,
  fetchTownCategoryCounts,
  fetchTownPlaces,
  fetchKommunCodeAt,
  citySlug,
  type KommunTown,
  type CategoryPlace,
  type KommunCategoryCount,
  type KommunSummary,
  type UpcomingEvent,
} from '@locastar/shared';

import { sharedCategoryBySlug, sharedKommunSummaries } from './sharedData';
import { anonClient } from './supabase';

/*
 * Everything a kommun page needs, worked out once for both of its addresses.
 *
 * The pages live at /municipality/... in English and /sv/kommun/... in
 * Swedish (owner, 2026-12-17: both words, so both searches find them). Two
 * route files, one loader, one view — so the two languages cannot drift apart
 * the way two copies would.
 *
 *   []                     the index: every kommun, grouped by län
 *   [kommun]               one kommun: its categories, events, best, newest
 *   [kommun, category]     one kommun's places in one category, paged
 */

export type KommunPage =
  | { kind: 'index'; kommuner: KommunSummary[]; noindex: boolean }
  | {
      kind: 'kommun';
      kommun: KommunSummary;
      categories: KommunCategoryCount[];
      events: UpcomingEvent[];
      best: CategoryPlace[];
      newest: CategoryPlace[];
      towns: KommunTown[];
      org: { slug: string; name: string; places: number } | null;
      noindex: boolean;
    }
  | {
      kind: 'town';
      kommun: KommunSummary;
      town: KommunTown;
      places: (CategoryPlace & { isFree: boolean | null })[];
      total: number;
      page: number;
      pageCount: number;
      events: UpcomingEvent[];
      categories: { slug: string; name: string; places: number }[];
      nearby: KommunTown[];
      noindex: boolean;
    }
  | {
      kind: 'category';
      kommun: KommunSummary;
      category: { id: string; slug: string; name: string };
      places: CategoryPlace[];
      total: number;
      page: number;
      pageCount: number;
      noindex: boolean;
    }
  | { kind: 'notfound' }
  | { kind: 'redirect'; path: string; status?: 301 | 302 }
  | { kind: 'unavailable' };

/** The base path for a language: what comes before the kommun's slug. */
export function kommunBase(lang: 'en' | 'sv'): string {
  return lang === 'sv' ? '/sv/kommun' : '/municipality';
}

export async function loadKommunPage(segments: string[], rawPage: string | null): Promise<KommunPage> {
  if (segments.length > 2) return { kind: 'notfound' };
  const supabase = anonClient();

  let kommuner: KommunSummary[];
  try {
    kommuner = await sharedKommunSummaries(supabase);
  } catch (error) {
    // A blip must not tell Google the page is gone.
    console.error('Failed to load kommuner', error);
    return { kind: 'unavailable' };
  }

  if (segments.length === 0) {
    return { kind: 'index', kommuner, noindex: !KOMMUN_PAGES_LIVE };
  }

  const [kommunSlug, categorySlug] = segments;
  const kommun = kommuner.find((k) => k.slug === kommunSlug.toLowerCase());
  // A kommun with nothing public in it has no page: there would be nothing on it.
  if (!kommun || kommun.places === 0) return { kind: 'notfound' };
  if (kommunSlug !== kommun.slug) return { kind: 'redirect', path: `/${kommun.slug}${categorySlug ? `/${categorySlug}` : ''}` };

  if (!categorySlug) {
    try {
      const [categories, events, best, newest, towns, org] = await Promise.all([
        fetchKommunCategoryCounts(supabase, kommun.code),
        fetchUpcomingEvents(supabase, 3, null, kommun.code),
        fetchMostLikedPlaces(supabase, 8, kommun.code),
        fetchNewestPlaces(supabase, kommun.code, 4),
        fetchKommunTowns(supabase, kommun.code).catch(() => []),
        fetchKommunTopOrganisation(supabase, kommun.code).catch(() => null),
      ]);
      return {
        kind: 'kommun',
        kommun,
        categories,
        events,
        best,
        newest,
        towns,
        org,
        noindex: !KOMMUN_PAGES_LIVE || kommun.places < KOMMUN_PAGE_MIN_PLACES,
      };
    } catch (error) {
      console.error('Failed to load kommun page', kommun.code, error);
      return { kind: 'unavailable' };
    }
  }

  const page = rawPage === null ? 1 : Number(rawPage);
  // ?page=abc and ?page=99999 are not infinite copies of page 1.
  if (!Number.isInteger(page) || page < 1) return { kind: 'notfound' };

  try {
    const category = await sharedCategoryBySlug(supabase, categorySlug);
    if (!category) return loadTownPage(supabase, kommun, categorySlug, page);
    const listing = await fetchCategoryPlaces(supabase, category.id, {
      kommunCode: kommun.code,
      limit: CATEGORY_PAGE_SIZE,
      offset: (page - 1) * CATEGORY_PAGE_SIZE,
    });
    if (listing.total === 0) return { kind: 'notfound' };
    const pageCount = Math.max(1, Math.ceil(listing.total / CATEGORY_PAGE_SIZE));
    if (page > pageCount) return { kind: 'notfound' };
    return {
      kind: 'category',
      kommun,
      category: { id: category.id, slug: category.slug, name: category.name },
      places: listing.places,
      total: listing.total,
      page,
      pageCount,
      // The same rule as the town pages: a handful of places is too thin to index.
      noindex: !KOMMUN_PAGES_LIVE || listing.total < CITY_PAGE_MIN_PLACES,
    };
  } catch (error) {
    // Asking for rows past the end (?page=9 of three) is PostgREST's PGRST103:
    // a page that does not exist, not a database having a bad moment.
    if ((error as { code?: string } | null)?.code === 'PGRST103') return { kind: 'notfound' };
    console.error('Failed to load kommun category page', kommun.code, categorySlug, error);
    return { kind: 'unavailable' };
  }
}

/*
 * One town of a municipality (website mockup: One town), at
 * /municipality/<kommun>/<town>. The second part of the address is a town
 * whenever it is not a category: category slugs are English words and none
 * matches a Swedish town name today (checked 2026-12-29).
 */
async function loadTownPage(
  supabase: ReturnType<typeof anonClient>,
  kommun: KommunSummary,
  townSlug: string,
  page: number
): Promise<KommunPage> {
  try {
    const towns = await fetchKommunTowns(supabase, kommun.code);
    const town = towns.find((row) => citySlug(row.city) === townSlug.toLowerCase());
    /*
     * A town without a page leads to its municipality, never a 404: town names
     * change (SCB towns, 2026-12-30) and old addresses must keep working.
     * Permanent when the name is gone; temporary when the town only has too
     * few places today, because it may get more (owner).
     */
    if (!town) return { kind: 'redirect', path: `/${kommun.slug}`, status: 301 };
    if (town.places < CITY_PAGE_MIN_PLACES) return { kind: 'redirect', path: `/${kommun.slug}`, status: 302 };
    if (townSlug !== citySlug(town.city)) return { kind: 'redirect', path: `/${kommun.slug}/${citySlug(town.city)}` };
    const [listing, events, categories] = await Promise.all([
      fetchTownPlaces(supabase, kommun.code, town.city, { limit: CATEGORY_PAGE_SIZE, offset: (page - 1) * CATEGORY_PAGE_SIZE }),
      fetchUpcomingEvents(supabase, 12, null, kommun.code),
      fetchTownCategoryCounts(supabase, kommun.code, town.city),
    ]);
    const pageCount = Math.max(1, Math.ceil(listing.total / CATEGORY_PAGE_SIZE));
    if (page > pageCount) return { kind: 'notfound' };
    const dist = (a: KommunTown) =>
      a.lat === null || a.lng === null || town.lat === null || town.lng === null
        ? Number.POSITIVE_INFINITY
        : (a.lat - town.lat) ** 2 + ((a.lng - town.lng) * Math.cos((town.lat * Math.PI) / 180)) ** 2;
    const nearby = towns.filter((row) => row.city !== town.city).sort((a, b) => dist(a) - dist(b)).slice(0, 3);
    return {
      kind: 'town',
      kommun,
      town,
      places: listing.places,
      total: listing.total,
      page,
      pageCount,
      events: events.filter((e) => (e.city ?? '').trim().toLowerCase() === town.city.toLowerCase()).slice(0, 3),
      categories,
      nearby,
      // As thin as a small category page: only a real list is worth indexing.
      noindex: !KOMMUN_PAGES_LIVE || town.places < CITY_PAGE_MIN_PLACES,
    };
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'PGRST103') return { kind: 'notfound' };
    console.error('Failed to load town page', kommun.code, townSlug, error);
    return { kind: 'unavailable' };
  }
}

/** "Use my location" on the municipality list: the slug of the kommun around a point. */
export async function kommunSlugAt(url: URL): Promise<string | null> {
  const lat = Number.parseFloat(url.searchParams.get('lat') ?? '');
  const lng = Number.parseFloat(url.searchParams.get('lng') ?? '');
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const supabase = anonClient();
  try {
    const code = await fetchKommunCodeAt(supabase, lat, lng);
    if (!code) return null;
    const kommuner = await sharedKommunSummaries(supabase);
    return kommuner.find((k) => k.code === code)?.slug ?? null;
  } catch (error) {
    console.error('Could not find the kommun at a point', error);
    return null;
  }
}
