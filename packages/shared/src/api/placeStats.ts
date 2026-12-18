import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * Per-place daily counts (migration 0180).
 *
 * Collected long before anyone is shown them: organisation accounts are meant
 * to be a paid service whose main value is "how is my place doing", and a view
 * nobody counted can never be counted afterwards. Totals only — nothing about
 * who looked.
 */

export type PlaceEvent = "app_view" | "web_view" | "directions" | "website" | "phone";

/**
 * Count one view or tap. Never throws and never waits on anything a person can
 * see: a lost count is a slightly low number, a thrown one would be a broken
 * button.
 *
 * The database ignores the owner and creator of the place, private events and
 * unknown event names, so callers need not filter those.
 */
export function recordPlaceEvent(
  client: SupabaseClient,
  locationId: string,
  event: PlaceEvent
): Promise<void> {
  return Promise.resolve(
    client.rpc("record_location_event", { p_location_id: locationId, p_event: event })
  ).then(
    () => undefined,
    () => undefined
  );
}

export type PlaceStatsDay = {
  day: string;
  app_views: number;
  web_views: number;
  directions: number;
  website_taps: number;
  phone_taps: number;
};

export type PlaceStatsTotals = {
  views: number;
  app_views: number;
  web_views: number;
  directions: number;
  website_taps: number;
  phone_taps: number;
};

/**
 * One row per day, oldest first, every day present (zeros included). Throws for
 * anyone who is not an admin or the place's verified owner — callers decide
 * whether to show anything at all before asking.
 */
export async function fetchPlaceStats(
  client: SupabaseClient,
  locationId: string,
  days = 30
): Promise<PlaceStatsDay[]> {
  const { data, error } = await client.rpc("location_stats", {
    p_location_id: locationId,
    p_days: days,
  });
  if (error) throw error;
  return (data ?? []) as PlaceStatsDay[];
}

export function totalPlaceStats(rows: PlaceStatsDay[]): PlaceStatsTotals {
  const t: PlaceStatsTotals = { views: 0, app_views: 0, web_views: 0, directions: 0, website_taps: 0, phone_taps: 0 };
  for (const r of rows) {
    t.app_views += r.app_views;
    t.web_views += r.web_views;
    t.directions += r.directions;
    t.website_taps += r.website_taps;
    t.phone_taps += r.phone_taps;
  }
  t.views = t.app_views + t.web_views;
  return t;
}
