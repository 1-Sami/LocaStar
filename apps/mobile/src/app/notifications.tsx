import {
  acknowledgeWarning,
  deleteAllNotifications,
  deleteNotification,
  fetchLocationsByIds,
  fetchNotifications,
  fetchWarningsForUser,
  fetchWarningSubject,
  markNotificationRead,
  respondToRoleInvitation,
  type Notification,
  type SavedLocation,
  type UserWarning,
} from '@locastar/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState, type ReactElement } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, SvgXml } from 'react-native-svg';

import { fitTitle } from '@/components/redesign/fit-title';
import { BellIcon, ChevronRightIcon, CloseIcon } from '@/components/redesign/icons';
import { AMBASSADOR_BANNER } from '@/components/redesign/title-art';
import { ConfirmDialog } from '@/components/redesign/sheet';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { photoUrl } from '@/lib/location-adapters';
import { useNotificationsBadge } from '@/lib/notifications-context';
import { useSharedProfile } from '@/lib/profile-context';
import { supabase } from '@/lib/supabase';
import { SmallPhoto } from '@/components/small-photo';

/*
 * Notifications (mockup: Notifications and its variants). One card each: the
 * place's picture, a sentence with the names in bold, when, and a dot until
 * it has been opened. Becoming an Ambassador, the invitation to, and a
 * warning from the team get cards of their own. Each × deletes at once, as
 * in the mockup; "Delete all" asks first.
 */
