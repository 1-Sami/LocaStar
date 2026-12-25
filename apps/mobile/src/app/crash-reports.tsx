import { fetchCrashReports, fetchProfile, type CrashReportRow, type UserRole } from '@locastar/shared';
import { Stack, useFocusEffect } from 'expo-router';
import type { TFunction } from 'i18next';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChevronDownIcon, ChevronUpIcon } from '@/components/redesign/icons';
import { Fonts } from '@/constants/design';
import { APP_RELEASE } from '@/constants/release';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';

/**
 * What broke, and whether it is still breaking (mockup: AdminCrash,
 * AdminCrashNone).
 *
 * Grouped by message rather than listed flat. One crash hitting two hundred
 * people is a single thing to fix and would otherwise fill the screen and hide
 * everything else; the count is the part that says how much it matters. The
 * mockup also says "for 4 people", which cannot be counted: crash reports
 * carry nothing that tells one person from another, by design.
 *
 * Admin-only, matching the moderation log. Crash reports carry no personal data
 * by design, but a list of what is broken and on which build is not something
 * to hand to everyone either.
 */
type Group = {
  message: string;
  count: number;
  latest: CrashReportRow;
  releases: string[];
  platforms: string[];
  stillOnThisRelease: boolean;
};

const WINDOW_MS = 30 * 86400000;

function groupByMessage(rows: CrashReportRow[]): Group[] {
  const byMessage = new Map<string, CrashReportRow[]>();
  for (const row of rows) {
    const existing = byMessage.get(row.message);
    if (existing) existing.push(row);
    else byMessage.set(row.message, [row]);
  }
  return [...byMessage.values()]
    .map((group) => ({
      message: group[0].message,
      count: group.length,
      // The rows arrive newest first, so the first of each group is the latest.
      latest: group[0],
      releases: [...new Set(group.map((r) => r.appRelease))],
      platforms: [...new Set(group.map((r) => r.platform))],
      // The question that decides whether it still needs fixing.
      stillOnThisRelease: group.some((r) => r.appRelease === APP_RELEASE),
    }))
    .sort((a, b) => b.count - a.count);
}

/**
 * "The app closed when a place was opened" — the screen it happened on, in
 * words. The route is the pathname the crash reporter was told about
 * (_layout's setCrashRoute), so only its first segment is stable.
 */
function crashTitle(route: string | null, t: TFunction): string {
  const first = (route ?? '').split('/').filter(Boolean)[0] ?? '';
  const known: Record<string, string> = {
    location: 'crashPlace',
    'add-location': 'crashAdd',
    'edit-location': 'crashEdit',
    'write-review': 'crashReview',
    lists: 'crashList',
    search: 'crashSearch',
    profile: 'crashProfile',
    settings: 'crashSettings',
  };
  const key = known[first];
  return key ? t(`redesign.${key}`) : t('redesign.crashGeneric');
}

