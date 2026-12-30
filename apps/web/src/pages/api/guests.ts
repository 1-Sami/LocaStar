import {
  deleteShare,
  leavePrivateEvent,
  searchShareCandidates,
  setGuestListVisible,
  setGuestsCanInvite,
  inviteCohost,
  removeCohost,
  respondToCohostInvite,
  setRsvp,
  shareLocation,
} from '@locastar/shared';
import type { APIRoute } from 'astro';

import { localePath } from '../../i18n/ui';
import { currentUser } from '../../lib/auth';
import { isUuid } from '../../lib/ids';
import { safePath } from '../../lib/redirects';

export const prerender = false;

/*
 * The guest list of a private event, from the website (0171).
 *
 * The app picks guests from a search-as-you-type sheet; this site has no
 * script for that, so the host types a username and it is looked up here. An
 * exact match only, case aside: inviting the nearest spelling would put a
 * private party in a stranger's notifications.
 *
 * Every write is the visitor's own, so the database decides who may do what:
 * the creator invites, and so may a guest when the host allows it (0173);
 * only the creator flips the switches; the host, the sender or that guest can
 * delete an invitation. Nothing here is the guard.
 */
const withParam = (path: string, key: string, value: string) =>
  `${path}${path.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(value)}`;

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const { user, supabase } = await currentUser(cookies, request.headers);

  const form = await request.formData();
  const action = String(form.get('action') ?? '');
  const locationId = String(form.get('locationId') ?? '');
  const back = safePath(String(form.get('back') ?? '/'));
  const lang = back === '/sv' || back.startsWith('/sv/') ? 'sv' : 'en';

  if (!user) {
    return redirect(`${localePath('/auth/sign-in', lang)}?next=${encodeURIComponent(back)}`);
  }

  try {
    switch (action) {
      /*
       * Picked from the Invite people box (website mockup: Private): ticked
       * friends and people found by the search, by id, with one optional note.
       * RLS decides each one, as for a typed username below.
       */
      case 'invite-many': {
        const ids = [...new Set(form.getAll('recipientId').map(String).filter((id) => isUuid(id) && id !== user.id))];
        if (ids.length === 0) return redirect(withParam(back, 'guestError', 'none') + '#invite');
        const note = String(form.get('note') ?? '').trim().slice(0, 500) || null;
        for (const recipientId of ids) await shareLocation(supabase, { locationId, senderId: user.id, recipientId, note });
        return redirect(withParam(back, 'guestDone', 'invited') + '#guests');
      }
      /*
       * Share a public place with somebody (website mockup: Place, Share): the
       * same location_shares row the app's share sheet writes, which RLS only
       * allows for a public place or your own.
       */
      case 'share': {
        const recipientId = String(form.get('recipientId') ?? '');
        if (!isUuid(recipientId) || recipientId === user.id) return redirect(back);
        await shareLocation(supabase, { locationId, senderId: user.id, recipientId, note: null });
        return redirect(withParam(back, 'shared', '1') + '#share');
      }
      case 'unshare':
        await deleteShare(supabase, String(form.get('shareId') ?? ''));
        return redirect(withParam(back, 'shared', '0') + '#share');
      case 'invite': {
        const username = String(form.get('username') ?? '').trim().replace(/^@/, '');
        if (username.length < 2) return redirect(withParam(back, 'guestError', 'notfound') + '#guests');
        const matches = await searchShareCandidates(supabase, username, user.id);
        // An email only ever matches exactly (search_share_candidates), and an
        // exact match is ranked first (0172); a username must match in full.
        const match = username.includes('@')
          ? matches[0]
          : matches.find((c) => (c.username ?? '').toLowerCase() === username.toLowerCase());
        if (!match) return redirect(withParam(back, 'guestError', 'notfound') + '#guests');
        await shareLocation(supabase, { locationId, senderId: user.id, recipientId: match.id, note: null });
        return redirect(withParam(back, 'guestDone', 'invited') + '#guests');
      }
      case 'remove':
        await deleteShare(supabase, String(form.get('shareId') ?? ''));
        return redirect(withParam(back, 'guestDone', 'removed') + '#guests');
      // Co-hosts (0176): the host asks and ends it; the person asked answers.
      case 'make-cohost':
        await inviteCohost(supabase, String(form.get('shareId') ?? ''));
        return redirect(withParam(back, 'guestDone', 'asked') + '#guests');
      case 'remove-cohost':
        await removeCohost(supabase, String(form.get('shareId') ?? ''));
        return redirect(withParam(back, 'guestDone', 'saved') + '#guests');
      case 'cohost-accept':
      case 'cohost-decline':
        await respondToCohostInvite(supabase, locationId, action === 'cohost-accept');
        return redirect(withParam(back, 'guestDone', 'saved') + '#guests');
      case 'can-invite':
        await setGuestsCanInvite(supabase, locationId, String(form.get('allowed') ?? '') === '1');
        return redirect(withParam(back, 'guestDone', 'saved') + '#guests');
      case 'list-visible':
        await setGuestListVisible(supabase, locationId, String(form.get('visible') ?? '') === '1');
        return redirect(withParam(back, 'guestDone', 'saved') + '#guests');
      case 'rsvp': {
        // I'm coming / I can't come (0196). Sent again, it changes the answer;
        // an empty answer takes it back. The database checks it is their event.
        const answer = String(form.get('answer') ?? '');
        await setRsvp(supabase, locationId, answer === 'coming' || answer === 'cant' ? answer : null);
        return redirect(withParam(back, 'guestDone', 'rsvp') + '#rsvp');
      }
      case 'leave':
        await leavePrivateEvent(supabase, locationId, user.id);
        // The event is no longer theirs to see; its page would be a 404.
        return redirect(withParam(localePath('/account', lang), 'done', 'left-event'));
      default:
        return redirect(back);
    }
  } catch (error) {
    console.error('Guest list action failed', action, error);
    // 42501 is RLS saying no: a guest inviting the host, or someone blocked by
    // or blocking the host. "Try again" would be the wrong advice for that.
    const refused = action === 'invite' && (error as { code?: string } | null)?.code === '42501';
    return redirect(withParam(back, 'guestError', refused ? 'refused' : 'failed') + '#guests');
  }
};
