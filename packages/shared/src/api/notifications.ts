import type { SupabaseClient } from "@supabase/supabase-js";

export type ShareNotificationPayload = {
  location_id: string;
  location_name: string | null;
  sender_name: string;
  note: string | null;
};

export type ListShareNotificationPayload = {
  list_id: string;
  list_name: string | null;
  sender_name: string;
};

export type RoleGrantedNotificationPayload = {
  role: string;
};

/**
 * An Admin asking someone to become a Superuser (0169). Answered through
 * respondToRoleInvitation, after which the database deletes this row — an
 * invitation that has been answered is not something to keep reading.
 */
export type RoleInviteNotificationPayload = {
  invitation_id: string;
  role: "superuser";
  sender_name: string;
};

/**
 * The host of a private event asking a guest to co-host (0176). Answered on
 * the event's own page, so it carries what is needed to open it.
 */
export type CohostInviteNotificationPayload = {
  location_id: string;
  location_name: string | null;
  sender_name: string;
};

export type FriendNotificationPayload = {
  friendship_id: string;
  /** The other person: who sent the request, or who accepted it. */
  sender_name: string;
};

/**
 * Written by claim_activity_reminders alongside the push, so the reminder
 * survives being swiped away or arriving on a phone you don't pick up.
 */
export type ActivityReminderNotificationPayload = {
  location_id: string;
  location_name: string | null;
  starts_at: string;
  /**
   * Which reminder this is: the heads-up the day before it starts, or the one
   * on the final morning of something that runs for several days.
   *
   * Optional because rows written before the last-day reminder existed carry no
   * kind at all, and they should keep reading as what they were.
   */
  kind?: 'start' | 'last_day' | 'start_ask' | 'same_day';
};

/*
 * The redesign's notifications (0192–0194), each written by the database
 * function named beside it. Only sent once the redesign switch is on.
 */

/** cancel_event, or hand_over_private_events when no co-host is left. */
export type EventCancelledNotificationPayload = {
  location_id?: string;
  location_name: string | null;
  private: boolean;
  reason: string | null;
};

/** notify_event_changed: the date or the address moved. */
export type EventChangedNotificationPayload = {
  location_id: string;
  location_name: string | null;
  what: ("date" | "address")[];
};

/** hand_over_private_events: the host deleted their account and you co-hosted longest. */
export type EventHandedOverNotificationPayload = { location_id: string; location_name: string | null };

/** notify_list_lost: a list you had saved or been sent was made private or deleted. */
export type ListLostNotificationPayload = { list_name: string | null };

/** mark_report_fixed. */
export type ReportFixedNotificationPayload = { location_id: string; location_name: string | null };

/**
 * credit_right_report (0205): a report ended in Remove or Warn and paid its
 * points. One text for both, so it never says that somebody was warned. No
 * place for a list report.
 */
export type ReportUpheldNotificationPayload = { location_id: string | null; location_name: string | null };

/** clear_answered_claim_notes: an admin answered your claim. */
export type ClaimAnsweredNotificationPayload = {
  location_id: string;
  location_name: string | null;
  approved: boolean;
  answer: string | null;
};

/** answer_ban_appeal. */
export type AppealAnsweredNotificationPayload = { accepted: boolean; answer: string | null };

/** notify_ban_suggestion_answered: what the admins did with an ambassador's suggestion. */
export type BanSuggestionAnsweredNotificationPayload = { username: string | null; banned: boolean };

export type Notification =
  | {
      id: string;
      type: "share";
      payload: ShareNotificationPayload;
      readAt: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: "list_share";
      payload: ListShareNotificationPayload;
      readAt: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: "role_granted";
      payload: RoleGrantedNotificationPayload;
      readAt: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: "role_invite";
      payload: RoleInviteNotificationPayload;
      readAt: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: "cohost_invite";
      payload: CohostInviteNotificationPayload;
      readAt: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: "friend_request";
      payload: FriendNotificationPayload;
      readAt: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: "friend_accepted";
      payload: FriendNotificationPayload;
      readAt: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: "activity_reminder";
      payload: ActivityReminderNotificationPayload;
      readAt: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: "event_cancelled";
      payload: EventCancelledNotificationPayload;
      readAt: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: "event_changed";
      payload: EventChangedNotificationPayload;
      readAt: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: "event_handed_over";
      payload: EventHandedOverNotificationPayload;
      readAt: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: "list_lost";
      payload: ListLostNotificationPayload;
      readAt: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: "report_fixed";
      payload: ReportFixedNotificationPayload;
      readAt: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: "report_upheld";
      payload: ReportUpheldNotificationPayload;
      readAt: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: "claim_answered";
      payload: ClaimAnsweredNotificationPayload;
      readAt: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: "appeal_answered";
      payload: AppealAnsweredNotificationPayload;
      readAt: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: "ban_suggestion_answered";
      payload: BanSuggestionAnsweredNotificationPayload;
      readAt: string | null;
      createdAt: string;
    };

type NotificationRow = {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
};

export async function fetchNotifications(client: SupabaseClient, userId: string): Promise<Notification[]> {
  const { data, error } = await client
    .from("notifications")
    .select("id, type, payload, read_at, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw error;

  return ((data ?? []) as NotificationRow[]).map((row) => ({
    id: row.id,
    type: row.type,
    payload: row.payload,
    readAt: row.read_at,
    createdAt: row.created_at,
  })) as Notification[];
}

export async function fetchUnreadNotificationCount(client: SupabaseClient, userId: string): Promise<number> {
  const { count, error } = await client
    .from("notifications")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("read_at", null);
  if (error) throw error;
  return count ?? 0;
}

export async function markNotificationRead(client: SupabaseClient, notificationId: string): Promise<void> {
  const { error } = await client
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", notificationId);
  if (error) throw error;
}

export async function markAllNotificationsRead(client: SupabaseClient, userId: string): Promise<void> {
  const { error } = await client
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", userId)
    .is("read_at", null);
  if (error) throw error;
}

export async function deleteNotification(client: SupabaseClient, notificationId: string): Promise<void> {
  const { error } = await client.from("notifications").delete().eq("id", notificationId);
  if (error) throw error;
}

/**
 * Clears the whole list at once, rather than one tap per row.
 *
 * Scoped by user_id even though RLS already restricts the table to the caller:
 * an unfiltered `delete()` is one policy mistake away from clearing everyone's
 * notifications, and PostgREST is happy to issue it.
 */
export async function deleteAllNotifications(client: SupabaseClient, userId: string): Promise<void> {
  const { error } = await client.from("notifications").delete().eq("user_id", userId);
  if (error) throw error;
}