export default function CrashReportsScreen() {
  const { t, i18n } = useTranslation();
  const { session } = useAuth();
  const palette = usePalette();
  const [rows, setRows] = useState<CrashReportRow[]>([]);
  const [role, setRole] = useState<UserRole>('user');
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [now, setNow] = useState(0);
  const [openMessage, setOpenMessage] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      let cancelled = false;
      setLoading(true);
      setLoadFailed(false);
      Promise.all([fetchProfile(supabase, session.user.id), fetchCrashReports(supabase)])
        .then(([profile, reports]) => {
          if (cancelled) return;
          setRole(profile.role);
          setRows(reports);
          setNow(Date.now());
        })
        .catch((err) => {
          // An empty list here would read as "nothing has crashed", which is
          // the single most misleading thing this screen could say.
          console.error('Failed to load crash reports', err);
          if (!cancelled) setLoadFailed(true);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }, [session])
  );

  if (!session || (!loading && role !== 'admin')) {
    return (
      <View style={[styles.screen, { backgroundColor: palette.background }]}>
        <Stack.Screen options={{ headerTitle: t('redesign.crashReports') }} />
        <Text style={[styles.body, styles.center, { color: palette.textMuted, marginTop: 40 }]}>{t('admin.noAccess')}</Text>
      </View>
    );
  }

  const groups = groupByMessage(rows.filter((r) => now - new Date(r.createdAt).getTime() < WINDOW_MS));
  const locale = i18n.language === 'sv' ? 'sv-SE' : 'en-GB';
  const lastTime = (iso: string) => {
    const d = new Date(iso);
    const time = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === new Date(now).toDateString()
      ? t('redesign.crashLastToday', { time })
      : t('redesign.crashLastDate', { date: d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }) });
  };
  const platformName = (p: string) => (p === 'ios' ? 'iPhone' : p === 'android' ? 'Android' : p);

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: t('redesign.crashReports') }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        {loading && rows.length === 0 ? (
          <ActivityIndicator color={palette.textMuted} style={{ marginTop: 40 }} />
        ) : loadFailed ? (
          <Text style={[styles.body, styles.center, { color: palette.textMuted, marginTop: 40 }]}>{t('common.somethingWentWrong')}</Text>
        ) : groups.length === 0 ? (
          <View style={styles.empty}>
            <Text style={[styles.emptyTitle, { color: palette.text }]}>{t('redesign.crashNone')}</Text>
            <Text style={[styles.body, { color: palette.textMuted }]}>{t('redesign.crashNoneLine')}</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            <Text style={[styles.body, { color: palette.textMuted }]}>{t('redesign.crashIntro')}</Text>
            {groups.map((g) => {
              const open = openMessage === g.message;
              return (
                <View key={g.message} style={[styles.card, { backgroundColor: palette.surface }]}>
                  <Text style={[styles.title, { color: palette.text }]}>{crashTitle(g.latest.route, t)}</Text>
                  <Text style={[styles.count, { color: palette.dangerText }]}>{t('redesign.crashTimes', { count: g.count })}</Text>
                  <Text style={[styles.small, { color: palette.textMuted }]}>
                    {t('redesign.crashVersion', { version: g.releases.join(', '), platform: g.platforms.map(platformName).join(', ') })}
                  </Text>
                  <Text style={[styles.small, { color: palette.textMuted }]}>{lastTime(g.latest.createdAt)}</Text>
                  {g.stillOnThisRelease && (
                    <Text style={[styles.small, { color: palette.accentText }]}>{t('redesign.crashStill', { version: APP_RELEASE })}</Text>
                  )}
                  <Pressable
                    onPress={() => setOpenMessage(open ? null : g.message)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: open }}
                    style={styles.techToggle}>
                    <Text style={[styles.link, { color: palette.tealBright }]}>
                      {open ? t('redesign.hideTechnical') : t('redesign.technicalDetails')}
                    </Text>
                    {open ? <ChevronUpIcon color={palette.tealBright} size={18} /> : <ChevronDownIcon color={palette.tealBright} size={18} />}
                  </Pressable>
                  {open && (
                    <View style={[styles.code, { backgroundColor: palette.surfaceMuted }]}>
                      <Text style={[styles.mono, { color: palette.text }]} selectable>
                        {g.message}
                      </Text>
                      <Text style={[styles.mono, { color: palette.textMuted }]} selectable>
                        {[g.latest.route, `${g.latest.platform}${g.latest.osVersion ? ` ${g.latest.osVersion}` : ''}`].filter(Boolean).join(' · ')}
                      </Text>
                      {g.latest.stack && (
                        <Text style={[styles.mono, { color: palette.textMuted }]} numberOfLines={12} selectable>
                          {g.latest.stack}
                        </Text>
                      )}
                    </View>
                  )}
                </View>
              );
            })}
          </ScrollView>
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  small: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  center: { textAlign: 'center' },
  empty: { alignItems: 'center', paddingVertical: 48, gap: 6 },
  emptyTitle: { fontSize: 18, lineHeight: 25, fontFamily: Fonts.bold },
  card: { borderRadius: 18, padding: 15, gap: 4 },
  title: { fontSize: 16, lineHeight: 21, fontFamily: Fonts.bold },
  count: { fontSize: 14, fontFamily: Fonts.semibold },
  techToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 40, alignSelf: 'flex-start' },
  link: { fontSize: 14, fontFamily: Fonts.semibold },
  code: { borderRadius: 10, padding: 10, gap: 6 },
  mono: { fontSize: 12, lineHeight: 16, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
});
