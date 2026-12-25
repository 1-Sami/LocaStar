import type { SupabaseClient } from "@supabase/supabase-js";

export type SaveKind = "favorite" | "bucket_list";

export async function fetchSavedLocationIds(
  client: SupabaseClient,
  userId: string,
  kind: SaveKind
): Promise<Set<string>> {
  const { data, error } = await client
    .from("saves")
    .select("location_id")
    .eq("user_id", userId)
    .eq("kind", kind);
  if (error) throw error;
  return new Set((data ?? []).map((row) => row.location_id as string));
}

export async function setSaved(
  client: SupabaseClient,
  userId: string,
  locationId: string,
  kind: SaveKind,
  saved: boolean
): Promise<void> {
  if (saved) {
    const { error } = await client
      .from("saves")
      .insert({ user_id: userId, location_id: locationId, kind });
    if (error) throw error;
  } else {
    const { error } = await client
      .from("saves")
      .delete()
      .match({ user_id: userId, location_id: locationId, kind });
    if (error) throw error;
  }
}

export type SavedLocation = {
  location_id: string;
  name: string;
  description: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  avg_rating: number;
  review_count: number;
  kind: "place" | "activity";
  /** So a share of a private event can read as an invitation. */
  visibility: "public" | "private";
  category_slug: string | null;
  /** Storage path of the location's first photo, if it has one. */
  cover_photo_path: string | null;
  /**
   * When an event starts, so a saved card can say so.
   *
   * Saved rows carried no date, which is why a festival in Saved looked exactly
   * like a bench: no "starts Saturday", no sense that it would stop existing.
   */
  starts_at: string | null;
  /**
   * Where it is. Fetched so a saved card can show how far away it is, and so
   * Directions opens the pin rather than falling back to searching for the name
   * — two places called "Strandbadet" is all that fallback needs to be wrong.
   */
  lat: number | null;
  lng: number | null;
};

const JOINED_LOCATION_SELECT =
  "location:locations(id, name, description, address, city, country, avg_rating, review_count, kind, visibility, starts_at, lat, lng, location_categories(categories(slug)), location_photos(storage_path, created_at))";

type JoinedLocationRow = {
  location: {
    id: string;
    name: string;
    description: string | null;
    address: string | null;
    city: string | null;
    country: string | null;
    avg_rating: number;
    review_count: number;
    kind: "place" | "activity";
    visibility: "public" | "private";
    starts_at: string | null;
    lat: number | null;
    lng: number | null;
    location_categories: { categories: { slug: string } | null }[];
    location_photos: { storage_path: string; created_at: string }[];
  } | null;
};

/** The oldest photo — the one whoever added the place chose first. */
export function coverPhotoPath(
  photos: { storage_path: string; created_at: string }[] | null | undefined
): string | null {
  if (!photos || photos.length === 0) return null;
  return [...photos].sort((a, b) => a.created_at.localeCompare(b.created_at))[0].storage_path;
}

function mapJoinedLocation(row: JoinedLocationRow): SavedLocation | null {
  const location = row.location;
  if (!location) return null;
  return {
    location_id: location.id,
    name: location.name,
    description: location.description,
    address: location.address,
    city: location.city,
    country: location.country,
    avg_rating: location.avg_rating,
    review_count: location.review_count,
    kind: location.kind,
    visibility: location.visibility,
    category_slug: location.location_categories?.[0]?.categories?.slug ?? null,
    cover_photo_path: coverPhotoPath(location.location_photos),
    starts_at: location.starts_at,
    lat: location.lat,
    lng: location.lng,
  };
}

export async function fetchSavedLocations(
  client: SupabaseClient,
  userId: string,
  kind: SaveKind
): Promise<SavedLocation[]> {
  const { data, error } = await client
    .from("saves")
    .select(`location_id, ${JOINED_LOCATION_SELECT}`)
    .eq("user_id", userId)
    .eq("kind", kind);
  if (error) throw error;

  return (data ?? [])
    .map((row) => mapJoinedLocation(row as unknown as JoinedLocationRow))
    .filter((location): location is SavedLocation => location !== null);
}

