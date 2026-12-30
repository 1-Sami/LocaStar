import type { SupabaseClient } from "@supabase/supabase-js";

import { mediaUrl, removeMediaFiles } from "../media";
import { DELETED_ACCOUNT_NAME, markForRole, type PublicMark, type UserRole } from "./profile";

export type Review = {
  id: string;
  /** Null once the author deleted their account; the review is kept. */
  user_id: string | null;
  rating: number;
  title: string | null;
  body: string | null;
  created_at: string;
  author_name: string;
  author_avatar_url: string | null;
  /** Ambassador or LocaStar staff, for the seal on the author's picture. */
  author_mark: PublicMark | null;
  /** The badges the author chose for their picture (redesign), shown under the name. */
  author_badges: string[];
  likeCount: number;
  likedByMe: boolean;
  photos: string[];
};

export type ReviewRow = {
  id: string;
  user_id: string;
  rating: number;
  title: string | null;
  body: string | null;
  created_at: string;
  profiles: { username: string | null; display_name: string | null; avatar_url: string | null; role: UserRole | null; featured_badges: string[] | null } | null;
  review_photos: { storage_path: string; hidden_at: string | null; removed_at: string | null }[];
};

export async function fetchReviews(
  client: SupabaseClient,
  locationId: string,
  currentUserId?: string
): Promise<Review[]> {
  const { data, error } = await client
    .from("reviews")
    .select(
      "id, user_id, rating, title, body, created_at, profiles(username, display_name, avatar_url, role, featured_badges), review_photos(storage_path, hidden_at, removed_at)"
    )
    .eq("location_id", locationId)
    .eq("status", "visible")
    .order("created_at", { ascending: false });
  if (error) throw error;

  const rows = (data ?? []) as unknown as ReviewRow[];

  /*
   * Counts from review_like_counts (0207), not from the like rows: the rows
   * say who liked what, and are to be readable only by whoever gave the like.
   * Your own likes are still read directly, and stay readable.
   */
  const likeCounts = new Map<string, number>();
  if (rows.length > 0) {
    const { data: counts, error: countError } = await client.rpc("review_like_counts", {
      p_review_ids: rows.map((row) => row.id),
    });
    if (countError) throw countError;
    for (const c of (counts ?? []) as { review_id: string; likes: number }[]) likeCounts.set(c.review_id, c.likes);
  }

  let likedReviewIds = new Set<string>();
  if (currentUserId && rows.length > 0) {
    const { data: likedRows, error: likedError } = await client
      .from("review_likes")
      .select("review_id")
      .eq("user_id", currentUserId)
      .in(
        "review_id",
        rows.map((row) => row.id)
      );
    if (likedError) throw likedError;
    likedReviewIds = new Set((likedRows ?? []).map((row) => row.review_id as string));
  }
  return reviewsFromRows(client, rows, likeCounts, likedReviewIds);
}

/** fetchReviews' rows, or place_page's copy of them (0225), as the screens use them. */
export function reviewsFromRows(
  client: SupabaseClient,
  rows: ReviewRow[],
  likeCounts: Map<string, number>,
  likedReviewIds: Set<string>
): Review[] {
  return rows.map((row) => ({
    id: row.id,
    user_id: row.user_id,
    rating: row.rating,
    title: row.title,
    body: row.body,
    created_at: row.created_at,
    // Username first, matching how the DB triggers name people. Accounts made
    // with just an email have no display_name, so preferring it showed
    // "Anonymous" for everyone who never set one in settings.
    //
    // No profile row at all is a different case: since 0071 the author deleted
    // their account and the review was kept, unattributed. Testing the row
    // rather than the names keeps those two apart.
    author_name: row.profiles
      ? (row.profiles.username ?? row.profiles.display_name ?? "Anonymous")
      : DELETED_ACCOUNT_NAME,
    author_avatar_url: row.profiles?.avatar_url ?? null,
    author_mark: markForRole(row.profiles?.role),
    author_badges: row.profiles?.featured_badges ?? [],
    likeCount: likeCounts.get(row.id) ?? 0,
    likedByMe: likedReviewIds.has(row.id),
    /*
     * A photo on hold or in the trash is not one of this review's photos any
     * more.
     *
     * The gallery already filtered these; the review list did not, so a
     * reported picture vanished from the gallery and carried on showing as a
     * thumbnail under the review it came from — which is where somebody
     * looking for it would tap. A nested embed cannot be filtered by the
     * outer query, so it happens here.
     */
    photos: (row.review_photos ?? [])
      .filter((photo) => photo.hidden_at === null && photo.removed_at === null)
      .map((photo) => mediaUrl(client, photo.storage_path)),
  }));
}

