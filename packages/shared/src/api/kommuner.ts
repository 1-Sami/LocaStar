import type { SupabaseClient } from "@supabase/supabase-js";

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
      "id, name, address, city, avg_rating, review_count, location_photos(storage_path), location_categories(categories(slug, name))"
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
    avgRating: row.avg_rating,
    reviewCount: row.review_count,
    coverPhotoPath: row.location_photos?.[0]?.storage_path ?? null,
    categorySlug: row.location_categories?.[0]?.categories?.slug ?? null,
    categoryName: row.location_categories?.[0]?.categories?.name ?? null,
  }));
}
