import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text } from 'react-native';

import { AuthPage, AuthSwitch, authStyles } from '@/components/redesign/auth-parts';
import { Field, Input, PasswordField } from '@/components/redesign/form';
import { SheetButton } from '@/components/redesign/sheet';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';

/* Log in (mockup: Login, LoginWrong). */
export default function SignInScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { signInWithPassword } = useAuth();
  const router = useRouter();
  const palette = usePalette();
  const { t } = useTranslation();

  const onSubmit = async () => {
    setSubmitting(true);
    setError(null);
    const { error: signInError } = await signInWithPassword(email.trim(), password);
    setSubmitting(false);
    if (signInError) {
      // The mockup's one sentence for the common case; every other failure
      // (unconfirmed email, rate limit, no network) keeps its own message,
      // because "wrong password" would send them after the wrong fix.
      setError(signInError === 'authError.invalidCredentials' ? t('redesign.loginWrong') : t(signInError));
      return;
    }
    router.back();
  };

  const edit = (set: (v: string) => void) => (v: string) => {
    set(v);
    setError(null);
  };

  return (
    <AuthPage title={t('auth.logIn')}>
      <Field label={t('auth.email')}>
        <Input
          value={email}
          onChangeText={edit(setEmail)}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="emailAddress"
          autoComplete="email"
          accessibilityLabel={t('auth.email')}
        />
      </Field>
      <Field label={t('auth.password')}>
        <PasswordField value={password} onChangeText={edit(setPassword)} accessibilityLabel={t('auth.password')} />
        <Pressable onPress={() => router.push('/forgot-password')} accessibilityRole="link" style={styles.forgot}>
          <Text style={[authStyles.link, { color: palette.tealBright }]}>{t('redesign.forgotPassword')}</Text>
        </Pressable>
      </Field>

      {error && <Text style={[authStyles.body, { color: palette.dangerText }]}>{error}</Text>}

      <SheetButton
        label={submitting ? t('auth.loggingIn') : t('auth.logIn')}
        enabled={!submitting && email.includes('@') && password.length > 0}
        onPress={onSubmit}
      />

      <AuthSwitch question={t('redesign.noAccountYet')} link={t('redesign.createAccount')} onPress={() => router.replace('/sign-up')} />

      {/* Not in the mockup, kept on purpose: App Store guideline 1.2 asks for
          the terms "before registering or logging in" — they were once only on
          the registering half, so someone who already had an account never
          met them. */}
      <Text style={[authStyles.small, styles.consent, { color: palette.textMuted }]}>
        {t('redesign.consentLoginBefore')}
        <Link href={'/legal/terms' as never}>
          <Text style={[authStyles.inlineLink, { color: palette.tealBright }]}>{t('nav.termsOfService')}</Text>
        </Link>
        {t('auth.consentBetween')}
        <Link href={'/legal/privacy' as never}>
          <Text style={[authStyles.inlineLink, { color: palette.tealBright }]}>{t('nav.privacyPolicy')}</Text>
        </Link>
        {t('auth.consentAfter')}
      </Text>
    </AuthPage>
  );
}

const styles = StyleSheet.create({
  forgot: { alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center' },
  consent: { textAlign: 'center' },
});
