import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text } from 'react-native';

import { AuthDone, AuthPage, AuthSwitch, authStyles } from '@/components/redesign/auth-parts';
import { CheckBox, Field, Input, PasswordField } from '@/components/redesign/form';
import { SheetButton } from '@/components/redesign/sheet';
import { emailTypoSuggestion, passwordProblem } from '@/constants/auth';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { authRedirectTo } from '@/lib/auth-redirect';
import { supabase } from '@/lib/supabase';
import { usernameProblem } from '@/lib/username';

/*
 * Create account (mockup: Signup, SignupReady, SignupSent).
 *
 * One password box, as the mockup has it: the eye shows what was typed, which
 * catches a typo better than typing it twice blind, and a forgotten password
 * is one email away.
 */

// Deliberately loose — real validation is the confirmation email. This only
// catches obvious typos before submitting.
const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

export default function SignUpScreen() {
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmationSent, setConfirmationSent] = useState(false);
  const [resent, setResent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const { signUpWithPassword } = useAuth();
  const router = useRouter();
  const palette = usePalette();
  const { t } = useTranslation();

  // Only complain once they've actually started typing, so the form doesn't
  // greet them with errors for fields they haven't filled in yet.
  const problem = passwordProblem(password);
  const trimmedUsername = username.trim();
  const usernameIssue = usernameProblem(trimmedUsername);
  const showUsernameProblem = trimmedUsername.length > 0 && usernameIssue !== null;
  const emailLooksValid = EMAIL_PATTERN.test(email.trim());
  const showEmailProblem = email.trim().length > 0 && !emailLooksValid;
  // A domain that cannot exist blocks submitting rather than just warning. The
  // account would be created and the confirmation mail would hard bounce, which
  // leaves someone locked out with nothing on screen to explain it.
  const typoSuggestion = emailLooksValid ? emailTypoSuggestion(email) : null;
  const canSubmit =
    emailLooksValid &&
    typoSuggestion === null &&
    usernameIssue === null &&
    problem === null &&
    // Ticking the box is part of being able to submit, not a warning after the
    // fact: App Review wants the terms agreed to before an account exists, and
    // a link somebody may or may not have opened does not evidence that.
    acceptedTerms;

  const onSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    const { error: signUpError, needsEmailConfirmation } = await signUpWithPassword(email.trim(), password, trimmedUsername);
    setSubmitting(false);
    if (signUpError) {
      setError(t(signUpError));
      return;
    }
    if (needsEmailConfirmation) {
      setConfirmationSent(true);
      return;
    }
    router.back();
  };

  const resend = async () => {
    const { error: resendError } = await supabase.auth.resend({
      type: 'signup',
      email: email.trim(),
      options: { emailRedirectTo: authRedirectTo('/auth/confirmed') },
    });
    if (resendError) {
      console.error('Failed to resend the confirmation email', resendError);
      return;
    }
    setResent(true);
  };

  if (confirmationSent) {
    return (
      <AuthPage title={t('redesign.createAccount')}>
        <AuthDone
          title={t('auth.checkYourEmail')}
          body={t('redesign.signupSentBody', { email: email.trim() })}
          action={{ label: t('auth.logIn'), onPress: () => router.replace('/sign-in') }}
          again={{ label: resent ? t('redesign.sentAgain') : t('redesign.sendAgain'), onPress: () => void resend(), enabled: !resent }}
        />
      </AuthPage>
    );
  }

  return (
    <AuthPage title={t('redesign.createAccount')}>
      <Field label={t('auth.email')}>
        <Input
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="emailAddress"
          autoComplete="email"
          accessibilityLabel={t('auth.email')}
        />
        {showEmailProblem && <Text style={[authStyles.small, { color: palette.dangerText }]}>{t('auth.emailInvalid')}</Text>}
        {/* Tappable, because retyping the whole address to fix one letter is
            how people give up. */}
        {typoSuggestion && (
          <Pressable onPress={() => setEmail(typoSuggestion)} accessibilityRole="button">
            <Text style={[authStyles.small, { color: palette.dangerText }]}>{t('auth.emailTypo', { suggestion: typoSuggestion })}</Text>
          </Pressable>
        )}
      </Field>

      <Field label={t('auth.username')}>
        <Input value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} accessibilityLabel={t('auth.username')} />
        <Text style={[authStyles.small, { color: showUsernameProblem ? palette.dangerText : palette.textMuted }]}>
          {showUsernameProblem ? t(usernameIssue.key, usernameIssue.params) : t('redesign.usernameHelp')}
        </Text>
      </Field>

      <Field label={t('auth.password')}>
        <PasswordField value={password} onChangeText={setPassword} isNew accessibilityLabel={t('auth.password')} />
        <Text style={[authStyles.small, { color: password && problem ? palette.dangerText : palette.textMuted }]}>
          {password && problem ? t(problem.key, problem.params) : t('redesign.passwordRule')}
        </Text>
      </Field>

      {/* The box is the whole row, so the label is part of the tap target. The
          links still open, because a Link inside a Pressable takes the touch.
          The sentence is split into three keys because two links sit inside
          it: Swedish needs "våra ... och vår ..." where English has "our ...
          and ...". */}
      <Pressable
        style={styles.consentRow}
        onPress={() => setAcceptedTerms((accepted) => !accepted)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: acceptedTerms }}>
        <CheckBox on={acceptedTerms} />
        <Text style={[authStyles.body, { flex: 1, color: palette.text }]}>
          {t('auth.consentCheckboxBefore')}
          <Link href={'/legal/terms' as never}>
            <Text style={[authStyles.inlineLink, { color: palette.tealBright }]}>{t('nav.termsOfService')}</Text>
          </Link>
          {t('auth.consentBetween')}
          <Link href={'/legal/privacy' as never}>
            <Text style={[authStyles.inlineLink, { color: palette.tealBright }]}>{t('nav.privacyPolicy')}</Text>
          </Link>
          {t('auth.consentAfter')}
        </Text>
      </Pressable>

      {error && <Text style={[authStyles.body, { color: palette.dangerText }]}>{error}</Text>}

      <SheetButton
        label={submitting ? t('auth.signingUp') : t('redesign.createAccount')}
        enabled={!submitting && canSubmit}
        onPress={onSubmit}
      />

      <AuthSwitch question={t('auth.alreadyHaveAccount')} link={t('auth.logIn')} onPress={() => router.replace('/sign-in')} />
    </AuthPage>
  );
}

const styles = StyleSheet.create({
  consentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
});
