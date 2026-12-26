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
import type { ReactNode } from 'react';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, SvgXml } from 'react-native-svg';

import { SquareAvatar } from '@/components/redesign/profile-parts';
import { BadgeArt, LevelShield } from '@/components/redesign/badge-parts';
import { ChevronRightIcon, CloseIcon, PencilIcon } from '@/components/redesign/icons';
import { ConfirmDialog } from '@/components/redesign/sheet';
import { NORTH_STAR_MARK } from '@/components/redesign/title-art';
import { Seal } from '@/components/seal';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { useAdminAlerts } from '@/lib/use-admin-alerts';

/*
 * The profile menu (mockup: ProfileMenu), opened from the header of Profile:
 * a sheet over it with your picture, level and points, your badges, then
 * Friends, Settings, About, Send feedback, Admin and Log out. These used to be
 * the profile itself; the redesign gives that space to the six tabs.
 *
 * A route presented as a transparent modal (_layout) rather than a Sheet on
 * Profile, so every row can simply push its screen.
 */

/** The coloured square behind each menu row's icon, as the mockup draws them. */
const ROW_TONES = {
  friends: { bg: '#D9547E2B', fg: '#F08BAA' },
  grey: { bg: '#7C808A2B', fg: '#B4B6BD' },
  about: { bg: '#1F8A902B', fg: '#4FC0C4' },
  green: { bg: '#2E9E562B', fg: '#6FD98A' },
};

