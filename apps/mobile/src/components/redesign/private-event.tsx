import {
  deleteShare,
  fetchEventGuests,
  fetchFaces,
  fetchFriendships,
  inviteCohost,
  removeCohost,
  respondToCohostInvite,
  searchShareCandidates,
  type EventGuest,
  type EventGuests,
  type Face,
  type Rsvp,
} from '@locastar/shared';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { supabase } from '@/lib/supabase';

import { CheckIcon, CloseIcon, InvitePersonIcon, MoreIcon, PencilIcon, VerifiedIcon } from './icons';
import { PersonTile, tileColour } from './person-tile';
import { ConfirmDialog, Sheet, SheetButton, SheetRow, useSheetHandoff } from './sheet';

/*
 * A private event's own parts (mockup: Private, PrivateGuest and the sheets
 * they open): the invitation a guest answers, and the guest list split by
 * answer.
 *
 * Everything comes from event_guests() (0171, 0173, 0176, 0196), which already
 * decides what this viewer may see: the host and co-hosts get everyone, a
 * guest gets the names only when the host allows it, never anyone blocked
 * either way. So nothing here makes a privacy decision; a button shown that
 * the database would refuse is a bug here, not a hole.
 */

export type EventRole = 'host' | 'cohost' | 'guest';

export const roleOf = (data: EventGuests | null): EventRole | null =>
  data ? (data.isHost ? 'host' : data.isCohost ? 'cohost' : 'guest') : null;

