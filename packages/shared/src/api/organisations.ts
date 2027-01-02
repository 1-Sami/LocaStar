import type { SupabaseClient } from "@supabase/supabase-js";
import { coverPhotoPath } from "./saves";

/*
 * Organisation accounts (migration 0182).
 *
 * The public half — an organisation's name, page and places — is readable by
 * anyone. Plans and member lists are not: plan columns are outside the table's
 * column grant, and members are visible only to each other and to admins.
 * Every write goes through a database function that checks who is asking, so
 * nothing here needs to.
 */

export type OrganisationKind = "kommun" | "company" | "association" | "other";
// Active or Ended, nothing else, and never on a date (0210). Still called
// "plan" because the column is, and the app on phones reads it.
export type OrganisationPlan = "active" | "ended";
export type OrganisationRole = "admin" | "staff";

/** What anyone may see. */
export type Organisation = {
  id: string;
  slug: string;
  name: string;
  kind: OrganisationKind;
  kommun_code: string | null;
  description: string | null;
  website: string | null;
  logo_path: string | null;
  created_at: string;
};

const PUBLIC_COLUMNS = "id, slug, name, kind, kommun_code, description, website, logo_path, created_at";

export type MyOrganisation = {
  id: string;
  slug: string;
  name: string;
  kind: OrganisationKind;
  role: OrganisationRole;
  plan: OrganisationPlan;
  plan_until: string | null;
  place_count: number;
};

export type AdminOrganisation = {
  id: string;
  slug: string;
  name: string;
  kind: OrganisationKind;
  kommun_code: string | null;
  plan: OrganisationPlan;
  plan_until: string | null;
  created_at: string;
  member_count: number;
  place_count: number;
};

export type OrganisationMember = {
  user_id: string;
  username: string | null;
  avatar_url?: string | null;
  role: OrganisationRole;
  created_at: string;
  removed_at: string | null;
  /** Null while an invitation waits for an answer (0183). */
  accepted_at: string | null;
};

/** A place, as an organisation page or the admin tick list shows it. */
export type OrganisationPlace = {
  id: string;
  name: string;
  kind: "place" | "activity";
  city: string | null;
  status: string;
  avg_rating: number | null;
  review_count: number;
  organisation_id: string | null;
  starts_at: string | null;
  category_slug: string | null;
  category_name: string | null;
  /** The rest only from fetchOrganisationPlaces, for the cards on the public page. */
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  expires_at?: string | null;
  temporarily_closed?: boolean;
  closed_until?: string | null;
  cover_photo_path?: string | null;
};

const PLACE_COLUMNS =
  "id, name, kind, city, status, avg_rating, review_count, organisation_id, starts_at, location_categories(categories(slug, name))";

/*
 * The public page draws cards with a photo, so it asks for more than the admin
 * tick list, which can run to thousands of rows. location_photos comes with its
 * hidden and removed stamps and is filtered in the query: RLS only asks whether
 * the place is visible, so a reported photo would otherwise be the thumbnail.
 */
const CARD_COLUMNS =
  PLACE_COLUMNS +
  ", address, lat, lng, expires_at, temporarily_closed, closed_until, location_photos(storage_path, created_at, hidden_at, removed_at)";

type PlaceRow = Omit<OrganisationPlace, "category_slug" | "category_name" | "cover_photo_path"> & {
  location_categories: { categories: { slug: string; name: string } | null }[] | null;
  location_photos?: { storage_path: string; created_at: string }[] | null;
};

function toPlace(row: PlaceRow): OrganisationPlace {
  const { location_categories, location_photos, ...rest } = row;
  const first = location_categories?.[0]?.categories ?? null;
  return {
    ...rest,
    category_slug: first?.slug ?? null,
    category_name: first?.name ?? null,
    ...(location_photos !== undefined ? { cover_photo_path: coverPhotoPath(location_photos) } : {}),
  };
}

/**
 * The address-safe form of a name: "Huddinge kommun" → "huddinge-kommun".
 * Swedish letters fold to their plain forms rather than vanishing, so
 * "Göteborgs Stad" keeps its o.
 */
export function organisationSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[åä]/g, "a")
    .replace(/ö/g, "o")
    .replace(/é/g, "e")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export async function fetchOrganisationBySlug(
  client: SupabaseClient,
  slug: string
): Promise<Organisation | null> {
  const { data, error } = await client
    .from("organisations")
    .select(PUBLIC_COLUMNS)
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw error;
  return (data as Organisation | null) ?? null;
}

