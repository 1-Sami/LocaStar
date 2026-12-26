import { fetchProfile } from '@locastar/shared';
import { Stack, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Svg, { Path } from 'react-native-svg';

import { ConfirmDialog, SheetButton } from '@/components/redesign/sheet';
import { Fonts } from '@/constants/design';
import { SUPPORT_EMAIL } from '@/constants/support';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { removeAvatarFile } from '@/lib/media-upload';
import { supabase } from '@/lib/supabase';

/*
 * Delete account (mockup: SettingsDelete). What goes for good, and what stays
 * without a name: contributions outlive the account (the Privacy Policy
 * depends on it; reviews.user_id is nullable for this).
 */
export default function DeleteAccountScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const palette = usePalette();
  const { session, signOut } = useAuth();
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    setAsking(false);
    setDeleting(true);
    setError(null);
    try {
      // The avatar is a picture of a person, so it goes; Supabase refuses
      // storage deletes from SQL, so it has to happen here first (0073). A
      // failure only orphans the file: leaving is a right.
      if (session) {
        const profile = await fetchProfile(supabase, session.user.id).catch(() => null);
        await removeAvatarFile(profile?.avatar_url ?? null);
      }
      // The edge function deletes and then emails a confirmation from a verified
      // token. If it is unreachable, delete directly: a mail outage is no reason
      // to hold someone in an account they want gone.
      const { error: functionError } = await supabase.functions.invoke('delete-account');
      if (functionError) {
        console.error('Falling back to direct deletion, no email sent', functionError);
        const { error: rpcError } = await supabase.rpc('delete_own_account');
        if (rpcError) throw rpcError;
      }
      await signOut();
      router.replace('/');
    } catch {
      setError(t('settings.deleteAccountError'));
      setDeleting(false);
    }
  };

  const item = (icon: ReactNode, text: string, key: string) => (
    <View key={key} style={styles.item}>
      {icon}
      <Text style={[styles.body, { color: palette.text, flex: 1 }]}>{text}</Text>
    </View>
  );
  const mark = (stays: boolean) => (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={stays ? palette.tealBright : palette.dangerText} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
      <Path d={stays ? 'M5 12.5l4.5 4.5L19.5 7' : 'M6 6l12 12M18 6L6 18'} />
    </Svg>
  );

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ title: t('redesign.deleteAccount') }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content}>
          {/* What goes (red crosses) and what stays (teal ticks), headings above each card (mockup: SettingsDelete). */}
          <View style={styles.section}>
            <Text style={[styles.heading, { color: palette.text }]}>{t('redesign.goneForGood')}</Text>
            <View style={[styles.card, { backgroundColor: palette.surface }]}>
              {['goneProfile', 'goneLikes', 'goneLists', 'goneShared', 'goneFriends'].map((k) => item(mark(false), t(`redesign.${k}`), k))}
            </View>
          </View>
          <View style={styles.section}>
            <Text style={[styles.heading, { color: palette.text }]}>{t('redesign.staysNoName')}</Text>
            <View style={[styles.card, { backgroundColor: palette.surface }]}>
              {['staysPlaces', 'staysReviews'].map((k) => item(mark(true), t(`redesign.${k}`), k))}
            </View>
          </View>
          <Text style={[styles.small, styles.tight, { color: palette.textMuted }]}>
            {t('redesign.staysWhy')}{' '}
            <Text onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)} style={{ color: palette.text, fontFamily: Fonts.semibold }}>
              {SUPPORT_EMAIL}
            </Text>
            .
          </Text>
          <Text style={[styles.small, styles.tight, { color: palette.textMuted }]}>{t('redesign.deleteEmailNote')}</Text>
          {error && <Text style={[styles.body, { color: palette.dangerText }]}>{error}</Text>}
          <SheetButton tone="danger" label={t('redesign.deleteMyAccount')} enabled={!deleting} onPress={() => setAsking(true)} />
        </ScrollView>
      </SafeAreaView>

      <ConfirmDialog
        visible={asking}
        title={t('redesign.deleteAccountQ')}
        body={t('redesign.cannotUndo')}
        confirmLabel={t('redesign.deleteAccount')}
        cancelLabel={t('redesign.keepMyAccount')}
        onCancel={() => setAsking(false)}
        onConfirm={() => void remove()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 12, paddingHorizontal: 16, paddingBottom: 24, gap: 24 },
  section: { gap: 9 },
  card: { borderRadius: 18, paddingVertical: 14, paddingHorizontal: 16, gap: 11 },
  heading: { fontSize: 17, lineHeight: 23, fontFamily: Fonts.bold },
  item: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  tight: { marginTop: -10 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  small: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
});
