import {
  deleteFeedback,
  fetchFeedback,
  fetchFeedbackAssignees,
  fetchProfile,
  giveBackFeedback,
  routeFeedback,
  sendFeedbackToAdmin,
  setFeedbackAssignee,
  setFeedbackDone,
  takeFeedback,
  unrouteFeedback,
  type FeedbackAssignee,
  type FeedbackRow,
  type UserRole,
} from '@locastar/shared';
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fitTitle } from '@/components/redesign/fit-title';
import { Field, Input } from '@/components/redesign/form';
import { CheckIcon, MoreIcon } from '@/components/redesign/icons';
import { LetterTile } from '@/components/redesign/private-event';
import { ConfirmDialog, Sheet, SheetButton, SheetRow, useSheetHandoff } from '@/components/redesign/sheet';
import { Toast } from '@/components/redesign/toast';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';

/**
 * What people have asked for, and what is being done about it (mockup:
 * AdminFeedback, AdminAssign, AdminFeedbackDone, and the ambassador's
 * AdminAmbFeedback / AdminAmbSend).
 *
 * Nothing here names the sender, because nothing about them was ever written
 * down — see migration 0120 — so there is still no reply control and never
 * will be.
 *
 * An admin sees everything and decides who deals with it: nobody, one
 * ambassador, or all of them (route_feedback, 0192). An ambassador sees what
 * was handed to them and the shared pool, where whoever takes an item holds it
 * for 24 hours; they can mark it done, give it back, or send it to the admins
 * with a note. RLS (0160, 0190) decides who can read what — this screen only
 * arranges it.
 *
 * Done items are kept, not cleared: the question somebody eventually asks is
 * "did we ever do anything about X".
 */

const HOLD_MS = 24 * 3600000;

