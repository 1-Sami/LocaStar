import {
  answerBanAppeal,
  fetchBansByStatus,
  fetchOpenBanAppeals,
  fetchPendingRoleInvitations,
  fetchProfile,
  fetchStaff,
  inviteToSuperuser,
  issueBan,
  isModeratorRole,
  reviewBan,
  searchUsers,
  setUserRole,
  withdrawRoleInvitation,
  type BanAppeal,
  type ManagedUser,
  type RoleInvitation,
  type UserBan,
  type UserRole,
} from '@locastar/shared';
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fitTitle } from '@/components/redesign/fit-title';
import { Field, Input, Pill } from '@/components/redesign/form';
import { MoreIcon, SearchIcon } from '@/components/redesign/icons';
import { PersonTile } from '@/components/redesign/person-tile';
import { ConfirmDialog, Sheet, SheetButton, SheetRow, useSheetHandoff } from '@/components/redesign/sheet';
import { Toast } from '@/components/redesign/toast';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';

/*
 * People and bans (mockup: AdminPeople, AdminPerson, AdminBan, AdminBans,
 * AdminInvite, and the ambassador's AdminAmbPeople / AdminAmbBan).
 *
 * People lists the staff before anyone searches; a search finds anyone else.
 * Each row opens a sheet of what can be done to that person. An admin's ban
 * starts at once; an ambassador's is a suggestion that waits on the Bans tab
 * for an admin. Appeals sit there too, for admins — the mockup has no screen
 * for them, and without one an appeal could not be answered anywhere.
 */

type Tab = 'people' | 'bans';
type Confirm =
  | { kind: 'invite'; user: ManagedUser }
  | { kind: 'out'; user: ManagedUser }
  | { kind: 'withdraw'; user: ManagedUser; invitation: RoleInvitation }
  | { kind: 'lift'; ban: UserBan };

const DURATIONS: (number | null)[] = [7, 30, 90, null];
const DAY = 86400000;

/** The length an ambassador suggested, in whole days; null for a lifetime ban. */
function suggestedDays(ban: UserBan): number | null {
  if (!ban.expiresAt) return null;
  return Math.max(1, Math.round((new Date(ban.expiresAt).getTime() - new Date(ban.createdAt).getTime()) / DAY));
}

