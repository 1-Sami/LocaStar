import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * What the admin statistics page shows — admin_statistics() in 0168.
 *
 * Only what the database already records. What people search for and how
 * long they spend in the app are deliberately absent: recording them would be
 * new data collection, with a privacy-policy change to match.
 */

export type WeeklyRow = {
  week: string;
  newUsers: number;
  deletedAccounts: number;
  places: number;
  events: number;
  reviews: number;
  photos: number;
};

export type ActiveMember = {
  username: string;
  role: string;
  places: number;
  events: number;
  reviews: number;
  photos: number;
  total: number;
  last30: number;
};

export type InterestRow = {
  saves: number;
  reviews: number;
  added: number;
  total: number;
};

export type AdminStatistics = {
  generatedAt: string;
  since: string;
  users: {
    total: number;
    active7: number;
    active30: number;
    android: number;
    ios: number;
    deletedTotal: number;
    deletionsCountedSince: string;
  };
  totals: {
    places: number;
    events: number;
    reviews: number;
    photos: number;
    saves: number;
    publicLists: number;
    openReports: number;
    openFeedback: number;
  };
  weekly: WeeklyRow[];
  topMembers30: ActiveMember[];
  topMembersAll: ActiveMember[];
  categories90: (InterestRow & { slug: string; name: string })[];
  towns90: (InterestRow & { city: string })[];
  mostSaved: { id: string; name: string; city: string | null; kind: string; saves: number }[];
};

/** Admins only: the database refuses anyone else rather than answering empty. */
export async function fetchAdminStatistics(client: SupabaseClient, weeks = 12): Promise<AdminStatistics> {
  const { data, error } = await client.rpc("admin_statistics", { weeks });
  if (error) throw error;
  return data as AdminStatistics;
}
