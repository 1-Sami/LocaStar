import {
  countUnseenWarnings,
  summariseV2,
  fetchMyAchievementCountsV2,
  fetchMyOrganisations,
  fetchPendingFriendRequestCount,
  fetchUnreadNotificationCount,
  hasAchievements,
} from '@locastar/shared';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { readSeenV2 } from '@/lib/achievements-seen';
import { useAuth } from '@/lib/auth-context';
import { useSharedProfile } from '@/lib/profile-context';
import { registerForPushNotifications } from '@/lib/push-registration';
import { supabase } from '@/lib/supabase';
import { loadAdminAlerts } from '@/lib/use-admin-alerts';

// Often enough that a notification feels prompt, rare enough that it's just a
// count query. Only runs while the app is in the foreground — JS is suspended
// in the background, so this doesn't drain anything.
const POLL_INTERVAL_MS = 30_000;

type NotificationsContextValue = {
  /** Unread rows in the notifications list: the bell. */
  unreadCount: number;
  /**
   * Everything with a red number somewhere behind the Profile tab: the bell,
   * friend requests, the Admin row and newly earned badges. What the tab shows.
   */
  attentionCount: number;
  refreshUnreadCount: () => void;
  /** Also re-counts new badges, which needs a heavier call. */
  refreshAttention: () => void;
};

const NotificationsContext = createContext<NotificationsContextValue>({
  unreadCount: 0,
  attentionCount: 0,
  refreshUnreadCount: () => {},
  refreshAttention: () => {},
});

/** New badges and levels this device has not shown yet; the same rule as the Profile row. */
async function countUnseenBadges(userId: string): Promise<number> {
  // An organisation account has no badges (owner, 2026-12-19).
  const orgs = await fetchMyOrganisations(supabase).catch(() => []);
  if (orgs.some((o) => o.role === 'admin')) return 0;
  // The redesign's badges. Never stored yet means nothing is new: the Badges
  // screen records what was already earned on its first visit.
  const [counts, seen] = await Promise.all([fetchMyAchievementCountsV2(supabase), readSeenV2(userId)]);
  if (!counts || seen === null) return 0;
  const summary = summariseV2(counts, Date.now());
  const now = [...summary.badges.filter((b) => b.earned).map((b) => b.id), `level:${summary.level.number}`, ...(summary.northStar ? ['northStar'] : [])];
  return now.filter((k) => !seen.includes(k) && k !== 'level:1').length;
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const { isModerator, role, username } = useSharedProfile();
  // The profile has loaded once a name is known. Until then role reads 'user'
  // for everyone, including an admin.
  const profileLoaded = username !== null;
  /*
   * Which badge count is the latest one asked for. Counting badges is slow,
   * and the 2026-12-20 bug was a race: at launch an admin was counted as a
   * 'user' (6 badges), the profile arrived and set 0, then the slow first
   * answer landed and put the 6 back until Profile was opened. An answer
   * for an older request is now dropped.
   */
  const badgeRequest = useRef(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [friendRequests, setFriendRequests] = useState(0);
  const [adminAlerts, setAdminAlerts] = useState(0);
  const [newBadges, setNewBadges] = useState(0);

  /*
   * The tab used to count the bell alone (owner, 2026-12-19: a report reached
   * the Admin row and nothing on the tab said so). Now it counts every red
   * number on the Profile screen, so nothing there can only be found by
   * happening to open it.
   *
   * The cheap counts are polled; badges need the achievements call, so they
   * are counted on launch, on return to the app and when Profile is opened.
   * A failed count keeps the last one standing rather than claiming zero.
   */
  const refresh = useCallback(
    (withBadges: boolean) => {
      if (!session) {
        setUnreadCount(0);
        setFriendRequests(0);
        setAdminAlerts(0);
        setNewBadges(0);
        return;
      }
      const userId = session.user.id;
      Promise.all([fetchUnreadNotificationCount(supabase, userId), countUnseenWarnings(supabase, userId).catch(() => 0)])
        .then(([unread, warnings]) => setUnreadCount(unread + warnings))
        .catch(() => {});
      fetchPendingFriendRequestCount(supabase, userId)
        .then(setFriendRequests)
        .catch(() => {});
      if (isModerator) {
        loadAdminAlerts()
          .then((alerts) => setAdminAlerts(alerts.total))
          .catch(() => {});
      } else {
        setAdminAlerts(0);
      }
      if (withBadges) {
        const request = ++badgeRequest.current;
        if (!profileLoaded || !hasAchievements(role)) setNewBadges(0);
        else {
          countUnseenBadges(userId)
            .then((count) => {
              if (request === badgeRequest.current) setNewBadges(count);
            })
            .catch(() => {});
        }
      }
    },
    [session, isModerator, role, profileLoaded]
  );

  const refreshUnreadCount = useCallback(() => refresh(false), [refresh]);
  const refreshAttention = useCallback(() => refresh(true), [refresh]);

  /*
   * A friend request also arrives as a notification (0058), so adding the two
   * would count one request twice while it is unread. The larger of the two is
   * right both before and after the bell is read.
   */
  const attentionCount = Math.max(unreadCount, friendRequests) + adminAlerts + newBadges;

  useEffect(() => {
    refreshAttention();
    if (!session) return;

    // This used to run only when the session changed — so anything that arrived
    // while the app was open stayed invisible until the next launch. Poll in the
    // foreground, and catch up immediately when returning from the background.
    const interval = setInterval(refreshUnreadCount, POLL_INTERVAL_MS);
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshAttention();
    });

    return () => {
      clearInterval(interval);
      appStateSubscription.remove();
    };
  }, [refreshUnreadCount, refreshAttention, session]);

  /*
   * Register this device for push once somebody is signed in.
   *
   * Keyed on the user id, not the session. onAuthStateChange hands back a new
   * session *object* on every token refresh — hourly, and on every return to
   * the foreground — so depending on the session re-ran this constantly. That
   * was survivable on its own; what was not is that the cleanup deleted the
   * token row, so the table sat empty between a refresh and the write that
   * followed it. Reminders are sent on a schedule, while the app is closed and
   * nothing is around to put the row back.
   *
   * Forgetting the device now happens in signOut, which is the only moment it
   * is actually wanted: the Expo token belongs to the install rather than the
   * account, so leaving it behind means the next person to hold a shared phone
   * gets somebody else's reminders on the lock screen.
   *
   * Deliberately fire-and-forget: registerForPushNotifications swallows its own
   * failures. Push is an extra, and nothing about finding a basketball court
   * should depend on it working.
   */
  /*
   * Signed in only, on both platforms.
   *
   * From migration 0153 until Google Play approved the app (2026-11-26),
   * Android registered signed out too, so closed testers who never made an
   * account could still receive the fifteen-day nudge campaign. That campaign
   * is over (0162), and asking a stranger for notification permission on the
   * launch screen, before they have seen what the app is, is a good way to be
   * told no once and for ever. Every remaining push is about the account:
   * reminders, friends, replies.
   *
   * Tokens already stored with a null user_id are harmless: nothing sends to
   * them now, and whoever signs in on that device claims the row.
   */
  const userId = session?.user.id ?? null;
  useEffect(() => {
    if (!userId) return;
    registerForPushNotifications();
  }, [userId]);

  return (
    <NotificationsContext.Provider value={{ unreadCount, attentionCount, refreshUnreadCount, refreshAttention }}>
      {children}
    </NotificationsContext.Provider>
  );
}

export function useNotificationsBadge() {
  return useContext(NotificationsContext);
}
