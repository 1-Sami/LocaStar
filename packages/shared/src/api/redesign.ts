import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * The calls the redesigned app makes that 1.3.x never did (migrations
 * 0190–0195). Each is a thin wrapper over one database function, because the
 * rules live there and are proved there with rolled-back probes; nothing here
 * decides anything.
 *
 * Errors are thrown as Supabase returns them. The database raises plain
 * sentences ("The event has started", "Someone else has it") with SQLSTATE
 * codes, and screens show the sentence or map the code.
 */

// Events --------------------------------------------------------------------

export type Rsvp = "coming" | "cant";

/** "I'm coming" / "I can't come". Refused once the event has started or is cancelled. */
/**
 * Whether the redesign's rules are switched on (the 'redesign' flag, 0190).
 * For the website, which has to say what the database will do: after release
 * a creator's edit to a place older than 48 hours is quietly reverted (0199).
 */
export async function isRedesignLive(client: SupabaseClient): Promise<boolean> {
  const { data, error } = await client.rpc("redesign_live");
  if (error) throw error;
  return data === true;
}

export async function setRsvp(client: SupabaseClient, eventId: string, answer: Rsvp | null): Promise<void> {
  const { error } = await client.rpc("set_rsvp", { event: eventId, answer });
  if (error) throw error;
}

/**
 * Cancels an event for good. Only the host of a private event; the creator or
 * the organisation's staff of a public one. Returns when the page goes away.
 */
export async function cancelEvent(client: SupabaseClient, eventId: string, reason: string | null): Promise<string> {
  const { data, error } = await client.rpc("cancel_event", { event: eventId, reason });
  if (error) throw error;
  return data as string;
}

// Moderation ------------------------------------------------------------------

export type RemovalReason = "does_not_exist" | "breaks_rules" | "other";

/**
 * Admins and ambassadors remove a place or event, saying why. "other" needs a
 * note. "does_not_exist" gives points to everyone whose report was open on it.
 */
export async function removeLocationWithReason(
  client: SupabaseClient,
  locationId: string,
  reason: RemovalReason,
  note: string | null
): Promise<void> {
  const { error } = await client.rpc("remove_location", { p_location: locationId, p_reason: reason, p_note: note });
  if (error) throw error;
}

/** Admins only, within the 30 days before the purge. */
export async function restoreLocation(client: SupabaseClient, locationId: string): Promise<void> {
  const { error } = await client.rpc("restore_location", { p_location: locationId });
  if (error) throw error;
}

export async function removeList(client: SupabaseClient, listId: string, note: string | null): Promise<void> {
  const { error } = await client.rpc("remove_list", { p_list: listId, p_note: note });
  if (error) throw error;
}

/** Admins only, within 30 days. */
export async function restoreList(client: SupabaseClient, listId: string): Promise<void> {
  const { error } = await client.rpc("restore_list", { p_list: listId });
  if (error) throw error;
}

/** A report about wrong information, corrected: the reporter is told and gets the points. */
export async function markReportFixed(client: SupabaseClient, reportId: string, note: string | null): Promise<void> {
  const { error } = await client.rpc("mark_report_fixed", { p_report: reportId, p_note: note });
  if (error) throw error;
}

// Appeals -----------------------------------------------------------------------

export type BanAppeal = {
  id: string;
  banId: string;
  userId: string;
  message: string;
  status: "pending" | "accepted" | "rejected";
  answer: string | null;
  createdAt: string;
  answeredAt: string | null;
};

type AppealRow = {
  id: string;
  ban_id: string;
  user_id: string;
  message: string;
  status: BanAppeal["status"];
  answer: string | null;
  created_at: string;
  answered_at: string | null;
};

function mapAppeal(row: AppealRow): BanAppeal {
  return {
    id: row.id,
    banId: row.ban_id,
    userId: row.user_id,
    message: row.message,
    status: row.status,
    answer: row.answer,
    createdAt: row.created_at,
    answeredAt: row.answered_at,
  };
}

// answered_by is never selected: only admins may see who did what (0187), and
// the column is not granted to the API at all.
const APPEAL_COLUMNS = "id, ban_id, user_id, message, status, answer, created_at, answered_at";

/** One open appeal per restriction; a second is refused. */
export async function submitBanAppeal(client: SupabaseClient, message: string): Promise<string> {
  const { data, error } = await client.rpc("submit_ban_appeal", { p_message: message });
  if (error) throw error;
  return data as string;
}

/** The caller's own appeals, newest first. */
export async function fetchMyBanAppeals(client: SupabaseClient, userId: string): Promise<BanAppeal[]> {
  const { data, error } = await client
    .from("ban_appeals")
    .select(APPEAL_COLUMNS)
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as AppealRow[]).map(mapAppeal);
}

