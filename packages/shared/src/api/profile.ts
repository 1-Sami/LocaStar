import type { SupabaseClient } from "@supabase/supabase-js";
import { placeholderImageUrl } from "../placeholderImages";

export type ProfileStats = {
  favorites: number;
  bucketList: number;
  shared: number;
  reviews: number;
  added: number;
  lists: number;
  activities: number;
  /**
   * Everything this person has ever contributed, including what has since been
   * deleted or has ended. Kept as a column on `profiles` and only ever
   * incremented, because every other number here is a live count and falls
   * when an activity is retired or a review is tidied away.
   */
  contributions: number;
};

async function countRows(
  client: SupabaseClient,
  table: string,
  filters: Record<string, string>,
  nullColumns: string[] = []
): Promise<number> {
  let query = client.from(table).select("*", { count: "exact", head: true });
  for (const [column, value] of Object.entries(filters)) {
    query = query.eq(column, value);
  }
  // `.is(col, null)`, never `.eq(col, null)`: in SQL nothing equals null, so an
  // eq filter would silently match no rows and quietly report a count of zero.
  for (const column of nullColumns) {
    query = query.is(column, null);
  }
  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

/**
 * The lifetime tally, maintained by trigger rather than counted here.
 *
 * Counting rows would give the live number back — the whole point is that it
 * survives the rows going away. See migration 0114.
 */
async function fetchContributionCount(client: SupabaseClient, userId: string): Promise<number> {
  const { data, error } = await client
    .from("profiles")
    .select("contribution_count")
    .eq("id", userId)
    .single();
  if (error) throw error;
  return (data as { contribution_count: number } | null)?.contribution_count ?? 0;
}

/**
 * Shares this person is part of, in either direction, counting only the ones
 * whose location they can still open.
 *
 * Two separate bugs met in one number.
 *
 * It filtered on recipient_id alone, so sharing a place with somebody added
 * nothing to your own count — Zahi1 had sent an event and a place and the
 * tile read 0, while the Shared screen listed both. That screen has always
 * read `.or(sender_id, recipient_id)`; the stat simply never agreed with it.
 *
 * And a share row outlives its location becoming unreadable. maimai kept a
 * count of 1 for an event that ended on 2026-11-21, had been marked `past`
 * by the retire job, and had already gone from the list she was counting.
 *
 * `!inner` is the same instrument fetchReadableItemCounts uses on list items,
 * for the same reason: under RLS the join does not resolve, PostgREST drops
 * the row, and the number matches the screen it sits above.
 */
async function countShares(client: SupabaseClient, userId: string): Promise<number> {
  const { count, error } = await client
    .from("location_shares")
    .select("id, locations!inner(id)", { count: "exact", head: true })
    .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`);
  if (error) throw error;
  return count ?? 0;
}

export async function fetchProfileStats(
  client: SupabaseClient,
  userId: string
): Promise<ProfileStats> {
  const [favorites, bucketList, shared, reviews, added, lists, activities, contributions] = await Promise.all([
    countRows(client, "saves", { user_id: userId, kind: "favorite" }),
    countRows(client, "saves", { user_id: userId, kind: "bucket_list" }),
    countShares(client, userId),
    countRows(client, "reviews", { user_id: userId }),
    // import_batch is null keeps bulk-imported rows out of a person's own
    // numbers. Imports are created by a real account, so without this the
    // owner's "Added" tile reads five thousand and their three real
    // contributions are lost in it.
    countRows(client, "locations", { created_by: userId }, ["import_batch"]),
    countRows(client, "lists", { user_id: userId }),
    countRows(client, "locations", { created_by: userId, kind: "activity" }, ["import_batch"]),
    fetchContributionCount(client, userId),
  ]);

  return { favorites, bucketList, shared, reviews, added, lists, activities, contributions };
}

export type MyReview = {
  id: string;
  location_id: string;
  location_name: string;
  rating: number;
  title: string | null;
  body: string | null;
  created_at: string;
  /** The place's first photo (or its category drawing) and category, for the card. */
  location_image_url: string | null;
  location_category_slug: string | null;
  location_kind: "place" | "activity";
};

type MyReviewRow = {
  id: string;
  location_id: string;
  rating: number;
  title: string | null;
  body: string | null;
  created_at: string;
  locations: {
    name: string;
    kind: "place" | "activity";
    location_categories: { categories: { slug: string } | null }[];
    location_photos: { storage_path: string }[];
  } | null;
};

export async function fetchMyReviews(
  client: SupabaseClient,
  userId: string
): Promise<MyReview[]> {
  const { data, error } = await client
    .from("reviews")
    .select("id, location_id, rating, title, body, created_at, locations(name, kind, location_categories(categories(slug)), location_photos(storage_path))")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw error;

  return ((data ?? []) as unknown as MyReviewRow[])
    // An activity that has ended stops being relevant, and so does a review of
    // it — the same rule that retires the activity itself. A null embed is a
    // location this reader can no longer open, so the review goes with it.
    .filter((row) => row.locations !== null)
    .map((row) => ({
      id: row.id,
      location_id: row.location_id,
      location_name: row.locations!.name,
      rating: row.rating,
      title: row.title,
      body: row.body,
      created_at: row.created_at,
      location_kind: row.locations!.kind,
      location_category_slug: row.locations!.location_categories?.[0]?.categories?.slug ?? null,
      location_image_url: row.locations!.location_photos?.[0]?.storage_path
        ? client.storage.from("media").getPublicUrl(row.locations!.location_photos[0].storage_path).data.publicUrl
        : placeholderImageUrl(row.locations!.location_categories?.[0]?.categories?.slug ?? null),
    }));
}

/**
 * Shown wherever a contribution outlived the account that made it.
 *
 * Since 0071 deleting an account anonymises reviews, photos and locations
 * rather than removing them, so a missing profile row means "this person left",
 * not "this person has no name". Distinct from "Anonymous", which is the
 * fallback for a profile that exists but has no handle set.
 */
export const DELETED_ACCOUNT_NAME = "Deleted account";

export type ThemePreference = "light" | "dark" | "system";

export type NotificationPreferences = {
  reviews: boolean;
  shares: boolean;
  marketing: boolean;
  /** "An activity you saved starts tomorrow." See migration 0093. */
  reminders: boolean;
  /*
   * The redesign splits "shares" four ways (Settings, mockup). Optional because
   * rows saved before then do not have them: read them through prefOf, which
   * falls back to "shares", as the database does (notify_pref, 0199). The app
   * still keeps "shares" true whenever any of the three share kinds is on, for
   * the website's single switch and for old app versions.
   */
  places_shared?: boolean;
  lists_shared?: boolean;
  event_invitations?: boolean;
  friend_requests?: boolean;
};

export type SplitPreference = "places_shared" | "lists_shared" | "event_invitations" | "friend_requests";

/** A split switch's value, or what it inherits from the old "shares" switch. */
export function prefOf(prefs: NotificationPreferences, key: SplitPreference): boolean {
  // All four inherit "shares", exactly as notify_pref() does in the database
  // (0199): friend requests were behind that switch before the split too.
  return prefs[key] ?? prefs.shares;
}

/**
 * Marketing stays off unless it is actively opted into. Reminders are on,
 * because they are only ever sent about an activity the person deliberately
 * favourited or saved — that is delivering something they asked for, where
 * marketing would be deciding for them.
 */
export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  reviews: true,
  shares: true,
  marketing: false,
  reminders: true,
};

/**
 * "superuser" is the moderation tier (handles reports, can flag/hide/remove
 * content). "admin" is the company tier and keeps every superuser power plus
 * role management, hard deletes and claim decisions.
 *
 * There used to be a "partner" role (0143) that could correct any place. It
 * was retired in 0181 before anyone held it: organisations will edit only the
 * places they are verified to own, never a place for being in their kommun.
 * The label still exists in the database enum, but a constraint stops anyone
 * holding it, so it is not part of this type.
 */
export type UserRole = "user" | "superuser" | "admin";

/**
 * The seal on someone's picture, wherever other people see it (owner,
 * 2026-12-19). A Superuser is shown as an Ambassador: chosen by LocaStar to
 * help look after the map, a volunteer rather than an employee. An admin is
 * LocaStar's own staff and carries the LocaStar mark instead. The role names in
 * the database are unchanged; only what people read is.
 */
export type PublicMark = "ambassador" | "staff";

export function markForRole(role: UserRole | null | undefined): PublicMark | null {
  if (role === "superuser") return "ambassador";
  if (role === "admin") return "staff";
  return null;
}

/** A person's picture and seal, for lists that only carry their id (a private event's guests). */
export type Face = { avatarUrl: string | null; mark: PublicMark | null };

export async function fetchFaces(client: SupabaseClient, userIds: string[]): Promise<Map<string, Face>> {
  if (userIds.length === 0) return new Map();
  const { data, error } = await client.from("profiles").select("id, avatar_url, role").in("id", userIds);
  if (error) throw error;
  return new Map(
    ((data ?? []) as { id: string; avatar_url: string | null; role: UserRole | null }[]).map((row) => [
      row.id,
      { avatarUrl: row.avatar_url, mark: markForRole(row.role) },
    ])
  );
}

/** Roles allowed to handle reports and moderate content. */
export function isModeratorRole(role: UserRole): boolean {
  return role === "superuser" || role === "admin";
}

/**
 * Allowed to correct any public place's facts, photos and categories.
 *
 * Only moderators since the partner role was retired (0181). Kept as its own
 * question because every screen that asks it means "may this person fix this
 * place", which is not the same thing as "may this person moderate".
 */
export function canEditAnyLocation(role: UserRole): boolean {
  return isModeratorRole(role);
}

export type Profile = {
  id: string;
  username: string | null;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  theme_preference: ThemePreference;
  /**
   * Which language to write to this person from the server.
   *
   * Not what the app renders in — that is i18next, driven by the device and a
   * stored override. This exists for the things the app is not present for:
   * the activity reminders are built by a scheduled job, which has no way to
   * read AsyncStorage on somebody's phone.
   */
  locale: string | null;
  role: UserRole;
  /** Badges chosen for the profile picture (0188); null = not chosen, show the top three. */
  featured_badges: string[] | null;
};

/**
 * The publicly readable half of a profile — this is what everyone sees on a
 * review, a location or a share sheet.
 *
 * `notification_preferences` is deliberately absent: the profiles SELECT policy
 * is `using (true)`, so any column named here is readable by anyone holding the
 * anon key. It is granted per-column to nobody and comes back through
 * `fetchMyPrivateProfile` instead. Adding it to this select would publish it to
 * the world — see migration 0066_profiles_hide_private_columns.sql.
 */
export async function fetchProfile(client: SupabaseClient, userId: string): Promise<Profile> {
  const { data, error } = await client
    .from("profiles")
    .select("id, username, display_name, bio, avatar_url, theme_preference, locale, role, featured_badges")
    .eq("id", userId)
    .single();
  if (error) throw error;
  return data as Profile;
}

export type PrivateProfile = {
  notification_preferences: NotificationPreferences;
};

/**
 * The signed-in user's own private settings, via a security-definer function
 * scoped to auth.uid(). It takes no user id on purpose — there is no parameter
 * to point at someone else's row.
 */
export async function fetchMyPrivateProfile(client: SupabaseClient): Promise<PrivateProfile> {
  const { data, error } = await client.rpc("my_private_profile");
  if (error) throw error;

  const row = (data ?? [])[0] as PrivateProfile | undefined;
  return {
    notification_preferences: row?.notification_preferences ?? DEFAULT_NOTIFICATION_PREFERENCES,
  };
}

export type ProfileUpdate = Partial<{
  username: string | null;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  theme_preference: ThemePreference;
  locale: string;
  notification_preferences: NotificationPreferences;
}>;

export async function updateProfile(
  client: SupabaseClient,
  userId: string,
  updates: ProfileUpdate
): Promise<void> {
  const { error } = await client.from("profiles").update(updates).eq("id", userId);
  if (error) throw error;
}

/** Saves the badges shown on your own picture (0188). At most three. */
export async function setFeaturedBadges(client: SupabaseClient, keys: string[]): Promise<string[]> {
  const { data, error } = await client.rpc("set_featured_badges", { p_keys: keys });
  if (error) throw error;
  return (data ?? []) as string[];
}

/**
 * Whether someone else already has this exact username. The database's unique
 * key is case-sensitive, so this is too: it answers the same question the save
 * will. Shown as you type ("This name is free"); the save is still the judge.
 */
export async function isUsernameTaken(client: SupabaseClient, username: string, myId: string): Promise<boolean> {
  const { data, error } = await client.from("profiles").select("id").eq("username", username).neq("id", myId).limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}
