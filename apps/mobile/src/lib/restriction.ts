import { fetchMyActiveBan } from '@locastar/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import type { TFunction } from 'i18next';

import { supabase } from '@/lib/supabase';

/**
 * An accurate message when a write was refused because the account is
 * restricted, or null when it wasn't.
 *
 * Every write path used to answer a refusal with "Something went wrong. Try
 * again." — which, for a restricted account, is false twice over: nothing went
 * wrong, and trying again will never work. The restriction is enforced in the
 * database (`not is_banned()` on the INSERT and UPDATE policies), so the app
 * only finds out by being told no.
 *
 * This asks the database rather than pattern-matching the error, because a
 * refusal arrives as a bare permission error that a restriction, a missing
 * grant and an ordinary policy miss all share. Checking the ban directly is
 * the only way to say something true. It costs one request, and only on a
 * path that has already failed.
 *
 * Wording is kept in step with the restriction notice on the Profile tab,
 * which is where the reason and the appeal link live.
 */
export async function restrictionMessage(
  userId: string | undefined,
  t: TFunction
): Promise<string | null> {
  if (!userId) return null;

  try {
    const ban = await fetchMyActiveBan(supabase, userId);
    if (!ban) return null;

    // Two whole sentences rather than one with an optional clause spliced into
    // the middle: where "until 3 May" sits in the sentence is not the same in
    // every language, and a fragment cannot be moved.
    return ban.expiresAt
      ? t('validation.restrictedUntil', { date: new Date(ban.expiresAt).toLocaleDateString() })
      : t('validation.restricted');
  } catch {
    // If the check itself fails, say nothing and let the caller fall back to
    // its own message rather than inventing a reason.
    return null;
  }
}

/** The restriction message when there is one, otherwise the caller's own. */
export async function writeFailureMessage(
  userId: string | undefined,
  fallback: string,
  t: TFunction
): Promise<string> {
  return (await restrictionMessage(userId, t)) ?? fallback;
}

/**
 * Whether the signed-in person's account is restricted right now, for screens
 * that grey out what they cannot do before they try (the redesign's padlocks).
 *
 * The database still refuses the write either way; this only decides what is
 * drawn. Re-asked whenever the screen comes into focus, so a ban lifted while
 * the app is open stops locking things on the next visit.
 */
export function useMyRestriction(userId: string | undefined): { restricted: boolean; until: string | null } {
  const [state, setState] = useState<{ restricted: boolean; until: string | null }>({ restricted: false, until: null });
  useFocusEffect(
    useCallback(() => {
      if (!userId) {
        setState({ restricted: false, until: null });
        return;
      }
      let cancelled = false;
      fetchMyActiveBan(supabase, userId)
        .then((ban) => {
          if (!cancelled) setState({ restricted: Boolean(ban), until: ban?.expiresAt ?? null });
        })
        .catch(() => {
          // Unknown is drawn as not restricted: the database is the real lock.
          if (!cancelled) setState({ restricted: false, until: null });
        });
      return () => {
        cancelled = true;
      };
    }, [userId])
  );
  return state;
}
