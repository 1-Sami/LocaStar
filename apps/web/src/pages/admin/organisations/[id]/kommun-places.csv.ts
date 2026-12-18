import { fetchKommunPlacesForOnboarding, fetchProfile } from '@locastar/shared';
import type { APIRoute } from 'astro';

import { currentUser } from '../../../../lib/auth';

export const prerender = false;

/*
 * The list an organisation ticks at onboarding: every public place in one
 * kommun, as a spreadsheet. The first column is empty for them to mark; the
 * last holds each place's id, so whatever comes back can be pasted straight
 * into the admin page, which picks the ids out of any text.
 *
 * Semicolons and a byte-order mark because that is what Excel set to Swedish
 * opens correctly with a double-click; commas put everything in one column.
 * Places another organisation already manages are left off — they are not on
 * offer.
 */
export const GET: APIRoute = async ({ cookies, request, url, params }) => {
  const { user, supabase } = await currentUser(cookies, request.headers);
  if (!user) return new Response('Sign in', { status: 401 });
  const profile = await fetchProfile(supabase, user.id).catch(() => null);
  if (profile?.role !== 'admin') return new Response('Not allowed', { status: 403 });

  const kommun = url.searchParams.get('kommun') ?? '';
  if (!/^\d{4}$/.test(kommun)) return new Response('Choose a kommun', { status: 400 });

  const places = await fetchKommunPlacesForOnboarding(supabase, kommun);
  const origin = url.origin;
  const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = [
    ['Ours (x)', 'Name', 'Type', 'Town', 'Link', 'Id'].map(cell).join(';'),
    ...places
      .filter((p) => !p.organisation_id || p.organisation_id === params.id)
      .map((p) =>
        [
          p.organisation_id === params.id ? 'x' : '',
          p.name,
          p.kind === 'activity' ? 'Event' : 'Place',
          p.city ?? '',
          `${origin}/location/${p.id}`,
          p.id,
        ]
          .map(cell)
          .join(';')
      ),
  ];

  return new Response('\uFEFF' + lines.join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="locastar-kommun-${kommun}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
};
