import { prefOf, type NotificationPreferences, type SplitPreference } from '@locastar/shared';

export type NotificationKey = SplitPreference | 'reminders' | 'reviews' | 'marketing';

/** Every switch on the page, in the mockup's three groups. Settings counts "n of 7 on" from the same list. */
export const NOTIFICATION_GROUPS: { title: string; rows: { key: NotificationKey; label: string; detail?: string }[] }[] = [
  {
    title: 'redesign.fromOthers',
    rows: [
      { key: 'places_shared', label: 'redesign.placesSharedWithYou' },
      { key: 'lists_shared', label: 'redesign.listsSharedWithYou' },
      { key: 'event_invitations', label: 'redesign.eventInvitations' },
      { key: 'friend_requests', label: 'redesign.friendRequests' },
    ],
  },
  {
    title: 'redesign.yourActivity',
    rows: [
      { key: 'reminders', label: 'redesign.eventReminders', detail: 'redesign.dayBeforeAndSameDay' },
      { key: 'reviews', label: 'redesign.tabReviews', detail: 'redesign.repliesOnReviews' },
    ],
  },
  {
    title: 'redesign.fromLocastar',
    rows: [{ key: 'marketing', label: 'redesign.newsAndOffers', detail: 'redesign.whatIsNew' }],
  },
];

export function valueOf(prefs: NotificationPreferences, key: NotificationKey): boolean {
  return key === 'reminders' || key === 'reviews' || key === 'marketing' ? prefs[key] : prefOf(prefs, key);
}