function RowIcon({ tone, children }: { tone: keyof typeof ROW_TONES; children: ReactNode }) {
  const c = ROW_TONES[tone];
  return (
    <View style={[styles.rowIcon, { backgroundColor: c.bg }]}>
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={c.fg} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
        {children}
      </Svg>
    </View>
  );
}
export default function ProfileMenuScreen() {
  const router = useRouter();
  const palette = usePalette();
  const { t } = useTranslation();
  const { session, signOut } = useAuth();
  const [username, setUsername] = useState<string | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [role, setRole] = useState<UserRole>('user');
  const [level, setLevel] = useState<LevelV2 | null>(null);
  const [northStar, setNorthStar] = useState(false);
  const [points, setPoints] = useState(0);
  const [badges, setBadges] = useState<BadgeStateV2[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [showBadges, setShowBadges] = useState(false);
  const [friendRequests, setFriendRequests] = useState(0);
  const [logOutAsk, setLogOutAsk] = useState(false);
  const isModerator = isModeratorRole(role);
  const adminAlerts = useAdminAlerts(isModerator);
  const insets = useSafeAreaInsets();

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
          setNorthStar(summary.northStar);
          // As on Profile: three earned ones until you have chosen your own.
          const chosen = featuredV2(summary, profile.featured_badges);
          setBadges(chosen.length > 0 ? chosen : summary.badges.filter((b) => b.earned).slice(0, 3));
          setTotalCount(summary.totalCount);
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, [session])
  );

  const close = () => router.back();
  const go = (path: string) => router.push(path as never);

  const row = (label: string, icon: ReactNode, onPress: () => void, count = 0, first = false) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? `${label}, ${count}` : label}
      style={[styles.row, { borderTopColor: first ? 'transparent' : palette.hairline }]}>
      {icon}
      <Text style={[styles.rowText, { color: palette.text }]}>{label}</Text>
      {count > 0 && (
        <View style={[styles.count, { backgroundColor: palette.teal }]}>
          <Text style={styles.countText}>{count}</Text>
        </View>
      )}
      <ChevronRightIcon color={palette.textMuted} size={16} />
    </Pressable>
  );

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ headerShown: false }} />
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: palette.sheetScrim }]} onPress={close} accessibilityLabel={t('redesign.close')} />
      <View style={[styles.sheet, { backgroundColor: palette.surface, marginTop: insets.top + 34 }]}>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 18 + insets.bottom }]}>
          <View style={[styles.grabber, { backgroundColor: palette.borderStrong }]} />
          <View style={styles.titleRow}>
            <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
              {t('tabs.profile')}
            </Text>
            <Pressable onPress={close} accessibilityRole="button" accessibilityLabel={t('redesign.close')} style={[styles.close, { backgroundColor: palette.surfaceMuted }]}>
              <CloseIcon color={palette.text} />
            </Pressable>
          </View>

          {/* You: badges, picture, name and role, then level and points. */}
          <View style={[styles.card, { backgroundColor: palette.surfaceMuted }]}>
            <View style={styles.who}>
              {badges.length > 0 && (
                <View style={[styles.badgeColumn, { backgroundColor: palette.surface }]}>
                  {badges.map((b) => (
                    <BadgeArt key={b.id} id={b.id} size={28} />
                  ))}
                </View>
              )}
              <Pressable onPress={() => go('/settings/account')} accessibilityRole="button" accessibilityLabel={t('redesign.changePhoto')}>
                <SquareAvatar url={avatarUrl} size={108} mark={markForRole(role)} letter={username?.[0]} />
              </Pressable>
              <View style={styles.whoText}>
                <View style={styles.nameRow}>
                  <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                    {username ?? ''}
                  </Text>
                  {northStar && <SvgXml xml={NORTH_STAR_MARK} width={28} height={28} accessibilityLabel={t('redesign.northStar')} />}
                </View>
                {role !== 'user' && (
                  <View style={[styles.rolePill, { backgroundColor: palette.accent }]}>
                    <Seal mark={role === 'admin' ? 'staff' : 'ambassador'} size={20} />
                    <Text style={styles.rolePillText}>{role === 'admin' ? t('profile.roleAdmin') : t('redesign.ambassador')}</Text>
                  </View>
                )}
              </View>
              <Pressable onPress={() => go('/settings/account')} accessibilityRole="button" accessibilityLabel={t('redesign.editProfile')} style={styles.edit}>
                <PencilIcon color={palette.text} size={21} />
              </Pressable>
            </View>
            {level && (
              <View style={{ gap: 8 }}>
                <View style={styles.levelLine}>
                  <View style={styles.levelLeft}>
                    <LevelShield number={level.number} size={34} />
                    <Text style={[styles.levelName, { color: palette.accentText }]} numberOfLines={1}>
                      {t(`levels.l${level.number}`)}
                    </Text>
                    <Text style={[styles.small, { color: palette.textMuted }]}>{t('redesign.levelN', { count: level.number })}</Text>
                  </View>
                  <Text style={[styles.points, { color: palette.accent }]}>{t('redesign.pointsN', { count: points })}</Text>
                </View>
                <View style={[styles.bar, { backgroundColor: palette.borderStrong }]}>
                  <View style={[styles.barFill, { width: `${Math.round(level.fraction * 100)}%`, backgroundColor: palette.accent }]} />
                </View>
                <Text style={[styles.note, { color: palette.textMuted }]}>
                  {level.next
                    ? t('redesign.toLevel', { count: level.pointsToNext, level: t(`levels.l${level.next.number}`) })
                    : t('redesign.highestLevel')}
                </Text>
              </View>
            )}
          </View>

          {showBadges && (
            <View>
              <View style={styles.levelLine}>
                <Text style={[styles.cardTitle, { color: palette.text }]}>{t('redesign.yourBadges')}</Text>
                <Pressable onPress={() => go('/achievements')} accessibilityRole="link" style={styles.seeAll}>
                  <Text style={[styles.small, { color: palette.textMuted }]}>{t('redesign.seeAllN', { count: totalCount })}</Text>
                </Pressable>
              </View>
              <View style={styles.tiles}>
                {badges.map((b) => (
                  <Pressable key={b.id} onPress={() => go('/achievements')} accessibilityRole="button" style={[styles.tile, { backgroundColor: palette.surfaceMuted }]}>
                    <BadgeArt id={b.id} size={54} />
                    <Text style={[styles.tileText, { color: palette.text }]} numberOfLines={2}>
                      {t(`badges.${b.id}.name`)}
                    </Text>
                  </Pressable>
                ))}
                <Pressable onPress={() => go('/achievements')} accessibilityRole="button" style={[styles.tile, styles.tileDashed, { borderColor: palette.textMuted }]}>
                  <View style={styles.swap}>
                    <Svg width={23} height={23} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                      <Path d="M4 8h14l-4-4M20 16H6l4 4" />
                    </Svg>
                  </View>
                  <Text style={[styles.tileText, { color: palette.text }]}>{t('redesign.changeBadges')}</Text>
                </Pressable>
              </View>
            </View>
          )}

          <View style={[styles.menu, { backgroundColor: palette.surfaceMuted }]}>
            {row(
              t('menu.friends'),
              <RowIcon tone="friends">
                <Circle cx={9} cy={8} r={3.5} />
                <Path d="M2.5 20c0-3.8 2.7-6 6.5-6s6.5 2.2 6.5 6M16 5a3.2 3.2 0 0 1 0 6.2M18 14.5c2.2.7 3.5 2.6 3.5 5.5" />
              </RowIcon>,
              () => go('/friends'),
              friendRequests,
              true
            )}
            {row(
              t('menu.settings'),
              <RowIcon tone="grey">
                <Circle cx={12} cy={12} r={3} />
                <Path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" />
              </RowIcon>,
              () => go('/settings')
            )}
            {row(
              t('redesign.aboutLocastar'),
              <RowIcon tone="about">
                <Circle cx={12} cy={12} r={9} />
                <Path d="M12 11v5.5M12 7.5v.1" />
              </RowIcon>,
              () => go('/about')
            )}
            {row(
              t('menu.sendFeedback'),
              <RowIcon tone="green">
                <Path d="M9 18h6M10 21h4M8.5 15C6.5 13.5 5.5 11.7 5.5 9.5a6.5 6.5 0 0 1 13 0c0 2.2-1 4-3 5.5z" />
              </RowIcon>,
              () => go('/send-feedback')
            )}
            {/* One row into the Admin hub; its count adds up everything waiting behind it. */}
            {isModerator &&
              row(
                t('menu.admin'),
                <RowIcon tone="green">
                  <Path d="M12 3l8 3v5.5c0 4.7-3.2 8-8 9.5-4.8-1.5-8-4.8-8-9.5V6z" />
                </RowIcon>,
                () => go('/admin'),
                adminAlerts.total
              )}
            {row(
              t('profile.logOut'),
              <RowIcon tone="grey">
                <Path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9" />
              </RowIcon>,
              () => setLogOutAsk(true)
            )}
          </View>
        </ScrollView>
      </View>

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
  screen: { flex: 1, justifyContent: 'flex-end' },
  sheet: { flex: 1, borderTopLeftRadius: 26, borderTopRightRadius: 26, overflow: 'hidden' },
  content: { paddingTop: 10, paddingHorizontal: 16, gap: 12 },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  titleRow: { height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 19, lineHeight: 26, fontFamily: Fonts.bold },
  close: { position: 'absolute', right: 0, top: 0, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: 18, paddingTop: 20, paddingHorizontal: 16, paddingBottom: 16, gap: 18 },
  who: { flexDirection: 'row', alignItems: 'flex-start', gap: 18 },
  badgeColumn: { width: 40, height: 108, marginRight: -8, borderRadius: 20, alignItems: 'center', justifyContent: 'center', gap: 5 },
  whoText: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: 10, paddingTop: 14 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 7, maxWidth: '100%' },
  name: { flexShrink: 1, fontSize: 23, lineHeight: 28, fontFamily: Fonts.bold, letterSpacing: -0.4 },
  rolePill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4, paddingLeft: 5, paddingRight: 11, borderRadius: 14 },
  rolePillText: { color: '#1C1405', fontSize: 13, lineHeight: 20, fontFamily: Fonts.semibold },
  edit: { position: 'absolute', right: -8, top: -12, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  levelLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  levelLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  levelName: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.bold, flexShrink: 1 },
  points: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.bold },
  cardTitle: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.bold },
  seeAll: { minHeight: 44, justifyContent: 'center' },
  small: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
  note: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  bar: { height: 7, borderRadius: 4, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, maxWidth: '25%', borderRadius: 13, paddingTop: 10, paddingBottom: 9, paddingHorizontal: 4, alignItems: 'center', gap: 7, borderWidth: 1.5, borderColor: 'transparent' },
  tileDashed: { borderStyle: 'dashed', backgroundColor: 'transparent', justifyContent: 'center' },
  tileText: { fontSize: 12, lineHeight: 15, fontFamily: Fonts.medium, textAlign: 'center' },
  swap: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  menu: { borderRadius: 16, overflow: 'hidden' },
  row: { height: 49, paddingLeft: 12, paddingRight: 14, borderTopWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 13 },
  rowIcon: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, fontSize: 16, fontFamily: Fonts.medium },
  count: { minWidth: 24, height: 24, paddingHorizontal: 7, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  countText: { color: '#FFFFFF', fontSize: 13, fontFamily: Fonts.semibold },
});
