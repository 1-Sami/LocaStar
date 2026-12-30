import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchNearbyLocations } from "./locations";

import type { CategoryPlace } from "./categoryPages";

/*
 * Kommun pages (0177): one automatic page per kommun, listing every public
 * place inside its borders whoever runs it. Agreed with the owner on
 * 2026-12-17. No organisation owns or edits these pages.
 *
 * Which kommun a place is in is worked out by the database from its pin, on
 * every insert and every move, so nothing here has to guess from a town name.
 */

/**
 * Live since 2026-12-18, once the owner had checked them ("looks good and
 * works fine"). Until then every kommun page told Google not to index it, none
 * was in the sitemap and nothing on the site linked to them. Setting this back
 * to false restores all three: the sitemaps and the footer and /categories
 * links read it too.
 */
export const KOMMUN_PAGES_LIVE = true;

/** Below this many public places a kommun page exists but asks not to be indexed. */
export const KOMMUN_PAGE_MIN_PLACES = 10;

export type KommunSummary = {
  code: string;
  /** "Huddinge" */
  name: string;
  /** "Huddinge kommun", "Göteborgs Stad" */
  officialName: string;
  slug: string;
  lanCode: string;
  lanNameSv: string;
  lanNameEn: string;
  /** Public, active, published places. */
  places: number;
};

/** Every kommun with its place count, ordered by län then name. */
export async function fetchKommunSummaries(client: SupabaseClient): Promise<KommunSummary[]> {
  const { data, error } = await client.rpc("kommun_place_counts");
  if (error) throw error;
  type Row = {
    code: string;
    name: string;
    official_name: string;
    slug: string;
    lan_code: string;
    lan_name_sv: string;
    lan_name_en: string;
    places: number;
  };
  return ((data ?? []) as Row[]).map((row) => ({
    code: row.code,
    name: row.name,
    officialName: row.official_name,
    slug: row.slug,
    lanCode: row.lan_code,
    lanNameSv: row.lan_name_sv,
    lanNameEn: row.lan_name_en,
    places: Number(row.places),
  }));
}

export type KommunCategoryCount = { slug: string; name: string; places: number };

/** One kommun's categories, most places first. */
export async function fetchKommunCategoryCounts(
  client: SupabaseClient,
  kommunCode: string
): Promise<KommunCategoryCount[]> {
  const { data, error } = await client.rpc("kommun_category_counts", { kommun: kommunCode });
  if (error) throw error;
  return ((data ?? []) as { slug: string; name: string; places: number }[]).map((row) => ({
    slug: row.slug,
    name: row.name,
    places: Number(row.places),
  }));
}

/**
 * The places most recently added in a kommun. Public, active and published
 * spelled out rather than left to RLS, so the list is the same for whoever
 * builds the page.
 */
