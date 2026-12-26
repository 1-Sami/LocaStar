import {
  describeLocationEdit,
  fetchModerationActions,
  fetchProfile,
  type ModerationAction,
  type UserRole,
} from '@locastar/shared';
import { Stack, useFocusEffect } from 'expo-router';
import type { TFunction } from 'i18next';
import { useCallback, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fitTitle } from '@/components/redesign/fit-title';
import { ClockIcon, FlagIcon, PencilIcon, PersonIcon, SearchIcon, TrashIcon } from '@/components/redesign/icons';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';

/*
 * The moderation log (mockup: AdminLog, AdminLogFull).
 *
 * Admins only. 0187 decided that only admins may see what an ambassador did,
 * and the redesign follows it through: the hub no longer offers this screen to
 * an ambassador, and the screen refuses one too.
 *
 * Every entry is a sentence — "Sam01 edited Flottsbro" — built here from the
 * parts the log stores, so it reads in Swedish as well as English. The raw
 * values (old and new field contents, file paths) sit under Technical details,
 * where they are there for anyone who needs them and in nobody's way.
 */

type Kind = 'edit' | 'gone' | 'rep' | 'ppl' | 'auto';
type Filter = 'all' | 'gone' | 'rep' | 'ppl' | 'edit';

type Entry = {
  id: string;
  kind: Kind;
  key: string;
  values: Record<string, string>;
  lines: string[];
  when: string;
  tech: string[];
  day: string;
  search: string;
};

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

