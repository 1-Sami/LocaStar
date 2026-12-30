import { searchShareCandidates } from '@locastar/shared';
import type { APIRoute } from 'astro';

import { currentUser } from '../../lib/auth';

export const prerender = false;

/*
 * "Share with: username or email" in the Share box (website mockup: List,
 * Place). The same search the app's share sheet uses, search_share_candidates:
 * part of a username, or a whole email address, never part of one — so the
 * box cannot be used to list who has an account. Signed in only, and never
 * kept by any cache.
 */
export const GET: APIRoute = async ({ request, cookies, url }) => {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' };
  const { user, supabase } = await currentUser(cookies, request.headers);
  if (!user) return new Response('[]', { status: 401, headers });

  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 80);
  if (q.length < 2) return new Response('[]', { headers });

  try {
    const people = await searchShareCandidates(supabase, q, user.id);
    return new Response(
      JSON.stringify(people.map((person) => ({ id: person.id, name: person.username ?? person.displayName ?? '' }))),
      { headers }
    );
  } catch (error) {
    console.error('People search failed', error);
    return new Response('[]', { status: 500, headers });
  }
};
