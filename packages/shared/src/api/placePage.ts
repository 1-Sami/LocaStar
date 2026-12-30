import type { SupabaseClient } from "@supabase/supabase-js";

import { levelsFromCountsV2, type AchievementCountsRowV2, type LevelV2 } from "../achievements-v2";
import {
  galleryFromRows,
  locationDetailFromRow,
  type GalleryLocationPhotoRow,
  type GalleryPhoto,
  type LocationDetail,
  type LocationDetailRow,
  type NearbyLocation,
} from "./locations";
import { reviewsFromRows, type Review, type ReviewRow } from "./reviews";

export type PlacePage = {
  location: LocationDetail;
  photos: GalleryPhoto[];
  reviews: Review[];
  /** The reviewers' levels, for the shield beside each name. */
  levels: Map<string, LevelV2>;
  /** Up to five within 10 km, this place among them; none for a private event. */
  nearby: NearbyLocation[];
};

type PlacePageRow = {
  location: LocationDetailRow | null;
  location_photos?: GalleryLocationPhotoRow[];
  reviews?: (ReviewRow & { review_photos: { id: string; storage_path: string; hidden_at: string | null; removed_at: string | null }[] })[];
  like_counts?: { review_id: string; likes: number }[];
  levels?: AchievementCountsRowV2[];
  nearby?: NearbyLocation[];
};

/**
 * A place page's content in one request (place_page, 0225) — the place, its
 * gallery, its reviews with like counts, the reviewers' levels and what is
 * nearby, which used to be five to seven.
 *
 * RLS decides what comes back exactly as it did for the separate reads, so
 * null means "not visible to this caller", the same as fetchLocationById.
 * Likes the caller gave are not included: they are only readable by the person
 * who gave them, and a page for a signed-in reader asks for those itself.
 */
export async function fetchPlacePage(client: SupabaseClient, id: string, now: number): Promise<PlacePage | null> {
  const { data, error } = await client.rpc("place_page", { p_id: id });
  if (error) throw error;
  const row = data as PlacePageRow | null;
  if (!row?.location) return null;

  const reviewRows = row.reviews ?? [];
  const likeCounts = new Map((row.like_counts ?? []).map((c) => [c.review_id, c.likes] as const));
  return {
    location: locationDetailFromRow(row.location),
    // The gallery's review photos come from the same reviews, not a second read.
    photos: galleryFromRows(client, row.location_photos ?? [], reviewRows),
    reviews: reviewsFromRows(client, reviewRows, likeCounts, new Set()),
    levels: levelsFromCountsV2(row.levels ?? [], now),
    nearby: row.nearby ?? [],
  };
}
