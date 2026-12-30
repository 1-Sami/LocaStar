import {
  respondToOrgInvitation,
  fetchMyAchievementCounts,
  fetchMyAchievementCountsV2,
  summariseV2,
  fetchProfile,
  setFeaturedBadges,
  summarise,
  toggleFeaturedBadge,
  removeReviewReply,
  replyToReview,
  acceptFriendRequest,
  submitFeedback,
  FeedbackDailyLimitReached,
  unblockUser,
  sendFriendRequest,
  deleteAllNotifications,
  deleteNotification,
  isValidUsername,
  markAllNotificationsRead,
  removeFriendship,
  respondToRoleInvitation,
  updateProfile,
  fetchMyPrivateProfile,
  type NotificationPreferences,
} from '@locastar/shared';
import type { APIRoute } from 'astro';

import { localePath } from '../../i18n/ui';
import { currentUser } from '../../lib/auth';
import { safePath } from '../../lib/redirects';

export const prerender = false;

/*
 * The account page's own writes: friends, notifications and settings.
 *
 * One endpoint rather than three, because they share every line of this except
 * the middle — the session, the redirect back, and the rule that a signed-out
 * request is bounced to sign-in rather than silently doing nothing.
 *
 * POST and a redirect, like the other routes here, so every control on the
 * account page is a plain form and none of it needs JavaScript.
 *
 * Every write goes through the visitor's own session, so RLS decides who may
 * do what. Nothing here re-implements that check.
 */
/*
 * Adds one query parameter to the page we are sending somebody back to.
 *
 * Every `back` from the account page already carries ?show=<section>, and
 * this used to append a second "?" — /account?show=settings?done=… — which
 * made the section name "settings?done=…", matched nothing, and returned
 * people to an empty page instead of to the confirmation. Every button on the
 * page did it, and nobody noticed because the write itself had worked.
 */
const withParam = (back: string, key: string, value: string) =>
  `${back}${back.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(value)}`;

/*
 * Why a sign-in change failed, as a short code the page turns into a sentence
 * in the reader's language. Keyed on auth-js's stable `code`, like the app's
 * auth-errors.ts, never on the message text.
 */
