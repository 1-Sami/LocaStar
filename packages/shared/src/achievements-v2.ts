/*
 * The redesign's badges, points and levels (owner's mockup "Badges" and the
 * Swedish texts doc, 2026-12-25). Counted from my_achievement_counts_v2
 * (0195). The 1.3.x system in achievements.ts stays as it is, because the
 * installed app still uses it; this replaces it in the redesign.
 *
 * Everything here is arithmetic on the counts. The weights live in code, not
 * the database, so changing a goal is an app update and nothing else.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import type { AchievementCountsV2 } from "./api/redesign";

export type BadgeGroupV2 = "map" | "been" | "love" | "together" | "part";
export type BadgeTodoKind =
  | "bookmarks"
  | "fixed"
  | "firstPhotos"
  | "places"
  | "photos"
  | "reviews"
  | "towns"
  | "bestCategory"
  | "group"
  | "lists"
  | "listLikes"
  | "reviewLikes"
  | "events"
  | "shares"
  | "seasons"
  | "months"
  | "weeks";

type Def = {
  id: string;
  group: BadgeGroupV2;
  goal: number;
  points: number;
  /** 0 untiered; 1 bronze, 2 silver, 3 gold. */
  tier: 0 | 1 | 2 | 3;
  /** What still has to be done, for "Add # more places"; null for a one-off. */
  todo: BadgeTodoKind | null;
  count: (c: AchievementCountsV2, now: number) => number;
};

const seasons = (c: AchievementCountsV2) =>
  [c.springContributions, c.summerContributions, c.autumnContributions, c.winterContributions].filter((n) => n > 0).length;

/** Whole months since joining, by calendar month. */
const monthsSince = (iso: string | null, now: number) => {
  if (!iso) return 0;
  const a = new Date(iso);
  const b = new Date(now);
  return Math.max(0, (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()) - (b.getDate() < a.getDate() ? 1 : 0));
};

const tiered = (
  base: string,
  group: BadgeGroupV2,
  goals: [number, number, number],
  points: [number, number, number],
  todo: BadgeTodoKind,
  count: Def["count"]
): Def[] =>
  ([1, 2, 3] as const).map((tier) => ({ id: `${base}${tier}`, group, goal: goals[tier - 1], points: points[tier - 1], tier, todo, count }));

const one = (id: string, group: BadgeGroupV2, goal: number, points: number, todo: BadgeTodoKind | null, count: Def["count"]): Def => ({
  id,
  group,
  goal,
  points,
  tier: 0,
  todo,
  count,
});

/** In the mockup's order: five groups, 37 badges. */
export const BADGES_V2: Def[] = [
  one("firstOnTheMap", "map", 1, 25, null, (c) => c.firstReviews),
  one("hiddenGem", "map", 25, 500, "bookmarks", (c) => c.maxBookmarksOnMyPlace),
  one("guardian", "map", 10, 250, "fixed", (c) => c.reportsFixed),
  ...tiered("pioneer", "map", [5, 25, 100], [50, 150, 500], "firstPhotos", (c) => c.firstPhotos),
  ...tiered("mapmaker", "map", [5, 25, 100], [50, 150, 500], "places", (c) => c.placesAdded),
  ...tiered("photographer", "map", [25, 100, 500], [50, 150, 750], "photos", (c) => c.photos),
  ...tiered("reviewer", "map", [10, 50, 200], [75, 150, 500], "reviews", (c) => c.reviews),
  one("knowsTheArea", "been", 5, 40, null, (c) => c.bestTown),
  one("explorer", "been", 5, 75, "towns", (c) => c.towns),
  one("wellTravelled", "been", 15, 250, "towns", (c) => c.towns),
  one("specialist", "love", 25, 100, "bestCategory", (c) => c.bestCategory),
  one("sport", "love", 15, 150, "group", (c) => c.groups.sport ?? 0),
  one("nature", "love", 15, 150, "group", (c) => c.groups.nature ?? 0),
  one("family", "love", 15, 150, "group", (c) => c.groups.family ?? 0),
  one("water", "love", 15, 150, "group", (c) => c.groups.water ?? 0),
  one("culture", "love", 15, 150, "group", (c) => c.groups.culture ?? 0),
  one("action", "love", 15, 150, "group", (c) => c.groups.action ?? 0),
  one("listMaker", "together", 3, 50, "lists", (c) => c.publicLists),
  one("lovedList", "together", 25, 250, "listLikes", (c) => c.maxListLikes),
  one("helpful", "together", 50, 250, "reviewLikes", (c) => c.reviewLikes),
  ...tiered("eventHost", "together", [3, 10, 30], [75, 150, 500], "events", (c) => c.eventsAdded),
  one("goodFriend", "part", 10, 100, "shares", (c) => c.shares),
  one("allSeasons", "part", 4, 100, "seasons", (c) => seasons(c)),
  one("oneYear", "part", 12, 500, "months", (c, now) => monthsSince(c.memberSince, now)),
  ...tiered("onARoll", "part", [4, 12, 26], [100, 300, 500], "weeks", (c) => c.longestWeekStreak),
];

export const BADGE_GROUPS_V2: BadgeGroupV2[] = ["map", "been", "love", "together", "part"];

