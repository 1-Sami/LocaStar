import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * The guest list of a private event (0171).
 *
 * Inviting is still shareLocation and removing someone is still deleteShare —
 * an invitation to a private event *is* a share; the database now holds its
 * notification until the publish date and refuses a second one to the same
 * person. What is new is asking who is invited, which goes through
 * event_guests() so the host's "guests can see the list" switch and every
 * block between guests are applied in one place, not in each screen.
 */

export type EventGuest = {
  userId: string;
  username: string | null;
  /** Host only: the invitation, so it can be removed. */
  shareId?: string;
  /** Host only: still waiting for the publish date, nothing sent yet. */
  held?: boolean;
};

export type EventGuests = {
  isHost: boolean;
  guestsSeeList: boolean;
  publishAt: string | null;
  host: { username: string | null } | null;
  count: number;
  /** Everyone for the host; for a guest only when the host allows it, else null. */
  guests: EventGuest[] | null;
};

/** Null when the caller is neither the host nor invited, or the event is not private. */
export async function fetchEventGuests(client: SupabaseClient, locationId: string): Promise<EventGuests | null> {
  const { data, error } = await client.rpc("event_guests", { event: locationId });
  if (error) throw error;
  return (data as EventGuests | null) ?? null;
}

/** Host only: whether the people invited can see each other. */
export async function setGuestListVisible(
  client: SupabaseClient,
  locationId: string,
  visible: boolean
): Promise<void> {
  const { error } = await client.rpc("set_guest_list_visible", { event: locationId, visible });
  if (error) throw error;
}

/**
 * A guest leaves: their invitation goes, and with it their access and its
 * notification. The event itself is untouched.
 */
export async function leavePrivateEvent(client: SupabaseClient, locationId: string, userId: string): Promise<void> {
  const { error } = await client
    .from("location_shares")
    .delete()
    .eq("location_id", locationId)
    .eq("recipient_id", userId);
  if (error) throw error;
}
