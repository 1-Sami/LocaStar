import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Platform, Text } from 'react-native';

import { AuthDone, AuthPage, authStyles } from '@/components/redesign/auth-parts';
import { Field, PasswordField } from '@/components/redesign/form';
import { SheetButton } from '@/components/redesign/sheet';
import { passwordProblem } from '@/constants/auth';
import { usePalette } from '@/hooks/use-palette';
import { APP_SCHEME_URL } from '@/lib/auth-redirect';
import { authErrorKey } from '@/lib/auth-errors';
import { supabase } from '@/lib/supabase';

export default function ResetPasswordScreen() {
  const { t } = useTranslation();
  const palette = usePalette();
  const router = useRouter();
  const { code } = useLocalSearchParams<{ code?: string }>();

  const [exchanging, setExchanging] = useState(true);
  /*
   * Whether the link was usable, not the sentence saying so.
   *
   * Storing the translated text meant the effect that validates the link
   * depended on t, and adding t to its dependencies would re-run the whole
   * session exchange every time the language changed. Keeping the fact here
   * and translating at render also means the message follows a language
   * switch, which a stored string would not.
   */
  const [linkInvalid, setLinkInvalid] = useState(false);
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const fail = () => {
      if (!cancelled) {
        setLinkInvalid(true);
        setExchanging(false);
      }
    };
    const succeed = () => {
      if (!cancelled) setExchanging(false);
    };

    // Supabase hands the recovery session back in one of two shapes depending
    // on the auth flow: PKCE puts a `?code=` in the query, while the implicit
    // flow (the client default here) puts the tokens in the URL *fragment*.
    // This screen only ever read `?code=`, so a real reset link reported
    // itself as expired. Accept both.
    if (code) {
      supabase.auth
        .exchangeCodeForSession(code)
        .then(({ error: exchangeError }) => (exchangeError ? fail() : succeed()))
        .catch(fail);
      return () => {
        cancelled = true;
      };
    }

    const fragment = typeof window !== 'undefined' ? window.location.hash : '';
    if (fragment) {
      const params = new URLSearchParams(fragment.replace(/^#/, ''));
      const accessToken = params.get('access_token');
      const refreshToken = params.get('refresh_token');
      if (accessToken && refreshToken) {
        supabase.auth
          .setSession({ access_token: accessToken, refresh_token: refreshToken })
          .then(({ error: sessionError }) => (sessionError ? fail() : succeed()))
          .catch(fail);
        return () => {
          cancelled = true;
        };
      }
    }

    fail();
    return () => {
      cancelled = true;
    };
  }, [code]);

  // One box with an eye to show it, as on Create account (mockup: NewPassword).
  const problem = passwordProblem(password);
  const canSave = problem === null && !saving;

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (updateError) {
      setError(t(authErrorKey(updateError)));
      return;
    }
    setSaved(true);
  };

  if (saved) {
    return (
      <AuthPage title={t('redesign.newPassword')}>
        {/*
          Reset links are read wherever mail is read, so this page is usually
          reached in a browser — and `router.replace('/')` there meant the
          website's home page. The reset worked and the person was simply left
          on the website wondering what had happened. /auth/confirmed already
          solved this; the same handoff belongs here.

          Not fired automatically, for the reason given there: on a desktop, or
          a phone without the app installed, an unhandled scheme throws a
          browser error dialog. A button press is a choice.
        */}
        <AuthDone
          icon={false}
          title={t('redesign.passwordChangedTitle')}
          body={t('redesign.passwordChangedBody')}
          action={{
            label: Platform.OS === 'web' ? t('common.openApp') : t('common.continue'),
            onPress: () => {
              if (Platform.OS === 'web') window.location.href = APP_SCHEME_URL;
              else router.replace('/');
            },
          }}
        />
      </AuthPage>
    );
  }

  if (exchanging) {
    return (
      <AuthPage title={t('redesign.newPassword')}>
        <ActivityIndicator color={palette.textMuted} style={{ marginTop: 24 }} />
        <Text style={[authStyles.body, { color: palette.textMuted, textAlign: 'center' }]}>{t('resetPassword.verifying')}</Text>
      </AuthPage>
    );
  }

  if (linkInvalid) {
    return (
      <AuthPage title={t('redesign.newPassword')}>
        <AuthDone
          icon={false}
          title={t('resetPassword.linkExpired')}
          body={t('resetPassword.invalidLink')}
          action={{ label: t('resetPassword.requestNewLink'), onPress: () => router.replace('/forgot-password' as never) }}
        />
      </AuthPage>
    );
  }

  return (
    <AuthPage title={t('redesign.newPassword')}>
      <Field label={t('redesign.newPassword')}>
        <PasswordField value={password} onChangeText={setPassword} isNew accessibilityLabel={t('redesign.newPassword')} />
        <Text style={[authStyles.small, { color: password && problem ? palette.dangerText : palette.textMuted }]}>
          {password && problem ? t(problem.key, problem.params) : t('redesign.passwordRule')}
        </Text>
      </Field>
      {error && <Text style={[authStyles.body, { color: palette.dangerText }]}>{error}</Text>}
      <SheetButton label={t('redesign.savePassword')} enabled={canSave} onPress={handleSave} />
    </AuthPage>
  );
}
