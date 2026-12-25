import { fetchProfile } from '@locastar/shared';
import { Stack, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AddToListIcon, CheckIcon, HeartIcon, PhotoIcon, PinIcon, ShareIcon, TrashIcon } from '@/components/redesign/icons';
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

  const item = (icon: ReactNode, text: string) => (
    <View style={styles.item}>
      {icon}
      <Text style={[styles.body, { color: palette.text, flex: 1 }]}>{text}</Text>
    </View>
  );

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ title: t('redesign.deleteAccount') }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={[styles.card, { backgroundColor: palette.surface }]}>
            <Text style={[styles.heading, { color: palette.dangerText }]}>{t('redesign.goneForGood')}</Text>
            {item(<CheckIcon color={palette.textMuted} size={20} strokeWidth={2} />, t('redesign.goneProfile'))}
            {item(<HeartIcon color={palette.textMuted} size={20} />, t('redesign.goneLikes'))}
            {item(<AddToListIcon color={palette.textMuted} size={20} />, t('redesign.goneLists'))}
            {item(<ShareIcon color={palette.textMuted} size={20} />, t('redesign.goneShared'))}
            {item(<CheckIcon color={palette.textMuted} size={20} strokeWidth={2} />, t('redesign.goneFriends'))}
          </View>
          <View style={[styles.card, { backgroundColor: palette.surface }]}>
            <Text style={[styles.heading, { color: palette.text }]}>{t('redesign.staysNoName')}</Text>
            {item(<PinIcon color={palette.textMuted} size={20} />, t('redesign.staysPlaces'))}
            {item(<PhotoIcon color={palette.textMuted} size={20} />, t('redesign.staysReviews'))}
            <Text style={[styles.small, { color: palette.textMuted }]}>
              {t('redesign.staysWhy')}{' '}
              <Text onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)} style={{ color: palette.tealBright, fontFamily: Fonts.semibold }}>
                {SUPPORT_EMAIL}
              </Text>
            </Text>
          </View>
          <Text style={[styles.small, { color: palette.textMuted }]}>{t('redesign.deleteEmailNote')}</Text>
          {error && <Text style={[styles.body, { color: palette.dangerText }]}>{error}</Text>}
          <SheetButton tone="danger" label={t('redesign.deleteMyAccount')} enabled={!deleting} onPress={() => setAsking(true)} />
        </ScrollView>
      </SafeAreaView>

      <ConfirmDialog
        visible={asking}
        icon={<TrashIcon color={palette.dangerText} size={30} />}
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
  content: { padding: 16, gap: 16 },
  card: { borderRadius: 18, padding: 16, gap: 12 },
  heading: { fontSize: 16, fontFamily: Fonts.bold },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  small: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
});