export type BadgeStateV2 = {
  id: string;
  group: BadgeGroupV2;
  tier: 0 | 1 | 2 | 3;
  goal: number;
  points: number;
  /** Capped at the goal. */
  current: number;
  earned: boolean;
  /** How many are left, for the todo sentence; 0 when earned. */
  left: number;
  todo: BadgeTodoKind | null;
};

export type LevelV2 = {
  /** 1 to 10. */
  number: number;
  from: number;
  next: { number: number; from: number } | null;
  pointsToNext: number;
  /** Progress through this level, 0 to 1; full at level 10. */
  fraction: number;
  /** Set by fetchLevelsForV2: whether this person holds all 37 (the North Star mark beside their name). */
  northStar?: boolean;
};

/** Points needed for each level, 1 to 10 (mockup: Levels). */
export const LEVEL_FROM_V2 = [0, 50, 150, 350, 700, 1500, 3000, 5500, 9000, 15000];

export function levelForV2(points: number): LevelV2 {
  let i = 0;
  for (let k = 0; k < LEVEL_FROM_V2.length; k += 1) if (points >= LEVEL_FROM_V2[k]) i = k;
  const from = LEVEL_FROM_V2[i];
  const nextFrom = LEVEL_FROM_V2[i + 1];
  return {
    number: i + 1,
    from,
    next: nextFrom === undefined ? null : { number: i + 2, from: nextFrom },
    pointsToNext: nextFrom === undefined ? 0 : nextFrom - points,
    fraction: nextFrom === undefined ? 1 : (points - from) / (nextFrom - from),
  };
}

/**
 * Points for what you have done (mockup: How to get points). A first review
 * earns 15 in place of a review's 5, not on top of it; a first photo 25, and
 * up to three more per place 10 each; a review with your own picture 10 more.
 * Contributions that outlived what earned them (contribution_credits, 0190)
 * are already in the counts.
 */
export function contributionPointsV2(c: AchievementCountsV2): number {
  return (
    c.placesAdded * 30 +
    c.firstPhotos * 25 +
    c.eventsAdded * 20 +
    c.firstReviews * 15 +
    Math.max(0, c.reviews - c.firstReviews) * 5 +
    c.extraPhotos * 10 +
    c.reviewsWithPhoto * 10 +
    c.reportsFixed * 5
  );
}

export type AchievementsV2 = {
  badges: BadgeStateV2[];
  earnedCount: number;
  totalCount: number;
  /** Every badge earned: the North Star. */
  northStar: boolean;
  points: number;
  level: LevelV2;
  /** Not yet earned, nearest to done first (by share of the goal). */
  closest: BadgeStateV2[];
};

export function summariseV2(c: AchievementCountsV2, now: number): AchievementsV2 {
  const badges = BADGES_V2.map((d): BadgeStateV2 => {
    const raw = d.count(c, now);
    const earned = raw >= d.goal;
    return {
      id: d.id,
      group: d.group,
      tier: d.tier,
      goal: d.goal,
      points: d.points,
      current: Math.min(raw, d.goal),
      earned,
      left: earned ? 0 : d.goal - raw,
      todo: d.todo,
    };
  });
  const earnedCount = badges.filter((b) => b.earned).length;
  const points = contributionPointsV2(c) + badges.filter((b) => b.earned).reduce((sum, b) => sum + b.points, 0);
  const closest = badges
    .filter((b) => !b.earned && b.current > 0)
    // A higher tier waits for the one below it.
    .filter((b) => b.tier <= 1 || badges.find((x) => x.id === b.id.replace(/\d$/, String(b.tier - 1)))?.earned)
    .sort((a, b) => b.current / b.goal - a.current / a.goal)
    .slice(0, 3);
  return { badges, earnedCount, totalCount: badges.length, northStar: earnedCount === badges.length, points, level: levelForV2(points), closest };
}

/** The badges chosen for the picture, in the order chosen, that are still earned. */
export function featuredV2(summary: AchievementsV2, chosen: string[] | null | undefined): BadgeStateV2[] {
  return (chosen ?? [])
    .map((id) => summary.badges.find((b) => b.id === id && b.earned))
    .filter((b): b is BadgeStateV2 => Boolean(b))
    .slice(0, 3);
}

/**
 * The level beside other people's names, one round trip for a page of them
 * (achievement_counts_v2_for, 0197; capped at 40). Levels only: a screen is
 * not handed everybody's raw numbers to rank. A missing id has no entry.
 */
export async function fetchLevelsForV2(client: SupabaseClient, userIds: string[], now: number): Promise<Map<string, LevelV2>> {
  const unique = [...new Set(userIds.filter(Boolean))];
  const levels = new Map<string, LevelV2>();
  if (unique.length === 0) return levels;
  const { data, error } = await client.rpc("achievement_counts_v2_for", { p_user_ids: unique });
  if (error) throw error;
  return levelsFromCountsV2((data ?? []) as AchievementCountsRowV2[], now);
}

export type AchievementCountsRowV2 = { user_id: string; counts: AchievementCountsV2 | null };

/** achievement_counts_v2_for's rows, or place_page's copy of them (0225), as levels. */
export function levelsFromCountsV2(rows: AchievementCountsRowV2[], now: number): Map<string, LevelV2> {
  const levels = new Map<string, LevelV2>();
  for (const row of rows) {
    if (row?.user_id && row.counts) {
      const summary = summariseV2(row.counts, now);
      levels.set(row.user_id, { ...summary.level, northStar: summary.northStar });
    }
  }
  return levels;
}