export async function fetchOrganisationById(
  client: SupabaseClient,
  id: string
): Promise<Organisation | null> {
  const { data, error } = await client
    .from("organisations")
    .select(PUBLIC_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return (data as Organisation | null) ?? null;
}

/** The public places an organisation manages, upcoming and current first. */
export async function fetchOrganisationPlaces(
  client: SupabaseClient,
  organisationId: string,
  /** false for the organisation's own dashboard: RLS alone decides, so private ones it may see come too. */
  publicOnly = true
): Promise<OrganisationPlace[]> {
  let query = client.from("locations").select(CARD_COLUMNS).eq("organisation_id", organisationId);
  if (publicOnly) query = query.eq("visibility", "public");
  const { data, error } = await query
    .is("removed_at", null)
    .is("location_photos.hidden_at", null)
    .is("location_photos.removed_at", null)
    .order("name", { ascending: true })
    .limit(5000);
  if (error) throw error;
  return ((data ?? []) as unknown as PlaceRow[]).map(toPlace);
}

export async function fetchMyOrganisations(client: SupabaseClient): Promise<MyOrganisation[]> {
  const { data, error } = await client.rpc("my_organisations");
  if (error) throw error;
  return ((data ?? []) as MyOrganisation[]).map((o) => ({ ...o, place_count: Number(o.place_count) }));
}

/** Members, current and former; only members and admins get any rows. */
export async function fetchOrganisationMembers(
  client: SupabaseClient,
  organisationId: string
): Promise<OrganisationMember[]> {
  const { data, error } = await client
    .from("organisation_members")
    .select("user_id, role, created_at, removed_at, accepted_at, profile:profiles!organisation_members_user_id_fkey(username, avatar_url)")
    .eq("organisation_id", organisationId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return ((data ?? []) as unknown as {
    user_id: string;
    role: OrganisationRole;
    created_at: string;
    removed_at: string | null;
    accepted_at: string | null;
    profile: { username: string | null; avatar_url: string | null } | null;
  }[]).map((m) => ({
    user_id: m.user_id,
    username: m.profile?.username ?? null,
    avatar_url: m.profile?.avatar_url ?? null,
    role: m.role,
    created_at: m.created_at,
    removed_at: m.removed_at,
    accepted_at: m.accepted_at,
  }));
}

// ---------------------------------------------------------------------------
// LocaStar admins only — the database refuses everyone else.
// ---------------------------------------------------------------------------

export async function adminListOrganisations(client: SupabaseClient): Promise<AdminOrganisation[]> {
  const { data, error } = await client.rpc("admin_list_organisations");
  if (error) throw error;
  return ((data ?? []) as AdminOrganisation[]).map((o) => ({
    ...o,
    member_count: Number(o.member_count),
    place_count: Number(o.place_count),
  }));
}

export async function adminCreateOrganisation(
  client: SupabaseClient,
  input: { name: string; slug: string; kind: OrganisationKind; kommunCode: string | null; adminUserId: string }
): Promise<string> {
  const { data, error } = await client.rpc("admin_create_organisation", {
    p_name: input.name,
    p_slug: input.slug,
    p_kind: input.kind,
    p_kommun_code: input.kommunCode,
    p_admin_user_id: input.adminUserId,
  });
  if (error) throw error;
  return data as string;
}

export async function adminSetOrganisationPlan(
  client: SupabaseClient,
  organisationId: string,
  plan: OrganisationPlan
): Promise<void> {
  const { error } = await client.rpc("admin_set_organisation_plan", {
    p_org: organisationId,
    p_plan: plan,
    p_until: null,
  });
  if (error) throw error;
}

export async function adminSetOrganisationMember(
  client: SupabaseClient,
  organisationId: string,
  userId: string,
  role: OrganisationRole
): Promise<void> {
  const { error } = await client.rpc("admin_set_organisation_member", {
    p_org: organisationId,
    p_user_id: userId,
    p_role: role,
  });
  if (error) throw error;
}

export async function adminEndOrganisationMembership(
  client: SupabaseClient,
  organisationId: string,
  userId: string
): Promise<void> {
  const { error } = await client.rpc("admin_end_organisation_membership", {
    p_org: organisationId,
    p_user_id: userId,
  });
  if (error) throw error;
}

/** Returns how many moved; places another organisation manages are skipped. */
export async function adminAssignOrganisationPlaces(
  client: SupabaseClient,
  organisationId: string,
  locationIds: string[]
): Promise<number> {
  if (locationIds.length === 0) return 0;
  const { data, error } = await client.rpc("admin_assign_organisation_places", {
    p_org: organisationId,
    p_location_ids: locationIds,
  });
  if (error) throw error;
  return Number(data ?? 0);
}

export async function adminReleaseOrganisationPlaces(
  client: SupabaseClient,
  organisationId: string,
  locationIds: string[]
): Promise<number> {
  if (locationIds.length === 0) return 0;
  const { data, error } = await client.rpc("admin_release_organisation_places", {
    p_org: organisationId,
    p_location_ids: locationIds,
  });
  if (error) throw error;
  return Number(data ?? 0);
}

/**
 * Every public place in a kommun — the list an organisation ticks at
 * onboarding. organisation_id tells the caller which are already someone's.
 */
export async function fetchKommunPlacesForOnboarding(
  client: SupabaseClient,
  kommunCode: string
): Promise<OrganisationPlace[]> {
  const { data, error } = await client
    .from("locations")
    .select(PLACE_COLUMNS)
    .eq("kommun_code", kommunCode)
    .eq("visibility", "public")
    .eq("status", "active")
    .is("removed_at", null)
    .order("name", { ascending: true })
    .limit(5000);
  if (error) throw error;
  return ((data ?? []) as unknown as PlaceRow[]).map(toPlace);
}

/** An account by its exact username, any letter case — for adding members. */
export async function findAccountByUsername(
  client: SupabaseClient,
  username: string
): Promise<{ id: string; username: string } | null> {
  const name = username.trim().replace(/^@/, "");
  if (!name) return null;
  const { data, error } = await client
    .from("profiles")
    .select("id, username")
    .ilike("username", name.replace(/[\\%_]/g, (c) => `\\${c}`))
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data as { id: string; username: string } | null) ?? null;
}

/**
 * Whether the signed-in person may manage this organisation's places right
 * now — the same question the database asks (org_may_manage), asked only to
 * decide what to draw. False for anyone signed out.
 */
export async function canManageOrganisation(
  client: SupabaseClient,
  organisationId: string
): Promise<boolean> {
  const { data, error } = await client.rpc("org_may_manage", { p_org: organisationId });
  if (error) throw error;
  return data === true;
}

// ---------------------------------------------------------------------------
// The organisation's own dashboard (migration 0183). Each function is refused
// by the database for anyone it is not meant for — staff cannot read the
// activity log, nobody outside sees statistics, and so on.
// ---------------------------------------------------------------------------

export type OrganisationInvitation = {
  organisation_id: string;
  name: string;
  slug: string;
  invited_at: string;
};

export async function fetchMyOrgInvitations(client: SupabaseClient): Promise<OrganisationInvitation[]> {
  const { data, error } = await client.rpc("my_org_invitations");
  if (error) throw error;
  return (data ?? []) as OrganisationInvitation[];
}

export async function respondToOrgInvitation(
  client: SupabaseClient,
  organisationId: string,
  accept: boolean
): Promise<void> {
  const { error } = await client.rpc("org_respond_invitation", { p_org: organisationId, p_accept: accept });
  if (error) throw error;
}

/** "already" when they are a member; otherwise an invitation now waits for them. */
export async function inviteToOrganisation(
  client: SupabaseClient,
  organisationId: string,
  userId: string
): Promise<"invited" | "already"> {
  const { data, error } = await client.rpc("org_invite_member", { p_org: organisationId, p_user_id: userId });
  if (error) throw error;
  return data === "already" ? "already" : "invited";
}

/** Ends a staff membership or withdraws an invitation; staff may also leave. */
export async function endOrganisationMembership(
  client: SupabaseClient,
  organisationId: string,
  userId: string
): Promise<void> {
  const { error } = await client.rpc("org_end_membership", { p_org: organisationId, p_user_id: userId });
  if (error) throw error;
}

export async function updateOrganisationProfile(
  client: SupabaseClient,
  organisationId: string,
  description: string,
  website: string
): Promise<void> {
  const { error } = await client.rpc("org_update_profile", {
    p_org: organisationId,
    p_description: description,
    p_website: website,
  });
  if (error) throw error;
}

export type OrganisationPlaceStats = {
  location_id: string;
  name: string;
  kind: string;
  avg_rating: number | null;
  review_count: number;
  views: number;
  app_views: number;
  web_views: number;
  directions: number;
  website_taps: number;
  phone_taps: number;
};

/** Every place's totals over the last `days`, busiest first. */
export async function fetchOrganisationPlaceStats(
  client: SupabaseClient,
  organisationId: string,
  days = 30
): Promise<OrganisationPlaceStats[]> {
  const { data, error } = await client.rpc("organisation_place_stats", { p_org: organisationId, p_days: days });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    location_id: String(r.location_id),
    name: String(r.name),
    kind: String(r.kind),
    avg_rating: r.avg_rating == null ? null : Number(r.avg_rating),
    review_count: Number(r.review_count ?? 0),
    views: Number(r.views ?? 0),
    app_views: Number(r.app_views ?? 0),
    web_views: Number(r.web_views ?? 0),
    directions: Number(r.directions ?? 0),
    website_taps: Number(r.website_taps ?? 0),
    phone_taps: Number(r.phone_taps ?? 0),
  }));
}

