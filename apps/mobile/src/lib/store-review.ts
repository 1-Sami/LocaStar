import AsyncStorage from '@react-native-async-storage/async-storage';
import * as StoreReview from 'expo-store-review';
import { Platform } from 'react-native';

/**
 * The App Store / Google Play star popup, asked for politely.
 *
 * The owner dislikes apps that nag for ratings, so this is deliberately
 * stingy (agreed 2026-12-23):
 *   - only straight after something good: a second review posted, or a new
 *     badge or level celebrated. Never on launch.
 *   - never while the account is under a week old
 *   - at most once every four months on this device
 * Apple (three a year) and Google apply their own quotas on top and may show
 * nothing at all; there is no way to know whether the popup appeared.
 *
 * The native module had to ship in a store build (runtime 1.0.53). Whether it
 * is used is pure JS, so this switch can turn it off in an over-the-air
 * update without another binary.
 */
const ENABLED = true;

const MIN_ACCOUNT_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_GAP_MS = 120 * 24 * 60 * 60 * 1000;
// Per device, not per account: the rating belongs to the phone's store
// account, so a second LocaStar login on the same phone must not re-ask.
const LAST_ASKED_KEY = 'storeReview.lastAskedAt';
// Lets the screen underneath settle first (router.back(), a closing modal);
// a popup over a half-finished transition looks like a glitch.
const DELAY_MS = 900;

export async function maybeAskForStoreRating(accountCreatedAt: string | undefined): Promise<void> {
  if (!ENABLED || Platform.OS === 'web' || !accountCreatedAt) return;
  try {
    const created = Date.parse(accountCreatedAt);
    if (!Number.isFinite(created) || Date.now() - created < MIN_ACCOUNT_AGE_MS) return;

    const last = Number(await AsyncStorage.getItem(LAST_ASKED_KEY));
    if (last && Date.now() - last < MIN_GAP_MS) return;

    // isAvailableAsync, never hasAction: where the native popup is missing
    // (TestFlight, sideloaded Android), requestReview falls back to opening
    // the store page, which would throw the person out of the app.
    if (!(await StoreReview.isAvailableAsync())) return;

    await AsyncStorage.setItem(LAST_ASKED_KEY, String(Date.now()));
    setTimeout(() => {
      StoreReview.requestReview().catch(() => {});
    }, DELAY_MS);
  } catch {
    // A rating prompt is never worth an error in front of anyone.
  }
}