export default function AdminUsersScreen() {
  const { t, i18n } = useTranslation();
  const { session } = useAuth();
  const palette = usePalette();
  const handoff = useSheetHandoff();

  const [myRole, setMyRole] = useState<UserRole>('user');
  const [tab, setTab] = useState<Tab>('people');
  const [query, setQuery] = useState('');
  /*
   * The search runs off a debounced copy of the query, never off `query` itself.
   *
   * It used to reload on every keystroke, and the reload swapped the whole tab
   * for a spinner — which unmounted the TextInput, which dismissed the
   * keyboard. Typing a name was impossible: one letter, keyboard gone, tap
   * again, one letter. Keeping the input mounted is the real fix; the debounce
   * is what stops it firing a query per character on the way there.
   */
  const [debouncedQuery, setDebouncedQuery] = useState('');
  /*
   * Results carry the query they answer, so "is a search still running" is
   * derived rather than stored: it is true whenever the box and the results
   * disagree. A separate `searching` flag would have to be set synchronously
   * inside the effect, which is the cascading-render pattern the lint rule
   * objects to — and it would need its own guard against the older of two
   * in-flight requests landing last, under a box that has since moved on.
   */
  const [results, setResults] = useState<{ query: string; users: ManagedUser[]; failed: boolean }>({
    query: '',
    users: [],
    failed: false,
  });
  const [staff, setStaff] = useState<ManagedUser[]>([]);
  const [bans, setBans] = useState<UserBan[]>([]);
  const [appeals, setAppeals] = useState<BanAppeal[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  // Open Ambassador invitations by the person invited (0169) — Admins only.
  const [invitations, setInvitations] = useState<Map<string, RoleInvitation>>(new Map());

  // Bumped by the actions to re-run the current search after they change
  // something — a ban has to show up without the moderator retyping the name.
  const [refreshTick, setRefreshTick] = useState(0);

  const [person, setPerson] = useState<ManagedUser | null>(null);
  const [banTarget, setBanTarget] = useState<ManagedUser | null>(null);
  const [banReason, setBanReason] = useState('');
  const [banDays, setBanDays] = useState<number | null>(7);
  // When the sheet opened, so its end dates are not recomputed from a clock read in render.
  const [banOpenedAt, setBanOpenedAt] = useState(0);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [appeal, setAppeal] = useState<{ appeal: BanAppeal; name: string; accept: boolean } | null>(null);
  const [appealAnswer, setAppealAnswer] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);

  const isAdmin = myRole === 'admin';
  const date = (d: Date) =>
    d.toLocaleDateString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const when = (iso: string) =>
    new Date(iso).toDateString() === new Date().toDateString() ? t('redesign.todayLabel') : date(new Date(iso));

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 250);
    return () => clearTimeout(timer);
  }, [query]);

  // Who I am, the staff, and what is awaiting review. Deliberately
  // independent of the search box: a keystroke has no business reloading any.
  const refreshCore = useCallback(() => {
    if (!session) return;
    setLoading(true);
    Promise.all([
      fetchProfile(supabase, session.user.id),
      fetchBansByStatus(supabase, ['pending', 'active']),
      fetchStaff(supabase),
    ])
      .then(([profile, banRows, staffRows]) => {
        setMyRole(profile.role);
        // An active ban whose date has passed is over, whatever its status says.
        setBans(banRows.filter((b) => !b.expiresAt || new Date(b.expiresAt) > new Date()));
        setStaff(staffRows);
        setLoadFailed(false);
        // Their own requests, so a failure here costs the "already invited"
        // state or the appeals, not the whole screen.
        if (profile.role === 'admin') {
          fetchPendingRoleInvitations(supabase)
            .then(setInvitations)
            .catch((err) => console.error('Failed to load invitations', err));
          fetchOpenBanAppeals(supabase)
            .then(setAppeals)
            .catch((err) => console.error('Failed to load appeals', err));
        }
      })
      .catch((err) => {
        // "Nobody is banned" to a moderator looking for pending bans is worse
        // than an error: they act on it and move on.
        console.error('Failed to load people and bans', err);
        setLoadFailed(true);
      })
      .finally(() => setLoading(false));
  }, [session]);

  useEffect(() => {
    // Two characters is the floor the RPC enforces too; below it there is
    // nothing to ask for and nothing to show.
    const trimmed = debouncedQuery.trim();
    if (trimmed.length < 2) return;
    let cancelled = false;
    searchUsers(supabase, trimmed)
      .then((users) => {
        if (!cancelled) setResults({ query: trimmed, users, failed: false });
      })
      .catch((err) => {
        // Same again: "no one matches" is how a moderator concludes an account
        // does not exist.
        console.error('Failed to search users', err);
        if (!cancelled) setResults({ query: trimmed, users: [], failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, refreshTick]);

  useFocusEffect(useCallback(() => refreshCore(), [refreshCore]));

  const reload = useCallback(() => {
    refreshCore();
    setRefreshTick((tick) => tick + 1);
  }, [refreshCore]);

  /** Runs an action, shows `done` as a toast, and reloads; a failure says so. */
  const act = async (work: () => Promise<string | void>) => {
    setBusy(true);
    try {
      const done = await work();
      if (done) setToast(done);
      reload();
    } catch (err) {
      console.error('People and bans action failed', err);
      setToast(t('common.somethingWentWrong'));
    } finally {
      setBusy(false);
    }
  };

  const openBan = (user: ManagedUser) => {
    setBanReason('');
    setBanDays(7);
    setBanOpenedAt(Date.now());
    handoff.handOff(() => setPerson(null), () => setBanTarget(user));
  };

  const ask = (next: Confirm) => handoff.handOff(() => setPerson(null), () => setConfirm(next));

  const submitBan = () => {
    const user = banTarget;
    if (!session || !user || !banReason.trim()) return;
    setBanTarget(null);
    void act(async () => {
      await issueBan(supabase, {
        userId: user.id,
        issuedBy: session.user.id,
        reason: banReason.trim(),
        expiresAt: banDays === null ? null : new Date(Date.now() + banDays * DAY).toISOString(),
        asAdmin: isAdmin,
      });
      if (!isAdmin) return t('redesign.sentToAdmins');
      setTab('bans');
      return t('redesign.nameBanned', { name: user.name });
    });
  };

  const runConfirm = () => {
    const c = confirm;
    if (!c || !session) return;
    setConfirm(null);
    void act(async () => {
      switch (c.kind) {
        case 'invite': {
          // The invitation is there either way — in their notifications. Only
          // the email is missing, and that is worth knowing, not failing over.
          const { emailed } = await inviteToSuperuser(supabase, c.user.id);
          return emailed ? t('redesign.inviteSentTo', { name: c.user.name }) : t('redesign.inviteSentNoEmail');
        }
        case 'out':
          await setUserRole(supabase, c.user.id, 'user');
          return t('redesign.notAmbassadorAnymore', { name: c.user.name });
        case 'withdraw':
          await withdrawRoleInvitation(supabase, c.invitation.id);
          return t('redesign.invitationWithdrawn');
        case 'lift':
          await reviewBan(supabase, c.ban.id, 'lifted', session.user.id, null);
          return t('redesign.banRemoved');
      }
    });
  };

  const answerSuggestion = (ban: UserBan, yes: boolean) => {
    if (!session) return;
    void act(async () => {
      const days = suggestedDays(ban);
      // Counted from the yes, as the suggestion sheet promised the ambassador.
      const expiresAt = yes ? (days === null ? null : new Date(Date.now() + days * DAY).toISOString()) : undefined;
      await reviewBan(supabase, ban.id, yes ? 'active' : 'reversed', session.user.id, null, expiresAt);
      // The suggester hears about it (0192) unless it was the admin's own.
      const by = !ban.issuedByMe && ban.issuedByName ? ban.issuedByName : null;
      if (yes) return by ? t('redesign.nameBannedNotified', { name: ban.userName, by }) : t('redesign.nameBanned', { name: ban.userName });
      return by ? t('redesign.nameNotBannedNotified', { name: ban.userName, by }) : t('redesign.nameNotBanned', { name: ban.userName });
    });
  };

  const submitAppeal = () => {
    const a = appeal;
    if (!a) return;
    setAppeal(null);
    void act(async () => {
      await answerBanAppeal(supabase, a.appeal.id, a.accept, appealAnswer.trim() || null);
      return a.accept ? t('redesign.banRemoved') : t('redesign.banStays', { name: a.name });
    });
  };

  if (!session || (!loading && !isModeratorRole(myRole))) {
    return (
      <View style={[styles.screen, { backgroundColor: palette.background }]}>
        <Stack.Screen options={{ headerTitle: fitTitle(t('redesign.peopleAndBans')) }} />
        <Text style={[styles.body, styles.center, { color: palette.textMuted, marginTop: 40 }]}>{t('admin.noAccess')}</Text>
      </View>
    );
  }

  const me = session.user.id;
  const pending = bans.filter((b) => b.status === 'pending');
  const active = bans.filter((b) => b.status === 'active');
  const banById = new Map(bans.map((b) => [b.id, b]));
  /*
   * The box and the results disagree while a search is on its way — including
   * during the debounce gap, which is why this is compared against `query` and
   * not `debouncedQuery`. Without covering that gap the screen flashes "no
   * matches" for a quarter of a second every time you finish typing a name that
   * does match.
   */
  const trimmedQuery = query.trim();
  const searching = trimmedQuery.length >= 2;
  const showSpinner = searching && results.query !== trimmedQuery;
  const searchFailed = results.failed && results.query === trimmedQuery;

  const roleName = (role: UserRole) =>
    role === 'admin' ? t('redesign.admin') : role === 'superuser' ? t('redesign.ambassador') : t('redesign.roleUser');
  const subFor = (u: ManagedUser, inSearch: boolean) => {
    if (u.id === me) return t('redesign.youLabel');
    if (!inSearch) return '';
    if (u.isBanned) return t('redesign.bannedLabel');
    if (invitations.has(u.id)) return t('redesign.invitedAsAmbassador');
    return roleName(u.role);
  };
  // An ambassador acts only on ordinary users; nobody acts on an admin or on themselves.
  const canAct = (u: ManagedUser) => u.id !== me && u.role !== 'admin' && (isAdmin || u.role === 'user');

  const groups: { title: string; list: ManagedUser[]; inSearch: boolean }[] = searching
    ? results.users.length && !showSpinner
      ? [{ title: t('redesign.searchResults'), list: results.users, inSearch: true }]
      : []
    : [
        { title: t('redesign.adminsGroup'), list: staff.filter((u) => u.role === 'admin'), inSearch: false },
        {
          title: t('redesign.ambassadorsGroupN', { count: staff.filter((u) => u.role === 'superuser').length }),
          list: staff.filter((u) => u.role === 'superuser'),
          inSearch: false,
        },
      ];

  const bansWaiting = isAdmin ? pending.length + appeals.length : 0;
  const tabs: { key: Tab; label: string }[] = [
    { key: 'people', label: t('redesign.peopleTab') },
    { key: 'bans', label: bansWaiting ? t('redesign.bansTabN', { count: bansWaiting }) : t('redesign.bansTab') },
  ];

  const banEnd = banDays === null ? null : date(new Date(banOpenedAt + banDays * DAY));
  const confirmText = (() => {
    if (!confirm) return { title: '', body: '', label: '', danger: false };
    switch (confirm.kind) {
      case 'invite':
        return { title: t('redesign.inviteAmbQ', { name: confirm.user.name }), body: t('redesign.inviteAmbQBody'), label: t('redesign.sendInvitation'), danger: false };
      case 'out':
        return { title: t('redesign.removeAmbQ', { name: confirm.user.name }), body: t('redesign.removeAmbQBody'), label: t('redesign.removeAsAmbassador'), danger: true };
      case 'withdraw':
        return { title: t('redesign.withdrawQ', { name: confirm.user.name }), body: t('redesign.withdrawQBody'), label: t('redesign.withdrawInvitation'), danger: true };
      case 'lift':
        return { title: t('redesign.liftQ'), body: t('redesign.liftQBody', { name: confirm.ban.userName }), label: t('redesign.removeBan'), danger: false };
    }
  })();

  const personRow = (u: ManagedUser, i: number, inSearch: boolean) => {
    const sub = subFor(u, inSearch);
    const can = canAct(u);
    return (
      <Pressable
        key={u.id}
        disabled={!can}
        onPress={() => setPerson(u)}
        accessibilityRole="button"
        accessibilityLabel={can ? t('redesign.moreAbout', { name: u.name }) : u.name}
        style={[styles.row, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
        <PersonTile name={u.name} id={u.id} mark={u.role === 'admin' ? 'staff' : u.role === 'superuser' ? 'ambassador' : null} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
            {u.name}
          </Text>
          {sub ? <Text style={[styles.small, { color: palette.textMuted }]}>{sub}</Text> : null}
        </View>
        {can && <MoreIcon color={palette.textMuted} size={22} />}
      </Pressable>
    );
  };

  const banCard = (b: UserBan, sub: string, actions?: React.ReactNode) => (
    <View key={b.id} style={[styles.card, { backgroundColor: palette.surface }]}>
      <View style={styles.cardHead}>
        <PersonTile name={b.userName} id={b.userId} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.name, { color: palette.text }]}>{b.userName}</Text>
          <Text style={[styles.small, { color: palette.textMuted }]}>{sub}</Text>
        </View>
      </View>
      <Text style={[styles.body, { color: palette.text }]}>{t('redesign.quoted', { text: b.reason })}</Text>
      {actions}
    </View>
  );

  const until = (b: UserBan) => (b.expiresAt ? t('redesign.untilDate', { date: date(new Date(b.expiresAt)) }) : t('redesign.lifetime'));
  const suggestionLine = (b: UserBan) => {
    const days = suggestedDays(b);
    const len = days === null ? t('redesign.lenLifetime') : t('redesign.daysN', { count: days });
    if (b.issuedByMe) return t('redesign.youSuggestLen', { len, when: when(b.createdAt) });
    return t('redesign.suggestsLen', { name: b.issuedByName ?? t('redesign.anAmbassador'), len, when: when(b.createdAt) });
  };

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: fitTitle(t('redesign.peopleAndBans')) }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        <View style={[styles.tabs, { backgroundColor: palette.surfaceMuted }]}>
          {tabs.map((tb) => {
            const on = tb.key === tab;
            return (
              <Pressable
                key={tb.key}
                onPress={() => setTab(tb.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                style={[styles.tab, on && { backgroundColor: palette.border }]}>
                <Text style={[styles.tabLabel, { color: on ? palette.text : palette.textMuted }]}>{tb.label}</Text>
              </Pressable>
            );
          })}
        </View>

        {tab === 'people' ? (
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {/* Outside every loading branch on purpose — see the note on
                debouncedQuery. Unmounting this is what shut the keyboard. */}
            <View style={[styles.search, { backgroundColor: palette.surfaceRaised, borderColor: palette.border }]}>
              <SearchIcon color={palette.textMuted} size={19} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={isAdmin ? t('redesign.searchUserOrEmail') : t('redesign.searchUsername')}
                placeholderTextColor={palette.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                accessibilityLabel={isAdmin ? t('redesign.searchUserOrEmail') : t('redesign.searchUsername')}
                style={[styles.searchInput, { color: palette.text }]}
              />
            </View>

            {showSpinner || (loading && !searching && staff.length === 0) ? (
              <ActivityIndicator color={palette.textMuted} style={{ marginTop: 24 }} />
            ) : searchFailed || (loadFailed && !searching) ? (
              <Text style={[styles.body, styles.center, { color: palette.textMuted }]}>{t('common.somethingWentWrong')}</Text>
            ) : searching && results.users.length === 0 ? (
              <Text style={[styles.body, styles.center, { color: palette.textMuted }]}>{t('redesign.foundNobody')}</Text>
            ) : (
              groups
                .filter((g) => g.list.length > 0)
                .map((g) => (
                  <View key={g.title} style={{ gap: 8 }}>
                    <Text style={[styles.groupTitle, { color: palette.textMuted }]}>{g.title}</Text>
                    <View style={[styles.card, styles.listCard, { backgroundColor: palette.surface }]}>
                      {g.list.map((u, i) => personRow(u, i, g.inSearch))}
                    </View>
                  </View>
                ))
            )}
          </ScrollView>
        ) : loading && bans.length === 0 ? (
          <ActivityIndicator color={palette.textMuted} style={{ marginTop: 40 }} />
        ) : loadFailed ? (
          <Text style={[styles.body, styles.center, { color: palette.textMuted, marginTop: 40 }]}>{t('common.somethingWentWrong')}</Text>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            {pending.length > 0 && (
              <View style={{ gap: 8 }}>
                <Text style={[styles.groupTitle, { color: palette.textMuted }]}>
                  {isAdmin ? t('redesign.waitingForYou') : t('redesign.waitingForAdmin')}
                </Text>
                {pending.map((b) =>
                  banCard(
                    b,
                    suggestionLine(b),
                    isAdmin ? (
                      <View style={styles.buttons}>
                        <View style={{ flex: 1 }}>
                          <SheetButton compact tone="quiet" label={t('redesign.doNotBan')} enabled={!busy} onPress={() => answerSuggestion(b, false)} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <SheetButton
                            compact
                            tone="danger"
                            label={suggestedDays(b) === null ? t('redesign.banForLife') : t('redesign.banForN', { count: suggestedDays(b)! })}
                            enabled={!busy}
                            onPress={() => answerSuggestion(b, true)}
                          />
                        </View>
                      </View>
                    ) : undefined
                  )
                )}
              </View>
            )}

            {isAdmin && appeals.length > 0 && (
              <View style={{ gap: 8 }}>
                <Text style={[styles.groupTitle, { color: palette.textMuted }]}>{t('redesign.appealsGroup')}</Text>
                {appeals.map((a) => {
                  const ban = banById.get(a.banId);
                  const name = ban?.userName ?? t('redesign.roleUser');
                  return (
                    <View key={a.id} style={[styles.card, { backgroundColor: palette.surface }]}>
                      <View style={styles.cardHead}>
                        <PersonTile name={name} id={a.userId} />
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.name, { color: palette.text }]}>{name}</Text>
                          <Text style={[styles.small, { color: palette.textMuted }]}>
                            {t('redesign.appealedOn', { when: when(a.createdAt) })}
                            {ban ? ` · ${until(ban)}` : ''}
                          </Text>
                        </View>
                      </View>
                      {ban && <Text style={[styles.small, { color: palette.textMuted }]}>{t('redesign.quoted', { text: ban.reason })}</Text>}
                      <Text style={[styles.body, { color: palette.text }]}>{t('redesign.quoted', { text: a.message })}</Text>
                      <View style={styles.buttons}>
                        <View style={{ flex: 1 }}>
                          <SheetButton
                            tone="quiet"
                            label={t('redesign.keepBan')}
                            enabled={!busy}
                            onPress={() => {
                              setAppealAnswer('');
                              setAppeal({ appeal: a, name, accept: false });
                            }}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <SheetButton
                            label={t('redesign.removeBan')}
                            enabled={!busy}
                            onPress={() => {
                              setAppealAnswer('');
                              setAppeal({ appeal: a, name, accept: true });
                            }}
                          />
                        </View>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

            {active.length > 0 && (
              <View style={{ gap: 8 }}>
                <Text style={[styles.groupTitle, { color: palette.textMuted }]}>{t('redesign.bannedNow')}</Text>
                {active.map((b) =>
                  banCard(
                    b,
                    until(b),
                    isAdmin ? (
                      <Pressable onPress={() => setConfirm({ kind: 'lift', ban: b })} disabled={busy} accessibilityRole="button" style={styles.linkButton}>
                        <Text style={[styles.link, { color: palette.tealBright }]}>{t('redesign.removeBan')}</Text>
                      </Pressable>
                    ) : undefined
                  )
                )}
              </View>
            )}

            {pending.length === 0 && active.length === 0 && !(isAdmin && appeals.length > 0) && (
              <View style={styles.empty}>
                <Text style={[styles.emptyTitle, { color: palette.text }]}>{t('redesign.nobodyBanned')}</Text>
              </View>
            )}
          </ScrollView>
        )}
      </SafeAreaView>

      {/* One person ---------------------------------------------------------------- */}
      <Sheet visible={person !== null} onClose={() => setPerson(null)} title={person?.name ?? ''} onDismissed={handoff.onDismissed}>
        {person && (
          <View>
            {isAdmin && person.role === 'user' && !person.isBanned && (
              invitations.get(person.id) ? (
                <SheetRow
                  first
                  label={t('redesign.withdrawInvitation')}
                  detail={t('redesign.withdrawInvitationDetail')}
                  onPress={() => ask({ kind: 'withdraw', user: person, invitation: invitations.get(person.id)! })}
                />
              ) : (
                <SheetRow
                  first
                  label={t('redesign.inviteAsAmbassador')}
                  detail={t('redesign.inviteAsAmbassadorDetail')}
                  onPress={() => ask({ kind: 'invite', user: person })}
                />
              )
            )}
            {isAdmin && person.role === 'superuser' && (
              <SheetRow
                first
                label={t('redesign.removeAsAmbassador')}
                detail={t('redesign.removeAsAmbassadorDetail')}
                onPress={() => ask({ kind: 'out', user: person })}
              />
            )}
            {!person.isBanned && (
              <SheetRow
                first={!isAdmin}
                danger
                label={isAdmin ? t('redesign.banAction') : t('redesign.suggestBan')}
                detail={isAdmin ? t('redesign.banActionDetail') : t('redesign.suggestBanDetail')}
                onPress={() => openBan(person)}
              />
            )}
          </View>
        )}
      </Sheet>

      {/* Ban, or suggest one ------------------------------------------------------- */}
      <Sheet
        visible={banTarget !== null}
        onClose={() => setBanTarget(null)}
        title={isAdmin ? t('redesign.banName', { name: banTarget?.name ?? '' }) : t('redesign.suggestBan')}
        form>
        {banTarget && (
          <View style={{ gap: 14 }}>
            <Text style={[styles.body, { color: palette.textMuted }]}>
              {isAdmin ? t('redesign.banBody') : t('redesign.suggestBody', { name: banTarget.name })}
              {isAdmin && banTarget.role === 'superuser' ? ` ${t('redesign.banBodyAmb', { name: banTarget.name })}` : ''}
            </Text>
            <Field label={t('redesign.howLong')}>
              <View style={styles.pills}>
                {DURATIONS.map((d) => (
                  <Pill
                    key={String(d)}
                    label={d === null ? t('redesign.lifetime') : t('redesign.daysN', { count: d })}
                    on={banDays === d}
                    onPress={() => setBanDays(d)}
                  />
                ))}
              </View>
              <Text style={[styles.small, { color: palette.textMuted, marginTop: 6 }]}>
                {banEnd === null
                  ? t('redesign.banNeverEnds')
                  : isAdmin
                    ? t('redesign.banEndsOn', { date: banEnd })
                    : t('redesign.banEndsIfYes', { date: banEnd })}
              </Text>
            </Field>
            <Field label={t('redesign.why')}>
              <Input value={banReason} onChangeText={setBanReason} multiline accessibilityLabel={t('redesign.why')} />
              <Text style={[styles.small, { color: palette.textMuted, marginTop: 6 }]}>
                {isAdmin ? t('redesign.banWhyHelp', { name: banTarget.name }) : t('redesign.suggestWhyHelp')}
              </Text>
            </Field>
            <SheetButton
              tone={isAdmin ? 'danger' : 'primary'}
              label={isAdmin ? (banDays === null ? t('redesign.banForLife') : t('redesign.banForN', { count: banDays })) : t('redesign.sendToAdmin')}
              enabled={!busy && banReason.trim().length > 0}
              onPress={submitBan}
            />
          </View>
        )}
      </Sheet>

      {/* Answer an appeal ---------------------------------------------------------- */}
      <Sheet
        visible={appeal !== null}
        onClose={() => setAppeal(null)}
        title={appeal?.accept ? t('redesign.liftQ') : t('redesign.keepBanQ')}
        form>
        {appeal && (
          <View style={{ gap: 14 }}>
            <Text style={[styles.body, { color: palette.textMuted }]}>
              {appeal.accept ? t('redesign.liftAppealQBody', { name: appeal.name }) : t('redesign.keepBanQBody', { name: appeal.name })}
            </Text>
            <Field label={t('redesign.yourAnswerOptional')}>
              <Input value={appealAnswer} onChangeText={setAppealAnswer} multiline accessibilityLabel={t('redesign.yourAnswerOptional')} />
            </Field>
            <SheetButton
              label={appeal.accept ? t('redesign.removeBan') : t('redesign.keepBan')}
              enabled={!busy}
              onPress={submitAppeal}
            />
          </View>
        )}
      </Sheet>

      <ConfirmDialog
        visible={confirm !== null}
        title={confirmText.title}
        body={confirmText.body}
        confirmLabel={confirmText.label}
        cancelLabel={t('common.cancel')}
        tone={confirmText.danger ? 'danger' : 'primary'}
        onConfirm={runConfirm}
        onCancel={() => setConfirm(null)}
      />

      <Toast message={toast} onHide={hideToast} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  tabs: { flexDirection: 'row', gap: 3, padding: 4, borderRadius: 16, marginHorizontal: 16, marginTop: 10 },
  tab: { flex: 1, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tabLabel: { fontSize: 14, lineHeight: 17, fontFamily: Fonts.semibold },
  content: { padding: 16, gap: 18, paddingBottom: 32 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  small: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  center: { textAlign: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, borderRadius: 13, borderWidth: 1, paddingHorizontal: 14 },
  searchInput: { flex: 1, fontSize: 16, fontFamily: Fonts.regular },
  groupTitle: { fontSize: 13, fontFamily: Fonts.semibold, marginLeft: 4 },
  card: { borderRadius: 18, padding: 15, gap: 8 },
  listCard: { paddingVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingVertical: 8, borderTopWidth: 1 },
  ring: { borderWidth: 2, borderRadius: 14, padding: 1 },
  name: { fontSize: 16, lineHeight: 21, fontFamily: Fonts.semibold },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 4 },
  linkButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  link: { fontSize: 15, fontFamily: Fonts.semibold },
  empty: { alignItems: 'center', paddingVertical: 32, gap: 6 },
  emptyTitle: { fontSize: 18, lineHeight: 25, fontFamily: Fonts.bold },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