export type OrganisationActivity = {
  created_at: string;
  actor_username: string | null;
  action: "location_edited" | "photo_removal_changed";
  location_id: string;
  location_name: string;
  /** location_edited: { changes: { column: { from, to } } }; photo: { from, to } */
  detail: Record<string, unknown> | null;
};

export async function fetchOrganisationActivity(
  client: SupabaseClient,
  organisationId: string,
  limit = 50
): Promise<OrganisationActivity[]> {
  const { data, error } = await client.rpc("organisation_activity", { p_org: organisationId, p_limit: limit });
  if (error) throw error;
  return (data ?? []) as OrganisationActivity[];
}

export type OrganisationStaffReport = {
  created_at: string;
  reporter_username: string | null;
  kind: "place" | "review";
  reason: string;
  details: string | null;
  status: string;
  location_id: string;
  location_name: string;
};

export async function fetchOrganisationStaffReports(
  client: SupabaseClient,
  organisationId: string,
  limit = 50
): Promise<OrganisationStaffReport[]> {
  const { data, error } = await client.rpc("organisation_staff_reports", { p_org: organisationId, p_limit: limit });
  if (error) throw error;
  return (data ?? []) as OrganisationStaffReport[];
}

export type OrganisationReview = {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  created_at: string;
  location_id: string;
  location_name: string;
  author: string | null;
};

