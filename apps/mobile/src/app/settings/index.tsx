import { fetchMyPrivateProfile, type NotificationPreferences } from '@locastar/shared';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fitTitle } from '@/components/redesign/fit-title';
import { CheckIcon, ChevronRightIcon } from '@/components/redesign/icons';
import { Sheet } from '@/components/redesign/sheet';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { useBlockedUsers } from '@/lib/blocked-users-context';
import { getLanguagePreference, setLanguagePreference, type LanguagePreference } from '@/lib/i18n';
import { NOTIFICATION_GROUPS, valueOf } from '@/lib/notification-prefs';
import { supabase } from '@/lib/supabase';
import { useThemeMode } from '@/lib/theme-mode-context';

/*
 * Settings (mockup: Settings, SettingsOut): Account, App (language, theme,
 * notifications) and Privacy on one page. Theme is chosen right here and
 * language in a sheet, where they used to be screens of their own.
 */
export default function SettingsScreen() {
  const router = useRouter();
  const palette = usePalette();
  const { t } = useTranslation();
  const { session } = useAuth();
  const { blockedIds } = useBlockedUsers();
  const { mode, setMode } = useThemeMode();
  const [language, setLanguage] = useState<LanguagePreference | null>(null);
  const [langOpen, setLangOpen] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      getLanguagePreference().then((p) => !cancelled && setLanguage(p));
      if (session) {
        fetchMyPrivateProfile(supabase)
          .then((p) => !cancelled && setPrefs(p.notification_preferences))
          .catch(() => {});
      }
      return () => {
        cancelled = true;
      };
    }, [session])
  );

  const allRows = NOTIFICATION_GROUPS.flatMap((g) => g.rows);
  const onCount = prefs ? allRows.filter((r) => valueOf(prefs, r.key)).length : null;
  const languageName = (p: LanguagePreference | null) =>
    p === 'sv' ? 'Svenska' : p === 'en' ? 'English' : t('redesign.followSystem');

  const row = (label: string, onPress: () => void, opts: { value?: string | null; detail?: string; danger?: boolean; first?: boolean } = {}) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={[styles.row, opts.detail ? styles.rowTall : null, { borderTopColor: opts.first ? 'transparent' : palette.hairline }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.rowText, { color: opts.danger ? palette.dangerText : palette.text }]}>{label}</Text>
        {opts.detail ? <Text style={[styles.detail, { color: palette.textMuted }]}>{opts.detail}</Text> : null}
      </View>
      {opts.value ? <Text style={[styles.value, { color: palette.textMuted }]}>{opts.value}</Text> : null}
      {!opts.danger && <ChevronRightIcon color={palette.textMuted} size={17} />}
    </Pressable>
  );

  const themes: { key: 'light' | 'dark' | 'system'; label: string }[] = [
    { key: 'light', label: t('redesign.light') },
    { key: 'dark', label: t('redesign.dark') },
    { key: 'system', label: t('redesign.system') },
  ];

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: fitTitle(t('menu.settings')) }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content}>
          {session && (
            <View style={styles.group}>
              <Text style={[styles.groupTitle, { color: palette.textMuted }]}>{t('redesign.account')}</Text>
              <View style={[styles.card, { backgroundColor: palette.surface }]}>
                {row(t('redesign.accountDetails'), () => router.push('/settings/account' as never), {
                  detail: t('redesign.accountDetailsSub'),
                  first: true,
                })}
              </View>
            </View>
          )}

          <View style={styles.group}>
            <Text style={[styles.groupTitle, { color: palette.textMuted }]}>{t('redesign.app')}</Text>
            <View style={[styles.card, { backgroundColor: palette.surface }]}>
              {row(t('redesign.language'), () => setLangOpen(true), { value: language ? languageName(language) : null, first: true })}
              <View style={[styles.themeRow, { borderTopColor: palette.hairline }]}>
                <Text style={[styles.rowText, { color: palette.text }]}>{t('redesign.theme')}</Text>
                <View accessibilityRole="radiogroup" style={[styles.segment, { backgroundColor: palette.surfaceMuted }]}>
                  {themes.map((th) => {
                    const on = mode === th.key;
                    return (
                      <Pressable
                        key={th.key}
                        onPress={() => setMode(th.key)}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: on }}
                        style={[styles.segmentItem, on && { backgroundColor: palette.teal }]}>
                        <Text style={[styles.segmentText, { color: on ? '#FFFFFF' : palette.text }]}>{th.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              {session &&
                row(t('menu.notifications'), () => router.push('/settings/notifications' as never), {
                  value: onCount !== null ? t('redesign.nOfMOn', { count: onCount, total: allRows.length }) : null,
                })}
            </View>
          </View>

          {session && (
            <View style={styles.group}>
              <Text style={[styles.groupTitle, { color: palette.textMuted }]}>{t('redesign.privacy')}</Text>
              <View style={[styles.card, { backgroundColor: palette.surface }]}>
                {row(t('redesign.blockedUsers'), () => router.push('/settings/blocked' as never), {
                  first: true,
                  value: blockedIds.size > 0 ? String(blockedIds.size) : null,
                })}
              </View>
            </View>
          )}
          {/* On its own below the cards, in red (mockup: Settings). */}
          {session && (
            <Pressable onPress={() => router.push('/settings/delete-account' as never)} accessibilityRole="button" style={styles.deleteLink}>
              <Text style={[styles.deleteText, { color: palette.dangerText }]}>{t('redesign.deleteAccount')}</Text>
            </Pressable>
          )}
        </ScrollView>
      </SafeAreaView>

      <Sheet visible={langOpen} onClose={() => setLangOpen(false)} title={t('redesign.language')}>
        {(['system', 'sv', 'en'] as LanguagePreference[]).map((p, i) => {
          const on = language === p;
          return (
            <Pressable
              key={p}
              onPress={async () => {
                setLanguage(p);
                setLangOpen(false);
                await setLanguagePreference(p);
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={[styles.langRow, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.langName, { color: palette.text }]}>{languageName(p)}</Text>
                {p === 'system' && <Text style={[styles.detail, { color: palette.textMuted }]}>{t('redesign.sameAsPhone')}</Text>}
              </View>
              {on && <CheckIcon color={palette.tealBright} size={20} />}
            </Pressable>
          );
        })}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 12, paddingHorizontal: 16, paddingBottom: 24, gap: 24 },
  group: { gap: 9 },
  groupTitle: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.semibold },
  card: { borderRadius: 18, paddingLeft: 16, paddingRight: 14 },
  row: { minHeight: 56, borderTopWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowTall: { minHeight: 72 },
  rowText: { fontSize: 16, lineHeight: 21, fontFamily: Fonts.medium },
  detail: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.regular },
  value: { fontSize: 15, fontFamily: Fonts.regular },
  themeRow: { borderTopWidth: 1, paddingTop: 14, paddingBottom: 16, gap: 11 },
  segment: { flexDirection: 'row', borderRadius: 16, padding: 4, gap: 4 },
  segmentItem: { flex: 1, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  segmentText: { fontSize: 15, fontFamily: Fonts.semibold },
  langRow: { minHeight: 60, paddingVertical: 9, borderTopWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  langName: { fontSize: 16, lineHeight: 21, fontFamily: Fonts.semibold },
  deleteLink: { height: 48, paddingHorizontal: 4, justifyContent: 'center', alignSelf: 'flex-start' },
  deleteText: { fontSize: 16, fontFamily: Fonts.semibold },
});
