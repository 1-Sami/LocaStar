/**
 * The lines in an event's date box (mockup: Event, EventSoon, EventOver).
 *
 * Built on activityWhen so the box, the search cards and the reminder pushes
 * agree on what "today" and "tomorrow" mean: whole local days, never hours.
 */

import { DAY_KEYS, type DayKey, type OpeningHours } from '@locastar/shared';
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
 * The same hours on every day the event runs, as "15:00 – 22:00"; otherwise
 * null, and the page keeps its full opening-hours card instead.
 *
 * Only the weekdays it covers count: a one-day party on a Saturday carries
 * Saturday's hours and nothing else, and that is still "the same every day".
 */
export function dailyHours(
  hours: OpeningHours | null,
  notApplicable: boolean,
  startsAt: string | null = null,
  expiresAt: string | null = null
): string | null {
  if (notApplicable || !hours) return null;
  let days: DayKey[] = DAY_KEYS;
  if (startsAt && expiresAt) {
    const first = dayOf(Date.parse(startsAt));
    const span = dayOf(Date.parse(expiresAt)) - first + 1;
    if (span > 0 && span < 7) {
      const weekday = (new Date(Date.parse(startsAt)).getDay() + 6) % 7; // Monday = 0, as DAY_KEYS
      days = Array.from({ length: span }, (_, i) => DAY_KEYS[(weekday + i) % 7]);
    }
  }
  const sample = hours[days[0]];
  if (!sample) return null;
  for (const day of days) {
    const h = hours[day];
    if (!h || h.open !== sample.open || h.close !== sample.close) return null;
  }
  // Midnight to midnight is "always open", which a time range says badly.
  if (sample.open === '00:00' && sample.close === '24:00') return null;
  return `${sample.open} – ${sample.close}`;
}

/** Starts and ends on the same local day, so its hours belong on the date line, never "every day". */
export function isSingleDay(startsAt: string | null, expiresAt: string | null): boolean {
  return Boolean(startsAt && expiresAt && dayOf(Date.parse(startsAt)) === dayOf(Date.parse(expiresAt)));
}

const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/**
 * "11:00 – 18:00" from the start and end themselves, now that the form asks
 * for a time (redesign). Null for events stored before that, which run from
 * midnight to 23:59 and so say nothing about the time of day.
 */
export function eventTimes(startsAt: string | null, expiresAt: string | null): string | null {
  if (!startsAt || !expiresAt) return null;
  const start = hm(new Date(startsAt));
  const end = hm(new Date(expiresAt));
  if (start === '00:00' && end === '23:59') return null;
  return `${start} – ${end}`;
}
