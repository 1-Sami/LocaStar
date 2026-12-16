import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * Inviting someone to become a Superuser, and answering (0169).
 *
 * Every rule lives in the database functions; these are the calls. An Admin
 * invites and may withdraw; the invited person accepts or declines. Setting a
 * role directly with setUserRole still works for Admins — this is the polite
 * way in, not the only one.
 */

export type RoleInvitationStatus = "pending" | "accepted" | "declined" | "withdrawn";

export type RoleInvitation = {
  id: string;
  userId: string;
  role: "superuser";
  status: RoleInvitationStatus;
  createdAt: string;
};

type Row = { id: string; user_id: string; role: "superuser"; status: RoleInvitationStatus; created_at: string };

const toInvitation = (row: Row): RoleInvitation => ({
  id: row.id,
  userId: row.user_id,
  role: row.role,
  status: row.status,
  createdAt: row.created_at,
});

/**
 * Admin: invite, then ask for the email.
 *
 * The invitation exists — with its in-app notification and push — the moment
 * the first call returns. The email is a courtesy on top, so its failure is
 * reported, not thrown: `emailed: false` means "invited, but no mail went".
 */
export async function inviteToSuperuser(
  client: SupabaseClient,
  userId: string
): Promise<{ invitationId: string; emailed: boolean }> {
  const { data, error } = await client.rpc("invite_to_superuser", { target: userId });
  if (error) throw error;
  const invitationId = data as string;
  const mail = await client.functions
    .invoke("send-role-invitation", { body: { invitationId } })
    .catch(() => null);
  const emailed = Boolean(mail && !mail.error && (mail.data as { sent?: boolean } | null)?.sent);
  return { invitationId, emailed };
}

/** Admin: take back an invitation nobody has answered. */
export async function withdrawRoleInvitation(client: SupabaseClient, invitationId: string): Promise<void> {
  const { error } = await client.rpc("withdraw_role_invitation", { invitation: invitationId });
  if (error) throw error;
}

/** The invited person answers. */
export async function respondToRoleInvitation(
  client: SupabaseClient,
  invitationId: string,
  accept: boolean
): Promise<RoleInvitationStatus> {
  const { data, error } = await client.rpc("respond_to_role_invitation", { invitation: invitationId, accept });
  if (error) throw error;
  return data as RoleInvitationStatus;
}

/** Admin: the open invitations, keyed by the person invited. */
export async function fetchPendingRoleInvitations(client: SupabaseClient): Promise<Map<string, RoleInvitation>> {
  const { data, error } = await client
    .from("role_invitations")
    .select("id, user_id, role, status, created_at")
    .eq("status", "pending");
  if (error) throw error;
  return new Map(((data ?? []) as Row[]).map((row) => [row.user_id, toInvitation(row)]));
}

/** The signed-in person's own open invitation, if they have one. */
export async function fetchMyPendingRoleInvitation(
  client: SupabaseClient,
  userId: string
): Promise<RoleInvitation | null> {
  const { data, error } = await client
    .from("role_invitations")
    .select("id, user_id, role, status, created_at")
    .eq("user_id", userId)
    .eq("status", "pending")
    .maybeSingle();
  if (error) throw error;
  return data ? toInvitation(data as Row) : null;
}
