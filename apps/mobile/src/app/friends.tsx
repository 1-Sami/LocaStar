import {
  acceptFriendRequest,
  fetchFriendships,
  removeFriendship,
  searchShareCandidates,
  sendFriendRequest,
  type Friend,
  type ShareCandidate,
} from '@locastar/shared';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { Avatar } from '@/components/avatar';
import { Input } from '@/components/redesign/form';
import { BlockIcon, CloseIcon, LockIcon, MoreIcon } from '@/components/redesign/icons';
import { ConfirmDialog, Sheet, SheetRow, useSheetHandoff } from '@/components/redesign/sheet';
import { Toast } from '@/components/redesign/toast';
import { WithSeal } from '@/components/seal';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { useBlockedUsers } from '@/lib/blocked-users-context';
import { useMyRestriction } from '@/lib/restriction';
import { supabase } from '@/lib/supabase';

type Ask = { kind: 'decline' | 'remove' | 'block'; friend: Friend } | null;

/*
 * Friends (mockup: Friends and its sheets): requests to answer at the top,
 * your friends with a menu each, the requests you sent, and an "Add friend"
 * sheet that searches by username.
 */
export default function FriendsScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const palette = usePalette();
  const { session } = useAuth();
  const { block } = useBlockedUsers();
  const restriction = useMyRestriction(session?.user.id);
  const handoff = useSheetHandoff();
  const [friendships, setFriendships] = useState<Friend[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  const [failed, setFailed] = useState(false);
  const [menuFor, setMenuFor] = useState<Friend | null>(null);
  const [ask, setAsk] = useState<Ask>(null);
  const [lockOpen, setLockOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ query: string; rows: ShareCandidate[] }>({ query: '', rows: [] });

  const reload = useCallback(() => {
    if (!session) return;
    fetchFriendships(supabase, session.user.id)
      .then((rows) => {
        setFriendships(rows);
        setLoadFailed(false);
      })
      .catch((err) => {
        // Not "no friends": that would be a claim about your friendships.
        console.error('Failed to load friends', err);
        setLoadFailed(true);
      })
      .finally(() => setLoading(false));
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload])
  );

  // Search as you type, with the answer remembering the text it is for.
  useEffect(() => {
    const term = query.trim();
    if (!session || !addOpen || term.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchShareCandidates(supabase, term, session.user.id)
        .then((rows) => !cancelled && setResults({ query: term, rows }))
        .catch(() => !cancelled && setResults({ query: term, rows: [] }));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, addOpen, session]);

  const nameOf = (f: { username: string | null; displayName: string | null }) => f.username ?? f.displayName ?? t('settings.unnamedUser');
  const incoming = friendships.filter((f) => f.status === 'pending' && f.direction === 'incoming');
  const outgoing = friendships.filter((f) => f.status === 'pending' && f.direction === 'outgoing');
  const friends = friendships.filter((f) => f.status === 'accepted');

  const act = async (work: () => Promise<void>, toastText: string) => {
    setFailed(false);
    try {
      await work();
      setToast(toastText);
    } catch (err) {
      console.error('Friends action failed', err);
      setFailed(true);
    } finally {
      reload();
    }
  };

  const confirmAsk = () => {
    const a = ask;
    setAsk(null);
    if (!a) return;
    const name = nameOf(a.friend);
    if (a.kind === 'block') void act(() => block(a.friend.userId), t('redesign.isBlocked', { name }));
    else if (a.kind === 'remove') void act(() => removeFriendship(supabase, a.friend.friendshipId), t('redesign.guestRemoved', { name }));
    else void act(() => removeFriendship(supabase, a.friend.friendshipId), t('redesign.requestDeclined'));
  };

  const openAdd = () => {
    if (restriction.restricted) {
      setLockOpen(true);
      return;
    }
    setQuery('');
    setResults({ query: '', rows: [] });
    setAddOpen(true);
  };

  const person = (f: { avatarUrl: string | null; mark?: Friend['mark'] }, size = 46) => (
    <WithSeal mark={f.mark ?? null} size={size}>
      <Avatar url={f.avatarUrl} size={size} />
    </WithSeal>
  );

  const addButton = (
    <Pressable onPress={openAdd} accessibilityRole="button" style={[styles.addButton, { backgroundColor: palette.teal }]}>
      {restriction.restricted ? (
        <LockIcon color="#FFFFFF" size={16} />
      ) : (
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round">
          <Circle cx={10} cy={8} r={3.7} />
          <Path d="M3.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M19 8v6M16 11h6" />
        </Svg>
      )}
      <Text style={styles.addText}>{t('redesign.addFriend')}</Text>
    </Pressable>
  );

  const term = query.trim();
  const shown = term.length >= 2 && results.query === term ? results.rows : [];
  const statusOf = (id: string) => {
    const f = friendships.find((x) => x.userId === id);
    if (!f) return 'none' as const;
    if (f.status === 'accepted') return 'friend' as const;
    return f.direction === 'outgoing' ? ('sent' as const) : ('incoming' as const);
  };

  const until = restriction.until
    ? new Date(restriction.until).toLocaleDateString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
    : null;

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: t('menu.friends') }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        {loading ? (
          <ActivityIndicator color={palette.textMuted} style={{ marginTop: 40 }} />
        ) : loadFailed ? (
          <Text style={[styles.body, styles.center, { color: palette.textMuted, marginTop: 40 }]}>{t('common.somethingWentWrong')}</Text>
        ) : friendships.length === 0 ? (
          <View style={styles.empty}>
            <Text style={[styles.emptyTitle, { color: palette.text }]}>{t('redesign.betterTogether')}</Text>
            <Text style={[styles.body, styles.center, { color: palette.textMuted }]}>{t('redesign.betterTogetherBody')}</Text>
            <View style={{ marginTop: 10 }}>{addButton}</View>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            <View style={{ alignSelf: 'flex-start' }}>{addButton}</View>
            {failed && <Text style={[styles.body, { color: palette.dangerText }]}>{t('common.somethingWentWrong')}</Text>}

            {incoming.length > 0 && (
              <View style={styles.group}>
                <Text style={[styles.groupTitle, { color: palette.text }]}>{t('redesign.friendRequests')}</Text>
                <View style={[styles.card, { backgroundColor: palette.surface }]}>
                  {incoming.map((f, i) => (
                    <View key={f.friendshipId} style={[styles.requestRow, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                      <View style={styles.rowTop}>
                        {person(f)}
                        <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                          {nameOf(f)}
                        </Text>
                      </View>
                      <View style={styles.pair}>
                        <Pressable
                          onPress={() => void act(() => acceptFriendRequest(supabase, f.friendshipId), t('redesign.nowYourFriend', { name: nameOf(f) }))}
                          accessibilityRole="button"
                          style={[styles.pairButton, { backgroundColor: palette.teal }]}>
                          <Text style={[styles.pairText, { color: '#FFFFFF' }]}>{t('redesign.accept')}</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => setAsk({ kind: 'decline', friend: f })}
                          accessibilityRole="button"
                          style={[styles.pairButton, { backgroundColor: palette.surfaceMuted }]}>
                          <Text style={[styles.pairText, { color: palette.text }]}>{t('redesign.decline')}</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            )}

            <View style={styles.group}>
              <Text style={[styles.groupTitle, { color: palette.text }]}>{t('redesign.friendsN', { count: friends.length })}</Text>
              {friends.length === 0 ? (
                <Text style={[styles.body, { color: palette.textMuted }]}>{t('redesign.noFriendsYet')}</Text>
              ) : (
                <View style={[styles.card, { backgroundColor: palette.surface }]}>
                  {friends.map((f, i) => (
                    <View key={f.friendshipId} style={[styles.row, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                      {person(f)}
                      <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                        {nameOf(f)}
                      </Text>
                      <Pressable
                        onPress={() => setMenuFor(f)}
                        accessibilityRole="button"
                        accessibilityLabel={t('redesign.moreAbout', { name: nameOf(f) })}
                        style={styles.more}>
                        <MoreIcon color={palette.textMuted} />
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {outgoing.length > 0 && (
              <View style={styles.group}>
                <Text style={[styles.groupTitle, { color: palette.text }]}>{t('redesign.sentRequests')}</Text>
                <View style={[styles.card, { backgroundColor: palette.surface }]}>
                  {outgoing.map((f, i) => (
                    <View key={f.friendshipId} style={[styles.row, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                      {person(f)}
                      <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                        {nameOf(f)}
                      </Text>
                      <Pressable
                        onPress={() => void act(() => removeFriendship(supabase, f.friendshipId), t('redesign.requestCancelled'))}
                        accessibilityRole="button"
                        accessibilityLabel={t('redesign.cancelRequestTo', { name: nameOf(f) })}
                        style={[styles.smallButton, { backgroundColor: palette.surfaceMuted }]}>
                        <Text style={[styles.smallButtonText, { color: palette.text }]}>{t('common.cancel')}</Text>
                      </Pressable>
                    </View>
                  ))}
                </View>
              </View>
            )}
          </ScrollView>
        )}
      </SafeAreaView>

      {/* One friend ---------------------------------------------------------- */}
      <Sheet visible={menuFor !== null} onClose={() => setMenuFor(null)} title={menuFor ? nameOf(menuFor) : ''} onDismissed={handoff.onDismissed}>
        <SheetRow
          first
          icon={<CloseIcon color={palette.text} size={23} />}
          label={t('redesign.removeFriend')}
          onPress={() => {
            const f = menuFor;
            if (f) handoff.handOff(() => setMenuFor(null), () => setAsk({ kind: 'remove', friend: f }));
          }}
        />
        <SheetRow
          danger
          icon={<BlockIcon color={palette.dangerText} />}
          label={t('redesign.block')}
          onPress={() => {
            const f = menuFor;
            if (f) handoff.handOff(() => setMenuFor(null), () => setAsk({ kind: 'block', friend: f }));
          }}
        />
      </Sheet>

      <ConfirmDialog
        visible={ask !== null}
        title={
          ask?.kind === 'decline'
            ? t('redesign.areYouSure')
            : ask?.kind === 'block'
              ? t('redesign.blockQ', { name: ask ? nameOf(ask.friend) : '' })
              : t('redesign.removeGuestQ', { name: ask ? nameOf(ask.friend) : '' })
        }
        body={
          ask?.kind === 'decline'
            ? t('redesign.aboutToDecline', { name: ask ? nameOf(ask.friend) : '' })
            : ask?.kind === 'block'
              ? t('redesign.blockFriendBody')
              : t('redesign.noLongerFriends')
        }
        confirmLabel={ask?.kind === 'decline' ? t('redesign.decline') : ask?.kind === 'block' ? t('redesign.block') : t('redesign.removeFriend')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setAsk(null)}
        onConfirm={confirmAsk}
      />

      {/* Add friend ---------------------------------------------------------- */}
      <Sheet visible={addOpen} onClose={() => setAddOpen(false)} title={t('redesign.addFriend')} form>
        <View style={{ gap: 10 }}>
          <Input
            value={query}
            onChangeText={setQuery}
            placeholder={t('components.searchByUsername')}
            accessibilityLabel={t('components.searchByUsername')}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {shown.map((c) => {
            const status = statusOf(c.id);
            const label =
              status === 'friend' ? t('redesign.friendsLabel') : status === 'sent' ? t('redesign.requestSent') : status === 'incoming' ? t('redesign.accept') : t('redesign.add');
            const active = status === 'none' || status === 'incoming';
            return (
              <View key={c.id} style={styles.resultRow}>
                <Avatar url={c.avatarUrl} size={40} />
                <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                  {c.username ?? c.displayName ?? t('settings.unnamedUser')}
                </Text>
                <Pressable
                  disabled={!active}
                  onPress={() => {
                    if (!session) return;
                    if (status === 'incoming') {
                      const f = friendships.find((x) => x.userId === c.id);
                      if (f) void act(() => acceptFriendRequest(supabase, f.friendshipId), t('redesign.nowYourFriend', { name: nameOf(f) }));
                    } else {
                      void act(() => sendFriendRequest(supabase, session.user.id, c.id), t('redesign.requestSent'));
                    }
                  }}
                  accessibilityRole="button"
                  style={[styles.smallButton, { backgroundColor: active ? palette.teal : 'transparent' }]}>
                  <Text style={[styles.smallButtonText, { color: active ? '#FFFFFF' : palette.textMuted }]}>{label}</Text>
                </Pressable>
              </View>
            );
          })}
          {term.length >= 2 && results.query === term && shown.length === 0 && (
            <View style={{ gap: 4, paddingVertical: 8 }}>
              <Text style={[styles.bodyStrong, { color: palette.text }]}>{t('redesign.foundNobody')}</Text>
              <Text style={[styles.body, { color: palette.textMuted }]}>{t('redesign.checkSpelling')}</Text>
            </View>
          )}
        </View>
      </Sheet>

      <ConfirmDialog
        visible={lockOpen}
        icon={<LockIcon color={palette.accent} size={30} />}
        tone="primary"
        title={t('redesign.cantSendFriendRequests')}
        body={until ? t('redesign.restrictedUntil', { date: until }) : t('redesign.restricted')}
        confirmLabel={t('redesign.ok')}
        cancelLabel={t('redesign.seeWhy')}
        onConfirm={() => setLockOpen(false)}
        onCancel={() => {
          setLockOpen(false);
          router.push('/(tabs)/profile');
        }}
      />

      <Toast message={toast} onHide={hideToast} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 20 },
  empty: { alignItems: 'center', paddingHorizontal: 32, paddingTop: 64, gap: 10 },
  emptyTitle: { fontSize: 20, lineHeight: 26, fontFamily: Fonts.bold, textAlign: 'center' },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  bodyStrong: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.semibold },
  center: { textAlign: 'center' },
  addButton: { height: 44, paddingLeft: 14, paddingRight: 17, borderRadius: 22, flexDirection: 'row', alignItems: 'center', gap: 8 },
  addText: { color: '#FFFFFF', fontSize: 15, fontFamily: Fonts.semibold },
  group: { gap: 10 },
  groupTitle: { fontSize: 17, lineHeight: 24, fontFamily: Fonts.bold },
  card: { borderRadius: 18, paddingHorizontal: 14 },
  row: { minHeight: 66, borderTopWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 13 },
  requestRow: { borderTopWidth: 1, paddingVertical: 12, gap: 10 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  name: { flex: 1, fontSize: 16, fontFamily: Fonts.semibold },
  more: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pair: { flexDirection: 'row', gap: 9 },
  pairButton: { flex: 1, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  pairText: { fontSize: 15, fontFamily: Fonts.semibold },
  smallButton: { height: 36, paddingHorizontal: 14, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  smallButtonText: { fontSize: 14, fontFamily: Fonts.semibold },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
});