const authFailure = (code: string | undefined) => {
  switch (code) {
    case 'email_exists':
    case 'user_already_exists':
    case 'identity_already_exists':
      return 'taken';
    case 'email_address_invalid':
    case 'validation_failed':
      return 'invalid';
    case 'weak_password':
      return 'weak';
    case 'same_password':
      return 'same';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'rate';
    default:
      return 'generic';
  }
};

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const { user, supabase } = await currentUser(cookies, request.headers);

  const form = await request.formData();
  const action = String(form.get('action') ?? '');
  const back = safePath(String(form.get('back') ?? '/account'));
  const lang = back === '/sv' || back.startsWith('/sv/') ? 'sv' : 'en';

  if (!user) {
    return redirect(`${localePath('/auth/sign-in', lang)}?next=${encodeURIComponent(back)}`);
  }

  try {
    switch (action) {
      /* ------------------------------------------------------------ friends -- */
      case 'friend-accept':
        await acceptFriendRequest(supabase, String(form.get('friendshipId') ?? ''));
        break;
      /*
       * Decline, unfriend and cancel-my-request are all the same row going
       * away — friendships has no 'declined' state, which is exactly why
       * blocking exists (see migration 0068). Three labels, one write.
       */
      case 'friend-remove':
        await removeFriendship(supabase, String(form.get('friendshipId') ?? ''));
        break;
      /*
       * Add friend (website mockup: Friends): picked from the same search as
       * the Share box (api/people), so by id. The database decides who may be
       * asked — not someone who blocked you, not twice.
       */
      case 'friend-add': {
        const target = String(form.get('recipientId') ?? '');
        if (!/^[0-9a-f-]{36}$/i.test(target) || target === user.id) break;
        await sendFriendRequest(supabase, user.id, target);
        break;
      }

      /* ------------------------------------------------------ notifications -- */
      case 'notifications-read-all':
        await markAllNotificationsRead(supabase, user.id);
        break;
      case 'notification-delete':
        await deleteNotification(supabase, String(form.get('notificationId') ?? ''));
        break;
      /*
       * Send feedback (website mockup: Feedback): the app's form, anonymous,
       * through the same submit_feedback the app uses, which also caps it at
       * five a day. A signed-out call is refused by the database (0155 undone).
       */
      case 'feedback': {
        const category = String(form.get('category') ?? 'general');
        const message = String(form.get('message') ?? '').trim().slice(0, 2000);
        if (message.split(/\s+/).filter(Boolean).length < 3) return redirect(withParam(back, 'feedback', 'short'));
        try {
          await submitFeedback(supabase, {
            category: category === 'feature_request' || category === 'feature_removal' ? category : 'general',
            message,
            appRelease: 'web',
            platform: 'web',
          });
        } catch (error) {
          return redirect(withParam(back, 'feedback', error instanceof FeedbackDailyLimitReached ? 'limit' : 'failed'));
        }
        return redirect(withParam(back, 'feedback', 'sent'));
      }
      case 'unblock':
        await unblockUser(supabase, String(form.get('blockId') ?? ''));
        break;
      // "Delete all" (website mockup: Notifications).
      case 'notifications-delete-all':
        await deleteAllNotifications(supabase, user.id);
        break;

      /* ---------------------------------------------- role invitations -- */
      /*
       * Answering an invitation to become a Superuser (0169). The database
       * checks it is the caller's own and still open; a stale button — the
       * Admin withdrew it meanwhile — lands on the generic error, which is
       * the truth.
       */
      case 'role-invite-accept':
      case 'role-invite-decline':
        await respondToRoleInvitation(
          supabase,
          String(form.get('invitationId') ?? ''),
          action === 'role-invite-accept'
        );
        break;

      /*
       * Answering an invitation to join an organisation as staff (0183).
       * The database checks it is the caller's own and still open.
       */
      /* An organisation's reply to a review of its place (0185), from the
         Reviews section of its own account page. The database checks the
         review is of one of its places. */
      case 'reply':
        await replyToReview(supabase, String(form.get('reviewId') ?? ''), String(form.get('reply') ?? '').slice(0, 1000));
        return redirect(withParam(back, 'done', 'reply') + `#review-${String(form.get('reviewId') ?? '')}`);
      case 'remove-reply':
        await removeReviewReply(supabase, String(form.get('reviewId') ?? ''));
        return redirect(withParam(back, 'done', 'remove-reply'));

      /* A badge on or off the profile picture (0188). The toggle is worked out
         here from the real counts, so only earned badges can be added and three
         is the most; a fourth just leaves the picture as it was. */
      case 'feature-badge': {
        const [counts, me] = await Promise.all([
          fetchMyAchievementCounts(supabase),
          fetchProfile(supabase, user.id),
        ]);
        const result = toggleFeaturedBadge(summarise(counts), me.featured_badges, String(form.get('key') ?? ''));
        if (!('full' in result)) await setFeaturedBadges(supabase, result.keys);
        return redirect(withParam(back, 'done', 'picture'));
      }

      /*
       * The three badges on your picture, from the 2027 Badges page (website
       * mockup: Badges): add one, take one off, or swap the one in a slot.
       * Only badges you have earned in the 37-badge system can be chosen.
       */
      case 'feature-badge-v2': {
        const [counts, me] = await Promise.all([fetchMyAchievementCountsV2(supabase), fetchProfile(supabase, user.id)]);
        if (!counts) break;
        const earned = new Set(summariseV2(counts, Date.now()).badges.filter((b) => b.earned).map((b) => b.id));
        let keys = (me.featured_badges ?? []).filter((k) => earned.has(k)).slice(0, 3);
        const key = String(form.get('key') ?? '');
        const op = String(form.get('op') ?? 'add');
        const slot = Number(form.get('slot'));
        if (op === 'remove') keys = keys.filter((k) => k !== key);
        else if (earned.has(key) && !keys.includes(key)) {
          if (op === 'replace' && Number.isInteger(slot) && slot >= 0 && slot < keys.length) keys[slot] = key;
          else if (keys.length < 3) keys.push(key);
        }
        await setFeaturedBadges(supabase, keys);
        return redirect(withParam(back, 'done', 'picture'));
      }

      case 'org-invite-accept':
      case 'org-invite-decline':
        await respondToOrgInvitation(
          supabase,
          String(form.get('organisationId') ?? ''),
          action === 'org-invite-accept'
        );
        break;

      /* ----------------------------------------------------------- settings -- */
      /*
       * Replaces the old display-name-and-bio form, which edited two fields
       * nothing ever shows. Same rule as sign-up, the app and the database's
       * check constraint; the unique constraint is what says "taken", so the
       * answer cannot go stale between checking and saving. A restricted
       * account is refused by the restrict_banned_profile_edit trigger and
       * lands on "generic".
       */
      case 'settings-username': {
        const username = String(form.get('username') ?? '').trim();
        const fail = (reason: string) => redirect(withParam(back, 'usernameError', reason) + '#username');
        if (!isValidUsername(username)) return fail('invalid');
        try {
          await updateProfile(supabase, user.id, { username });
        } catch (error) {
          if ((error as { code?: string } | null)?.code === '23505') return fail('taken');
          console.error('Username change failed', error);
          return fail('generic');
        }
        return redirect(withParam(back, 'done', 'settings-username') + '#username');
      }
      case 'settings-notifications': {
        /*
         * The app splits "shares" four ways (places, lists, event invitations,
         * friend requests); this form still has the one switch. Writing the
         * four boxes alone would drop the app's split keys, so the stored
         * object is read first and kept. The site's switch then means "all of
         * them": changing it sets the four together, and leaving it alone
         * leaves whatever was chosen in the app.
         */
        const current = (await fetchMyPrivateProfile(supabase).catch(() => null))?.notification_preferences;
        const shares = form.get('shares') !== null;
        const preferences: NotificationPreferences = {
          ...current,
          reviews: form.get('reviews') !== null,
          shares,
          marketing: form.get('marketing') !== null,
          reminders: form.get('reminders') !== null,
        };
        if (!current || current.shares !== shares) {
          preferences.places_shared = shares;
          preferences.lists_shared = shares;
          preferences.event_invitations = shares;
          preferences.friend_requests = shares;
        }
        await updateProfile(supabase, user.id, { notification_preferences: preferences });
        break;
      }
      case 'settings-locale': {
        /*
         * What the server writes to this person in, not what the site renders
         * in — the reminders are built by a scheduled job that cannot read a
         * cookie or a phone's storage. Constrained to the two we actually
         * send, so a hand-edited form cannot store a locale nothing speaks.
         */
        const locale = String(form.get('locale') ?? '');
        if (locale !== 'en' && locale !== 'sv') return redirect(withParam(back, 'accountError', '1'));
        await updateProfile(supabase, user.id, { locale });
        break;
      }

      /* ---------------------------------------------------- sign-in details -- */
      /*
       * Both need the current password, for the same reason as in the app: a
       * session left signed in on a shared or borrowed computer must not be
       * enough to take the account over. The check is a password grant for
       * the address the verified session belongs to — never one from the
       * form — so it can only ever confirm this person's own password, and it
       * refreshes this same session rather than starting another.
       */
      case 'settings-email':
      case 'settings-password': {
        const current = String(form.get('currentPassword') ?? '');
        const fail = (reason: string) => redirect(withParam(back, 'authError', reason) + '#signin');
        if (!current || !user.email) return fail('wrong');

        const { error: checkError } = await supabase.auth.signInWithPassword({
          email: user.email,
          password: current,
        });
        if (checkError) return fail(checkError.code === 'invalid_credentials' ? 'wrong' : authFailure(checkError.code));

        if (action === 'settings-email') {
          const email = String(form.get('email') ?? '').trim();
          if (!email || email.toLowerCase() === user.email.toLowerCase()) return fail('unchanged');
          /*
           * Confirmed from both inboxes (double_confirm_changes), and the
           * links land on /auth/confirmed — the same page and the same rule
           * as a change made in the app.
           */
          const { error } = await supabase.auth.updateUser(
            { email },
            { emailRedirectTo: new URL('/auth/confirmed', request.url).href }
          );
          if (error) return fail(authFailure(error.code));
          return redirect(withParam(back, 'done', 'settings-email') + '#signin');
        }

        const password = String(form.get('password') ?? '');
        /*
         * The rule from passwordProblem() in the app and the project's auth
         * settings. The form checks it too; this is what makes it true for a
         * request that skipped the form.
         */
        if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return fail('weak');
        if (password !== String(form.get('confirm') ?? '')) return fail('mismatch');
        /*
         * current_password is not a repeat of the check above: the project
         * requires it on every password update and rejects one without it.
         */
        const { error } = await supabase.auth.updateUser({ password, current_password: current });
        if (error) return fail(authFailure(error.code));
        return redirect(withParam(back, 'done', 'settings-password') + '#signin');
      }

      default:
        return new Response('Unknown action', { status: 400 });
    }
  } catch (error) {
    console.error('Account action failed', action, error);
    return redirect(withParam(back, 'accountError', '1'));
  }

  return redirect(withParam(back, 'done', action));
};