/** Turns one log row into what the screen shows. */
function describe(e: ModerationAction, t: TFunction, locale: string): Omit<Entry, 'day' | 'search' | 'when'> {
  const d = e.detail ?? {};
  const auto = e.actorRole === null;
  const actor = e.actorName;
  const place = e.about.place ?? str(d.name) ?? t('redesign.logGone');
  const person = e.about.person ?? t('redesign.lgSomeone');
  const quoted = (v: unknown) => (str(v) ? [t('redesign.quoted', { text: str(v) })] : []);
  const base = { id: e.id, values: { actor, place, person, name: str(d.name) ?? t('redesign.lgAList') }, lines: [] as string[], tech: [] as string[] };
  const to = str(d.to);

  switch (e.action) {
    case 'location_edited': {
      const fields = Object.keys((d.changes as Record<string, unknown> | undefined) ?? {});
      const labels = [...new Set(fields.map((f) => t(`redesign.lgf_${f}`, { defaultValue: f.replace(/_/g, ' ') })))];
      return { ...base, kind: 'edit', key: 'lgEdited', lines: labels.map((field) => t('redesign.logChanged', { field })), tech: describeLocationEdit(d) };
    }
    case 'location_status_changed':
      if (to === 'past') return { ...base, kind: 'auto', key: 'lgEnded' };
      if (to === 'flagged') return { ...base, kind: 'gone', key: 'lgHidPlace' };
      if (to === 'removed') return { ...base, kind: 'gone', key: 'lgRemovedPlace' };
      if (to === 'active') return { ...base, kind: 'gone', key: 'lgShowedPlace' };
      return { ...base, kind: 'edit', key: 'lgPlaceChanged' };
    case 'location_removed':
      return {
        ...base,
        kind: 'gone',
        key: 'lgRemovedPlace',
        lines: [...(str(d.reason) ? [t(`redesign.reason_${d.reason}`, { defaultValue: String(d.reason) })] : []), ...quoted(d.note)],
      };
    case 'location_restored':
      return { ...base, kind: 'gone', key: 'lgRestoredPlace' };
    case 'location_deleted':
      return {
        ...base,
        values: { ...base.values, place: str(d.name) ?? place },
        kind: 'gone',
        key: 'lgDeletedPlace',
        lines: quoted(d.note ?? d.reason),
        tech: [t('redesign.logDeletedFacts', { city: str(d.city) ?? '—', reviews: String(d.reviews ?? 0) })],
      };
    case 'review_status_changed':
      return { ...base, kind: 'gone', key: to === 'visible' ? 'lgShowedReview' : to === 'removed' ? 'lgRemovedReview' : 'lgHidReview' };
    case 'report_resolved': {
      const keys: Record<string, string> = {
        dismissed: 'lgReportDismissed',
        warned: 'lgReportWarned',
        hidden: 'lgReportHidden',
        removed: 'lgReportRemoved',
        fixed: 'lgReportFixed',
      };
      return { ...base, kind: 'rep', key: keys[String(d.action)] ?? 'lgReportOther', lines: quoted(d.note) };
    }
    case 'photo_deleted':
      return { ...base, kind: 'gone', key: 'lgPhotoRemoved', tech: str(d.storage_path) ? [t('redesign.logFile', { path: d.storage_path })] : [] };
    case 'photo_removal_changed':
      return {
        ...base,
        kind: 'gone',
        key: to === 'visible' ? 'lgPhotoShown' : 'lgPhotoHidden',
        tech: str(d.storage_path) ? [t('redesign.logFile', { path: d.storage_path })] : [],
      };
    case 'ban_issued': {
      const until = str(d.expires_at)
        ? t('redesign.logUntil', { date: new Date(String(d.expires_at)).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }) })
        : t('redesign.lifetime');
      return { ...base, kind: 'ppl', key: d.status === 'pending' ? 'lgSuggestedBan' : 'lgBanned', lines: [...quoted(d.reason), until] };
    }
    case 'ban_reviewed':
      return {
        ...base,
        kind: 'ppl',
        key: to === 'active' ? 'lgBanApproved' : to === 'reversed' ? 'lgBanTurnedDown' : 'lgBanLifted',
        lines: quoted(d.note),
      };
    case 'warning_issued':
      return { ...base, kind: 'ppl', key: 'lgWarned', lines: quoted(d.reason) };
    case 'role_changed':
      if (to === 'superuser') return { ...base, kind: 'ppl', key: 'lgNowAmbassador' };
      if (d.from === 'superuser' && to === 'user') return { ...base, kind: 'ppl', key: actor === person ? 'lgSteppedDown' : 'lgRemovedAmbassador' };
      return { ...base, kind: 'ppl', key: 'lgRoleChanged' };
    case 'role_invited':
      return { ...base, kind: 'ppl', key: 'lgInvited' };
    case 'role_invitation_withdrawn':
      return { ...base, kind: 'ppl', key: 'lgWithdrew' };
    case 'role_invitation_declined':
      return { ...base, kind: 'ppl', key: 'lgDeclined' };
    case 'list_removed':
      return { ...base, kind: 'gone', key: 'lgListRemoved', lines: quoted(d.note) };
    case 'list_restored':
      return { ...base, kind: 'gone', key: 'lgListRestored' };
    case 'list_deleted':
      return { ...base, kind: 'gone', key: 'lgListDeleted' };
    case 'organisation_created':
      return { ...base, kind: 'edit', key: 'lgOrgCreated' };
    case 'review_reply_saved':
    case 'review_reply_removed':
      return { ...base, kind: 'edit', key: 'lgReplyChanged' };
    default:
      if (e.action.startsWith('organisation_')) return { ...base, kind: 'edit', key: 'lgOrgChanged' };
      return { ...base, kind: auto ? 'auto' : 'edit', key: 'lgOther', values: { ...base.values, action: e.action.replace(/_/g, ' ') } };
  }
}

