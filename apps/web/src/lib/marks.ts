import type { AstroCookies } from 'astro';

import { currentUser } from './auth';

/*
 * Which of these places the signed-in visitor has liked or bookmarked, so the
 * heart and the bookmark on each card are drawn filled. One small query for
 * the whole page, and none at all without a session cookie: a stranger has
 * neither, and the shared cache serves their page.
 */
export async function viewerMarks(
  cookies: AstroCookies,
  headers: Headers,
  ids: string[]
): Promise<{ liked: Set<string>; saved: Set<string> }> {
  const empty = { liked: new Set<string>(), saved: new Set<string>() };
  if (ids.length === 0 || !(headers.get('cookie') ?? '').includes('sb-')) return empty;
  try {
    const { user, supabase } = await currentUser(cookies, headers);
    if (!user) return empty;
    const { data, error } = await supabase
      .from('saves')
      .select('location_id, kind')
      .eq('user_id', user.id)
      .in('location_id', ids);
    if (error) throw error;
    for (const row of (data ?? []) as { location_id: string; kind: string }[]) {
      (row.kind === 'favorite' ? empty.liked : empty.saved).add(row.location_id);
    }
    return empty;
  } catch (error) {
    console.error('Could not read likes and bookmarks', error);
    return empty;
  }
}
