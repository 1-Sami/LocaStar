import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text } from 'react-native';

import { AuthDone, AuthPage, authStyles } from '@/components/redesign/auth-parts';
import { Field, Input } from '@/components/redesign/form';
import { SheetButton } from '@/components/redesign/sheet';
import { usePalette } from '@/hooks/use-palette';
import { authErrorKey } from '@/lib/auth-errors';
import { authRedirectTo } from '@/lib/auth-redirect';
import { supabase } from '@/lib/supabase';

/*
 * Forgot your password? (mockup: Forgot, ForgotSent). The answer never says
 * whether the address has an account — "if there is an account" — so the form
 * cannot be used to find out who uses Locastar.
 */
export default function ForgotPasswordScreen() {
  const palette = usePalette();
  const router = useRouter();
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [resent, setResent] = useState(false);

  const send = async () => {
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: authRedirectTo('/reset-password'),
    });
    return resetError;
  };

  const onSubmit = async () => {
    setSubmitting(true);
    setError(null);
    const resetError = await send();
    setSubmitting(false);
    if (resetError) {
      setError(t(authErrorKey(resetError)));
      return;
    }
    setSent(true);
  };

  if (sent) {
    return (
      <AuthPage title={t('redesign.forgotPassword')}>
        <AuthDone
          title={t('auth.checkYourEmail')}
          body={t('redesign.forgotSentBody', { email: email.trim() })}
          action={{ label: t('auth.backToLogIn'), onPress: () => router.back() }}
          again={{
            label: resent ? t('redesign.sentAgain') : t('redesign.sendAgain'),
            enabled: !resent,
            onPress: () =>
              void send().then((resendError) => {
                if (resendError) console.error('Failed to resend the reset link', resendError);
                else setResent(true);
              }),
          }}
        />
      </AuthPage>
    );
  }

  return (
    <AuthPage title={t('redesign.forgotPassword')}>
      <Text style={[authStyles.body, { color: palette.textMuted }]}>{t('redesign.forgotIntro')}</Text>
      <Field label={t('auth.email')}>
        <Input
          value={email}
          onChangeText={(v) => {
            setEmail(v);
            setError(null);
          }}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="emailAddress"
          autoComplete="email"
          accessibilityLabel={t('auth.email')}
        />
      </Field>
      {error && <Text style={[authStyles.body, { color: palette.dangerText }]}>{error}</Text>}
      <SheetButton
        label={submitting ? t('auth.sending') : t('redesign.sendLink')}
        enabled={!submitting && email.includes('@')}
        onPress={onSubmit}
      />
    </AuthPage>
  );
}
