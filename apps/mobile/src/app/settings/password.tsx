import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Field, PasswordField } from '@/components/redesign/form';
import { SheetButton } from '@/components/redesign/sheet';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { authErrorKey } from '@/lib/auth-errors';
import { useAuth } from '@/lib/auth-context';
import { verifyCurrentPassword } from '@/lib/reauth';
import { supabase } from '@/lib/supabase';

// The same rule as sign-up and the auth settings: 8 or more, letters and digits.
const strongEnough = (p: string) => p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p);

/** Change password (mockup: SettingsPassword). */
export default function PasswordScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const palette = usePalette();
  const { session } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const mismatch = confirmPassword.length > 0 && confirmPassword !== password;
  const canSave = Boolean(currentPassword && strongEnough(password) && password === confirmPassword && !saving);

  const save = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    // Anyone holding an unlocked phone could otherwise take the account; this
    // also refreshes the session, which "Secure password change" wants.
    const confirmed = await verifyCurrentPassword(session?.user.email ?? '', currentPassword);
    if (!confirmed) {
      setError(t('settings.wrongPassword'));
      setSaving(false);
      return;
    }
    // The project requires current_password on the update itself; verifying it
    // above proves nothing to the server, only sending it does.
    const { error: updateError } = await supabase.auth.updateUser({ password, current_password: currentPassword });
    setSaving(false);
    if (updateError) {
      setError(t(authErrorKey(updateError)));
      return;
    }
    setSaved(true);
    setCurrentPassword('');
    setPassword('');
    setConfirmPassword('');
  };

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ title: t('redesign.changePassword') }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Field label={t('redesign.currentPassword')}>
            <PasswordField value={currentPassword} onChangeText={setCurrentPassword} accessibilityLabel={t('redesign.currentPassword')} />
            <Pressable onPress={() => router.push('/forgot-password')} accessibilityRole="link" style={styles.forgot}>
              <Text style={[styles.link, { color: palette.tealBright }]}>{t('redesign.forgotPassword')}</Text>
            </Pressable>
          </Field>
          <Field label={t('redesign.newPassword')}>
            <PasswordField value={password} onChangeText={setPassword} isNew accessibilityLabel={t('redesign.newPassword')} />
            <Text style={[styles.small, { color: password && !strongEnough(password) ? palette.dangerText : palette.textMuted }]}>
              {t('redesign.passwordRule')}
            </Text>
          </Field>
          <Field label={t('redesign.newPasswordAgain')}>
            <PasswordField value={confirmPassword} onChangeText={setConfirmPassword} isNew accessibilityLabel={t('redesign.newPasswordAgain')} />
            {mismatch && <Text style={[styles.small, { color: palette.dangerText }]}>{t('redesign.passwordsDiffer')}</Text>}
          </Field>
          {error && <Text style={[styles.body, { color: palette.dangerText }]}>{error}</Text>}
          {saved && <Text style={[styles.body, { color: palette.tealBright }]}>{t('redesign.passwordSaved')}</Text>}
          <SheetButton label={t('redesign.savePassword')} enabled={canSave} onPress={save} />
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 20 },
  forgot: { alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center' },
  link: { fontSize: 15, fontFamily: Fonts.semibold },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  small: { fontSize: 13, lineHeight: 19, fontFamily: Fonts.regular },
});