export default function NotificationsScreen() {
  const { session } = useAuth();
  const router = useRouter();
  const palette = usePalette();
  const { t, i18n } = useTranslation();
  const { refreshUnreadCount } = useNotificationsBadge();
  const { refreshProfile } = useSharedProfile();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [places, setPlaces] = useState<Map<string, SavedLocation>>(new Map());
  const [warnings, setWarnings] = useState<UserWarning[]>([]);
  // "your review of Flottsbro": looked up after the cards are shown, so a slow name never holds a warning back.
  const [subjects, setSubjects] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [answering, setAnswering] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState<Notification | null>(null);
  const insets = useSafeAreaInsets();
  const [answerFailed, setAnswerFailed] = useState<string | null>(null);
  const [deleteAllAsk, setDeleteAllAsk] = useState(false);
  // When the list was read: "today" and "yesterday" are asked of this, not of the clock.
  const [loadedAt, setLoadedAt] = useState(0);

  const reload = useCallback(() => {
    if (!session) return;
    setLoadFailed(false);
    fetchNotifications(supabase, session.user.id)
      .then(async (rows) => {
        setNotifications(rows);
        setLoadedAt(Date.now());
        // One query for every picture and for which shares are invitations.
        const ids = Array.from(
          new Set(rows.map((n) => (n.payload as { location_id?: string }).location_id).filter((id): id is string => Boolean(id)))
        );
        const found = await fetchLocationsByIds(supabase, ids).catch(() => []);
        setPlaces(new Map(found.map((p) => [p.location_id, p])));
      })
      .catch((err) => {
        // An empty list would say "no notifications", which is a different and untrue thing.
        console.error('Failed to load notifications', err);
        setLoadFailed(true);
      })
      .finally(() => setLoading(false));
    fetchWarningsForUser(supabase, session.user.id)
      .then(async (rows) => {
        const open = rows.filter((w) => !w.acknowledgedAt);
        setWarnings(open);
        const names = await Promise.all(open.map((w) => fetchWarningSubject(supabase, w).catch(() => null)));
        setSubjects(new Map(open.flatMap((w, i) => (names[i] ? [[w.id, names[i] as string]] : []))));
      })
      .catch(() => {});
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      reload();
      refreshUnreadCount();
    }, [reload, refreshUnreadCount])
  );

  const when = (iso: string) => {
    const d = new Date(iso);
    const locale = i18n.language === 'sv' ? 'sv-SE' : 'en-GB';
    const time = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    const day = (ms: number) => Math.floor((ms - new Date(ms).getTimezoneOffset() * 60000) / 86400000);
    const diff = day(loadedAt) - day(d.getTime());
    if (diff === 0) return t('redesign.todayAt', { time });
    if (diff === 1) return t('redesign.yesterdayAt', { time });
    return `${d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })} ${time}`;
  };

  const open = (n: Notification) => {
    if (!n.readAt) {
      markNotificationRead(supabase, n.id).catch(() => {});
      setNotifications((cur) => cur.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
      refreshUnreadCount();
    }
    const p = n.payload as { location_id?: string; list_id?: string };
    switch (n.type) {
      case 'role_granted':
      case 'role_invite':
      case 'list_lost':
      case 'ban_suggestion_answered':
        return;
      case 'appeal_answered':
        router.push('/(tabs)/profile');
        return;
      case 'friend_request':
      case 'friend_accepted':
        router.push('/friends' as never);
        return;
      case 'list_share':
        router.push({ pathname: '/lists/[id]', params: { id: p.list_id!, shared: '1' } });
        return;
      default:
        if (p.location_id) router.push({ pathname: '/location/[id]', params: { id: p.location_id } });
    }
  };

  const drop = (n: Notification) => {
    setNotifications((cur) => cur.filter((x) => x.id !== n.id));
    deleteNotification(supabase, n.id).catch(() => reload());
    if (!n.readAt) refreshUnreadCount();
  };

  const deleteAll = async () => {
    if (!session) return;
    setDeleteAllAsk(false);
    const previous = notifications;
    setNotifications([]);
    try {
      await deleteAllNotifications(supabase, session.user.id);
    } catch {
      // Put it back rather than leave an empty screen that lies.
      setNotifications(previous);
    }
    refreshUnreadCount();
  };

  /*
   * Accepting or declining an invitation to become an Ambassador (0169). The
   * database deletes the invitation once answered and, on yes, writes the
   * "You are now" one, so a reload shows the right thing.
   */
  const answerInvite = async (n: Notification, accept: boolean) => {
    if (n.type !== 'role_invite' || answering) return;
    setAnswering(n.id);
    setAnswerFailed(null);
    try {
      await respondToRoleInvitation(supabase, n.payload.invitation_id, accept);
      if (accept) refreshProfile();
      setInviteOpen(null);
      reload();
      refreshUnreadCount();
    } catch (err) {
      console.error('Failed to answer the invitation', err);
      setAnswerFailed(n.id);
    } finally {
      setAnswering(null);
    }
  };

  const bold = <Text style={{ fontFamily: Fonts.bold }} />;
  const line = (key: string, values: Record<string, unknown>) => (
    <Trans i18nKey={key} values={values} components={{ b: bold }} />
  );
  const fallbackEvent = t('notifications.reminderFallbackName');

  /** The sentence, an optional second line, and whether it has a picture. */
  const describe = (n: Notification): { text: ReactElement; extra?: string | null; icon?: 'list' | 'bell' } => {
    switch (n.type) {
      case 'share': {
        const place = places.get(n.payload.location_id);
        const name = n.payload.location_name ?? t('notifications.locationSharedFallback');
        if (place?.visibility === 'private') {
          return { text: line('redesign.nInvited', { name: n.payload.sender_name, event: name }), extra: n.payload.note && t('redesign.quoted', { text: n.payload.note }) };
        }
        return { text: line('redesign.nShared', { name: n.payload.sender_name, what: name }), extra: n.payload.note && t('redesign.quoted', { text: n.payload.note }) };
      }
      case 'list_share':
        return { text: line('redesign.nShared', { name: n.payload.sender_name, what: n.payload.list_name ?? t('notifications.listSharedFallback') }), icon: 'list' };
      case 'event_cancelled':
        return {
          text: line(n.payload.private ? 'redesign.nCancelledPrivate' : 'redesign.nCancelled', { event: n.payload.location_name ?? fallbackEvent }),
          extra: n.payload.reason && t('redesign.quoted', { text: n.payload.reason }),
        };
      case 'event_changed':
        return {
          text: line(
            n.payload.what.includes('date') && n.payload.what.includes('address')
              ? 'redesign.nChangedBoth'
              : n.payload.what.includes('date')
                ? 'redesign.nChangedDate'
                : 'redesign.nChangedAddress',
            { event: n.payload.location_name ?? fallbackEvent }
          ),
        };
      case 'event_handed_over':
        return { text: line('redesign.nHandedOver', { event: n.payload.location_name ?? fallbackEvent }) };
      case 'list_lost':
        return { text: line('redesign.nListLost', { list: n.payload.list_name ?? t('notifications.listSharedFallback') }), icon: 'list' };
      case 'report_fixed':
        return { text: line('redesign.nReportFixed', { place: n.payload.location_name ?? t('notifications.locationSharedFallback') }) };
      case 'report_upheld':
        return { text: line('redesign.nReportUpheld', {}), icon: n.payload.location_id ? undefined : 'bell' };
      case 'claim_answered':
        return {
          text: line(n.payload.approved ? 'redesign.nClaimYes' : 'redesign.nClaimNo', { place: n.payload.location_name ?? t('notifications.locationSharedFallback') }),
          extra: n.payload.answer && t('redesign.quoted', { text: n.payload.answer }),
        };
      case 'appeal_answered':
        return {
          text: line(n.payload.accepted ? 'redesign.nAppealYes' : 'redesign.nAppealNo', {}),
          extra: n.payload.answer && t('redesign.quoted', { text: n.payload.answer }),
          icon: 'bell',
        };
      case 'ban_suggestion_answered':
        return { text: line(n.payload.banned ? 'redesign.nBanYes' : 'redesign.nBanNo', { name: n.payload.username ?? t('guests.someone') }), icon: 'bell' };
      case 'cohost_invite':
        return {
          text: line('redesign.asksYouCohostBold', { name: n.payload.sender_name }),
          extra: t('redesign.nCohostFor', { event: n.payload.location_name ?? fallbackEvent }),
        };
      case 'friend_request':
        return { text: line('redesign.nFriendRequest', { name: n.payload.sender_name }), icon: 'bell' };
      case 'friend_accepted':
        return { text: line('redesign.nFriendAccepted', { name: n.payload.sender_name }), icon: 'bell' };
      case 'activity_reminder': {
        const event = n.payload.location_name ?? fallbackEvent;
        const time = n.payload.starts_at
          ? new Date(n.payload.starts_at).toLocaleTimeString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', { hour: '2-digit', minute: '2-digit' })
          : '';
        switch (n.payload.kind) {
          case 'start_ask':
            return { text: line('redesign.nTomorrowAsk', { event, time }) };
          case 'same_day':
            return { text: line('redesign.nToday', { event, time }) };
          case 'last_day':
            return { text: line('redesign.nLastDay', { event }) };
          default:
            // 'start', and rows from before kinds existed: the day before.
            return { text: line(time && time !== '00:00' ? 'redesign.nTomorrow' : 'redesign.nTomorrowNoTime', { event, time }) };
        }
      }
      default:
        return { text: <Text>{t('notifications.locationSharedFallback')}</Text> };
    }
  };

  const honour = (children: ReactElement, onDrop: () => void) => (
    <View style={styles.honour}>
      <LinearGradient colors={['#17545B', '#0B2E33']} style={StyleSheet.absoluteFill} />
      {children}
      <Pressable onPress={onDrop} accessibilityRole="button" accessibilityLabel={t('common.delete')} style={styles.drop}>
        <CloseIcon color="#D5E0E1" size={17} />
      </Pressable>
    </View>
  );

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen
        options={{
          headerTitle: fitTitle(t('menu.notifications')),
          headerRight: () =>
            notifications.length > 0 ? (
              <Pressable onPress={() => setDeleteAllAsk(true)} accessibilityRole="button" hitSlop={8}>
                <Text style={[styles.deleteAll, { color: palette.dangerText }]}>{t('notifications.deleteAll')}</Text>
              </Pressable>
            ) : null,
        }}
      />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        {loading ? (
          <ActivityIndicator color={palette.textMuted} style={{ marginTop: 40 }} />
        ) : loadFailed ? (
          <Text style={[styles.empty, { color: palette.textMuted }]}>{t('common.somethingWentWrong')}</Text>
        ) : notifications.length === 0 && warnings.length === 0 ? (
          <View style={styles.emptyBox}>
            <BellIcon color={palette.textMuted} size={36} />
            <Text style={[styles.empty, { color: palette.textMuted }]}>{t('redesign.noNotifications')}</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            {/* A warning from the team: said once, plainly, with the rules one tap away. */}
            {warnings.map((w) => {
              const subject = subjects.get(w.id);
              const aboutKey =
                w.targetType === 'review' ? 'redesign.warnAboutReview' : w.targetType === 'list' ? 'redesign.warnAboutList' : 'redesign.warnAboutPlace';
              return (
                <View key={w.id} style={[styles.warning, { borderColor: palette.warnBorder, backgroundColor: palette.warnBg }]}>
                  <View style={styles.teamRow}>
                    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={palette.accentText} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
                      <Path d="M12 4l9 15.5H3zM12 10v4.5M12 17.2v.1" />
                    </Svg>
                    <Text style={[styles.teamLabel, { color: palette.accentText }]}>{t('redesign.fromTeam')}</Text>
                  </View>
                  <Text style={[styles.warnTitle, { color: palette.text }]}>{t('redesign.gotWarning')}</Text>
                  {subject ? <Text style={[styles.warnAbout, { color: palette.textMuted }]}>{t(aboutKey, { place: subject })}</Text> : null}
                  <Text style={[styles.warnQuote, { color: palette.text, borderLeftColor: palette.warnBorder }]}>“{w.reason}”</Text>
                  <Text style={[styles.warnBody, { color: palette.text }]}>{t('redesign.warningNothingElse')}</Text>
                  <Pressable onPress={() => router.push('/legal/terms' as never)} accessibilityRole="link" style={styles.warnLink}>
                    <Text style={[styles.link, { color: palette.chipTealText }]}>{t('redesign.readRules')}</Text>
                  </Pressable>
                  <Text style={[styles.small, { color: palette.textMuted }]}>{when(w.createdAt)}</Text>
                  {/* The × only marks it seen: the warning itself stays on record for the team. */}
                  <Pressable
                    onPress={() => {
                      setWarnings((cur) => cur.filter((x) => x.id !== w.id));
                      acknowledgeWarning(supabase, w.id)
                        .then(refreshUnreadCount)
                        .catch(() => reload());
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t('common.delete')}
                    style={styles.drop}>
                    <CloseIcon color={palette.textMuted} size={20} />
                  </Pressable>
                </View>
              );
            })}

            {notifications.map((n) => {
              if (n.type === 'role_granted') {
                return (
                  <View key={n.id}>
                    {honour(
                      <View style={styles.honourBody}>
                        <SvgXml xml={AMBASSADOR_BANNER} width={140} height={108} />
                        <Text style={styles.teamLabelGold}>{t('redesign.fromTeam')}</Text>
                        <Text style={styles.honourTitle}>{t('redesign.nowAmbassador')}</Text>
                        <Text style={styles.honourText}>{t('redesign.chosenForCommitment')}</Text>
                        <Text style={styles.honourFine}>{t('redesign.ambassadorCanNow')}</Text>
                        <Text style={styles.honourWhen}>{when(n.createdAt)}</Text>
                      </View>,
                      () => drop(n)
                    )}
                  </View>
                );
              }
              if (n.type === 'role_invite') {
                // A compact gold-edged row; the invitation itself opens over the list (mockup: NotificationsInvited).
                return (
                  <Pressable
                    key={n.id}
                    onPress={() => setInviteOpen(n)}
                    accessibilityRole="button"
                    style={[styles.inviteRow, { backgroundColor: palette.surface }]}>
                    <View style={styles.inviteTile}>
                      <SvgXml xml={AMBASSADOR_BANNER} width={54} height={42} />
                    </View>
                    <View style={styles.cardText}>
                      <Text style={[styles.body, { color: palette.text }]}>
                        <Text style={{ fontFamily: Fonts.bold }}>{t('redesign.inviteQShort')}</Text> {t('redesign.inviteByTeam')}
                      </Text>
                      <Text style={[styles.small, { color: palette.textMuted }]}>{when(n.createdAt)}</Text>
                    </View>
                    <ChevronRightIcon color={palette.textMuted} size={17} />
                  </Pressable>
                );
              }

              const { text, extra, icon } = describe(n);
              const locId = (n.payload as { location_id?: string }).location_id;
              const place = locId ? places.get(locId) : undefined;
              const image = place ? photoUrl(place.cover_photo_path, place.category_slug) : null;
              return (
                <View key={n.id} style={[styles.card, { backgroundColor: palette.surface }]}>
                  <Pressable onPress={() => open(n)} accessibilityRole="button" style={styles.cardPress}>
                    {image && !icon ? (
                      <SmallPhoto uri={image} style={styles.thumb} contentFit="cover" />
                    ) : (
                      <View style={[styles.thumb, styles.thumbIcon, { backgroundColor: palette.surfaceMuted }]}>
                        {icon === 'list' ? (
                          <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={palette.textMuted} strokeWidth={2} strokeLinecap="round">
                            <Path d="M9 6h11M9 12h11M9 18h11M4.5 6v.1M4.5 12v.1M4.5 18v.1" />
                          </Svg>
                        ) : (
                          <BellIcon color={palette.textMuted} size={24} />
                        )}
                      </View>
                    )}
                    <View style={styles.cardText}>
                      <Text style={[styles.body, { color: palette.text }]}>{text}</Text>
                      {extra ? (
                        <Text style={[styles.small, { color: palette.textMuted }]} numberOfLines={3}>
                          {extra}
                        </Text>
                      ) : null}
                      <View style={styles.whenRow}>
                        {!n.readAt && <View accessibilityLabel={t('redesign.new')} style={[styles.dot, { backgroundColor: palette.tealBright }]} />}
                        <Text style={[styles.small, { color: palette.textMuted }]}>{when(n.createdAt)}</Text>
                      </View>
                    </View>
                  </Pressable>
                  <Pressable onPress={() => drop(n)} accessibilityRole="button" accessibilityLabel={t('common.delete')} style={styles.drop}>
                    <CloseIcon color={palette.textMuted} size={17} />
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>
        )}
      </SafeAreaView>

      {/* The Ambassador invitation (mockup: NotificationsInvited, the open sheet). */}
      <Modal visible={inviteOpen !== null} transparent animationType="slide" onRequestClose={() => setInviteOpen(null)}>
        <View style={[styles.inviteBackdrop, { backgroundColor: palette.sheetScrim }]}>
          <Pressable style={{ flex: 1 }} onPress={() => setInviteOpen(null)} accessibilityLabel={t('redesign.close')} />
          <LinearGradient colors={['#17545B', '#0B2E33']} style={[styles.inviteSheet, { paddingBottom: 22 + insets.bottom }]}>
            <View accessibilityViewIsModal accessibilityLabel={t('redesign.ambassadorInvitation')}>
              <View style={{ alignItems: 'center' }}>
                <SvgXml xml={AMBASSADOR_BANNER} width={140} height={108} />
              </View>
              <Text accessibilityRole="header" style={styles.inviteTitle}>
                {t('redesign.wantAmbassador')}
              </Text>
              <Text style={styles.inviteLead}>{t('redesign.ambassadorWhy')}</Text>
              <View style={styles.inviteList}>
                {['ambassadorReports', 'ambassadorFeedback', 'ambassadorLogged', 'ambassadorVoluntary'].map((k) => (
                  <View key={k} style={styles.inviteItem}>
                    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="#E8A93B" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
                      <Path d="M5 12.5l4.5 4.5L19.5 7" />
                    </Svg>
                    <Text style={styles.inviteItemText}>{t(`redesign.${k}`)}</Text>
                  </View>
                ))}
              </View>
              {inviteOpen && answerFailed === inviteOpen.id && <Text style={[styles.honourFine, { color: '#F58E92', borderTopWidth: 0 }]}>{t('common.somethingWentWrong')}</Text>}
              <Pressable
                onPress={() => inviteOpen && void answerInvite(inviteOpen, true)}
                disabled={answering !== null}
                accessibilityRole="button"
                style={[styles.inviteAccept, { opacity: answering ? 0.6 : 1 }]}>
                <Text style={styles.inviteAcceptText}>{t('notifications.roleInviteAccept')}</Text>
              </Pressable>
              <Pressable
                onPress={() => inviteOpen && void answerInvite(inviteOpen, false)}
                disabled={answering !== null}
                accessibilityRole="button"
                style={styles.inviteDecline}>
                <Text style={styles.inviteDeclineText}>{t('notifications.roleInviteDecline')}</Text>
              </Pressable>
            </View>
          </LinearGradient>
        </View>
      </Modal>

      <ConfirmDialog
        visible={deleteAllAsk}
        title={t('notifications.deleteAllTitle', { count: notifications.length })}
        body={t('notifications.deleteAllBody')}
        confirmLabel={t('notifications.deleteAll')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setDeleteAllAsk(false)}
        onConfirm={() => void deleteAll()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 6, paddingHorizontal: 16, paddingBottom: 26, gap: 12 },
  deleteAll: { fontSize: 15, fontFamily: Fonts.semibold, paddingHorizontal: 4 },
  emptyBox: { alignItems: 'center', marginTop: 64, gap: 12 },
  empty: { fontSize: 15, fontFamily: Fonts.regular, textAlign: 'center', marginTop: 8 },
  card: { minHeight: 80, borderRadius: 18 },
  cardPress: { paddingVertical: 12, paddingLeft: 12, paddingRight: 44, flexDirection: 'row', alignItems: 'center', gap: 13 },
  thumb: { width: 56, height: 56, borderRadius: 12 },
  thumbIcon: { alignItems: 'center', justifyContent: 'center' },
  cardText: { flex: 1, minWidth: 0, gap: 3 },
  body: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.regular },
  small: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  whenRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  drop: { position: 'absolute', top: 2, right: 2, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  warning: { borderWidth: 1.5, borderRadius: 22, paddingTop: 18, paddingHorizontal: 18, paddingBottom: 14 },
  teamRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingRight: 30 },
  teamLabel: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.semibold },
  warnTitle: { marginTop: 9, fontSize: 21, lineHeight: 27, fontFamily: Fonts.bold, letterSpacing: -0.3 },
  warnAbout: { marginTop: 4, fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  warnQuote: { marginTop: 13, paddingVertical: 1, paddingLeft: 13, borderLeftWidth: 3, fontSize: 16, lineHeight: 23, fontFamily: Fonts.regular },
  warnBody: { marginTop: 13, fontSize: 15, lineHeight: 22, fontFamily: Fonts.regular },
  warnLink: { alignSelf: 'flex-start', paddingTop: 11, paddingBottom: 9 },
  link: { fontSize: 15, fontFamily: Fonts.semibold },
  honour: { borderRadius: 22, borderWidth: 1.5, borderColor: '#E8A93B', overflow: 'hidden' },
  honourBody: { paddingTop: 22, paddingHorizontal: 20, paddingBottom: 18, alignItems: 'center' },
  teamLabelGold: { marginTop: 12, color: '#F0BC5E', fontSize: 14, lineHeight: 19, fontFamily: Fonts.semibold },
  honourTitle: { marginTop: 4, color: '#FFFFFF', fontSize: 24, lineHeight: 30, fontFamily: Fonts.bold, textAlign: 'center', letterSpacing: -0.4 },
  honourText: { marginTop: 10, color: '#FFFFFF', fontSize: 16, lineHeight: 23, fontFamily: Fonts.regular, textAlign: 'center' },
  honourFine: {
    alignSelf: 'stretch',
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: 'rgba(232,169,59,0.45)',
    color: '#D5E0E1',
    fontSize: 14,
    lineHeight: 21,
    fontFamily: Fonts.regular,
  },
  honourWhen: { marginTop: 10, color: '#B9CBCD', fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  inviteRow: { minHeight: 80, borderRadius: 18, borderWidth: 1.5, borderColor: '#E8A93B', paddingVertical: 12, paddingLeft: 12, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 13 },
  inviteTile: { width: 56, height: 56, borderRadius: 12, backgroundColor: '#17545B', alignItems: 'center', justifyContent: 'center' },
  inviteBackdrop: { flex: 1, justifyContent: 'flex-end' },
  inviteSheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 20, paddingHorizontal: 20 },
  inviteTitle: { marginTop: 10, color: '#FFFFFF', fontSize: 23, lineHeight: 29, fontFamily: Fonts.bold, letterSpacing: -0.4, textAlign: 'center' },
  inviteLead: { marginTop: 8, marginBottom: 16, color: '#FFFFFF', fontSize: 16, lineHeight: 23, fontFamily: Fonts.regular, textAlign: 'center' },
  inviteList: { paddingTop: 15, borderTopWidth: 1, borderTopColor: 'rgba(232,169,59,0.45)', gap: 11 },
  inviteItem: { flexDirection: 'row', gap: 11 },
  inviteItemText: { flex: 1, color: '#FFFFFF', fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  inviteAccept: { height: 52, marginTop: 20, borderRadius: 14, backgroundColor: '#E8A93B', alignItems: 'center', justifyContent: 'center' },
  inviteAcceptText: { color: '#1C1405', fontSize: 16, fontFamily: Fonts.bold },
  inviteDecline: { height: 52, marginTop: 9, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  inviteDeclineText: { color: '#FFFFFF', fontSize: 16, fontFamily: Fonts.semibold },
  honourList: { alignSelf: 'stretch', marginTop: 12, gap: 6 },
  honourItem: { color: '#D5E0E1', fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
});
