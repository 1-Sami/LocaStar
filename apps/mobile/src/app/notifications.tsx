import {
  deleteAllNotifications,
  deleteNotification,
  fetchNotifications,
  fetchProfileStats,
  markAllNotificationsRead,
  markNotificationRead,
  respondToRoleInvitation,
  type Notification,
  type ProfileStats,
} from '@locastar/shared';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Seal } from '@/components/seal';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useAuth } from '@/lib/auth-context';
import { confirmAsync } from '@/lib/confirm';
import { useNotificationsBadge } from '@/lib/notifications-context';
import { useSharedProfile } from '@/lib/profile-context';
import { supabase } from '@/lib/supabase';

export default function NotificationsScreen() {
  const { session } = useAuth();
  const router = useRouter();
  const { t } = useTranslation();
  const { refreshUnreadCount } = useNotificationsBadge();
  const { refreshProfile } = useSharedProfile();
  // The invitation being answered, so its buttons cannot be pressed twice.
  const [answering, setAnswering] = useState<string | null>(null);
  const [answerFailed, setAnswerFailed] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  // The invitee's own numbers, shown on the Ambassador invitation: the reason
  // they were asked, in their own figures. Only fetched when one is waiting.
  const [myStats, setMyStats] = useState<ProfileStats | null>(null);

  const reload = useCallback(() => {
    if (!session) return;
    setLoading(true);
    setLoadFailed(false);
    fetchNotifications(supabase, session.user.id)
      .then((rows) => {
        setNotifications(rows);
        if (rows.some((n) => n.type === 'role_invite')) {
          fetchProfileStats(supabase, session.user.id)
            .then(setMyStats)
            .catch(() => {});
        }
      })
      .catch((err) => {
        // Emptying the list renders as "no notifications yet", which is a
        // different and untrue statement.
        console.error('Failed to load notifications', err);
        setLoadFailed(true);
      })
      .finally(() => setLoading(false));
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      reload();
      refreshUnreadCount();
    }, [reload, refreshUnreadCount])
  );

  const handleOpen = async (notification: Notification) => {
    if (!notification.readAt) {
      markNotificationRead(supabase, notification.id).catch(() => {});
      setNotifications((current) =>
        current.map((n) => (n.id === notification.id ? { ...n, readAt: new Date().toISOString() } : n))
      );
      refreshUnreadCount();
    }
    // A role grant has nowhere to navigate — reading it is the whole point —
    // and an invitation is answered with its own buttons, not by opening it.
    if (notification.type === 'role_granted' || notification.type === 'role_invite') return;
    if (notification.type === 'friend_request' || notification.type === 'friend_accepted') {
      router.push('/friends' as never);
      return;
    }
    if (notification.type === 'list_share') {
      router.push({ pathname: '/lists/[id]', params: { id: notification.payload.list_id, shared: '1' } });
    } else {
      router.push({ pathname: '/location/[id]', params: { id: notification.payload.location_id } });
    }
  };

  /*
   * Accepting or declining an invitation to become a Superuser (0169). The
   * database deletes the invitation's notification once answered, and on
   * accepting writes the usual "You're now a Superuser" one, so a reload shows
   * exactly the right thing. refreshProfile makes the moderation tools appear
   * on Profile without waiting for the next launch.
   */
  const handleAnswerInvite = async (notification: Notification, accept: boolean) => {
    if (notification.type !== 'role_invite' || answering) return;
    setAnswering(notification.id);
    setAnswerFailed(null);
    try {
      await respondToRoleInvitation(supabase, notification.payload.invitation_id, accept);
      if (accept) refreshProfile();
      reload();
      refreshUnreadCount();
    } catch (err) {
      console.error('Failed to answer the invitation', err);
      setAnswerFailed(notification.id);
    } finally {
      setAnswering(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (!session) return;
    setNotifications((current) => current.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })));
    await markAllNotificationsRead(supabase, session.user.id).catch(() => {});
    refreshUnreadCount();
  };

  const handleDelete = async (notification: Notification) => {
    const confirmed = await confirmAsync(
      t('notifications.deleteOneTitle'),
      t('notifications.deleteOneBody'),
      t('common.delete')
    );
    if (!confirmed) return;
    setNotifications((current) => current.filter((n) => n.id !== notification.id));
    deleteNotification(supabase, notification.id).catch(() => reload());
    if (!notification.readAt) refreshUnreadCount();
  };

  const handleDeleteAll = async () => {
    if (!session) return;
    const count = notifications.length;
    const confirmed = await confirmAsync(
      t('notifications.deleteAllTitle', { count }),
      t('notifications.deleteAllBody'),
      t('notifications.deleteAll')
    );
    if (!confirmed) return;

    const previous = notifications;
    setNotifications([]);
    try {
      await deleteAllNotifications(supabase, session.user.id);
    } catch {
      // Put the list back rather than leaving an empty screen that lies:
      // a reload would do it too, but this keeps scroll position and costs
      // no round trip.
      setNotifications(previous);
    }
    refreshUnreadCount();
  };

  const hasUnread = notifications.some((n) => !n.readAt);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['bottom']}>
        {loading ? (
          <ActivityIndicator style={styles.loadingIndicator} />
        ) : loadFailed ? (
          <ThemedText type="default" themeColor="textSecondary" style={styles.emptyText}>
            {t('common.somethingWentWrong')}
          </ThemedText>
        ) : notifications.length === 0 ? (
          <ThemedText type="default" themeColor="textSecondary" style={styles.emptyText}>
            {t('notifications.empty')}
          </ThemedText>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            <View style={styles.bulkActionsRow}>
              {hasUnread ? (
                <Pressable onPress={handleMarkAllRead} hitSlop={8}>
                  <ThemedText type="linkPrimary">{t('notifications.markAllRead')}</ThemedText>
                </Pressable>
              ) : (
                <View />
              )}
              <Pressable onPress={handleDeleteAll} hitSlop={8}>
                <ThemedText type="smallBold" style={styles.deleteAllText}>
                  {t('notifications.deleteAll')}
                </ThemedText>
              </Pressable>
            </View>
            {notifications.map((notification) => (
              <View key={notification.id} style={styles.cardWrapper}>
                <Pressable onPress={() => handleOpen(notification)}>
                  <ThemedView
                    type="backgroundElement"
                    style={[
                      styles.card,
                      !notification.readAt && styles.cardUnread,
                      (notification.type === 'role_invite' || notification.type === 'role_granted') && styles.cardHonour,
                    ]}>
                    {notification.type === 'role_granted' ? (
                      <>
                        <View style={styles.sealRow}>
                          <Seal mark="ambassador" size={28} />
                          <ThemedText type="default" style={[styles.noteText, styles.sealRowText]}>
                            {t('notifications.roleGrantedTitle')}
                          </ThemedText>
                        </View>
                        <ThemedText type="small" themeColor="textSecondary">
                          {t('notifications.roleGrantedBody1')}
                        </ThemedText>
                        <ThemedText type="small" themeColor="textSecondary">
                          {t('notifications.roleGrantedBody2')}
                        </ThemedText>
                      </>
                    ) : notification.type === 'role_invite' ? (
                      /* An honour, not a chore (owner, 2026-12-19): the seal they
                         would carry, why they were asked, and their own numbers. */
                      <>
                        <View style={styles.sealRow}>
                          <Seal mark="ambassador" size={36} />
                          <ThemedText type="small" style={styles.inviteLabel}>
                            {t('notifications.roleInviteLabel')}
                          </ThemedText>
                        </View>
                        <ThemedText type="subtitle" style={styles.inviteTitle}>
                          {t('notifications.roleInviteTitle')}
                        </ThemedText>
                        <ThemedText type="small" themeColor="textSecondary">
                          {t('notifications.roleInviteBody', { name: notification.payload.sender_name })}
                        </ThemedText>
                        {myStats && (
                          <>
                            <ThemedText type="small" style={styles.inviteNumbersLabel}>
                              {t('notifications.roleInviteNumbers')}
                            </ThemedText>
                            <View style={styles.inviteNumbers}>
                              {[
                                [myStats.added, 'notifications.roleInviteAdded'],
                                [myStats.reviews, 'notifications.roleInviteReviews'],
                                [myStats.contributions, 'notifications.roleInviteTotal'],
                              ].map(([value, key]) => (
                                <View key={key as string} style={styles.inviteNumber}>
                                  <ThemedText type="subtitle" style={styles.inviteNumberValue}>
                                    {String(value)}
                                  </ThemedText>
                                  <ThemedText type="small" themeColor="textSecondary">
                                    {t(key as string)}
                                  </ThemedText>
                                </View>
                              ))}
                            </View>
                          </>
                        )}
                        <View style={styles.inviteActions}>
                          <Pressable
                            style={[styles.inviteButton, styles.inviteAccept]}
                            disabled={answering !== null}
                            onPress={() => handleAnswerInvite(notification, true)}>
                            <ThemedText type="smallBold" style={styles.inviteAcceptText}>
                              {t('notifications.roleInviteAccept')}
                            </ThemedText>
                          </Pressable>
                          <Pressable
                            style={styles.inviteButton}
                            disabled={answering !== null}
                            onPress={() => handleAnswerInvite(notification, false)}>
                            <ThemedText type="smallBold" themeColor="textSecondary">
                              {t('notifications.roleInviteDecline')}
                            </ThemedText>
                          </Pressable>
                          {answering === notification.id && <ActivityIndicator />}
                        </View>
                        {answerFailed === notification.id && (
                          <ThemedText type="small" style={styles.inviteError}>
                            {t('common.somethingWentWrong')}
                          </ThemedText>
                        )}
                      </>
                    ) : notification.type === 'cohost_invite' ? (
                      // Answered on the event's page, which a tap opens (0176).
                      <>
                        <ThemedText type="default" style={styles.noteText}>
                          {t('notifications.cohostInviteTitle', { name: notification.payload.sender_name })}
                        </ThemedText>
                        <ThemedText type="small" themeColor="textSecondary">
                          {t('notifications.cohostInviteBody', {
                            event: notification.payload.location_name ?? t('notifications.reminderFallbackName'),
                          })}
                        </ThemedText>
                      </>
                    ) : notification.type === 'friend_request' ? (
                      <>
                        <ThemedText type="default" style={styles.noteText}>
                          {t('notifications.friendRequestTitle', { name: notification.payload.sender_name })}
                        </ThemedText>
                        <ThemedText type="small" themeColor="textSecondary">
                          {t('notifications.friendRequestBody')}
                        </ThemedText>
                      </>
                    ) : notification.type === 'friend_accepted' ? (
                      <>
                        <ThemedText type="default" style={styles.noteText}>
                          {t('notifications.friendAcceptedTitle', { name: notification.payload.sender_name })}
                        </ThemedText>
                        <ThemedText type="small" themeColor="textSecondary">
                          {t('notifications.friendAcceptedBody')}
                        </ThemedText>
                      </>
                    ) : notification.type === 'activity_reminder' ? (
                      <>
                        <ThemedText type="default" style={styles.noteText}>
                          {t(
                            notification.payload.kind === 'last_day'
                              ? 'notifications.lastDayTitle'
                              : 'notifications.reminderTitle',
                            {
                              name:
                                notification.payload.location_name ??
                                t('notifications.reminderFallbackName'),
                            }
                          )}
                        </ThemedText>
                        <ThemedText type="small" themeColor="textSecondary">
                          {t(
                            notification.payload.kind === 'last_day'
                              ? 'notifications.lastDayBody'
                              : 'notifications.reminderBody'
                          )}
                        </ThemedText>
                      </>
                    ) : (
                      <>
                        <ThemedText type="default" style={styles.noteText}>
                          {notification.type === 'list_share'
                            ? t('notifications.listShared', {
                                name: notification.payload.list_name ?? t('notifications.listSharedFallback'),
                              })
                            : notification.payload.note
                              ? `“${notification.payload.note}”`
                              : t('notifications.locationShared', {
                                  name:
                                    notification.payload.location_name ??
                                    t('notifications.locationSharedFallback'),
                                })}
                        </ThemedText>
                        <ThemedText type="small" themeColor="textSecondary">
                          {t('notifications.sharedBy', { name: notification.payload.sender_name })}
                        </ThemedText>
                      </>
                    )}
                    <ThemedText type="small" themeColor="textSecondary" style={styles.dateText}>
                      {new Date(notification.createdAt).toLocaleString()}
                    </ThemedText>
                  </ThemedView>
                </Pressable>
                <Pressable
                  style={styles.deleteButton}
                  onPress={() => handleDelete(notification)}
                  hitSlop={8}>
                  <Ionicons name="close-circle" size={20} color="#E05252" />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.three,
  },
  loadingIndicator: {
    marginTop: Spacing.six,
  },
  emptyText: {
    textAlign: 'center',
    marginTop: Spacing.six,
  },
  content: {
    paddingTop: Spacing.three,
    paddingBottom: Spacing.four,
    gap: Spacing.two,
  },
  bulkActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.one,
  },
  deleteAllText: {
    color: '#E05252',
  },
  cardWrapper: {
    position: 'relative',
  },
  card: {
    borderRadius: Spacing.two,
    padding: Spacing.three,
    paddingRight: Spacing.five,
    gap: Spacing.half,
  },
  cardUnread: {
    borderWidth: 1,
    borderColor: '#14747A',
  },
  deleteButton: {
    position: 'absolute',
    top: Spacing.two,
    right: Spacing.two,
  },
  noteText: {
    fontWeight: '700',
  },
  dateText: {
    fontSize: 10,
    lineHeight: 14,
  },
  inviteActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  inviteButton: {
    borderRadius: Spacing.two,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  // Gold, the seal's own colour: these two cards are the honour, not news.
  cardHonour: {
    borderWidth: 1.5,
    borderColor: '#E8A93B',
  },
  sealRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  sealRowText: {
    flex: 1,
  },
  inviteLabel: {
    color: '#E8A93B',
    fontWeight: '700',
  },
  inviteTitle: {
    marginTop: Spacing.one,
    fontSize: 20,
    lineHeight: 26,
  },
  inviteNumbersLabel: {
    marginTop: Spacing.two,
    fontWeight: '700',
  },
  inviteNumbers: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  inviteNumber: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.two,
    borderRadius: Spacing.two,
    borderWidth: 1,
    borderColor: 'rgba(232,169,59,0.4)',
  },
  inviteNumberValue: {
    color: '#E8A93B',
    fontSize: 22,
    lineHeight: 28,
  },
  inviteAccept: {
    backgroundColor: '#E8A93B',
  },
  inviteAcceptText: {
    color: '#1A1400',
  },
  inviteError: {
    color: '#E05252',
    marginTop: Spacing.one,
  },
});