export async function setReviewLiked(
  client: SupabaseClient,
  reviewId: string,
  userId: string,
  liked: boolean
): Promise<void> {
  if (liked) {
    const { error } = await client.from("review_likes").insert({ review_id: reviewId, user_id: userId });
    if (error) throw error;
  } else {
    const { error } = await client
      .from("review_likes")
      .delete()
      .match({ review_id: reviewId, user_id: userId });
    if (error) throw error;
  }
}

export type ReviewInput = {
  locationId: string;
  userId: string;
  rating: number;
  title: string | null;
  body: string | null;
};

export async function submitReview(client: SupabaseClient, input: ReviewInput): Promise<string> {
  const { data, error } = await client
    .from("reviews")
    .upsert(
      {
        location_id: input.locationId,
        user_id: input.userId,
        rating: input.rating,
        title: input.title,
        body: input.body,
      },
      { onConflict: "location_id,user_id" }
    )
    .select("id")
    .single();
  if (error) throw error;
  return (data as { id: string }).id;
}

/** How many reviews this person has written, any status. Head-only: no rows come back. */
export async function countUserReviews(client: SupabaseClient, userId: string): Promise<number> {
  const { count, error } = await client
    .from("reviews")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);
  if (error) throw error;
  return count ?? 0;
}

export async function addReviewPhoto(client: SupabaseClient, reviewId: string, storagePath: string): Promise<void> {
  const { error } = await client.from("review_photos").insert({ review_id: reviewId, storage_path: storagePath });
  if (error) throw error;
}

export type ReviewPhoto = {
  id: string;
  storagePath: string;
  url: string;
};

export async function fetchReviewPhotos(client: SupabaseClient, reviewId: string): Promise<ReviewPhoto[]> {
  const { data, error } = await client.from("review_photos").select("id, storage_path").eq("review_id", reviewId);
  if (error) throw error;

  return ((data ?? []) as { id: string; storage_path: string }[]).map((row) => ({
    id: row.id,
    storagePath: row.storage_path,
    url: mediaUrl(client, row.storage_path),
  }));
}

export async function deleteReviewPhoto(client: SupabaseClient, photo: ReviewPhoto): Promise<void> {
  const { error } = await client.from("review_photos").delete().eq("id", photo.id);
  if (error) throw error;
  // Best-effort storage cleanup — the row is what controls display, so an
  // orphaned object here shouldn't fail the user's save.
  await removeMediaFiles(client, [photo.storagePath]);
}

export type ReviewReportInput = {
  reviewId: string;
  reporterId: string;
  reason: string;
  details: string | null;
  /** Set to report one of the review's photos rather than what it says. */
  reviewPhotoId?: string | null;
  /**
   * Filed because the reporter blocked the author, rather than chosen.
   *
   * Load-bearing: an ordinary report holds the review out of sight until a
   * moderator judges it, and a block must never do that — one person's
   * preference cannot take content off everybody's screen. See migration 0123.
   */
  fromBlock?: boolean;
};

export async function reportReview(client: SupabaseClient, input: ReviewReportInput): Promise<void> {
  const { error } = await client.from("review_reports").insert({
    review_id: input.reviewId,
    reporter_id: input.reporterId,
    reason: input.reason,
    details: input.details,
    review_photo_id: input.reviewPhotoId ?? null,
    from_block: input.fromBlock ?? false,
  });
  if (error) throw error;
}

/**
 * Deletes a review outright. For the author removing their own.
 *
 * The photos and likes go with it by cascade, and the location's rating is
 * recalculated by trigger. A moderator taking something down should use
 * `setReviewStatus` instead — see the note there.
 */
export async function deleteReview(client: SupabaseClient, reviewId: string): Promise<void> {
  // The review_photos rows go by cascade, and with them the only record of
  // where the files are, so collect the paths first. The app used to leave
  // every photo of a deleted review behind (found 2026-12-29); the nightly
  // leftover sweep (0214) is the backstop, this is the first line.
  const { data: photos } = await client.from("review_photos").select("storage_path").eq("review_id", reviewId);
  const { error } = await client.from("reviews").delete().eq("id", reviewId);
  if (error) throw error;
  const paths = ((photos ?? []) as { storage_path: string | null }[]).map((p) => p.storage_path).filter(Boolean) as string[];
  // Best effort, like deleteLocation: the review is already gone from view.
  if (paths.length > 0) await removeMediaFiles(client, paths);
}

/**
 * Hides or removes a review as a moderator.
 *
 * Deliberately not a delete. 'removed' is reversible, and a trigger writes
 * every status change to `moderation_actions` — destroying a harmful comment
 * outright would also destroy the record that it was ever posted, which is the
 * thing you most want to keep. Only the author gets to erase their own words.
 */
export async function setReviewStatus(
  client: SupabaseClient,
  reviewId: string,
  status: "visible" | "hidden" | "removed"
): Promise<void> {
  const { error } = await client.from("reviews").update({ status }).eq("id", reviewId);
  if (error) throw error;
}
