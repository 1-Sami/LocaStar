import { fetchBlockedUsers, unblockUser, type BlockedUser } from '@locastar/shared';
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BlockIcon } from '@/components/redesign/icons';
import { LetterTile } from '@/components/redesign/private-event';
import { ConfirmDialog } from '@/components/redesign/sheet';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { useBlockedUsers } from '@/lib/blocked-users-context';
import { supabase } from '@/lib/supabase';

/** Blocked users (mockup: SettingsBlocked, SettingsBlockedEmpty). */
export default function BlockedUsersScreen() {
  const { t } = useTranslation();
  const palette = usePalette();
  const { session } = useAuth();
  const { refresh: refreshBlocked } = useBlockedUsers();
  const [blocked, setBlocked] = useState<BlockedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [asking, setAsking] = useState<BlockedUser | null>(null);
  const [failed, setFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      let cancelled = false;
      fetchBlockedUsers(supabase, session.user.id)
        .then((rows) => !cancelled && setBlocked(rows))
        .catch((err) => {
          // The worst of the three to get wrong: "nobody blocked" after a failed
          // load would suggest somebody's blocks had been undone.
          console.error('Failed to load blocked users', err);
          if (!cancelled) setLoadFailed(true);
        })
        .finally(() => !cancelled && setLoading(false));
      return () => {
        cancelled = true;
      };
    }, [session])
  );

  const nameOf = (b: BlockedUser) => b.username ?? b.displayName ?? t('settings.somePerson');

  const unblock = async (entry: BlockedUser) => {
    setAsking(null);
    setFailed(false);
    try {
      await unblockUser(supabase, entry.blockId);
      setBlocked((cur) => cur.filter((b) => b.blockId !== entry.blockId));
      // Every other screen filters on the shared set; refresh it or their
      // content stays hidden until a restart.
      refreshBlocked();
    } catch {
      setFailed(true);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ title: t('redesign.blockedUsers') }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        {loading ? (
          <ActivityIndicator color={palette.textMuted} style={{ marginTop: 40 }} />
        ) : loadFailed ? (
          <Text style={[styles.body, styles.center, { color: palette.textMuted, marginTop: 40 }]}>{t('common.somethingWentWrong')}</Text>
        ) : blocked.length === 0 ? (
          <View style={styles.empty}>
            <View style={[styles.emptyTile, { backgroundColor: palette.surfaceRaised }]}>
              <BlockIcon color={palette.tealBright} size={38} />
            </View>
            <Text style={[styles.title, { color: palette.text }]}>{t('redesign.noOneBlocked')}</Text>
            <Text style={[styles.body, styles.center, { color: palette.textMuted }]}>{t('redesign.howToBlock')}</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            {failed && <Text style={[styles.body, { color: palette.dangerText }]}>{t('common.somethingWentWrong')}</Text>}
            <View style={[styles.card, { backgroundColor: palette.surface }]}>
              {blocked.map((b, i) => (
                <View key={b.blockId} style={[styles.row, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                  <LetterTile name={nameOf(b)} id={b.blockId} size={42} />
                  <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                    {nameOf(b)}
                  </Text>
                  <Pressable onPress={() => setAsking(b)} accessibilityRole="button" style={styles.action}>
                    <View style={[styles.pill, { backgroundColor: palette.borderStrong }]}>
                      <Text style={[styles.pillText, { color: palette.text }]}>{t('redesign.unblock')}</Text>
                    </View>
                  </Pressable>
                </View>
              ))}
            </View>
          </ScrollView>
        )}
      </SafeAreaView>

      <ConfirmDialog
        visible={asking !== null}
        tone="primary"
        title={t('settings.unblockTitle', { name: asking ? nameOf(asking) : '' })}
        body={t('settings.unblockBody', { name: asking ? nameOf(asking) : '' })}
        confirmLabel={t('redesign.unblock')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setAsking(null)}
        onConfirm={() => asking && void unblock(asking)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 12, paddingHorizontal: 16, paddingBottom: 24, gap: 12 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 36, paddingBottom: 70, gap: 6 },
  emptyTile: { width: 84, height: 84, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  title: { fontSize: 21, lineHeight: 28, fontFamily: Fonts.bold, textAlign: 'center' },
  pill: { height: 34, paddingHorizontal: 14, borderRadius: 17, justifyContent: 'center' },
  pillText: { fontSize: 14, fontFamily: Fonts.semibold },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  center: { textAlign: 'center' },
  card: { borderRadius: 18, paddingLeft: 14, paddingRight: 12 },
  row: { minHeight: 70, borderTopWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { flex: 1, fontSize: 16, fontFamily: Fonts.semibold },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  link: { fontSize: 15, fontFamily: Fonts.semibold },
});