/** The newest visible reviews across the given places — "what people think". */
export async function fetchRecentReviewsFor(
  client: SupabaseClient,
  locationIds: string[],
  limit = 10
): Promise<OrganisationReview[]> {
  if (locationIds.length === 0) return [];
  const { data, error } = await client
    .from("reviews")
    .select("id, rating, title, body, created_at, location_id, locations(name), profiles(username)")
    .in("location_id", locationIds.slice(0, 500))
    .eq("status", "visible")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return ((data ?? []) as unknown as {
    id: string;
    rating: number;
    title: string | null;
    body: string | null;
    created_at: string;
    location_id: string;
    locations: { name: string } | null;
    profiles: { username: string | null } | null;
  }[]).map((r) => ({
    id: r.id,
    rating: r.rating,
    title: r.title,
    body: r.body,
    created_at: r.created_at,
    location_id: r.location_id,
    location_name: r.locations?.name ?? "",
    author: r.profiles?.username ?? null,
  }));
}

/* ---------------------------------------------------------------------------
 * Asking for single places (0184). The organisation's admin asks, a LocaStar
 * admin decides. Being inside a kommun never makes a place the kommun's, so
 * there is no way round the decision.
 * ------------------------------------------------------------------------ */

export type PlaceRequestStatus = "pending" | "approved" | "declined" | "withdrawn";

export type OrganisationPlaceRequest = {
  id: string;
  location_id: string;
  location_name: string;
  city: string | null;
  status: PlaceRequestStatus;
  note: string | null;
  decision_note: string | null;
  created_at: string;
  decided_at: string | null;
  requested_by_username: string | null;
};