export default function AdminAuditScreen() {
  const { t, i18n } = useTranslation();
  const { session } = useAuth();
  const palette = usePalette();
  const [actions, setActions] = useState<ModerationAction[]>([]);
  const [myRole, setMyRole] = useState<UserRole>('user');
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [openTech, setOpenTech] = useState<string | null>(null);
  const [now, setNow] = useState(0);

  const reload = useCallback(() => {
    if (!session) return;
    setLoading(true);
    setLoadFailed(false);
    Promise.all([fetchProfile(supabase, session.user.id), fetchModerationActions(supabase, 200)])
      .then(([profile, rows]) => {
        setMyRole(profile.role);
        setActions(rows);
        setNow(Date.now());
      })
      .catch((err) => {
        /*
         * Two false statements came out of swallowing this. "Nothing logged" to
         * an admin checking what happened is one; they read it and move on.
         * The other is worse: the profile fetch is in the same Promise.all, so
         * losing it left myRole at its 'user' default and the screen told an
         * actual admin they do not have access to this page.
         */
        console.error('Failed to load the moderation log', err);
        setLoadFailed(true);
      })
      .finally(() => setLoading(false));
  }, [session]);

  useFocusEffect(useCallback(() => reload(), [reload]));

  // !loadFailed: not knowing the role is not the same as knowing it is too low.
  if (!session || (!loading && !loadFailed && myRole !== 'admin')) {
    return (
      <View style={[styles.screen, { backgroundColor: palette.background }]}>
        <Stack.Screen options={{ headerTitle: fitTitle(t('redesign.moderationLog')) }} />
        <Text style={[styles.body, styles.center, { color: palette.textMuted, marginTop: 40 }]}>{t('admin.noAccess')}</Text>
      </View>
    );
  }

  const locale = i18n.language === 'sv' ? 'sv-SE' : 'en-GB';
  const dayOf = (iso: string) => {
    const d = new Date(iso);
    const today = new Date(now);
    const yesterday = new Date(now - 86400000);
    if (d.toDateString() === today.toDateString()) return t('redesign.todayLabel');
    if (d.toDateString() === yesterday.toDateString()) return t('redesign.logYesterday');
    return d.toLocaleDateString(locale, { day: 'numeric', month: 'long', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
  };
  const roleWord = (role: UserRole | null) =>
    role === 'admin' ? t('redesign.admin') : role === 'superuser' ? t('redesign.ambassador') : null;

  const entries: Entry[] = actions.map((a) => {
    const e = describe(a, t, locale);
    const time = new Date(a.createdAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    const who = e.kind === 'auto' && a.actorRole === null ? t('redesign.logAuto') : roleWord(a.actorRole);
    const changes = e.kind === 'edit' && e.lines.length > 1 ? t('redesign.logChanges', { count: e.lines.length }) : null;
    const sentence = t(`redesign.${e.key}`, e.values).replace(/<\/?b>/g, '');
    return {
      ...e,
      when: [time, who, changes].filter(Boolean).join(' · '),
      day: dayOf(a.createdAt),
      search: [sentence, ...e.lines, ...e.tech].join(' ').toLowerCase(),
    };
  });

  const q = query.trim().toLowerCase();
  const visible = entries.filter((e) => (filter === 'all' || e.kind === filter) && (!q || e.search.includes(q)));
  const days = [...new Set(visible.map((e) => e.day))];

  const filters: { key: Filter; label: string }[] = [
    { key: 'all', label: t('redesign.logAll') },
    { key: 'gone', label: t('redesign.logRemoved') },
    { key: 'rep', label: t('redesign.logReports') },
    { key: 'ppl', label: t('redesign.logPeople') },
    { key: 'edit', label: t('redesign.logEdits') },
  ];

  // Each kind in its own coloured square, as the mockup draws them.
  const TONE: Record<Kind, { bg: string; fg: string }> = {
    edit: { bg: '#12292B', fg: '#57C3BE' },
    gone: { bg: '#3A1A1E', fg: '#F58E92' },
    rep: { bg: '#332610', fg: '#E8A93B' },
    ppl: { bg: '#17263F', fg: '#86B0F5' },
    auto: { bg: palette.surfaceMuted, fg: palette.textMuted },
  };
  const icon = (kind: Kind): ReactNode => {
    const c = TONE[kind].fg;
    if (kind === 'edit') return <PencilIcon color={c} size={20} />;
    if (kind === 'gone') return <TrashIcon color={c} size={20} />;
    if (kind === 'rep') return <FlagIcon color={c} size={20} />;
    if (kind === 'ppl') return <PersonIcon color={c} size={20} />;
    return <ClockIcon color={c} size={20} />;
  };
  const bold = <Text style={{ fontFamily: Fonts.bold }} />;

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: fitTitle(t('redesign.moderationLog')) }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={[styles.body, { color: palette.textMuted }]}>{t('redesign.logIntro')}</Text>
          <View style={[styles.search, { backgroundColor: palette.surfaceRaised, borderColor: palette.border }]}>
            <SearchIcon color={palette.textMuted} size={19} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={t('redesign.logSearch')}
              placeholderTextColor={palette.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel={t('redesign.logSearch')}
              style={[styles.searchInput, { color: palette.text }]}
            />
          </View>
          <View accessibilityRole="tablist" style={[styles.segment, { backgroundColor: palette.surfaceRaised }]}>
            {filters.map((f) => {
              const on = f.key === filter;
              return (
                <Pressable
                  key={f.key}
                  onPress={() => setFilter(f.key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  style={[styles.segmentItem, on && { backgroundColor: palette.border }]}>
                  <Text style={[styles.segmentText, { color: on ? palette.text : palette.textMuted }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                    {f.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {loading && actions.length === 0 ? (
            <ActivityIndicator color={palette.textMuted} style={{ marginTop: 24 }} />
          ) : loadFailed ? (
            <Text style={[styles.body, styles.center, { color: palette.textMuted }]}>{t('common.somethingWentWrong')}</Text>
          ) : actions.length === 0 ? (
            <Text style={[styles.body, styles.center, { color: palette.textMuted }]}>{t('redesign.logEmpty')}</Text>
          ) : visible.length === 0 ? (
            <Text style={[styles.body, styles.center, { color: palette.textMuted }]}>{t('redesign.logNothing')}</Text>
          ) : (
            days.map((day) => (
              <View key={day} style={{ gap: 8 }}>
                <Text style={[styles.groupTitle, { color: palette.textMuted }]}>{day}</Text>
                <View style={[styles.card, { backgroundColor: palette.surface }]}>
                  {visible
                    .filter((e) => e.day === day)
                    .map((e, i) => {
                      const open = openTech === e.id;
                      return (
                        <View key={e.id} style={[styles.entry, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                          <View style={[styles.iconBox, { backgroundColor: TONE[e.kind].bg }]}>{icon(e.kind)}</View>
                          <View style={{ flex: 1, gap: 3 }}>
                            <Text style={[styles.sentence, { color: palette.text }]}>
                              <Trans i18nKey={`redesign.${e.key}`} values={e.values} components={{ b: bold }} />
                            </Text>
                            {e.lines.map((line, j) => (
                              <Text key={j} style={[styles.small, { color: palette.text }]}>
                                {line}
                              </Text>
                            ))}
                            <Text style={[styles.small, { color: palette.textMuted }]}>{e.when}</Text>
                            {e.tech.length > 0 && (
                              <Pressable
                                onPress={() => setOpenTech(open ? null : e.id)}
                                accessibilityRole="button"
                                accessibilityState={{ expanded: open }}
                                style={styles.techToggle}>
                                <Text style={[styles.link, { color: palette.tealBright }]}>
                                  {open ? t('redesign.hideTechnical') : t('redesign.technicalDetails')}
                                </Text>
                              </Pressable>
                            )}
                            {open &&
                              e.tech.map((line, j) => (
                                <Text key={j} style={[styles.small, { color: palette.textMuted }]} selectable>
                                  {line}
                                </Text>
                              ))}
                          </View>
                        </View>
                      );
                    })}
                </View>
              </View>
            ))
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 10, paddingHorizontal: 16, paddingBottom: 30, gap: 16 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  small: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  center: { textAlign: 'center', marginTop: 16 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, borderRadius: 13, borderWidth: 1, paddingHorizontal: 14 },
  searchInput: { flex: 1, fontSize: 16, fontFamily: Fonts.regular },
  segment: { flexDirection: 'row', gap: 3, padding: 4, borderRadius: 16 },
  segmentItem: { flexGrow: 1, height: 44, paddingHorizontal: 5, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  segmentText: { fontSize: 14, lineHeight: 17, fontFamily: Fonts.semibold },
  groupTitle: { fontSize: 13, fontFamily: Fonts.semibold, marginLeft: 4 },
  card: { borderRadius: 18 },
  entry: { flexDirection: 'row', gap: 13, padding: 14, borderTopWidth: 1 },
  iconBox: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  sentence: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  techToggle: { minHeight: 34, justifyContent: 'center', alignSelf: 'flex-start' },
  link: { fontSize: 14, fontFamily: Fonts.semibold },
});
