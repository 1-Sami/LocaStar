import {
  fetchSharedListCounts,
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
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import Svg, { Circle, Path, SvgXml } from 'react-native-svg';

import { BlockIcon, CloseIcon, LockIcon, MoreIcon, SearchIcon } from '@/components/redesign/icons';
import { ConfirmDialog, Sheet, SheetRow, useSheetHandoff } from '@/components/redesign/sheet';
import { Toast } from '@/components/redesign/toast';
import { FRIENDS_EMPTY_ART } from '@/components/redesign/friends-art';
import { tileColour } from '@/components/redesign/private-event';
import { Seal } from '@/components/seal';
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
  const [sharedCounts, setSharedCounts] = useState<Map<string, number>>(new Map());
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
    fetchSharedListCounts(supabase, session.user.id)
      .then(setSharedCounts)
      .catch(() => {});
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

  /*
   * A rounded-square picture (mockup: Friends): a gold ring and a small seal
   * for staff, the initial on a colour when there is no photo.
   */
  const person = (f: { avatarUrl: string | null; mark?: Friend['mark']; userId?: string; username?: string | null; displayName?: string | null }) => (
    <View style={[styles.pic, { borderColor: f.mark ? palette.accent : 'transparent' }]}>
      {f.avatarUrl ? (
        <Image source={{ uri: f.avatarUrl }} style={styles.picInner} contentFit="cover" />
      ) : (
        <View style={[styles.picInner, { backgroundColor: tileColour(f.userId ?? f.username ?? '') }]}>
          <Text style={styles.picLetter}>{((f.username ?? f.displayName ?? '?')[0] ?? '?').toUpperCase()}</Text>
        </View>
      )}
      {f.mark && (
        <View style={styles.picSeal}>
          <Seal mark={f.mark} size={22} />
        </View>
      )}
    </View>
  );
  const subOf = (f: Friend) =>
    f.mark === 'staff'
      ? t('redesign.admin')
      : sharedCounts.get(f.userId)
        ? t('redesign.sharedListsN', { count: sharedCounts.get(f.userId) })
        : f.mark === 'ambassador'
          ? t('redesign.ambassador')
          : null;
  const who = (f: Friend, sub = subOf(f)) => (
    <View style={styles.who}>
      <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
        {nameOf(f)}
      </Text>
      {sub ? <Text style={[styles.sub, { color: palette.textMuted }]}>{sub}</Text> : null}
    </View>
  );

  const addButton = (
    <Pressable onPress={openAdd} accessibilityRole="button" style={[styles.addButton, friendships.length === 0 && styles.addButtonBig, { backgroundColor: palette.teal }]}>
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
            <SvgXml xml={FRIENDS_EMPTY_ART} width={240} height={156} />
            <Text style={[styles.emptyTitle, { color: palette.text }]}>{t('redesign.betterTogether')}</Text>
            <Text style={[styles.emptyBody, { color: palette.textMuted }]}>{t('redesign.betterTogetherBody')}</Text>
            <View style={{ alignSelf: 'stretch' }}>{addButton}</View>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            {addButton}
            {failed && <Text style={[styles.body, { color: palette.dangerText }]}>{t('common.somethingWentWrong')}</Text>}

            {incoming.length > 0 && (
              <View style={styles.group}>
                <Text style={[styles.groupTitle, { color: palette.textMuted }]}>{t('redesign.friendRequests')}</Text>
                <View style={[styles.card, { backgroundColor: palette.surface }]}>
                  {incoming.map((f, i) => (
                    <View key={f.friendshipId} style={[styles.requestRow, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                      <View style={styles.rowTop}>
                        {person(f)}
                        {who(f)}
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
              <Text style={[styles.groupTitle, { color: palette.textMuted }]}>{t('redesign.friendsN', { count: friends.length })}</Text>
              {friends.length === 0 ? (
                <Text style={[styles.body, { color: palette.textMuted }]}>{t('redesign.noFriendsYet')}</Text>
              ) : (
                <View style={[styles.card, { backgroundColor: palette.surface }]}>
                  {friends.map((f, i) => (
                    <View key={f.friendshipId} style={[styles.row, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                      {person(f)}
                      {who(f)}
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
                <Text style={[styles.groupTitle, { color: palette.textMuted }]}>{t('redesign.sentRequests')}</Text>
                <View style={[styles.card, { backgroundColor: palette.surface }]}>
                  {outgoing.map((f, i) => (
                    <View key={f.friendshipId} style={[styles.row, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                      {person(f)}
                      {who(f)}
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
          <View style={[styles.search, { borderColor: palette.border, backgroundColor: palette.surfaceRaised }]}>
            <SearchIcon color={palette.textMuted} size={20} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={t('redesign.searchUserOrEmail')}
              placeholderTextColor={palette.textMuted}
              accessibilityLabel={t('redesign.searchUserOrEmail')}
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.searchInput, { color: palette.text }]}
            />
          </View>
          <View>
          {shown.map((c, i) => {
            const status = statusOf(c.id);
            const label =
              status === 'friend' ? t('redesign.friendsLabel') : status === 'sent' ? t('redesign.requestSent') : status === 'incoming' ? t('redesign.accept') : t('redesign.add');
            const active = status === 'none' || status === 'incoming';
            return (
              <View key={c.id} style={[styles.row, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                {person({ avatarUrl: c.avatarUrl, userId: c.id, username: c.username, displayName: c.displayName })}
                <View style={styles.who}>
                  <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                    {c.username ?? c.displayName ?? t('settings.unnamedUser')}
                  </Text>
                </View>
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
          </View>
          {term.length >= 2 && results.query === term && shown.length === 0 && (
            <View style={styles.nobody}>
              <Text style={[styles.nobodyTitle, { color: palette.text }]}>{t('redesign.foundNobody')}</Text>
              <Text style={[styles.body, styles.center, { color: palette.textMuted }]}>{t('redesign.checkSpelling')}</Text>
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
  content: { paddingTop: 12, paddingHorizontal: 16, paddingBottom: 24, gap: 24 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, paddingBottom: 60 },
  emptyTitle: { marginTop: 24, fontSize: 22, lineHeight: 29, fontFamily: Fonts.bold, textAlign: 'center', letterSpacing: -0.2 },
  emptyBody: { marginTop: 8, marginBottom: 26, fontSize: 16, lineHeight: 24, fontFamily: Fonts.regular, textAlign: 'center' },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  bodyStrong: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.semibold },
  center: { textAlign: 'center' },
  addButton: { height: 48, borderRadius: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  addButtonBig: { height: 52 },
  addText: { color: '#FFFFFF', fontSize: 16, fontFamily: Fonts.semibold },
  group: { gap: 9 },
  groupTitle: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.semibold },
  card: { borderRadius: 18, paddingLeft: 14, paddingRight: 6 },
  row: { minHeight: 70, borderTopWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 14 },
  requestRow: { borderTopWidth: 1, paddingTop: 13, paddingBottom: 14, gap: 12 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  who: { flex: 1, minWidth: 0, gap: 1 },
  name: { fontSize: 16, lineHeight: 21, fontFamily: Fonts.semibold },
  sub: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  pic: { width: 46, height: 46, borderRadius: 13, borderWidth: 2, padding: 0 },
  picInner: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: 9.5, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  picLetter: { color: '#FFFFFF', fontSize: 17, fontFamily: Fonts.bold },
  picSeal: { position: 'absolute', right: -7, bottom: -6 },
  more: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pair: { flexDirection: 'row', gap: 9 },
  pairButton: { flex: 1, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  pairText: { fontSize: 15, fontFamily: Fonts.semibold },
  smallButton: { height: 34, paddingHorizontal: 14, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  search: { height: 50, borderWidth: 1, borderRadius: 13, paddingHorizontal: 14, marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 10 },
  searchInput: { flex: 1, height: 46, fontSize: 16, fontFamily: Fonts.regular },
  nobody: { paddingTop: 26, paddingHorizontal: 20, alignItems: 'center', gap: 4 },
  nobodyTitle: { fontSize: 17, lineHeight: 23, fontFamily: Fonts.semibold, textAlign: 'center' },
  smallButtonText: { fontSize: 14, fontFamily: Fonts.semibold },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
});
