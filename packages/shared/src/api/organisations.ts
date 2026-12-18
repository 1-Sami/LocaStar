import type { SupabaseClient } from "@supabase/supabase-js";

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
export type OrganisationPlan = "pilot" | "paid" | "ended";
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
};

const PLACE_COLUMNS =
  "id, name, kind, city, status, avg_rating, review_count, organisation_id, starts_at, location_categories(categories(slug, name))";

type PlaceRow = Omit<OrganisationPlace, "category_slug" | "category_name"> & {
  location_categories: { categories: { slug: string; name: string } | null }[] | null;
};

function toPlace(row: PlaceRow): OrganisationPlace {
  const { location_categories, ...rest } = row;
  const first = location_categories?.[0]?.categories ?? null;
  return { ...rest, category_slug: first?.slug ?? null, category_name: first?.name ?? null };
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
  organisationId: string
): Promise<OrganisationPlace[]> {
  const { data, error } = await client
    .from("locations")
    .select(PLACE_COLUMNS)
    .eq("organisation_id", organisationId)
    .eq("visibility", "public")
    .is("removed_at", null)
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
    .select("user_id, role, created_at, removed_at, accepted_at, profile:profiles!organisation_members_user_id_fkey(username)")
    .eq("organisation_id", organisationId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return ((data ?? []) as unknown as {
    user_id: string;
    role: OrganisationRole;
    created_at: string;
    removed_at: string | null;
    accepted_at: string | null;
    profile: { username: string | null } | null;
  }[]).map((m) => ({
    user_id: m.user_id,
    username: m.profile?.username ?? null,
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
  plan: OrganisationPlan,
  until: string | null
): Promise<void> {
  const { error } = await client.rpc("admin_set_organisation_plan", {
    p_org: organisationId,
    p_plan: plan,
    p_until: until,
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
