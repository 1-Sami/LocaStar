import { Stack, useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { ChevronRightIcon, FlagIcon } from '@/components/redesign/icons';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useSharedProfile } from '@/lib/profile-context';
import { markAdminSurfaceSeen, useAdminAlerts } from '@/lib/use-admin-alerts';

/*
 * The Admin hub (mockup: Admin, AdminAmb). "Waiting for you" is the work:
 * reports, people and bans, feedback. "To look at" is admins only: the
 * moderation log (only admins may see what an Ambassador did, 0187) and
 * crash reports.
 */
export default function AdminMenuScreen() {
  const router = useRouter();
  const palette = usePalette();
  const { t } = useTranslation();
  const { isModerator, role } = useSharedProfile();
  const alerts = useAdminAlerts(isModerator);
  const isAdmin = role === 'admin';

  const icon = (d: string, extra?: ReactNode) => (
    <Svg width={23} height={23} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Path d={d} />
      {extra}
    </Svg>
  );

  const row = (label: string, glyph: ReactNode, onPress: () => void, count = 0, first = false) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? `${label}, ${count}` : label}
      style={[styles.row, { borderTopColor: first ? 'transparent' : palette.hairline }]}>
      {glyph}
      <Text style={[styles.rowText, { color: palette.text }]}>{label}</Text>
      {count > 0 && (
        <View style={styles.count}>
          <Text style={styles.countText}>{count > 99 ? '99+' : count}</Text>
        </View>
      )}
      <ChevronRightIcon color={palette.textMuted} size={17} />
    </Pressable>
  );

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: t('menu.admin') }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={[styles.group, { color: palette.textMuted }]}>{t('redesign.waitingForYou')}</Text>
          <View style={[styles.card, { backgroundColor: palette.surface }]}>
            {row(t('redesign.reports'), <FlagIcon color={palette.text} />, () => router.push('/admin-reports'), alerts.reports, true)}
            {row(
              t('redesign.peopleAndBans'),
              icon('M3.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5', <Circle cx={10} cy={8} r={3.7} />),
              () => router.push('/admin-users' as never)
            )}
            {row(
              t('redesign.feedback'),
              icon('M4 5h16v11H11l-5 4v-4H4zM8.5 10.5h7'),
              () => {
                // Marked seen on the way in: opening the list is the whole of reading it.
                markAdminSurfaceSeen('feedbackInbox');
                router.push('/feedback-inbox' as never);
              },
              alerts.feedbackInbox
            )}
          </View>

          {isAdmin && (
            <>
              <Text style={[styles.group, { color: palette.textMuted }]}>{t('redesign.toLookAt')}</Text>
              <View style={[styles.card, { backgroundColor: palette.surface }]}>
                {row(t('redesign.moderationLog'), icon('M6 3.5h9l3.5 3.5v13.5H6zM9 11h6M9 15h6M9 7h3'), () => router.push('/admin-audit' as never), 0, true)}
                {row(
                  t('redesign.crashReports'),
                  icon('M12 3.5l9 16H3zM12 10v4M12 17v.1'),
                  () => {
                    markAdminSurfaceSeen('crashes');
                    router.push('/crash-reports' as never);
                  },
                  alerts.crashes
                )}
              </View>
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 8 },
  group: { marginTop: 10, paddingHorizontal: 4, fontSize: 13, letterSpacing: 0.3, fontFamily: Fonts.semibold, textTransform: 'uppercase' },
  card: { borderRadius: 18, paddingHorizontal: 16 },
  row: { minHeight: 58, borderTopWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 14 },
  rowText: { flex: 1, fontSize: 16, fontFamily: Fonts.semibold },
  count: { minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, backgroundColor: '#C92A2F', alignItems: 'center', justifyContent: 'center' },
  countText: { color: '#FFFFFF', fontSize: 12, fontFamily: Fonts.bold },
});
