import type { TFunction } from 'i18next';

/**
 * "2 weeks ago", as the mockup's review cards say it. Written out rather than
 * Intl.RelativeTimeFormat, which Hermes does not reliably have.
 *
 * `now` is passed in, so a screen can read the clock once when it loads
 * instead of during render.
 */
export function timeAgo(iso: string, now: number, t: TFunction): string {
  const days = Math.floor((now - new Date(iso).getTime()) / 86400000);
  if (days < 1) return t('redesign.agoToday');
  if (days < 7) return t('redesign.agoDays', { count: days });
  if (days < 30) return t('redesign.agoWeeks', { count: Math.floor(days / 7) });
  if (days < 365) return t('redesign.agoMonths', { count: Math.floor(days / 30) });
  return t('redesign.agoYears', { count: Math.floor(days / 365) });
}
