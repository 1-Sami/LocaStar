/*
 * When an event is, the way the 2027 design writes it (website mockup: Main,
 * Municipality, Town):
 *   one day:    "Sat 26 Dec, 11:00–18:00"
 *   several:    "27 Nov – 16 Jan"
 * Always in Swedish time, wherever the server runs — the Worker runs in
 * Ireland, and an event at 18:00 in Stockholm is not one at 17:00.
 */
const TZ = 'Europe/Stockholm';

function parts(iso: string, lang: 'en' | 'sv') {
  const d = new Date(iso);
  const locale = lang === 'sv' ? 'sv-SE' : 'en-GB';
  const get = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: TZ, ...o }).format(d);
  return {
    day: get({ year: 'numeric', month: '2-digit', day: '2-digit' }),
    weekday: get({ weekday: 'short' }).replace('.', ''),
    date: get({ day: 'numeric', month: 'short' }).replace('.', ''),
    time: get({ hour: '2-digit', minute: '2-digit', hour12: false }),
  };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function eventWhen(startIso: string | null, endIso: string | null, lang: 'en' | 'sv'): string {
  if (!startIso) return '';
  const a = parts(startIso, lang);
  if (!endIso) return `${cap(a.weekday)} ${a.date}, ${a.time}`;
  const b = parts(endIso, lang);
  if (a.day === b.day) return `${cap(a.weekday)} ${a.date}, ${a.time}–${b.time}`;
  return `${a.date} – ${b.date}`;
}
