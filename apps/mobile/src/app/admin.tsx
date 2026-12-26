import { fetchBansByStatus } from '@locastar/shared';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { fitTitle } from '@/components/redesign/fit-title';
import { ChevronRightIcon } from '@/components/redesign/icons';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useSharedProfile } from '@/lib/profile-context';
import { supabase } from '@/lib/supabase';
import { markAdminSurfaceSeen, useAdminAlerts } from '@/lib/use-admin-alerts';

/*
 * The Admin hub (mockup: Admin, AdminAmb). "Waiting for you" is the work:
 * reports, people and bans, feedback. "To look at" is admins only: the
 * moderation log (only admins may see what an Ambassador did, 0187) and
 * crash reports. Each row's icon sits in its own coloured square, and what
 * waits is counted in teal, as the mockup draws them.
 */

const TONES = {
  reports: { bg: '#3A1A1E', fg: '#F58E92', d: ['M5 21V4M5 5c5-3 8 3 14 0v9c-6 3-9-3-14 0'] },
  people: { bg: '#332610', fg: '#E8A93B', d: ['M12 3l7.5 2.8v5.7c0 4.7-3.2 8-7.5 9.5-4.3-1.5-7.5-4.8-7.5-9.5V5.8z', 'M8.5 11.8l2.5 2.5 4.5-4.7'] },
  feedback: { bg: '#291F45', fg: '#B49DF5', d: ['M4 5h16v11.5h-9l-4.5 3.5v-3.5H4z', 'M8.5 10.8h.01M12 10.8h.01M15.5 10.8h.01'] },
  log: { bg: '#17263F', fg: '#86B0F5', d: ['M6 3.5h8l4.5 4.5v12.5H6zM13.5 3.5V8.5h5M9 12.5h6M9 16h6'] },
  crash: { bg: '#12292B', fg: '#57C3BE', d: ['M8 9.5h8v5.5a4 4 0 0 1-8 0zM9 9.5a3 3 0 0 1 6 0M12 12v7M8 12H4M8 16l-3.5 2M16 12h4M16 16l3.5 2M9 7L6.5 4.5M15 7l2.5-2.5'] },
};

export default function AdminMenuScreen() {
  const router = useRouter();
  const palette = usePalette();
  const { t } = useTranslation();
  const { isModerator, role } = useSharedProfile();
  const alerts = useAdminAlerts(isModerator);
  const isAdmin = role === 'admin';
  // Ban suggestions waiting for an admin's answer: the People and bans count.
  const [pendingBans, setPendingBans] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (!isAdmin) return;
      let cancelled = false;
      fetchBansByStatus(supabase, ['pending'])
        .then((rows) => !cancelled && setPendingBans(rows.length))
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, [isAdmin])
  );

  const row = (label: string, tone: keyof typeof TONES, onPress: () => void, count = 0, first = false) => {
    const c = TONES[tone];
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={count > 0 ? `${label}, ${count}` : label}
        style={[styles.row, { borderTopColor: first ? 'transparent' : palette.hairline }]}>
        <View style={[styles.glyph, { backgroundColor: c.bg }]}>
          <Svg width={23} height={23} viewBox="0 0 24 24" fill="none" stroke={c.fg} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
            {c.d.map((d) => (
              <Path key={d} d={d} />
            ))}
          </Svg>
        </View>
        <Text style={[styles.rowText, { color: palette.text }]}>{label}</Text>
        {count > 0 && (
          <View style={[styles.count, { backgroundColor: palette.teal }]}>
            <Text style={styles.countText}>{count > 99 ? '99+' : count}</Text>
          </View>
        )}
        <ChevronRightIcon color={palette.textMuted} size={16} />
      </Pressable>
    );
  };

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: fitTitle(t('menu.admin')) }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.section}>
            <Text style={[styles.group, { color: palette.textMuted }]}>{t('redesign.waitingForYou')}</Text>
            <View style={[styles.card, { backgroundColor: palette.surface }]}>
              {row(t('redesign.reports'), 'reports', () => router.push('/admin-reports'), alerts.reports, true)}
              {row(t('redesign.peopleAndBans'), 'people', () => router.push('/admin-users' as never), pendingBans)}
              {row(
                t('redesign.feedback'),
                'feedback',
                () => {
                  // Marked seen on the way in: opening the list is the whole of reading it.
                  markAdminSurfaceSeen('feedbackInbox');
                  router.push('/feedback-inbox' as never);
                },
                alerts.feedbackInbox
              )}
            </View>
          </View>

          {isAdmin && (
            <View style={styles.section}>
              <Text style={[styles.group, { color: palette.textMuted }]}>{t('redesign.toLookAt')}</Text>
              <View style={[styles.card, { backgroundColor: palette.surface }]}>
                {row(t('redesign.moderationLog'), 'log', () => router.push('/admin-audit' as never), 0, true)}
                {row(
                  t('redesign.crashReports'),
                  'crash',
                  () => {
                    markAdminSurfaceSeen('crashes');
                    router.push('/crash-reports' as never);
                  },
                  alerts.crashes
                )}
              </View>
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 10, paddingHorizontal: 16, paddingBottom: 30, gap: 24 },
  section: { gap: 9 },
  group: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.semibold },
  card: { borderRadius: 18 },
  row: { minHeight: 66, paddingHorizontal: 14, borderTopWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 14 },
  glyph: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, fontSize: 16, lineHeight: 22, fontFamily: Fonts.semibold },
  count: { minWidth: 26, height: 26, paddingHorizontal: 8, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  countText: { color: '#FFFFFF', fontSize: 14, fontFamily: Fonts.bold },
});
