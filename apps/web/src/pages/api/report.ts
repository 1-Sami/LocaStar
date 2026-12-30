import { reportLocation, reportReview } from '@locastar/shared';
import type { APIRoute } from 'astro';

import { localePath } from '../../i18n/ui';
import { currentUser } from '../../lib/auth';
import { isUuid } from '../../lib/ids';
import { safePath } from '../../lib/redirects';

export const prerender = false;

/*
 * The report box on a place page (website mockup: Place — Report this place,
 * this review, this photo). The app's three reasons (redesign/report-sheet.tsx),
 * stored in English as the app stores them, so a moderator cannot tell which
 * surface a report came from. /report stays for links already out there.
 *
 * A report needs an account: an anonymous one has nobody to tell the outcome
 * to, and nothing to stop one person filing a hundred.
 */
const REASONS = ['Wrong information', 'Inappropriate content', 'Other'];

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const form = await request.formData();
  const back = safePath(String(form.get('back') ?? '/'));
  const lang = back === '/sv' || back.startsWith('/sv/') ? 'sv' : 'en';
  const box = String(form.get('box') ?? 'report');

  const { user, supabase } = await currentUser(cookies, request.headers);
  if (!user) return redirect(`${localePath('/auth/sign-in', lang)}?next=${encodeURIComponent(back)}`);

  const locationId = String(form.get('locationId') ?? '');
  const reviewId = String(form.get('reviewId') ?? '');
  const photoId = String(form.get('photoId') ?? '');
  const reason = String(form.get('reason') ?? '');
  const details = String(form.get('details') ?? '').trim().slice(0, 1000);

  // Back to the same box, with what it was about, when something is missing.
  const again = (why: string) => {
    const q = new URLSearchParams({ reportError: why });
    if (isUuid(reviewId)) q.set('rid', reviewId);
    if (isUuid(photoId)) q.set('pid', photoId);
    return redirect(`${back}?${q}#${/^[a-z]+$/.test(box) ? box : 'report'}`);
  };
  if (!REASONS.includes(reason)) return again('reason');
  if (reason === 'Other' && !details) return again('details');

  try {
    if (isUuid(reviewId)) {
      await reportReview(supabase, {
        reviewId,
        reporterId: user.id,
        reason,
        details: details || null,
        reviewPhotoId: isUuid(photoId) ? photoId : null,
      });
    } else if (isUuid(locationId)) {
      await reportLocation(supabase, {
        locationId,
        reporterId: user.id,
        reason,
        details: details || null,
        locationPhotoId: isUuid(photoId) ? photoId : null,
      });
    } else {
      return new Response('Nothing to report', { status: 400 });
    }
  } catch (error) {
    console.error('Report failed', error);
    return again('1');
  }
  return redirect(`${back}?reported=1`);
};
