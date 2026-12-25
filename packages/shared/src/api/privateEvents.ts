import type { SupabaseClient } from "@supabase/supabase-js";

import type { Rsvp } from "./redesign";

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
  /** Host only: who invited them, when it was a guest rather than the host (0173). */
  invitedBy?: string | null;
  /** 'invited' = asked to co-host, not yet answered (0176). Guests only ever see 'accepted'. */
  cohost?: "invited" | "accepted" | null;
  /** Host only: the invitation to pass to inviteCohost / removeCohost. */
  cohostShareId?: string | null;
  /** Their answer (0196); null is "no answer yet". */
  rsvp?: Rsvp | null;
};

export type EventGuests = {
  isHost: boolean;
  /** An accepted co-host: sees and manages the list like the host, minus the switches and co-hosts (0176). */
  isCohost: boolean;
  /** The caller's own co-host state; 'invited' means they have an answer to give. */
  myCohost: "invited" | "accepted" | null;
  /** The caller's own answer and the note sent with their invitation (0196). */
  myRsvp?: Rsvp | null;
  myNote?: string | null;
  guestsSeeList: boolean;
  /** The host's second switch (0173): guests may invite more people. */
  guestsCanInvite: boolean;
  publishAt: string | null;
  host: { username: string | null } | null;
  /** Guest only: who invited the caller — the host, or a guest who was allowed to. */
  invitedBy: string | null;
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
 * Host only: whether guests may invite more people (0173). Inviting is then
 * the same shareLocation a host uses; the database decides who may.
 */
export async function setGuestsCanInvite(
  client: SupabaseClient,
  locationId: string,
  allowed: boolean
): Promise<void> {
  const { error } = await client.rpc("set_guests_can_invite", { event: locationId, allowed });
  if (error) throw error;
}

/*
 * Co-hosts (0176). The host asks someone already invited; they answer on the
 * event's page. Every rule — host only, private only, never another co-host's
 * row — is in the database; these are thin calls.
 */

/** Host only: ask a guest to co-host. */
export async function inviteCohost(client: SupabaseClient, shareId: string): Promise<void> {
  const { error } = await client.rpc("invite_cohost", { share: shareId });
  if (error) throw error;
}

/** The person asked: accept, or decline and stay an ordinary guest. */
export async function respondToCohostInvite(
  client: SupabaseClient,
  locationId: string,
  accept: boolean
): Promise<void> {
  const { error } = await client.rpc("respond_to_cohost_invite", { event: locationId, accept });
  if (error) throw error;
}

/** Host only: a co-host, or an unanswered ask, goes back to being a guest. */
export async function removeCohost(client: SupabaseClient, shareId: string): Promise<void> {
  const { error } = await client.rpc("remove_cohost", { share: shareId });
  if (error) throw error;
}

/** Whether the signed-in user co-hosts this event — for screens that gate editing on it. */
export async function isEventCohost(client: SupabaseClient, locationId: string): Promise<boolean> {
  const { data, error } = await client.rpc("is_event_cohost", { loc: locationId });
  if (error) throw error;
  return data === true;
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
