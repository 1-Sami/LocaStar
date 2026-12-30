import { fetchLocationById } from '@locastar/shared';
import type { APIRoute } from 'astro';

import { currentUser } from '../../../lib/auth';
import { isUuid } from '../../../lib/ids';
import { anonClient } from '../../../lib/supabase';

export const prerender = false;

/*
 * "Add to your calendar" for an event: one .ics file with its dates.
 *
 * Read exactly as the event page reads it. A public event comes back to
 * anyone; a private one only to its host and the people invited, because RLS
 * (can_view_location) decides and a stranger's read finds nothing (owner,
 * 2026-12-29: the calendar file is for host and guests only on private events).
 * A place, or an event without a start, has no calendar entry.
 */
export const GET: APIRoute = async ({ params, cookies, request, site, url }) => {
  const id = params.id ?? '';
  if (!isUuid(id)) return new Response(null, { status: 404 });

  let event = await fetchLocationById(anonClient(), id).catch(() => null);
  let isPrivate = false;
  if (!event && (request.headers.get('cookie') ?? '').includes('sb-')) {
    const { user, supabase } = await currentUser(cookies, request.headers);
    if (user) {
      event = await fetchLocationById(supabase, id).catch(() => null);
      isPrivate = Boolean(event);
    }
  }
  if (!event || event.kind !== 'activity' || !event.starts_at) return new Response(null, { status: 404 });

  const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  // RFC 5545: commas, semicolons and backslashes escaped, lines folded at 75 octets.
  const text = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const fold = (line: string) => {
    const out: string[] = [];
    let rest = line;
    while (new TextEncoder().encode(rest).length > 75) {
      let cut = 75;
      while (new TextEncoder().encode(rest.slice(0, cut)).length > 75) cut--;
      out.push(rest.slice(0, cut));
      rest = ' ' + rest.slice(cut);
    }
    out.push(rest);
    return out.join('\r\n');
  };
  const start = event.starts_at;
  // Without an end, an hour: what calendars assume when none is given.
  const end = event.expires_at && Date.parse(event.expires_at) > Date.parse(start) ? event.expires_at : new Date(Date.parse(start) + 3600_000).toISOString();
  const page = new URL(`/location/${event.id}`, site ?? url.origin).href;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Locastar//locastar.se//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.id}@locastar.se`,
    `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${text(event.name)}`,
    ...(event.address ? [`LOCATION:${text(event.address)}`] : []),
    `GEO:${event.lat};${event.lng}`,
    ...(event.description ? [`DESCRIPTION:${text(event.description)}`] : []),
    `URL:${page}`,
    ...(event.cancelled_at ? ['STATUS:CANCELLED'] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ].map(fold);

  const file = event.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'event';
  return new Response(lines.join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="${file}.ics"`,
      // A private event's file belongs to the people invited: never stored on the way.
      'Cache-Control': isPrivate ? 'private, no-store' : 'public, max-age=300',
      'X-Robots-Tag': 'noindex',
    },
  });
};