/** Admins: appeals waiting for an answer, oldest first. */
export async function fetchOpenBanAppeals(client: SupabaseClient): Promise<BanAppeal[]> {
  const { data, error } = await client
    .from("ban_appeals")
    .select(APPEAL_COLUMNS)
    .eq("status", "pending")
    .order("created_at", { ascending: true });
  if (error) throw error;
  return ((data ?? []) as AppealRow[]).map(mapAppeal);
}

/** Admins. Accepting lifts the restriction; either way the person is told. */
export async function answerBanAppeal(
  client: SupabaseClient,
  appealId: string,
  accept: boolean,
  answer: string | null
): Promise<void> {
  const { error } = await client.rpc("answer_ban_appeal", { p_appeal: appealId, p_accept: accept, p_answer: answer });
  if (error) throw error;
}

// Feedback hand-off ---------------------------------------------------------------

/** Admins: to one ambassador (personId), or to all of them (null). */
export async function routeFeedback(client: SupabaseClient, feedbackId: string, personId: string | null): Promise<void> {
  const { error } = await client.rpc("route_feedback", { p_feedback: feedbackId, p_person: personId });
  if (error) throw error;
}

/** Ambassadors: take it for 24 hours. Returns when the hold ends. */
export async function takeFeedback(client: SupabaseClient, feedbackId: string): Promise<string> {
  const { data, error } = await client.rpc("take_feedback", { p_feedback: feedbackId });
  if (error) throw error;
  return data as string;
}

export async function giveBackFeedback(client: SupabaseClient, feedbackId: string): Promise<void> {
  const { error } = await client.rpc("give_back_feedback", { p_feedback: feedbackId });
  if (error) throw error;
}

/** "Use this when an admin has to decide." The note is required. */
export async function sendFeedbackToAdmin(client: SupabaseClient, feedbackId: string, note: string): Promise<void> {
  const { error } = await client.rpc("send_feedback_to_admin", { p_feedback: feedbackId, p_note: note });
  if (error) throw error;
}

// Home ------------------------------------------------------------------------------

export type TopPlace = {
  id: string;
  name: string;
  avgRating: number;
  reviewCount: number;
};

/**
 * Top 10 in a town. Empty when fewer than five places have two reviews or
 * more — Home hides the section then, rather than showing a thin list.
 */
export async function fetchTopPlacesInTown(client: SupabaseClient, town: string): Promise<TopPlace[]> {
  const { data, error } = await client.rpc("top_places_in_town", { p_city: town, p_limit: 10 });
  if (error) throw error;
  return ((data ?? []) as { id: string; name: string; avg_rating: number; review_count: number }[]).map((row) => ({
    id: row.id,
    name: row.name,
    avgRating: Number(row.avg_rating),
    reviewCount: row.review_count,
  }));
}

export type WeeklyPick = {
  id: string;
  locationId: string;
  startsOn: string;
  endsOn: string;
  /** A paid pick must say "Ad". */
  isAd: boolean;
};

/** This week's pick, if an admin chose one on the website. */
export async function fetchWeeklyPick(client: SupabaseClient, today: string): Promise<WeeklyPick | null> {
  const { data, error } = await client
    .from("weekly_picks")
    .select("id, location_id, starts_on, ends_on, is_ad")
    .lte("starts_on", today)
    .gte("ends_on", today)
    .order("starts_on", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as { id: string; location_id: string; starts_on: string; ends_on: string; is_ad: boolean };
  return { id: row.id, locationId: row.location_id, startsOn: row.starts_on, endsOn: row.ends_on, isAd: row.is_ad };
}

// Badges ------------------------------------------------------------------------------

/** What my_achievement_counts_v2() returns (0195), the 37 badges' raw material. */
export type AchievementCountsV2 = {
  placesAdded: number;
  eventsAdded: number;
  firstPhotos: number;
  /** At most three per place: the points rule. */
  extraPhotos: number;
  /** Every photo, uncapped: the Photographer badges. */
  photos: number;
  reviews: number;
  firstReviews: number;
  reviewsWithPhoto: number;
  reportsFixed: number;
  towns: number;
  bestTown: number;
  bestCategory: number;
  groups: Partial<Record<"sport" | "nature" | "family" | "water" | "culture" | "action", number>>;
  maxBookmarksOnMyPlace: number;
  publicLists: number;
  maxListLikes: number;
  reviewLikes: number;
  shares: number;
  springContributions: number;
  summerContributions: number;
  autumnContributions: number;
  winterContributions: number;
  longestWeekStreak: number;
  memberSince: string | null;
};

export async function fetchMyAchievementCountsV2(client: SupabaseClient): Promise<AchievementCountsV2 | null> {
  const { data, error } = await client.rpc("my_achievement_counts_v2");
  if (error) throw error;
  return (data as AchievementCountsV2 | null) ?? null;
}