/** The guest list, read when `enabled` and again whenever `refreshKey` or reload() changes. */
export function useEventGuests(locationId: string | undefined, enabled: boolean, refreshKey: number) {
  const [data, setData] = useState<EventGuests | null>(null);
  const [failed, setFailed] = useState(false);
  // When it was read: "is the publish date still ahead?" is asked of this,
  // because a render may not read the clock.
  const [loadedAt, setLoadedAt] = useState(0);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!enabled || !locationId) return;
    let cancelled = false;
    fetchEventGuests(supabase, locationId)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setFailed(false);
        setLoadedAt(Date.now());
      })
      .catch((err) => {
        // Not an empty list: "nobody is invited" is a claim the host would act on.
        console.error('Failed to load the guest list', err);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [locationId, enabled, refreshKey, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { data, failed, loadedAt, reload };
}

/* ---------------------------------------------------------------- avatar -- */

// Lives with PersonTile now; re-exported for the screens that import it from here.
export { tileColour };

export function LetterTile({ name, id, size = 46 }: { name: string; id: string; size?: number }) {
  return (
    <View
      aria-hidden
      style={[styles.tile, { width: size, height: size, borderRadius: size * 0.27, backgroundColor: tileColour(id) }]}>
      <Text style={[styles.tileLetter, { fontSize: size * 0.38 }]}>{(name.trim()[0] ?? '?').toUpperCase()}</Text>
    </View>
  );
}

/* ------------------------------------------------------------ invitation -- */

/**
 * "steve invited you", the note, and "I'm coming" / "I can't come". The
 * answer can change until the event starts (set_rsvp refuses after that), so
 * once it has started only who invited you is left.
 */
export function InvitationCard({
  data,
  open,
  onAnswer,
}: {
  data: EventGuests;
  /** False once the event has started or was cancelled. */
  open: boolean;
  onAnswer: (answer: Rsvp) => Promise<void>;
}) {
  const { t } = useTranslation();
  const palette = usePalette();
  // Shown at once while the write goes through; the reload then agrees.
  const [pending, setPending] = useState<Rsvp | null>(null);
  const [failed, setFailed] = useState(false);
  const mine = pending ?? data.myRsvp ?? null;
  const inviter = data.invitedBy ?? data.host?.username ?? t('guests.someone');

  const answer = async (value: Rsvp) => {
    if (value === mine) return;
    setPending(value);
    setFailed(false);
    try {
      await onAnswer(value);
    } catch {
      setPending(null);
      setFailed(true);
    }
  };

  const choice = (value: Rsvp, label: string) => {
    const on = mine === value;
    return (
      <Pressable
        onPress={() => void answer(value)}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        style={[
          styles.answer,
          { borderColor: on ? palette.teal : palette.border, backgroundColor: on ? palette.teal : palette.surfaceMuted },
        ]}>
        {value === 'coming' ? (
          <CheckIcon color={on ? '#FFFFFF' : palette.text} size={18} strokeWidth={2.4} />
        ) : (
          <CloseIcon color={on ? '#FFFFFF' : palette.text} size={18} />
        )}
        <Text style={[styles.answerText, { color: on ? '#FFFFFF' : palette.text }]}>{label}</Text>
      </Pressable>
    );
  };

  return (
    <View style={[styles.card, { backgroundColor: palette.surface }]}>
      <View style={styles.inviteHead}>
        <LetterTile name={inviter} id={inviter} />
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={[styles.inviteTitle, { color: palette.text }]}>{t('redesign.invitedYou', { name: inviter })}</Text>
          {data.myNote ? (
            <Text style={[styles.body, { color: palette.textMuted }]}>{t('redesign.quoted', { text: data.myNote })}</Text>
          ) : null}
        </View>
      </View>
      {open && (
        <>
          <View accessibilityRole="radiogroup" accessibilityLabel={t('redesign.areYouComing')} style={styles.answers}>
            {choice('coming', t('redesign.imComing'))}
            {choice('cant', t('redesign.iCantCome'))}
          </View>
          {failed ? (
            <Text style={[styles.hint, { color: palette.dangerText }]}>{t('common.somethingWentWrong')}</Text>
          ) : mine ? (
            <Text style={[styles.hint, { color: palette.textMuted }]}>{t('redesign.changeAnswerUntilStart')}</Text>
          ) : null}
        </>
      )}
    </View>
  );
}

/* ------------------------------------------------------------ guest list -- */

type Tab = 'coming' | 'none' | 'cant';
type Entry = { id: string; name: string; rsvp: Rsvp | null; sub: string; guest: EventGuest | null };

const SHOWN = 5;

export function GuestSection({
  locationId,
  data,
  userId,
  loadedAt,
  failed,
  canInvite,
  eventName,
  onInvite,
  onChanged,
  onToast,
}: {
  locationId: string;
  data: EventGuests | null;
  userId: string;
  loadedAt: number;
  failed: boolean;
  /** Not after it ends or is cancelled; the parent knows the dates. */
  canInvite: boolean;
  eventName: string;
  onInvite: () => void;
  onChanged: () => void;
  onToast: (message: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const palette = usePalette();
  const handoff = useSheetHandoff();
  const [tab, setTab] = useState<Tab>('coming');
  const [showAll, setShowAll] = useState(false);
  const [person, setPerson] = useState<Entry | null>(null);
  const [removing, setRemoving] = useState<Entry | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionFailed, setActionFailed] = useState(false);
  // Pictures and the Ambassador ring (mockup: Private). The guest list itself
  // carries only names, so they are looked up once per set of guests.
  const [faces, setFaces] = useState<Map<string, Face>>(new Map());
  const guestIds = (data?.guests ?? []).map((g) => g.userId).join(',');
  useEffect(() => {
    let live = true;
    fetchFaces(supabase, guestIds ? guestIds.split(',') : [])
      .then((found) => live && setFaces(found))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [guestIds]);

  if (failed) {
    return (
      <View style={styles.section}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>{t('redesign.guests')}</Text>
        <Text style={[styles.body, { color: palette.textMuted }]}>{t('common.somethingWentWrong')}</Text>
      </View>
    );
  }
  if (!data) return <ActivityIndicator color={palette.textMuted} style={{ marginVertical: 24 }} />;

  const manages = data.isHost || data.isCohost;
  const hostName = data.host?.username ?? t('guests.someone');
  const dateText = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', { day: 'numeric', month: 'long' }) : '';
  const held = Boolean(data.publishAt && new Date(data.publishAt).getTime() > loadedAt);

  const subOf = (guest: EventGuest) =>
    [
      guest.cohost === 'accepted' ? t('redesign.cohost') : guest.cohost === 'invited' ? t('redesign.askedToBeCohost') : null,
      guest.invitedBy ? t('guests.invitedBy', { name: guest.invitedBy }) : null,
      guest.held ? t('guests.goesOut', { date: dateText(data.publishAt) }) : null,
    ]
      .filter(Boolean)
      .join(' · ');

  const toEntry = (guest: EventGuest): Entry => ({
    id: guest.userId,
    name: guest.userId === userId ? t('guests.you') : (guest.username ?? t('guests.someone')),
    rsvp: guest.rsvp ?? null,
    sub: subOf(guest),
    guest,
  });

  // A guest's list starts with the host, who is coming by definition; the
  // host's own list is the people they invited.
  const entries: Entry[] | null = data.guests
    ? [
        ...(manages ? [] : [{ id: 'host', name: hostName, rsvp: 'coming' as const, sub: t('redesign.host'), guest: null }]),
        ...data.guests.map(toEntry),
      ]
    : null;

  const inTab = (entry: Entry) => (tab === 'none' ? entry.rsvp === null : entry.rsvp === tab);
  const count = (which: Tab) => entries?.filter((e) => (which === 'none' ? e.rsvp === null : e.rsvp === which)).length ?? 0;
  const current = entries?.filter(inTab) ?? [];
  const visible = showAll ? current : current.slice(0, SHOWN);

  /** Whether this viewer has anything to do with a row: the host with anyone, a co-host with an ordinary guest. */
  const actionable = (entry: Entry) =>
    Boolean(entry.guest && entry.guest.userId !== userId && (entry.guest.cohostShareId || entry.guest.shareId));

  const run = async (action: () => Promise<void>, toast: string) => {
    setBusy(true);
    setActionFailed(false);
    try {
      await action();
      onToast(toast);
    } catch (err) {
      console.error('Guest list action failed', err);
      setActionFailed(true);
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  const rules = data.isHost
    ? t(
        data.guestsSeeList
          ? data.guestsCanInvite
            ? 'redesign.rulesSeeInvite'
            : 'redesign.rulesSeeNoInvite'
          : data.guestsCanInvite
            ? 'redesign.rulesHiddenInvite'
            : 'redesign.rulesHiddenNoInvite'
      )
    : null;

  const tabs: [Tab, string][] = [
    ['coming', t('redesign.coming')],
    ['none', t('redesign.noAnswer')],
    ['cant', t('redesign.cantCome')],
  ];
  const emptyText = tab === 'coming' ? t('redesign.nobodyYes') : tab === 'none' ? t('redesign.everyoneAnswered') : t('redesign.nobodyNo');

  const g = person?.guest ?? null;
  const cohostRow = g?.cohostShareId
    ? g.cohost === 'invited'
      ? { label: t('redesign.takeBackQuestion'), detail: t('redesign.notAnsweredYet'), toast: t('redesign.takenBackQuestion'), act: () => removeCohost(supabase, g.cohostShareId!) }
      : g.cohost === 'accepted'
        ? { label: t('redesign.removeAsCohost'), detail: t('redesign.becomesOrdinaryGuest'), toast: t('redesign.notCohostAnymore', { name: person!.name }), act: () => removeCohost(supabase, g.cohostShareId!) }
        : { label: t('redesign.askToBeCohost'), detail: t('redesign.mustSayYesFirst'), toast: t('redesign.waitingForAnswer', { name: person!.name }), act: () => inviteCohost(supabase, g.cohostShareId!) }
    : null;

  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>{t('redesign.guests')}</Text>
        {canInvite && (manages || data.guestsCanInvite) && (
          <Pressable onPress={onInvite} accessibilityRole="button" style={[styles.invite, { backgroundColor: palette.teal }]}>
            <InvitePersonIcon color="#FFFFFF" />
            <Text style={styles.inviteText}>{t('redesign.invite')}</Text>
          </Pressable>
        )}
      </View>

      {data.myCohost === 'invited' && (
        <View style={[styles.card, { backgroundColor: palette.surface }]}>
          <Text style={[styles.inviteTitle, { color: palette.text }]}>{t('redesign.asksYouCohost', { name: hostName })}</Text>
          <Text style={[styles.body, { color: palette.text }]}>{t('redesign.cohostIfAccept', { event: eventName })}</Text>
          <View style={{ gap: 9 }}>
            {[
              [<PencilIcon key="e" color={palette.textMuted} size={21} />, t('redesign.cohostCanEdit')],
              [<VerifiedIcon key="i" color={palette.textMuted} size={21} />, t('redesign.cohostCanInvite')],
              [<CheckIcon key="t" color={palette.textMuted} size={21} strokeWidth={1.8} />, t('redesign.cohostTakesOver', { name: hostName })],
            ].map(([icon, text], i) => (
              <View key={i} style={styles.bullet}>
                {icon}
                <Text style={[styles.body, { color: palette.text, flex: 1 }]}>{text as string}</Text>
              </View>
            ))}
          </View>
          <Text style={[styles.hint, { color: palette.textMuted, textAlign: 'left' }]}>{t('redesign.stillGuestIfNo')}</Text>
          <View style={{ gap: 9 }}>
            <SheetButton
              label={t('redesign.accept')}
              enabled={!busy}
              onPress={() => void run(() => respondToCohostInvite(supabase, locationId, true), t('redesign.nowCohost'))}
            />
            <SheetButton
              tone="quiet"
              label={t('redesign.noThanks')}
              enabled={!busy}
              onPress={() => void run(() => respondToCohostInvite(supabase, locationId, false), t('redesign.stillGuest'))}
            />
          </View>
        </View>
      )}

      {data.isCohost && <Text style={[styles.body, { color: palette.textMuted }]}>{t('guests.cohostingNote', { host: hostName })}</Text>}
      {/* Said once for the whole list rather than on every row. */}
      {manages && held && (
        <Text style={[styles.body, { color: palette.textMuted }]}>{t('guests.heldNote', { date: dateText(data.publishAt) })}</Text>
      )}
      {actionFailed && <Text style={[styles.body, { color: palette.dangerText }]}>{t('common.somethingWentWrong')}</Text>}

      {entries ? (
        <>
          <View accessibilityRole="tablist" style={[styles.tabs, { backgroundColor: palette.surfaceMuted }]}>
            {tabs.map(([key, label]) => {
              const on = tab === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => {
                    setTab(key);
                    setShowAll(false);
                  }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  style={[styles.tab, on && { backgroundColor: palette.border }]}>
                  <Text style={[styles.tabCount, { color: on ? palette.text : palette.textMuted }]}>{count(key)}</Text>
                  <Text style={[styles.tabLabel, { color: on ? palette.text : palette.textMuted }]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={[styles.list, { backgroundColor: palette.surface }]}>
            {visible.map((entry, i) => (
              <View key={entry.id} style={[styles.row, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                <PersonTile name={entry.name} id={entry.id} avatarUrl={faces.get(entry.id)?.avatarUrl} mark={faces.get(entry.id)?.mark ?? null} />
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                    {entry.name}
                  </Text>
                  {entry.sub ? (
                    <Text style={[styles.sub, { color: palette.textMuted }]} numberOfLines={2}>
                      {entry.sub}
                    </Text>
                  ) : null}
                </View>
                {actionable(entry) && (
                  <Pressable
                    onPress={() => setPerson(entry)}
                    accessibilityRole="button"
                    accessibilityLabel={t('redesign.moreAbout', { name: entry.name })}
                    style={styles.more}>
                    <MoreIcon color={palette.textMuted} />
                  </Pressable>
                )}
              </View>
            ))}
            {current.length === 0 && <Text style={[styles.empty, { color: palette.textMuted }]}>{emptyText}</Text>}
            {current.length > visible.length && (
              <Pressable
                onPress={() => setShowAll(true)}
                accessibilityRole="button"
                style={[styles.showAll, { borderTopColor: palette.hairline }]}>
                <Text style={[styles.showAllText, { color: palette.tealBright }]}>{t('redesign.showAll', { count: current.length })}</Text>
              </Pressable>
            )}
          </View>
          {rules && <Text style={[styles.hint, { color: palette.textMuted, textAlign: 'left' }]}>{rules}</Text>}
        </>
      ) : (
        <>
          <Text style={[styles.body, { color: palette.textMuted }]}>{t('redesign.onlyHostSeesGuests')}</Text>
          <Text style={[styles.body, { color: palette.textMuted }]}>
            {data.count <= 1 ? t('guests.onlyYou') : t('guests.youAndOthers', { count: data.count - 1 })}
          </Text>
        </>
      )}

      {/* One person ---------------------------------------------------------- */}
      <Sheet visible={person !== null} onClose={() => setPerson(null)} title={person?.name ?? ''} onDismissed={handoff.onDismissed}>
        {cohostRow && (
          <SheetRow
            first
            icon={<VerifiedIcon color={palette.text} size={23} />}
            label={cohostRow.label}
            detail={cohostRow.detail}
            onPress={() => {
              setPerson(null);
              void run(cohostRow.act, cohostRow.toast);
            }}
          />
        )}
        {g?.shareId && (
          <SheetRow
            first={!cohostRow}
            danger
            icon={<CloseIcon color={palette.dangerText} size={23} />}
            label={t('redesign.removeFromEvent')}
            onPress={() => {
              const entry = person;
              handoff.handOff(() => setPerson(null), () => setRemoving(entry));
            }}
          />
        )}
      </Sheet>

      <ConfirmDialog
        visible={removing !== null}
        title={t('redesign.removeGuestQ', { name: removing?.name ?? '' })}
        body={t('redesign.removeGuestBody')}
        confirmLabel={t('common.remove')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const entry = removing;
          setRemoving(null);
          if (entry?.guest?.shareId) {
            void run(() => deleteShare(supabase, entry.guest!.shareId!), t('redesign.guestRemoved', { name: entry.name }));
          }
        }}
      />
    </View>
  );
}

/* ------------------------------------------------------------ invite sheet -- */

type Person = { id: string; name: string };

/**
 * Inviting several people at once, starting from your friends (mockup: the
 * Invite people sheet). Each invitation is still one share, which the
 * database holds until the publish date and refuses twice.
 */
export function InviteSheet({
  visible,
  onClose,
  userId,
  invitedIds,
  onInvite,
}: {
  visible: boolean;
  onClose: () => void;
  userId: string;
  invitedIds: Set<string>;
  onInvite: (people: Person[], note: string | null) => Promise<void>;
}) {
  const { t } = useTranslation();
  const palette = usePalette();
  const [friends, setFriends] = useState<Person[]>([]);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ query: string; rows: Person[] }>({ query: '', rows: [] });
  const [picked, setPicked] = useState<Person[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    fetchFriendships(supabase, userId)
      .then((rows) => {
        if (cancelled) return;
        setFriends(
          rows
            .filter((f) => f.status === 'accepted')
            .map((f) => ({ id: f.userId, name: f.username ?? f.displayName ?? t('components.unnamedUser') }))
        );
      })
      .catch(() => {
        if (!cancelled) setFriends([]);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, userId, t]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchShareCandidates(supabase, trimmed, userId)
        .then((rows) => {
          if (!cancelled)
            setResults({
              query: trimmed,
              rows: rows.map((r) => ({ id: r.id, name: r.username ?? r.displayName ?? t('components.unnamedUser') })),
            });
        })
        .catch(() => {
          if (!cancelled) setResults({ query: trimmed, rows: [] });
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, userId, t]);

  const searching = query.trim().length >= 2;
  // Results remember the text they answer, so a slow reply never lands under newer text.
  const shown = searching ? (results.query === query.trim() ? results.rows : []) : friends;
  // People already invited sink to the bottom, greyed out.
  const ordered = [...shown].sort((a, b) => Number(invitedIds.has(a.id)) - Number(invitedIds.has(b.id)));

  const close = () => {
    onClose();
    setQuery('');
    setPicked([]);
    setNote('');
    setFailed(false);
  };

  const send = async () => {
    if (picked.length === 0) return;
    setBusy(true);
    setFailed(false);
    try {
      await onInvite(picked, note.trim() || null);
      close();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const label =
    picked.length > 1
      ? t('redesign.inviteN', { count: picked.length })
      : picked.length === 1
        ? t('redesign.inviteName', { name: picked[0].name })
        : t('redesign.invite');

  return (
    <Sheet visible={visible} onClose={close} title={t('redesign.invitePeople')} form>
      <View style={{ gap: 10 }}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t('components.searchByUsername')}
          accessibilityLabel={t('components.searchByUsername')}
          placeholderTextColor={palette.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          style={[styles.field, { borderColor: palette.border, backgroundColor: palette.surfaceRaised, color: palette.text }]}
        />
        <Text style={[styles.sub, { color: palette.textMuted }]}>{searching ? t('redesign.searchResults') : t('redesign.yourFriends')}</Text>
        {ordered.map((p) => {
          const already = invitedIds.has(p.id);
          const on = picked.some((x) => x.id === p.id);
          return (
            <Pressable
              key={p.id}
              disabled={already}
              onPress={() => setPicked((cur) => (on ? cur.filter((x) => x.id !== p.id) : [...cur, p]))}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled: already }}
              style={[styles.pick, { opacity: already ? 0.55 : 1 }]}>
              <LetterTile name={p.name} id={p.id} size={40} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                  {p.name}
                </Text>
                {already && <Text style={[styles.sub, { color: palette.textMuted }]}>{t('redesign.alreadyInvited')}</Text>}
              </View>
              {!already && (
                <View style={[styles.tick, on ? { backgroundColor: palette.teal, borderColor: palette.teal } : { borderColor: palette.textMuted }]}>
                  {on && <CheckIcon color="#FFFFFF" size={15} strokeWidth={3} />}
                </View>
              )}
            </Pressable>
          );
        })}
        {searching && results.query === query.trim() && ordered.length === 0 && (
          <Text style={[styles.body, { color: palette.textMuted }]}>{t('redesign.foundNobody')}</Text>
        )}
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder={t('redesign.addGreeting')}
          accessibilityLabel={t('redesign.addGreeting')}
          placeholderTextColor={palette.textMuted}
          multiline
          style={[styles.field, styles.noteField, { borderColor: palette.border, backgroundColor: palette.surfaceRaised, color: palette.text }]}
        />
        {failed && <Text style={[styles.body, { color: palette.dangerText }]}>{t('guests.inviteError')}</Text>}
        <SheetButton label={label} enabled={picked.length > 0 && !busy} onPress={send} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  head: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 21, lineHeight: 28, fontFamily: Fonts.bold },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  hint: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.regular, textAlign: 'center' },
  invite: { height: 42, paddingLeft: 14, paddingRight: 17, borderRadius: 21, flexDirection: 'row', alignItems: 'center', gap: 8 },
  inviteText: { color: '#FFFFFF', fontSize: 15, fontFamily: Fonts.semibold },
  card: { borderRadius: 18, paddingTop: 15, paddingHorizontal: 14, paddingBottom: 14, gap: 13 },
  inviteHead: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  inviteTitle: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.bold },
  answers: { flexDirection: 'row', gap: 9 },
  answer: {
    flex: 1,
    height: 50,
    borderWidth: 1.5,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  answerText: { fontSize: 16, fontFamily: Fonts.semibold },
  bullet: { flexDirection: 'row', gap: 13 },
  tabs: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 16 },
  tab: { flex: 1, height: 56, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tabCount: { fontSize: 18, lineHeight: 23, fontFamily: Fonts.bold },
  tabLabel: { fontSize: 13, lineHeight: 17, fontFamily: Fonts.semibold },
  list: { borderRadius: 18, overflow: 'hidden' },
  row: { minHeight: 66, paddingLeft: 14, paddingRight: 6, borderTopWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 14 },
  tile: { alignItems: 'center', justifyContent: 'center' },
  tileLetter: { color: '#FFFFFF', fontFamily: Fonts.bold },
  name: { fontSize: 16, lineHeight: 21, fontFamily: Fonts.semibold },
  sub: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  more: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  empty: { paddingVertical: 20, paddingHorizontal: 16, fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular, textAlign: 'center' },
  showAll: { borderTopWidth: 1, height: 50, alignItems: 'center', justifyContent: 'center' },
  showAllText: { fontSize: 15, fontFamily: Fonts.semibold },
  field: { paddingVertical: 13, paddingHorizontal: 14, borderWidth: 1, borderRadius: 13, fontSize: 16, fontFamily: Fonts.regular },
  noteField: { height: 76, lineHeight: 23, textAlignVertical: 'top' },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
