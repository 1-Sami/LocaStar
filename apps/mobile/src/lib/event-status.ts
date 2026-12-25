/**
 * The lines in an event's date box (mockup: Event, EventSoon, EventOver).
 *
 * Built on activityWhen so the box, the search cards and the reminder pushes
 * agree on what "today" and "tomorrow" mean: whole local days, never hours.
 */

import { DAY_KEYS, type OpeningHours } from '@locastar/shared';
import type { TFunction } from 'i18next';

import { activityWhen, startOfLocalDay } from './activity-dates';

const DAY = 86_400_000;
const dayOf = (ms: number) => Math.floor(startOfLocalDay(new Date(ms)).getTime() / DAY);

export type EventPhase = 'upcoming' | 'running' | 'ended';

/**
 * "Pågår nu · 23 dagar kvar", "Börjar om 3 dagar", "Slutade för 2 dagar sedan".
 *
 * `now` is passed in rather than read here: the screen reads the clock once,
 * outside render.
 */
export function eventStatus(
  startsAt: string | null,
  expiresAt: string | null,
  now: number,
  t: TFunction
): { phase: EventPhase; label: string } | null {
  const when = activityWhen(startsAt, expiresAt, new Date(now));
  if (!when) return null;
  const today = dayOf(now);

  if (when === 'ended' && expiresAt) {
    return { phase: 'ended', label: t('redesign.endedDaysAgo', { count: today - dayOf(Date.parse(expiresAt)) }) };
  }
  if (when === 'lastDay') return { phase: 'running', label: t('activityWhen.lastDay') };
  if (when === 'onNow') {
    return {
      phase: 'running',
      label: expiresAt
        ? t('redesign.onNowDaysLeft', { count: dayOf(Date.parse(expiresAt)) - today })
        : t('activityWhen.onNow'),
    };
  }
  // Reviews open on the first day, so a start today already counts as running.
  if (when === 'today') return { phase: 'running', label: t('activityWhen.today') };
  if (startsAt) {
    const days = dayOf(Date.parse(startsAt)) - today;
    return {
      phase: 'upcoming',
      label:
        days > 60
          ? t('redesign.startsInMonths', { count: Math.round(days / 30.44) })
          : t('redesign.startsInDays', { count: days }),
    };
  }
  return null;
}

/**
 * The same hours every day of the week, as "15:00 – 22:00"; otherwise null,
 * and the page keeps its full opening-hours card instead.
 */
export function dailyHours(hours: OpeningHours | null, notApplicable: boolean): string | null {
  if (notApplicable || !hours?.mon) return null;
  const { open, close } = hours.mon;
  for (const day of DAY_KEYS) {
    const h = hours[day];
    if (!h || h.open !== open || h.close !== close) return null;
  }
  // Midnight to midnight is "always open", which a time range says badly.
  if (open === '00:00' && close === '24:00') return null;
  return `${open} – ${close}`;
}
