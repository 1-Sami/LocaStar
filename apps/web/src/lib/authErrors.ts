/*
 * Supabase Auth's errors as sentences, by their code, the way the app's
 * lib/auth-errors.ts does. Its own messages are English-only and written for
 * developers ("Password should contain at least one character of each: ...").
 */
import type { UiKey } from '../i18n/ui';

type Translate = (key: UiKey, vars?: Record<string, string | number>) => string;

const KEY_BY_CODE: Record<string, UiKey> = {
  weak_password: 'v.auth.errWeak',
  email_address_invalid: 'v.auth.errEmail',
  // Probed in the app: a malformed address is the only thing that comes back
  // as validation_failed; every password problem is weak_password.
  validation_failed: 'v.auth.errEmail',
  over_email_send_rate_limit: 'v.auth.errEmailRate',
  over_request_rate_limit: 'v.auth.errRate',
  invalid_credentials: 'v.auth.errWrong',
};

export function authErrorText(error: { code?: string; message?: string }, t: Translate): string {
  const key = error.code ? KEY_BY_CODE[error.code] : undefined;
  if (key) return t(key);
  console.error('Auth error without a sentence', error.code, error.message);
  return t('v.auth.errGeneric');
}