export default function FeedbackInboxScreen() {
  const { t, i18n } = useTranslation();
  const { session } = useAuth();
  const palette = usePalette();
  const handoff = useSheetHandoff();
  const [rows, setRows] = useState<FeedbackRow[]>([]);
  const [assignees, setAssignees] = useState<FeedbackAssignee[]>([]);
  const [role, setRole] = useState<UserRole>('user');
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  // When the list was read, so the 24-hour holds are not counted from a clock
  // read during render.
  const [now, setNow] = useState(0);
  const [tab, setTab] = useState<'open' | 'done'>('open');
  const [busy, setBusy] = useState(false);
  const [assigning, setAssigning] = useState<FeedbackRow | null>(null);
  const [menuFor, setMenuFor] = useState<FeedbackRow | null>(null);
  const [deleting, setDeleting] = useState<FeedbackRow | null>(null);
  const [sending, setSending] = useState<FeedbackRow | null>(null);
  const [note, setNote] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);

  const isAdmin = role === 'admin';
  const me = session?.user.id ?? '';

  const load = useCallback(async () => {
    if (!session) return;
    const profile = await fetchProfile(supabase, session.user.id);
    setRole(profile.role);
    const [feedback, team] = await Promise.all([
      fetchFeedback(supabase),
      // Only an admin may hand work out, so only an admin needs the list.
      profile.role === 'admin' ? fetchFeedbackAssignees(supabase) : Promise.resolve([]),
    ]);
    setRows(feedback);
    setAssignees(team);
    setNow(Date.now());
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      setLoading(true);
      setLoadFailed(false);
      load()
        .catch((err) => {
          // An empty list here would read as "nobody has said anything", which
          // is the one thing this screen must never claim wrongly.
          console.error('Failed to load feedback', err);
          if (!cancelled) setLoadFailed(true);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }, [load])
  );

  /*
   * Every action re-reads the list rather than patching the row in place.
   *
   * RLS and the hand-off functions can refuse — two ambassadors taking the
   * same item, or one closing something reassigned out from under them — and
   * an optimistic update would then show a state the database never agreed to.
   */
  const act = async (work: () => Promise<string>) => {
    setBusy(true);
    try {
      setToast(await work());
    } catch (err) {
      console.error('Feedback action failed', err);
      const code = (err as { code?: string } | null)?.code;
      setToast(code === '55006' ? t('redesign.fbToastSomeoneElse') : t('common.somethingWentWrong'));
    } finally {
      await load().catch((err) => console.error('Failed to reload feedback', err));
      setBusy(false);
    }
  };

  if (!session || (!loading && role !== 'admin' && role !== 'superuser')) {
    return (
      <View style={[styles.screen, { backgroundColor: palette.background }]}>
        <Stack.Screen options={{ headerTitle: fitTitle(t('redesign.feedback')) }} />
        <Text style={[styles.body, styles.center, { color: palette.textMuted, marginTop: 40 }]}>{t('admin.noAccess')}</Text>
      </View>
    );
  }

  /** Who holds it now. A pool hold older than 24 hours has lapsed: anyone can take it again. */
  const holder = (f: FeedbackRow): string | null => {
    if (!f.assignedTo) return null;
    if (f.audience === 'ambassadors' && f.assignedAt && now - new Date(f.assignedAt).getTime() >= HOLD_MS) return null;
    return f.assignedTo;
  };
  const hoursLeft = (f: FeedbackRow) =>
    Math.max(1, Math.ceil((new Date(f.assignedAt ?? 0).getTime() + HOLD_MS - now) / 3600000));

  // An ambassador's Done is what they did; the rest of the pool is not theirs to review.
  const visible = isAdmin ? rows : rows.filter((f) => f.doneAt === null || f.assignedTo === me);
  const open = visible.filter((f) => f.doneAt === null);
  const done = visible.filter((f) => f.doneAt !== null);
  const list = tab === 'open' ? open : done;

  const platformName = (p: string) => (p === 'ios' ? 'iPhone' : p === 'android' ? 'Android' : p);
  const dateText = (iso: string) =>
    new Date(iso).toLocaleDateString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  const status = (f: FeedbackRow): { line: string; warn: boolean; sub: string } => {
    const h = holder(f);
    const mine = h === me;
    const name = f.assignedToName ?? t('redesign.anAmbassador');
    if (f.doneAt) {
      if (f.assignedTo === me) return { line: t('redesign.fbYouDealtWith'), warn: false, sub: '' };
      return { line: f.assignedTo ? t('redesign.fbDealtWith', { name }) : t('redesign.fbDone'), warn: false, sub: '' };
    }
    const sentBack = f.returnedNote
      ? t('redesign.fbSentBack', { name: f.returnedByName ?? t('redesign.anAmbassador'), note: f.returnedNote })
      : '';
    if (h && f.audience === 'ambassadors') {
      const count = hoursLeft(f);
      return {
        line: mine ? t('redesign.fbYouHaveItHours', { count }) : t('redesign.fbHasItHours', { name, count }),
        warn: false,
        sub: mine ? t('redesign.fbAfterAny') : t('redesign.fbAfterOpen'),
      };
    }
    if (h) return { line: mine ? t('redesign.fbYouAreDealing') : t('redesign.fbIsDealing', { name }), warn: false, sub: sentBack };
    if (f.audience === 'ambassadors') {
      return isAdmin
        ? { line: t('redesign.fbSentToAll'), warn: false, sub: t('redesign.fbFirstOneDay') }
        : { line: t('redesign.fbNobodyTaken'), warn: true, sub: t('redesign.fbIfYouTake') };
    }
    return { line: t('redesign.fbNobodyDealing'), warn: true, sub: sentBack };
  };

  const flip = (f: FeedbackRow) =>
    act(async () => {
      const closing = f.doneAt === null;
      // Done with nobody on it means the admin did it, as the mockup shows.
      if (closing && isAdmin && !f.assignedTo) await setFeedbackAssignee(supabase, f.id, me);
      await setFeedbackDone(supabase, f.id, closing);
      return closing ? t('redesign.fbToastDone') : t('redesign.fbToastOpen');
    });

  const card = (f: FeedbackRow) => {
    const s = status(f);
    const h = holder(f);
    const free = !isAdmin && f.doneAt === null && f.audience === 'ambassadors' && !h;
    const mine = !isAdmin && f.doneAt === null && h === me;
    return (
      <View key={f.id} style={[styles.card, { backgroundColor: palette.surface }]}>
        <View style={[styles.kindPill, { backgroundColor: '#12292B' }]}>
          <Text style={[styles.kind, { color: '#57C3BE' }]}>{t(`feedback.category.${f.category}`)}</Text>
        </View>
        {isAdmin && (
          <Pressable
            onPress={() => setMenuFor(f)}
            accessibilityRole="button"
            accessibilityLabel={t('redesign.fbFeedback')}
            hitSlop={6}
            style={styles.more}>
            <MoreIcon color={palette.textMuted} size={22} />
          </Pressable>
        )}
        <Text style={[styles.message, { color: palette.text }]}>{f.message}</Text>
        <Text style={[styles.small, { color: palette.textMuted }]}>
          {t('redesign.fbVersionLine', { date: dateText(f.createdAt), version: f.appRelease, platform: platformName(f.platform) })}
        </Text>
        <View style={styles.statusBox}>
          <Text style={[styles.status, { color: s.warn ? palette.accentText : palette.text }]}>{s.line}</Text>
          {s.sub ? <Text style={[styles.small, { color: palette.textMuted }]}>{s.sub}</Text> : null}
        </View>

        {isAdmin && (
          <View style={styles.buttons}>
            {f.doneAt === null && (
              <View style={{ flex: 1 }}>
                <SheetButton
                  compact
                  tone="quiet"
                  label={f.assignedTo || f.audience === 'ambassadors' ? t('redesign.fbChangePerson') : t('redesign.fbChoosePerson')}
                  enabled={!busy}
                  onPress={() => setAssigning(f)}
                />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <SheetButton
                  compact
                tone={f.doneAt ? 'quiet' : 'primary'}
                label={f.doneAt ? t('redesign.fbOpenAgain') : t('redesign.fbMarkDone')}
                enabled={!busy}
                onPress={() => void flip(f)}
              />
            </View>
          </View>
        )}
        {free && (
          <SheetButton
                  compact
            label={t('redesign.fbTakeIt')}
            enabled={!busy}
            onPress={() =>
              void act(async () => {
                await takeFeedback(supabase, f.id);
                return t('redesign.fbToastTaken');
              })
            }
          />
        )}
        {mine && (
          <>
            <View style={styles.buttons}>
              <View style={{ flex: 1 }}>
                <SheetButton
                  compact
                  tone="quiet"
                  label={t('redesign.fbSendToAdmin')}
                  enabled={!busy}
                  onPress={() => {
                    setNote('');
                    setSending(f);
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <SheetButton label={t('redesign.fbMarkDone')} enabled={!busy} onPress={() => void flip(f)} />
              </View>
            </View>
            <Pressable
              disabled={busy}
              onPress={() =>
                void act(async () => {
                  await giveBackFeedback(supabase, f.id);
                  return t('redesign.fbToastBack');
                })
              }
              accessibilityRole="button"
              style={styles.giveBack}>
              <Text style={[styles.link, { color: palette.tealBright }]}>{t('redesign.fbGiveBack')}</Text>
            </Pressable>
          </>
        )}
      </View>
    );
  };

  const groups: { title: string | null; list: FeedbackRow[] }[] = isAdmin
    ? [{ title: null, list }]
    : tab === 'done'
      ? [{ title: t('redesign.fbDoneByYou'), list }]
      : [
          { title: t('redesign.fbYours'), list: list.filter((f) => holder(f) === me) },
          { title: t('redesign.fbOpenForAll'), list: list.filter((f) => !holder(f)) },
          { title: t('redesign.fbTakenByOthers'), list: list.filter((f) => holder(f) && holder(f) !== me) },
        ];

  // "Who is dealing with this?" — nobody, the whole pool, or one person.
  const people: { key: string; name: string; sub: string; id: string | null | '*'; selected: boolean }[] = assigning
    ? [
        { key: 'nobody', name: t('redesign.fbNobody'), sub: '', id: null, selected: assigning.audience === 'admin' && !assigning.assignedTo },
        {
          key: 'all',
          name: t('redesign.fbAllAmbassadors'),
          sub: t('redesign.fbFirstOneDayShort'),
          id: '*',
          selected: assigning.audience === 'ambassadors' && !holder(assigning),
        },
        ...assignees.map((p) => ({
          key: p.id,
          name: p.name,
          sub: p.role === 'admin' ? t('redesign.admin') : t('redesign.ambassador'),
          id: p.id,
          selected: assigning.audience !== 'ambassadors' && assigning.assignedTo === p.id,
        })),
      ]
    : [];

  const pick = (f: FeedbackRow, id: string | null | '*', name: string) => {
    setAssigning(null);
    void act(async () => {
      if (id === '*') {
        await routeFeedback(supabase, f.id, null);
        return t('redesign.fbToastAll');
      }
      if (id === null) {
        await unrouteFeedback(supabase, f.id);
        return t('redesign.fbToastNobody');
      }
      await routeFeedback(supabase, f.id, id);
      return t('redesign.fbToastPerson', { name });
    });
  };

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: fitTitle(t('redesign.feedback')) }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        <View style={[styles.tabs, { backgroundColor: palette.surfaceMuted }]}>
          {(['open', 'done'] as const).map((key) => {
            const on = key === tab;
            return (
              <Pressable
                key={key}
                onPress={() => setTab(key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                style={[styles.tab, on && { backgroundColor: palette.border }]}>
                <Text style={[styles.tabLabel, { color: on ? palette.text : palette.textMuted }]}>
                  {key === 'open' ? t('redesign.fbOpenN', { count: open.length }) : t('redesign.fbDoneN', { count: done.length })}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {loading && rows.length === 0 ? (
          <ActivityIndicator color={palette.textMuted} style={{ marginTop: 40 }} />
        ) : loadFailed ? (
          <Text style={[styles.body, styles.center, { color: palette.textMuted, marginTop: 40 }]}>{t('common.somethingWentWrong')}</Text>
        ) : list.length === 0 ? (
          <View style={styles.empty}>
            <Text style={[styles.emptyTitle, { color: palette.text }]}>
              {tab === 'open' ? t('redesign.fbNoOpen') : t('redesign.fbNothingDone')}
            </Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            {groups
              .filter((g) => g.list.length > 0)
              .map((g) => (
                <View key={g.title ?? 'all'} style={{ gap: 10 }}>
                  {g.title && <Text style={[styles.groupTitle, { color: palette.textMuted }]}>{g.title}</Text>}
                  {g.list.map(card)}
                </View>
              ))}
          </ScrollView>
        )}
      </SafeAreaView>

      {/* Who is dealing with this? ---------------------------------------------- */}
      <Sheet visible={assigning !== null} onClose={() => setAssigning(null)} title={t('redesign.fbWhoDealing')}>
        <View accessibilityRole="radiogroup">
          {assigning &&
            people.map((p, i) => (
              <Pressable
                key={p.key}
                onPress={() => pick(assigning, p.id, p.name)}
                accessibilityRole="radio"
                accessibilityState={{ checked: p.selected }}
                style={[styles.personRow, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                {p.id && p.id !== '*' ? (
                  <LetterTile name={p.name} id={p.id} size={40} />
                ) : (
                  <View style={[styles.blankTile, { backgroundColor: palette.surfaceMuted }]} />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={[styles.name, { color: palette.text }]}>{p.name}</Text>
                  {p.sub ? <Text style={[styles.small, { color: palette.textMuted }]}>{p.sub}</Text> : null}
                </View>
                {p.selected && <CheckIcon color={palette.tealBright} size={20} />}
              </Pressable>
            ))}
        </View>
      </Sheet>

      {/* ··· on a card (admins) --------------------------------------------------- */}
      <Sheet visible={menuFor !== null} onClose={() => setMenuFor(null)} title={t('redesign.fbFeedback')} onDismissed={handoff.onDismissed}>
        {menuFor && (
          <SheetRow
            first
            danger
            label={t('redesign.fbDelete')}
            onPress={() => {
              const f = menuFor;
              handoff.handOff(() => setMenuFor(null), () => setDeleting(f));
            }}
          />
        )}
      </Sheet>

      <ConfirmDialog
        visible={deleting !== null}
        title={t('redesign.fbDeleteQ')}
        body={t('redesign.fbDeleteQBody')}
        confirmLabel={t('redesign.fbDelete')}
        cancelLabel={t('common.cancel')}
        tone="danger"
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          const f = deleting;
          setDeleting(null);
          if (f)
            void act(async () => {
              await deleteFeedback(supabase, f.id);
              return t('redesign.fbToastDeleted');
            });
        }}
      />

      {/* Send to admin (ambassadors) ---------------------------------------------- */}
      <Sheet visible={sending !== null} onClose={() => setSending(null)} title={t('redesign.fbSendTitle')} form>
        <View style={{ gap: 14 }}>
          <Text style={[styles.body, { color: palette.textMuted }]}>{t('redesign.fbSendBody')}</Text>
          <Field label={t('redesign.fbSendLabel')}>
            <Input value={note} onChangeText={setNote} multiline accessibilityLabel={t('redesign.fbSendLabel')} />
          </Field>
          <SheetButton
            label={t('redesign.fbSendToAdmin')}
            enabled={!busy && note.trim().length > 0}
            onPress={() => {
              const f = sending;
              setSending(null);
              if (f)
                void act(async () => {
                  await sendFeedbackToAdmin(supabase, f.id, note.trim());
                  return t('redesign.fbToastSent');
                });
            }}
          />
        </View>
      </Sheet>

      <Toast message={toast} onHide={hideToast} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  tabs: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 16, marginHorizontal: 16, marginTop: 12 },
  tab: { flex: 1, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tabLabel: { fontSize: 15, fontFamily: Fonts.semibold },
  content: { padding: 16, gap: 18, paddingBottom: 32 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  small: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  center: { textAlign: 'center' },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 6 },
  emptyTitle: { fontSize: 18, lineHeight: 25, fontFamily: Fonts.bold },
  groupTitle: { fontSize: 13, fontFamily: Fonts.semibold, marginLeft: 4 },
  card: { borderRadius: 18, paddingTop: 14, paddingHorizontal: 16, paddingBottom: 16, gap: 9 },
  kindPill: { alignSelf: 'flex-start', paddingHorizontal: 11, borderRadius: 13 },
  kind: { fontSize: 14, lineHeight: 26, fontFamily: Fonts.semibold },
  more: { position: 'absolute', right: 6, top: 5, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  message: { fontSize: 16, lineHeight: 24, fontFamily: Fonts.regular },
  statusBox: { gap: 2 },
  status: { fontSize: 15, fontFamily: Fonts.semibold },
  buttons: { flexDirection: 'row', gap: 9, marginTop: 3 },
  giveBack: { alignSelf: 'center', minHeight: 40, justifyContent: 'center', paddingHorizontal: 12 },
  link: { fontSize: 15, fontFamily: Fonts.semibold },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 66, paddingHorizontal: 4, borderTopWidth: 1 },
  blankTile: { width: 40, height: 40, borderRadius: 11 },
  name: { fontSize: 16, fontFamily: Fonts.semibold },
});
