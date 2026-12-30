import { blockUser } from '@locastar/shared';
import type { APIRoute } from 'astro';

import { localePath } from '../../i18n/ui';
import { currentUser } from '../../lib/auth';
import { isUuid } from '../../lib/ids';
import { safePath } from '../../lib/redirects';

export const prerender = false;

/*
 * Block the person behind a review or a photo (website mockup: Place, ⋯ on a
 * review and on a photo). The page sends what was pressed, never a user id:
 * a photo's uploader id is deliberately kept off the page (its name respects
 * a do-not-credit setting, the id would not), so who that is gets looked up
 * here, under the visitor's own RLS.
 */
export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const form = await request.formData();
  const back = safePath(String(form.get('back') ?? '/'));
  const lang = back === '/sv' || back.startsWith('/sv/') ? 'sv' : 'en';

  const { user, supabase } = await currentUser(cookies, request.headers);
  if (!user) return redirect(`${localePath('/auth/sign-in', lang)}?next=${encodeURIComponent(back)}`);

  const reviewId = String(form.get('reviewId') ?? '');
  const photoId = String(form.get('photoId') ?? '');
  const reviewPhotoId = String(form.get('reviewPhotoId') ?? '');

  let target: string | null = null;
  try {
    if (isUuid(reviewPhotoId)) {
      const { data } = await supabase.from('review_photos').select('reviews(user_id)').eq('id', reviewPhotoId).maybeSingle();
      target = (data as { reviews: { user_id: string | null } | null } | null)?.reviews?.user_id ?? null;
    } else if (isUuid(photoId)) {
      const { data } = await supabase.from('location_photos').select('user_id').eq('id', photoId).maybeSingle();
      target = (data as { user_id: string | null } | null)?.user_id ?? null;
    } else if (isUuid(reviewId)) {
      const { data } = await supabase.from('reviews').select('user_id').eq('id', reviewId).maybeSingle();
      target = (data as { user_id: string | null } | null)?.user_id ?? null;
    }
    if (!target || target === user.id) return redirect(back);
    await blockUser(supabase, user.id, target);
  } catch (error) {
    console.error('Block failed', error);
    return redirect(`${back}?blocked=0`);
  }
  return redirect(`${back}?blocked=1`);
};