export type AdminPlaceRequest = {
  id: string;
  organisation_id: string;
  organisation_name: string;
  organisation_kommun: string | null;
  location_id: string;
  location_name: string;
  city: string | null;
  location_kommun: string | null;
  requested_by_username: string | null;
  note: string | null;
  status: PlaceRequestStatus;
  created_at: string;
  decided_at: string | null;
  decision_note: string | null;
  /** Another organisation already manages it: approving is refused until released. */
  current_organisation_name: string | null;
  /** A person holds a verified single-place claim on it. */
  verified_owner_username: string | null;
  creator_username: string | null;
  /** Other organisations asking for the same place right now. */
  other_pending: number;
};

/** A place as the request search shows it, with whoever manages it now. */
export type RequestablePlace = {
  id: string;
  name: string;
  city: string | null;
  kind: "place" | "activity";
  organisation_id: string | null;
  organisation_name: string | null;
};

/**
 * Public places by name, for an organisation looking for its own. Limited to
 * one kommun when given, since that is how a kommun thinks of its places; a
 * company with places across the country searches without it.
 */
export async function searchPlacesToRequest(
  client: SupabaseClient,
  query: string,
  kommunCode: string | null,
  limit = 50
): Promise<RequestablePlace[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  let request = client
    .from("locations")
    .select("id, name, city, kind, organisation_id, organisation:organisations!locations_organisation_id_fkey(name)")
    .eq("visibility", "public")
    .eq("status", "active")
    .ilike("name", `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
    .order("name", { ascending: true })
    .limit(limit);
  if (kommunCode) request = request.eq("kommun_code", kommunCode);
  const { data, error } = await request;
  if (error) throw error;
  return ((data ?? []) as unknown as (Omit<RequestablePlace, "organisation_name"> & {
    organisation: { name: string } | null;
  })[]).map(({ organisation, ...rest }) => ({ ...rest, organisation_name: organisation?.name ?? null }));
}

/** Returns how many requests were created; ones already waiting are skipped. */
export async function requestOrganisationPlaces(
  client: SupabaseClient,
  organisationId: string,
  locationIds: string[],
  note: string
): Promise<number> {
  const { data, error } = await client.rpc("org_request_places", {
    p_org: organisationId,
    p_location_ids: locationIds,
    p_note: note,
  });
  if (error) throw error;
  return Number(data ?? 0);
}

export async function withdrawOrganisationPlaceRequest(client: SupabaseClient, requestId: string): Promise<boolean> {
  const { data, error } = await client.rpc("org_withdraw_place_request", { p_request: requestId });
  if (error) throw error;
  return Boolean(data);
}

/** The organisation's requests, waiting ones first. Org admin and LocaStar admins only. */
export async function fetchOrganisationPlaceRequests(
  client: SupabaseClient,
  organisationId: string,
  limit = 50
): Promise<OrganisationPlaceRequest[]> {
  const { data, error } = await client.rpc("org_place_requests", { p_org: organisationId, p_limit: limit });
  if (error) throw error;
  return (data ?? []) as OrganisationPlaceRequest[];
}

export async function adminListPlaceRequests(
  client: SupabaseClient,
  pendingOnly = true,
  limit = 100
): Promise<AdminPlaceRequest[]> {
  const { data, error } = await client.rpc("admin_list_place_requests", {
    p_pending_only: pendingOnly,
    p_limit: limit,
  });
  if (error) throw error;
  return ((data ?? []) as AdminPlaceRequest[]).map((r) => ({ ...r, other_pending: Number(r.other_pending ?? 0) }));
}

/** Throws with the database's own sentence when approval is refused. */
export async function adminDecidePlaceRequest(
  client: SupabaseClient,
  requestId: string,
  approve: boolean,
  note: string
): Promise<"approved" | "declined"> {
  const { data, error } = await client.rpc("admin_decide_place_request", {
    p_request: requestId,
    p_approve: approve,
    p_note: note,
  });
  if (error) throw error;
  return data as "approved" | "declined";
}

/**
 * Slugs of organisations with at least one place a stranger can see, for the
 * sitemap. Run as anon, so RLS does the counting: a private or removed place
 * never makes an empty organisation page look worth indexing.
 */
export async function fetchOrganisationSlugsWithPlaces(client: SupabaseClient): Promise<string[]> {
  const { data, error } = await client
    .from("organisations")
    .select("slug, locations!locations_organisation_id_fkey(count)")
    .order("slug", { ascending: true });
  if (error) throw error;
  return ((data ?? []) as unknown as { slug: string; locations: { count: number }[] | null }[])
    .filter((o) => (o.locations?.[0]?.count ?? 0) > 0)
    .map((o) => o.slug);
}

/* ------------------------------------------------------------------------ */
/* Round two (0185): editing, accounts, replies, the red dot                 */
/* ------------------------------------------------------------------------ */

/** Admin: change an organisation after it was created. */
export async function adminUpdateOrganisation(
  client: SupabaseClient,
  orgId: string,
  fields: {
    name: string;
    slug: string;
    kind: OrganisationKind;
    kommunCode: string | null;
    description: string | null;
    website: string | null;
  }
): Promise<void> {
  const { error } = await client.rpc("admin_update_organisation", {
    p_org: orgId,
    p_name: fields.name,
    p_slug: fields.slug,
    p_kind: fields.kind,
    p_kommun_code: fields.kommunCode ?? "",
    p_description: fields.description ?? "",
    p_website: fields.website ?? "",
  });
  if (error) throw error;
}

export type OrganisationAccount = {
  user_id: string;
  username: string | null;
  role: OrganisationRole;
  email: string | null;
  email_confirmed: boolean;
  last_sign_in_at: string | null;
  accepted: boolean;
};

/** Admin: each member's sign-in address and whether it is activated. */
export async function adminOrganisationAccounts(client: SupabaseClient, orgId: string): Promise<OrganisationAccount[]> {
  const { data, error } = await client.rpc("admin_organisation_accounts", { p_org: orgId });
  if (error) throw error;
  return (data ?? []) as OrganisationAccount[];
}

export type CreateOrganisationAccountResult =
  | { ok: true; organisationId: string; emailed: boolean }
  | { ok: false; error: "email-exists" | "slug-taken" | "name" | "slug" | "email" | "failed"; detail?: string };

/** What the edge function said, whether it answered 2xx or not. */
async function functionAnswer(result: { data: unknown; error: unknown }): Promise<Record<string, unknown>> {
  if (!result.error) return (result.data ?? {}) as Record<string, unknown>;
  const context = (result.error as { context?: { json?: () => Promise<unknown> } }).context;
  try {
    return ((await context?.json?.()) ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/**
 * Admin: open an organisation together with a brand new account for its
 * shared mailbox, and email that address the activation link
 * (create-organisation-account). LocaStar never sets the password.
 */
export async function createOrganisationWithAccount(
  client: SupabaseClient,
  input: { name: string; slug: string; kind: OrganisationKind; kommunCode: string | null; email: string; locale: "sv" | "en" }
): Promise<CreateOrganisationAccountResult> {
  const result = await client.functions
    .invoke("create-organisation-account", { body: { action: "create", ...input } })
    .catch((error: unknown) => ({ data: null, error }));
  const body = await functionAnswer(result);
  if (!result.error && typeof body.organisationId === "string") {
    return { ok: true, organisationId: body.organisationId, emailed: body.emailed === true };
  }
  const code = String(body.error ?? "");
  const known = ["email-exists", "slug-taken", "name", "slug", "email"] as const;
  const match = known.find((k) => k === code);
  return { ok: false, error: match ?? "failed", detail: typeof body.detail === "string" ? body.detail : undefined };
}

/** Admin: a fresh activation (or password) link for the organisation's admin account. */
export async function resendOrganisationWelcome(
  client: SupabaseClient,
  orgId: string,
  locale: "sv" | "en"
): Promise<boolean> {
  const result = await client.functions
    .invoke("create-organisation-account", { body: { action: "resend", organisationId: orgId, locale } })
    .catch((error: unknown) => ({ data: null, error }));
  const body = await functionAnswer(result);
  return !result.error && body.emailed === true;
}

export type OrgRecentReview = {
  review_id: string;
  location_id: string;
  location_name: string;
  rating: number;
  title: string | null;
  body: string | null;
  created_at: string;
  reviewer_username: string | null;
  reply_body: string | null;
  reply_updated_at: string | null;
};

/** Reviews of the organisation's places from the last `days` days, newest first, with any reply. */
export async function fetchOrgRecentReviews(
  client: SupabaseClient,
  orgId: string,
  days = 30
): Promise<OrgRecentReview[]> {
  const { data, error } = await client.rpc("org_recent_reviews", { p_org: orgId, p_days: days });
  if (error) throw error;
  return (data ?? []) as OrgRecentReview[];
}

/** The organisation answers a review of one of its places, or rewrites its answer. */
export async function replyToReview(client: SupabaseClient, reviewId: string, body: string): Promise<void> {
  const { error } = await client.rpc("org_reply_to_review", { p_review: reviewId, p_body: body });
  if (error) throw error;
}

/** Take a reply down: the organisation its own, a moderator anyone's. */
export async function removeReviewReply(client: SupabaseClient, reviewId: string): Promise<void> {
  const { error } = await client.rpc("remove_review_reply", { p_review: reviewId });
  if (error) throw error;
}

export type ReviewReply = {
  review_id: string;
  body: string;
  updated_at: string;
  organisation: { name: string; slug: string } | null;
};

/** Public replies for a set of reviews, keyed by review id. */
export async function fetchReviewReplies(
  client: SupabaseClient,
  reviewIds: string[]
): Promise<Map<string, ReviewReply>> {
  const replies = new Map<string, ReviewReply>();
  if (reviewIds.length === 0) return replies;
  const { data, error } = await client
    .from("organisation_review_replies")
    .select("review_id, body, updated_at, organisation:organisations(name, slug)")
    .in("review_id", reviewIds.slice(0, 200));
  if (error) throw error;
  for (const row of (data ?? []) as unknown as ReviewReply[]) replies.set(row.review_id, row);
  return replies;
}

/** What is waiting for the signed-in account, by kind (0186). */
export type Attention = {
  notifications: number;
  friendRequests: number;
  orgInvites: number;
  /** Open reports, plus claims and place requests for an admin. 0 for everyone else. */
  moderation: number;
  /** An organisation account's reviews from the last 30 days with no reply. */
  orgReviews: number;
  /** The red dot's number. A friend request is also a notification, so not a plain sum. */
  total: number;
};

const NO_ATTENTION: Attention = {
  notifications: 0,
  friendRequests: 0,
  orgInvites: 0,
  moderation: 0,
  orgReviews: 0,
  total: 0,
};

/**
 * Everything behind the red dot on the profile button (owner, 2026-12-19:
 * anything that wants the person on their account page should show there).
 */
export async function fetchAttention(client: SupabaseClient): Promise<Attention> {
  const { data, error } = await client.rpc("my_attention");
  if (error) throw error;
  return { ...NO_ATTENTION, ...((data ?? {}) as Partial<Attention>) };
}

/**
 * Names for the ids an activity log shows: organisations and accounts. The
 * log records ids, which is right for an audit trail and useless to read.
 */
export async function fetchNamesForIds(client: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const unique = [...new Set(ids)].slice(0, 200);
  if (unique.length === 0) return names;
  const [orgs, people] = await Promise.all([
    client.from("organisations").select("id, name").in("id", unique),
    client.from("profiles").select("id, username").in("id", unique),
  ]);
  for (const o of (orgs.data ?? []) as { id: string; name: string }[]) names.set(o.id, o.name);
  for (const u of (people.data ?? []) as { id: string; username: string | null }[]) {
    if (u.username) names.set(u.id, u.username);
  }
  return names;
}

/**
 * The organisation that looks after the most active places, for "See what
 * it looks like" on the website's For organisations page. Null while no
 * organisation looks after any place.
 */
export async function fetchShowcaseOrganisation(
  client: SupabaseClient
): Promise<{ slug: string; name: string; places: number } | null> {
  const { data, error } = await client
    .from("locations")
    .select("organisation_id")
    .not("organisation_id", "is", null)
    .eq("status", "active")
    .eq("visibility", "public")
    .limit(5000);
  if (error || !data?.length) return null;
  const counts = new Map<string, number>();
  for (const row of data as { organisation_id: string }[]) counts.set(row.organisation_id, (counts.get(row.organisation_id) ?? 0) + 1);
  const [id, places] = [...counts].sort((a, b) => b[1] - a[1])[0];
  const { data: org } = await client.from("organisations").select("slug, name").eq("id", id).maybeSingle();
  return org ? { slug: (org as { slug: string }).slug, name: (org as { name: string }).name, places } : null;
}