export type LocationShare = SavedLocation & {
  shareId: string;
  createdAt: string;
  direction: "sent" | "received";
  otherPartyUsername: string | null;
  otherPartyDisplayName: string | null;
};

type LocationShareRow = JoinedLocationRow & {
  id: string;
  created_at: string;
  sender_id: string;
  recipient_id: string;
  sender: { username: string | null; display_name: string | null } | null;
  recipient: { username: string | null; display_name: string | null } | null;
};

export async function fetchMyShares(client: SupabaseClient, userId: string): Promise<LocationShare[]> {
  const { data, error } = await client
    .from("location_shares")
    .select(
      `id, created_at, sender_id, recipient_id, ${JOINED_LOCATION_SELECT},
       sender:profiles!location_shares_sender_id_fkey(username, display_name),
       recipient:profiles!location_shares_recipient_id_fkey(username, display_name)`
    )
    .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
    .order("created_at", { ascending: false });
  if (error) throw error;

  return (data ?? [])
    .map((row) => {
      const base = mapJoinedLocation(row as unknown as JoinedLocationRow);
      if (!base) return null;
      const typedRow = row as unknown as LocationShareRow;
      const direction: "sent" | "received" = typedRow.sender_id === userId ? "sent" : "received";
      const otherParty = direction === "sent" ? typedRow.recipient : typedRow.sender;
      return {
        ...base,
        shareId: typedRow.id,
        createdAt: typedRow.created_at,
        direction,
        otherPartyUsername: otherParty?.username ?? null,
        otherPartyDisplayName: otherParty?.display_name ?? null,
      };
    })
    .filter((share): share is LocationShare => share !== null);
}

export async function deleteShare(client: SupabaseClient, shareId: string): Promise<void> {
  const { error } = await client.from("location_shares").delete().eq("id", shareId);
  if (error) throw error;
}

export type ShareCandidate = {
  id: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
};

export async function searchShareCandidates(
  client: SupabaseClient,
  query: string,
  excludeUserId: string
): Promise<ShareCandidate[]> {
  const { data, error } = await client.rpc("search_share_candidates", {
    search_query: query,
    exclude_user_id: excludeUserId,
  });
  if (error) throw error;

  type CandidateRow = { id: string; username: string | null; display_name: string | null; avatar_url: string | null };

  return ((data ?? []) as CandidateRow[]).map((row) => ({
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
  }));
}

export type ShareLocationInput = {
  locationId: string;
  senderId: string;
  recipientId: string;
  note: string | null;
};

export async function shareLocation(client: SupabaseClient, input: ShareLocationInput): Promise<void> {
  const { error } = await client.from("location_shares").insert({
    location_id: input.locationId,
    sender_id: input.senderId,
    recipient_id: input.recipientId,
    note: input.note,
  });
  if (error) throw error;
}

/**
 * Places and events by id, as the same card data saved places come as, in the
 * order asked for. For rows chosen elsewhere — this week's pick, Top 10 — that
 * still need a name, a photo and a category to be drawn. Ids the caller may
 * not see (removed, private) simply do not come back.
 */
export async function fetchLocationsByIds(client: SupabaseClient, ids: string[]): Promise<SavedLocation[]> {
  if (ids.length === 0) return [];
  const { data, error } = await client
    .from("locations")
    .select(JOINED_LOCATION_SELECT.replace(/^location:locations\((.*)\)$/, "$1"))
    .in("id", ids);
  if (error) throw error;
  const byId = new Map(
    (data ?? [])
      .map((row) => mapJoinedLocation({ location: row } as unknown as JoinedLocationRow))
      .filter((location): location is SavedLocation => location !== null)
      .map((location) => [location.location_id, location] as const)
  );
  return ids.map((id) => byId.get(id)).filter((location): location is SavedLocation => Boolean(location));
}
