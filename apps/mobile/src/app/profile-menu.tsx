import {
  featuredV2,
  fetchMyAchievementCountsV2,
  fetchMyOrganisations,
  fetchPendingFriendRequestCount,
  fetchProfile,
  hasAchievements,
  isModeratorRole,
  markForRole,
  summariseV2,
  type BadgeStateV2,
  type LevelV2,
  type UserRole,
} from '@locastar/shared';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { BadgeArt } from '@/components/redesign/badge-parts';
import { ChevronRightIcon } from '@/components/redesign/icons';
import { ConfirmDialog } from '@/components/redesign/sheet';
import { Seal, WithSeal } from '@/components/seal';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { useAdminAlerts } from '@/lib/use-admin-alerts';

/*
 * The profile menu (mockup: ProfileMenu), opened from the header of Profile:
 * your level and badges, then Friends, Settings, About, Send feedback, Admin
 * and Log out. These used to be the profile itself; the redesign gives that
 * space to the six tabs.
 */
export default function ProfileMenuScreen() {
  const router = useRouter();
  const palette = usePalette();
  const { t } = useTranslation();
  const { session, signOut } = useAuth();
  const [username, setUsername] = useState<string | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [role, setRole] = useState<UserRole>('user');
  const [level, setLevel] = useState<LevelV2 | null>(null);
  const [points, setPoints] = useState(0);
  const [badges, setBadges] = useState<BadgeStateV2[]>([]);
  const [earnedCount, setEarnedCount] = useState(0);
  const [showBadges, setShowBadges] = useState(false);
  const [friendRequests, setFriendRequests] = useState(0);
  const [logOutAsk, setLogOutAsk] = useState(false);
  const isModerator = isModeratorRole(role);
  const adminAlerts = useAdminAlerts(isModerator);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      const me = session.user.id;
      let cancelled = false;
      fetchPendingFriendRequestCount(supabase, me)
        .then((n) => !cancelled && setFriendRequests(n))
        .catch(() => {});
      fetchProfile(supabase, me)
        .then(async (profile) => {
          if (cancelled) return;
          setUsername(profile.username);
          setAvatarUrl(profile.avatar_url);
          setRole(profile.role);
          if (!hasAchievements(profile.role)) return;
          const orgs = await fetchMyOrganisations(supabase).catch(() => []);
          if (cancelled || orgs.some((o) => o.role === 'admin')) return;
          const counts = await fetchMyAchievementCountsV2(supabase);
          if (cancelled || !counts) return;
          const summary = summariseV2(counts, Date.now());
          setShowBadges(true);
          setPoints(summary.points);
          setLevel(summary.level);
          setBadges(featuredV2(summary, profile.featured_badges));
          setEarnedCount(summary.totalCount);
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, [session])
  );

  const row = (label: string, onPress: () => void, count = 0, last = false) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? `${label}, ${count}` : label}
      style={[styles.row, { borderBottomColor: last ? 'transparent' : palette.hairline }]}>
      <Text style={[styles.rowText, { color: palette.text }]}>{label}</Text>
      {count > 0 && (
        <View style={styles.count}>
          <Text style={styles.countText}>{count}</Text>
        </View>
      )}
      <ChevronRightIcon color={palette.textMuted} size={17} />
    </Pressable>
  );

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ title: t('tabs.profile') }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={[styles.card, { backgroundColor: palette.surface }]}>
            <View style={styles.who}>
              <Pressable
                onPress={() => router.push('/settings/account' as never)}
                accessibilityRole="button"
                accessibilityLabel={t('redesign.changePhoto')}>
                <WithSeal mark={markForRole(role)} size={64}>
                  <Avatar url={avatarUrl} size={64} />
                </WithSeal>
              </Pressable>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                  {username ?? ''}
                </Text>
                {role !== 'user' && (
                  <View style={styles.roleRow}>
                    {role === 'admin' ? null : <Seal mark="ambassador" size={16} />}
                    <Text style={[styles.role, { color: palette.accentText }]}>
                      {role === 'admin' ? t('profile.roleAdmin') : t('redesign.ambassador')}
                    </Text>
                  </View>
                )}
              </View>
            </View>
            {level && (
              <View style={{ gap: 6 }}>
                <View style={styles.levelLine}>
                  <Text style={[styles.levelText, { color: palette.text }]}>{t('redesign.levelN', { count: level.number })}</Text>
                  <Text style={[styles.small, { color: palette.textMuted }]}>{t('redesign.pointsN', { count: points })}</Text>
                </View>
                <View style={[styles.bar, { backgroundColor: palette.track }]}>
                  <View style={[styles.barFill, { width: `${Math.round(level.fraction * 100)}%`, backgroundColor: palette.accent }]} />
                </View>
                {level.next && (
                  <Text style={[styles.small, { color: palette.textMuted }]}>
                    {t('redesign.toLevel', { count: level.pointsToNext, level: t(`levels.l${level.next.number}`) })}
                  </Text>
                )}
              </View>
            )}
          </View>

          {showBadges && (
            <Pressable
              onPress={() => router.push('/achievements' as never)}
              accessibilityRole="button"
              style={[styles.card, { backgroundColor: palette.surface }]}>
              <View style={styles.levelLine}>
                <Text style={[styles.cardTitle, { color: palette.text }]}>{t('redesign.yourBadges')}</Text>
                <Text style={[styles.link, { color: palette.tealBright }]}>{t('redesign.seeAllN', { count: earnedCount })}</Text>
              </View>
              {badges.length > 0 ? (
                <View style={{ flexDirection: 'row', gap: 14 }}>
                  {badges.map((b) => (
                    <View key={b.id} style={{ alignItems: 'center', gap: 4, width: 84 }}>
                      <BadgeArt id={b.id} size={48} />
                      <Text style={[styles.small, { color: palette.text, textAlign: 'center' }]} numberOfLines={2}>
                        {t(`badges.${b.id}.name`)}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={[styles.small, { color: palette.textMuted }]}>{t('redesign.noBadgesChosen')}</Text>
              )}
            </Pressable>
          )}

          <View style={[styles.menu, { backgroundColor: palette.surface }]}>
            {row(t('menu.friends'), () => router.push('/friends' as never), friendRequests)}
            {row(t('menu.settings'), () => router.push('/settings' as never))}
            {row(t('redesign.aboutLocastar'), () => router.push('/about'))}
            {row(t('menu.sendFeedback'), () => router.push('/send-feedback' as never), 0, !isModerator)}
            {/* One row into the Admin hub; its badge adds up everything waiting behind it. */}
            {isModerator && row(t('menu.admin'), () => router.push('/admin' as never), adminAlerts.total, true)}
          </View>

          <Pressable
            onPress={() => setLogOutAsk(true)}
            accessibilityRole="button"
            style={[styles.logOut, { backgroundColor: palette.surface }]}>
            <Text style={[styles.rowText, { color: palette.dangerText, textAlign: 'center' }]}>{t('profile.logOut')}</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>

      <ConfirmDialog
        visible={logOutAsk}
        title={t('profile.logOutConfirmTitle')}
        body={t('profile.logOutConfirmBody')}
        confirmLabel={t('common.logOut')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setLogOutAsk(false)}
        onConfirm={() => {
          setLogOutAsk(false);
          signOut();
          router.back();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 14 },
  card: { borderRadius: 18, padding: 16, gap: 14 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  name: { fontSize: 20, lineHeight: 26, fontFamily: Fonts.bold },
  roleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  role: { fontSize: 14, fontFamily: Fonts.semibold },
  levelLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  levelText: { fontSize: 16, fontFamily: Fonts.bold },
  cardTitle: { fontSize: 16, fontFamily: Fonts.bold },
  link: { fontSize: 14, fontFamily: Fonts.semibold },
  small: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
  bar: { height: 6, borderRadius: 3, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3 },
  menu: { borderRadius: 18, overflow: 'hidden' },
  row: { minHeight: 56, paddingHorizontal: 16, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowText: { flex: 1, fontSize: 16, fontFamily: Fonts.semibold },
  count: { minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, backgroundColor: '#C92A2F', alignItems: 'center', justifyContent: 'center' },
  countText: { color: '#FFFFFF', fontSize: 12, fontFamily: Fonts.bold },
  logOut: { minHeight: 54, borderRadius: 18, justifyContent: 'center' },
});