export async function fetchNewestPlaces(
  client: SupabaseClient,
  kommunCode: string,
  limit = 8
): Promise<CategoryPlace[]> {
  const { data, error } = await client
    .from("locations")
    .select(
      "id, name, address, city, lat, lng, avg_rating, review_count, location_photos(storage_path), location_categories(categories(slug, name))"
    )
    .eq("kommun_code", kommunCode)
    .eq("visibility", "public")
    .eq("status", "active")
    .lte("publish_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return toPlaces(data);
}

type PlaceRow = {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  lat?: number | null;
  lng?: number | null;
  avg_rating: number;
  review_count: number;
  location_photos: { storage_path: string }[] | null;
  location_categories: { categories: { slug: string; name: string } | null }[] | null;
};

function toPlaces(data: unknown): CategoryPlace[] {
  return ((data ?? []) as PlaceRow[]).map((row) => ({
    id: row.id,
    name: row.name,
    address: row.address,
    city: row.city,
    // Only the newest-places query asks for these; a card without them
    // simply has no Directions.
    lat: row.lat ?? null,
    lng: row.lng ?? null,
    avgRating: row.avg_rating,
    reviewCount: row.review_count,
    coverPhotoPath: row.location_photos?.[0]?.storage_path ?? null,
    categorySlug: row.location_categories?.[0]?.categories?.slug ?? null,
    categoryName: row.location_categories?.[0]?.categories?.name ?? null,
  }));
}

/* ---- The 2027 website's municipality and town pages (0220) ---- */

export type KommunTown = { city: string; places: number; lat: number | null; lng: number | null };

/** The towns in a municipality, with their place counts and middles. */
export async function fetchKommunTowns(client: SupabaseClient, kommunCode: string): Promise<KommunTown[]> {
  const { data, error } = await client.rpc("kommun_towns", { p_code: kommunCode });
  if (error) throw error;
  return (data ?? []) as KommunTown[];
}

/** The organisation that looks after the most places in a municipality, if any. */
export async function fetchKommunTopOrganisation(
  client: SupabaseClient,
  kommunCode: string
): Promise<{ slug: string; name: string; places: number } | null> {
  const { data, error } = await client.rpc("kommun_top_organisation", { p_code: kommunCode });
  if (error) throw error;
  return ((data ?? []) as { slug: string; name: string; places: number }[])[0] ?? null;
}

/** The categories in one town, most common first. */
export async function fetchTownCategoryCounts(
  client: SupabaseClient,
  kommunCode: string,
  city: string
): Promise<{ slug: string; name: string; places: number }[]> {
  const { data, error } = await client.rpc("town_category_counts", { p_code: kommunCode, p_city: city });
  if (error) throw error;
  return (data ?? []) as { slug: string; name: string; places: number }[];
}

/** Every place in one town of a municipality, most reviewed first, a page at a time. */
export async function fetchTownPlaces(
  client: SupabaseClient,
  kommunCode: string,
  city: string,
  options: { limit?: number; offset?: number } = {}
): Promise<{ places: (CategoryPlace & { isFree: boolean | null })[]; total: number }> {
  const { limit = 24, offset = 0 } = options;
  const { data, error, count } = await client
    .from("locations")
    .select(
      "id, name, address, city, lat, lng, is_free, avg_rating, review_count, location_photos(storage_path), location_categories(categories(slug, name))",
      { count: "exact" }
    )
    .eq("kommun_code", kommunCode)
    .ilike("city", city)
    .eq("kind", "place")
    .order("review_count", { ascending: false })
    .order("name", { ascending: true })
    .range(offset, offset + limit - 1);
  if (error) throw error;
  const rows = (data ?? []) as unknown as (PlaceRow & { lat: number | null; lng: number | null; is_free: boolean | null })[];
  const places = toPlaces(rows).map((p, i) => ({ ...p, lat: rows[i].lat, lng: rows[i].lng, isFree: rows[i].is_free }));
  return { places, total: count ?? places.length };
}

/**
 * The municipality around a point: the one the nearest public place lies in.
 * For "Use my location" on the municipality list; nothing is stored.
 */
export async function fetchKommunCodeAt(client: SupabaseClient, lat: number, lng: number): Promise<string | null> {
  const rows = await fetchNearbyLocations(client, { lat, lng, radiusM: 60000, sort: "distance", maxResults: 1 });
  const id = rows[0]?.id;
  if (!id) return null;
  const { data: row, error: rowError } = await client.from("locations").select("kommun_code").eq("id", id).maybeSingle();
  if (rowError) throw rowError;
  return (row as { kommun_code: string | null } | null)?.kommun_code ?? null;
}

/* ---- The add form's "Check the address" (0236) ---- */

export type PlaceTownPreview = { kommunCode: string | null; kommunName: string | null; town: string | null };

/**
 * The municipality a spot is in, and the town the town rule (0234) will save
 * for it, given the town the address lookup found. Signed-in only.
 */
export async function previewPlaceTown(
  client: SupabaseClient,
  args: { lat: number; lng: number; city: string | null; name?: string | null; address?: string | null }
): Promise<PlaceTownPreview | null> {
  const { data, error } = await client.rpc("preview_place_town", {
    p_lat: args.lat,
    p_lng: args.lng,
    p_city: args.city,
    p_name: args.name ?? null,
    p_address: args.address ?? null,
  });
  if (error) throw error;
  const row = ((data ?? []) as { kommun_code: string | null; kommun_name: string | null; town: string | null }[])[0];
  return row ? { kommunCode: row.kommun_code, kommunName: row.kommun_name, town: row.town } : null;
}

/* ---- "Finns den redan?" on the add form (0237) ---- */

export type PossibleDuplicate = {
  id: string;
  name: string;
  address: string | null;
  distanceM: number;
  categorySlug: string;
  coverPhotoPath: string | null;
};

/**
 * Places of the same category within 200 m, or with the same street and
 * number within 20 km — a pin can sit far from where its own address
 * geocodes. Signed-in only.
 */
export async function fetchPossibleDuplicates(
  client: SupabaseClient,
  args: { lat: number; lng: number; categorySlug: string; street?: string | null }
): Promise<PossibleDuplicate[]> {
  const { data, error } = await client.rpc("possible_duplicates", {
    p_lat: args.lat,
    p_lng: args.lng,
    p_category: args.categorySlug,
    p_street: args.street ?? null,
  });
  if (error) throw error;
  return ((data ?? []) as {
    id: string;
    name: string;
    address: string | null;
    distance_m: number;
    category_slug: string;
    cover_photo_path: string | null;
  }[]).map((r) => ({
    id: r.id,
    name: r.name,
    address: r.address,
    distanceM: r.distance_m,
    categorySlug: r.category_slug,
    coverPhotoPath: r.cover_photo_path,
  }));
}

/**
 * The municipality a town name belongs to, read from the places that carry
 * it — for retrying an address lookup with "street, municipality" when the
 * town itself is unknown to the geocoder ("Vasavägen 80, 633 56 Vilsta").
 */
export async function fetchKommunNameForTown(client: SupabaseClient, town: string): Promise<string | null> {
  const { data, error } = await client
    .from("locations")
    .select("kommun_code")
    .ilike("city", town.trim())
    .not("kommun_code", "is", null)
    .limit(1);
  if (error || !data?.[0]?.kommun_code) return null;
  const { data: k } = await client.from("kommuner").select("name").eq("code", data[0].kommun_code).maybeSingle();
  return (k as { name: string } | null)?.name ?? null;
}
