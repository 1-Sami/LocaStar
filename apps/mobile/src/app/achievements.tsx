import {
  fetchMyAchievementCountsV2,
  fetchProfile,
  featuredV2,
  isModeratorRole,
  LEVEL_FROM_V2,
  setFeaturedBadges,
  summariseV2,
  BADGE_GROUPS_V2,
  type AchievementsV2,
  type BadgeGroupV2,
  type BadgeStateV2,
  type UserRole,
} from '@locastar/shared';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { fitTitle } from '@/components/redesign/fit-title';
import { Confetti } from '@/components/confetti';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, SvgXml } from 'react-native-svg';

import { LEVEL_ART } from '@/components/redesign/badge-art';
import { BadgeArt, LevelShield } from '@/components/redesign/badge-parts';
import { AMBASSADOR_BANNER, NORTH_STAR_BANNER, NORTH_STAR_BIG, NORTH_STAR_RAYS } from '@/components/redesign/title-art';
import { ChevronDownIcon, ChevronUpIcon, CloseIcon } from '@/components/redesign/icons';
import { Sheet, SheetButton, useSheetHandoff } from '@/components/redesign/sheet';
import { Toast } from '@/components/redesign/toast';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { markSeenV2, readSeenV2 } from '@/lib/achievements-seen';
import { useAuth } from '@/lib/auth-context';
import { useNotificationsBadge } from '@/lib/notifications-context';
import { useSharedProfile } from '@/lib/profile-context';
import { supabase } from '@/lib/supabase';

/*
 * Badges and levels (mockup: Badges and its sheets). 37 badges in five
 * groups, three of them on your picture, the ten levels, and how points are
 * earned. Counted by my_achievement_counts_v2 (0195), scored in
 * achievements-v2.ts. New badges and levels since the last visit get the
 * confetti once.
 */

const GROUP_TITLE: Record<BadgeGroupV2, string> = {
  map: 'redesign.groupMap',
  been: 'redesign.groupBeen',
  love: 'redesign.groupLove',
  together: 'redesign.groupTogether',
  part: 'redesign.groupPart',
};

const POINTS_TABLE: [string, string][] = [
  ['redesign.ptsPlace', '+30'],
  ['redesign.ptsFirstPhoto', '+25'],
  ['redesign.ptsEvent', '+20'],
  ['redesign.ptsFirstReview', '+15'],
  ['redesign.ptsMorePhotos', '+10'],
  ['redesign.ptsReviewPhoto', '+10'],
  ['redesign.ptsReview', '+5'],
  ['redesign.ptsFixed', '+5'],
  ['redesign.ptsBadge', '+25 – +750'],
];

/** The North Star once it is yours: the night-sky banner (mockup: NorthYours). */
function NorthStarBanner() {
  const { t } = useTranslation();
  const palette = usePalette();
  return (
    <LinearGradient colors={['#5A47B0', '#2A2670', '#12133F']} start={{ x: 0.24, y: 0 }} end={{ x: 0.6, y: 1 }} style={[styles.banner, { borderColor: palette.accent }]}>
      <SvgXml xml={NORTH_STAR_BANNER} width={112} height={86} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[styles.bannerTitle, { color: '#FFFFFF' }]}>{t('redesign.northStar')}</Text>
        <Text style={[styles.body, { color: '#DAD6F5' }]}>{t('redesign.hasCollectedAll')}</Text>
      </View>
    </LinearGradient>
  );
}

export default function AchievementsScreen() {
  const { t, i18n } = useTranslation();
  const palette = usePalette();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const { refreshProfile } = useSharedProfile();
  const { refreshAttention } = useNotificationsBadge();
  const handoff = useSheetHandoff();
  const [data, setData] = useState<AchievementsV2 | null>(null);
  const [failed, setFailed] = useState(false);
  const [role, setRole] = useState<UserRole>('user');
  const [chosen, setChosen] = useState<string[]>([]);
  const [tab, setTab] = useState<'all' | 'yours'>('all');
  const [open, setOpen] = useState<BadgeStateV2 | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [swapping, setSwapping] = useState<BadgeStateV2 | null>(null);
  const [showPoints, setShowPoints] = useState(false);
  const [showLevels, setShowLevels] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  // What to celebrate, one at a time: badge ids, then 'level:n', then 'northStar'.
  const [celebrate, setCelebrate] = useState<string[]>([]);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      const me = session.user.id;
      let cancelled = false;
      Promise.all([fetchMyAchievementCountsV2(supabase), fetchProfile(supabase, me), readSeenV2(me)])
        .then(([counts, profile, seen]) => {
          if (cancelled || !counts) return;
          const summary = summariseV2(counts, Date.now());
          setData(summary);
          setRole(profile.role);
          setChosen((profile.featured_badges ?? []).filter((k) => summary.badges.some((b) => b.id === k)));
          setFailed(false);
          const now = [
            ...summary.badges.filter((b) => b.earned).map((b) => b.id),
            `level:${summary.level.number}`,
            ...(summary.northStar ? ['northStar'] : []),
          ];
          // The first visit after the update records what you already had,
          // so nobody gets a shower of confetti for old work.
          if (seen === null) {
            void markSeenV2(me, now);
          } else {
            const fresh = now.filter((k) => !seen.includes(k) && k !== 'level:1');
            if (fresh.length) setCelebrate(fresh);
          }
        })
        .catch((err) => {
          // Not "no badges": that would be a claim about your work.
          console.error('Failed to load badges', err);
          if (!cancelled) setFailed(true);
        });
      return () => {
        cancelled = true;
      };
    }, [session])
  );

  const name = (id: string) => t(`badges.${id}.name`);
  const todoText = (b: BadgeStateV2) => (b.todo ? t(`badges.todo.${b.todo}`, { count: b.left }) : '');

  const saveChosen = async (next: string[], message?: string) => {
    const previous = chosen;
    setChosen(next);
    try {
      const saved = await setFeaturedBadges(supabase, next);
      setChosen(saved);
      refreshProfile();
      if (message) setToast(message);
    } catch {
      setChosen(previous);
      setToast(t('common.somethingWentWrong'));
    }
  };

  const doneCelebrating = () => {
    const rest = celebrate.slice(1);
    setCelebrate(rest);
    if (rest.length === 0 && session && data) {
      void markSeenV2(session.user.id, [
        ...data.badges.filter((b) => b.earned).map((b) => b.id),
        `level:${data.level.number}`,
        ...(data.northStar ? ['northStar'] : []),
      ]).then(refreshAttention);
    }
  };

  if (failed || !data) {
    return (
      <View style={[styles.screen, { backgroundColor: palette.background }]}>
        <Stack.Screen options={{ headerTitle: fitTitle(t('redesign.badges')) }} />
        {failed ? (
          <Text style={[styles.body, styles.center, { color: palette.textMuted, marginTop: 40 }]}>{t('common.somethingWentWrong')}</Text>
        ) : (
          <ActivityIndicator color={palette.textMuted} style={{ marginTop: 40 }} />
        )}
      </View>
    );
  }

  const level = data.level;
  const levelName = (n: number) => t(`levels.l${n}`);
  const featured = featuredV2(data, chosen);
  const earned = data.badges.filter((b) => b.earned);

  const tile = (b: BadgeStateV2) => (
    <Pressable key={b.id} onPress={() => setOpen(b)} accessibilityRole="button" accessibilityLabel={name(b.id)} style={styles.tileCell}>
      <View style={[styles.tile, { backgroundColor: palette.surface }]}>
        <BadgeArt id={b.id} size={72} earned={b.earned} />
        <Text style={[styles.tileName, { color: palette.text }]} numberOfLines={2}>
          {name(b.id)}
        </Text>
        <Text style={[styles.tileCount, { color: palette.textMuted }]}>
          {b.earned ? t('redesign.done') : `${b.current} / ${b.goal}`}
        </Text>
      </View>
    </Pressable>
  );

  const bar = (fraction: number, color = palette.accent) => (
    <View style={[styles.bar, { backgroundColor: palette.track }]}>
      <View style={[styles.barFill, { width: `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`, backgroundColor: color }]} />
    </View>
  );

  const current = celebrate[0] ?? null;
  const celebrateBadge = current && !current.startsWith('level:') && current !== 'northStar' ? data.badges.find((b) => b.id === current) : null;

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: fitTitle(t('redesign.badges')) }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content}>
          <View accessibilityRole="tablist" style={[styles.segment, { backgroundColor: palette.surfaceMuted }]}>
            {(['all', 'yours'] as const).map((k) => (
              <Pressable
                key={k}
                onPress={() => setTab(k)}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === k }}
                style={[styles.segmentItem, tab === k && { backgroundColor: palette.teal }]}>
                <Text style={[styles.segmentText, { color: tab === k ? '#FFFFFF' : palette.text }]}>
                  {k === 'all' ? t('redesign.all') : t('redesign.yoursTab')}
                </Text>
              </Pressable>
            ))}
          </View>

          {/* Your level ------------------------------------------------------- */}
          {/* Your level (mockup: Badges): shield and name with the level number, points on the right, the bar, what is left. */}
          {tab === 'all' && (
            <View style={[styles.card, styles.levelCard, { backgroundColor: palette.surface }]}>
              <View style={styles.levelTop}>
                <View style={styles.levelLeft}>
                  <LevelShield number={level.number} size={37} />
                  <Text style={[styles.levelName, { color: palette.accentText }]} numberOfLines={1}>
                    {levelName(level.number)}
                  </Text>
                  <Text style={[styles.levelNo, { color: palette.textMuted }]}>{t('redesign.levelN', { count: level.number })}</Text>
                </View>
                <Text style={[styles.levelPoints, { color: palette.accent }]}>{t('redesign.pointsN', { count: data.points })}</Text>
              </View>
              <View style={[styles.bar, styles.levelBar, { backgroundColor: palette.borderStrong }]}>
                <View style={[styles.barFill, { width: `${Math.round(Math.max(0, Math.min(1, level.fraction)) * 100)}%`, backgroundColor: palette.accent }]} />
              </View>
              <Text style={[styles.levelNote, { color: palette.textMuted }]}>
                {level.next ? t('redesign.pointsToLevel', { count: level.pointsToNext, level: levelName(level.next.number) }) : t('redesign.highestLevel')}
              </Text>
            </View>
          )}

          {/* On your picture ------------------------------------------------------ */}
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>{t('redesign.onYourPicture')}</Text>
            <View style={styles.slots}>
              {[0, 1, 2].map((i) => {
                const b = featured[i];
                return b ? (
                  <View key={b.id} style={styles.slotCol}>
                    <Pressable onPress={() => setOpen(b)} accessibilityRole="button" style={[styles.slot, { backgroundColor: palette.surface }]}>
                      <BadgeArt id={b.id} size={62} />
                      <Text style={[styles.slotName, { color: palette.text }]} numberOfLines={2}>
                        {name(b.id)}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void saveChosen(chosen.filter((x) => x !== b.id))}
                      accessibilityRole="button"
                      accessibilityLabel={t('redesign.removeFromPicture')}
                      style={styles.slotRemove}>
                      <Text style={[styles.link, { color: palette.dangerText }]}>{t('common.remove')}</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View key={`empty${i}`} style={styles.slotCol}>
                    <Pressable
                      onPress={() => setChoosing(true)}
                      accessibilityRole="button"
                      style={[styles.slot, styles.slotEmpty, { borderColor: palette.textMuted }]}>
                      <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={2} strokeLinecap="round">
                        <Path d="M12 5v14M5 12h14" />
                      </Svg>
                      <Text style={[styles.slotChoose, { color: palette.text }]}>{t('redesign.choose')}</Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </View>

          {tab === 'all' ? (
            <>
              {data.closest.length > 0 && (
                <View style={styles.section}>
                  <Text style={[styles.sectionTitle, { color: palette.text }]}>{t('redesign.closestToFinish')}</Text>
                  <View style={[styles.card, { backgroundColor: palette.surface, padding: 0, borderRadius: 18 }]}>
                    {data.closest.map((b, i) => (
                      <Pressable
                        key={b.id}
                        onPress={() => setOpen(b)}
                        accessibilityRole="button"
                        style={[styles.nearRow, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                        <BadgeArt id={b.id} size={62} earned={false} />
                        <View style={{ flex: 1, gap: 3 }}>
                          <View style={styles.nearHead}>
                            <Text style={[styles.nearName, { color: palette.text }]}>{name(b.id)}</Text>
                            <Text style={[styles.nearCount, { color: palette.textMuted }]}>
                              {b.current} / {b.goal}
                            </Text>
                          </View>
                          <Text style={[styles.small, { color: palette.textMuted }]}>{todoText(b)}</Text>
                          {bar(Math.max(b.current ? 0.03 : 0, b.current / b.goal))}
                        </View>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}

              <Text style={[styles.sectionTitle, { color: palette.text }]}>{t('redesign.nOf37', { count: data.earnedCount })}</Text>

              {/* North Star: all 37. The banner, faded behind a dashed edge until
                  it is yours (mockup: Badges; earned: NorthYours). */}
              {data.northStar ? (
                <NorthStarBanner />
              ) : (
                <View style={[styles.banner, styles.bannerLocked, { backgroundColor: palette.surface, borderColor: palette.border }]}>
                  <View style={{ opacity: 0.45 }}>
                    <SvgXml xml={NORTH_STAR_BANNER} width={112} height={86} />
                  </View>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={[styles.bannerTitle, { color: palette.text }]}>{t('redesign.northStar')}</Text>
                    <Text style={[styles.small, { color: palette.textMuted }]}>{t('redesign.collectAll')}</Text>
                    <View style={styles.bannerBarRow}>
                      <View style={{ flex: 1 }}>{bar(data.earnedCount / data.totalCount)}</View>
                      <Text style={[styles.small, { color: palette.textMuted }]}>
                        {data.earnedCount} / {data.totalCount}
                      </Text>
                    </View>
                  </View>
                </View>
              )}

              {BADGE_GROUPS_V2.map((g) => (
                <View key={g} style={styles.section}>
                  <Text style={[styles.groupTitle, { color: palette.textMuted }]}>{t(GROUP_TITLE[g])}</Text>
                  <View style={styles.grid}>{data.badges.filter((b) => b.group === g).map(tile)}</View>
                </View>
              ))}
            </>
          ) : (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: palette.text }]}>{t('redesign.yourNBadges', { count: earned.length })}</Text>
              <View style={styles.grid}>{earned.map(tile)}</View>
            </View>
          )}

          {/* Titles (mockup: BadgesFull, NorthYours): the Ambassador and North
              Star banners, then every level reached and the next one as large
              shields, three to a row. */}
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>{t('redesign.titles')}</Text>
            {isModeratorRole(role) && (
              <LinearGradient colors={['#17545B', '#0B2E33']} style={[styles.banner, { borderColor: palette.accent }]}>
                <SvgXml xml={AMBASSADOR_BANNER} width={112} height={86} />
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={[styles.bannerTitle, { color: '#FFFFFF' }]}>{role === 'admin' ? t('profile.roleAdmin') : t('redesign.ambassador')}</Text>
                  <Text style={[styles.body, { color: '#D5E6E7' }]}>{t('redesign.chosenByTeam')}</Text>
                </View>
              </LinearGradient>
            )}
            {data.northStar && <NorthStarBanner />}
            <View style={[styles.card, styles.levelGrid, { backgroundColor: palette.surface }]}>
              {Array.from({ length: Math.min(10, level.number + 1) }, (_, i) => i + 1).map((n) => {
                const reached = n <= level.number;
                return (
                  <View key={n} style={styles.levelCell}>
                    <View style={{ opacity: reached ? 1 : 0.38 }}>
                      <SvgXml xml={LEVEL_ART[n - 1]} width={n <= 3 ? 73 : n <= 6 ? 88 : 93} height={84} />
                    </View>
                    <Text style={[styles.levelCellName, { color: reached ? palette.text : palette.textMuted }]}>{levelName(n)}</Text>
                    {n === level.number && <Text style={[styles.levelCellNote, { color: palette.tealBright }]}>{t('redesign.youAreHere')}</Text>}
                    {!reached && <Text style={[styles.levelCellNote, { color: palette.textMuted, fontFamily: Fonts.regular }]}>{t('redesign.pointsLeft', { count: level.pointsToNext })}</Text>}
                  </View>
                );
              })}
            </View>
          </View>

          {/* How to get points / Levels: folded. ---------------------------------- */}
          {[
            {
              key: 'points',
              title: t('redesign.howToGetPoints'),
              open: showPoints,
              flip: () => setShowPoints((v) => !v),
              body: POINTS_TABLE.map(([k, v], i) => (
                <View key={k} style={[styles.tableRow, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                  <Text style={[styles.body, { color: palette.text, flex: 1 }]}>{t(k)}</Text>
                  <Text style={[styles.bodyStrong, { color: palette.accentText }]}>{v}</Text>
                </View>
              )),
            },
            {
              key: 'levels',
              title: t('redesign.levels'),
              open: showLevels,
              flip: () => setShowLevels((v) => !v),
              body: LEVEL_FROM_V2.map((from, i) => (
                <View key={from} style={[styles.tableRow, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                  <Text style={[styles.small, { color: palette.textMuted, width: 18 }]}>{i + 1}</Text>
                  <LevelShield number={i + 1} size={26} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.body, { color: palette.text }]}>{levelName(i + 1)}</Text>
                    {i + 1 === level.number && <Text style={[styles.small, { color: palette.tealBright }]}>{t('redesign.youAreHere')}</Text>}
                  </View>
                  <Text style={[styles.small, { color: palette.textMuted }]}>{from.toLocaleString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB')}</Text>
                </View>
              )),
            },
          ].map((f) => (
            <View key={f.key} style={[styles.card, { backgroundColor: palette.surface }]}>
              <Pressable onPress={f.flip} accessibilityRole="button" accessibilityState={{ expanded: f.open }} style={styles.foldHead}>
                <Text style={[styles.sectionTitle, { color: palette.text, flex: 1 }]}>{f.title}</Text>
                {f.open ? <ChevronUpIcon color={palette.tealBright} size={22} /> : <ChevronDownIcon color={palette.tealBright} size={22} />}
              </Pressable>
              {f.open ? <View>{f.body}</View> : null}
            </View>
          ))}

          <Text style={[styles.small, { color: palette.textMuted }]}>{t('redesign.pointsFootnote')}</Text>
        </ScrollView>
      </SafeAreaView>

      {/* One badge ------------------------------------------------------------------ */}
      {/* One badge (mockup: BadgeSteps, BadgeDone): picture, name and what it is for, the bar, n of m and its points, and Show on my picture once earned. */}
      <Sheet
        visible={open !== null}
        onClose={() => setOpen(null)}
        title={open ? name(open.id) : ''}
        onDismissed={handoff.onDismissed}
        header={
          open ? (
            <View style={styles.badgeHead}>
              <BadgeArt id={open.id} size={92} earned={open.earned} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text accessibilityRole="header" style={[styles.badgeTitle, { color: palette.text }]}>
                  {name(open.id)}
                </Text>
                <Text style={[styles.body, { color: palette.textMuted }]}>{t(`badges.${open.id}.desc`)}</Text>
              </View>
            </View>
          ) : undefined
        }>
        {open && (
          <View style={{ gap: 8 }}>
            <View style={[styles.bar, styles.badgeBar, { backgroundColor: palette.borderStrong }]}>
              <View style={[styles.barFill, { width: `${Math.round(Math.max(open.current ? 0.03 : 0, Math.min(1, open.current / open.goal)) * 100)}%`, backgroundColor: palette.accent }]} />
            </View>
            <View style={styles.badgeStateRow}>
              <Text style={[styles.body, { color: palette.textMuted }]}>{open.earned ? t('redesign.done') : t('redesign.nOfM', { count: open.current, total: open.goal })}</Text>
              <Text style={[styles.bodyStrong, { color: palette.text }]}>{t('redesign.plusPoints', { count: open.points })}</Text>
            </View>
            {open.earned && (
              <Pressable
                onPress={() => {
                  const badge = open;
                  if (chosen.includes(badge.id)) {
                    setOpen(null);
                    void saveChosen(chosen.filter((x) => x !== badge.id));
                  } else if (chosen.length < 3) {
                    setOpen(null);
                    void saveChosen([...chosen, badge.id]);
                  } else {
                    handoff.handOff(() => setOpen(null), () => setSwapping(badge));
                  }
                }}
                accessibilityRole="button"
                style={[styles.picButton, { backgroundColor: chosen.includes(open.id) ? palette.surfaceMuted : palette.teal }]}>
                <BadgeArt id={open.id} size={30} />
                <Text style={[styles.picButtonText, { color: chosen.includes(open.id) ? palette.text : '#FFFFFF' }]}>
                  {chosen.includes(open.id) ? t('redesign.removeFromPicture') : t('redesign.showOnPicture')}
                </Text>
              </Pressable>
            )}
          </View>
        )}
      </Sheet>

      {/* Choose a badge for an empty slot (mockup: BadgesChoose) -------------------------- */}
      <Sheet visible={choosing} onClose={() => setChoosing(false)} title={t('redesign.chooseBadge')}>
        <ScrollView style={{ maxHeight: 420 }}>
          <View style={styles.pickGrid}>
            {earned
              .filter((b) => !chosen.includes(b.id))
              .map((b) => (
                <View key={b.id} style={styles.tileCell}>
                  <Pressable
                    onPress={() => {
                      setChoosing(false);
                      void saveChosen([...chosen, b.id]);
                    }}
                    accessibilityRole="button"
                    style={[styles.pickTile, { backgroundColor: palette.surfaceMuted }]}>
                    <BadgeArt id={b.id} size={72} />
                    <Text style={[styles.tileName, { color: palette.text }]} numberOfLines={2}>
                      {name(b.id)}
                    </Text>
                  </Pressable>
                </View>
              ))}
          </View>
        </ScrollView>
        {earned.length === 0 && <Text style={[styles.body, { color: palette.textMuted }]}>{t('redesign.noBadgesYet')}</Text>}
      </Sheet>

      {/* Replace one of three (mockup: BadgesReplace) ------------------------------------- */}
      <Sheet visible={swapping !== null} onClose={() => setSwapping(null)} title={t('redesign.whichToReplace')}>
        {swapping && (
          <View style={styles.swapIntro}>
            <BadgeArt id={swapping.id} size={72} />
            <Text style={[styles.body, { flex: 1, color: palette.textMuted }]}>
              <Text style={{ color: palette.text, fontFamily: Fonts.semibold }}>{name(swapping.id)}</Text> {t('redesign.takesItsPlaceLine')}
            </Text>
          </View>
        )}
        <View style={styles.pickGrid}>
          {featured.map((b) => (
            <View key={b.id} style={styles.tileCell}>
              <Pressable
                onPress={() => {
                  const incoming = swapping;
                  setSwapping(null);
                  if (incoming) {
                    void saveChosen(
                      chosen.map((x) => (x === b.id ? incoming.id : x)),
                      t('redesign.takesItsPlace', { badge: name(incoming.id) })
                    );
                  }
                }}
                accessibilityRole="button"
                style={[styles.pickTile, { backgroundColor: palette.surfaceMuted }]}>
                <BadgeArt id={b.id} size={72} />
                <Text style={[styles.tileName, { color: palette.text }]} numberOfLines={2}>
                  {name(b.id)}
                </Text>
              </Pressable>
            </View>
          ))}
        </View>
      </Sheet>

      {/* New since last time ----------------------------------------------------------------- */}
      {/* The North Star moment fills the screen with a night sky (mockup: NorthMoment). */}
      <Modal visible={current === 'northStar' && open === null} animationType="fade" onRequestClose={doneCelebrating}>
        <LinearGradient colors={['#6A55C8', '#2E2A78', '#11123C']} locations={[0, 0.42, 0.78]} style={{ flex: 1 }}>
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <SvgXml xml={NORTH_STAR_RAYS} width="100%" height="100%" preserveAspectRatio="xMidYMin slice" />
          </View>
          <Confetti burst={celebrate.length} />
          <Pressable onPress={doneCelebrating} accessibilityRole="button" accessibilityLabel={t('redesign.close')} style={[styles.nsClose, { top: insets.top + 16 }]}>
            <CloseIcon color="#FFFFFF" size={20} />
          </Pressable>
          <View style={[styles.nsMain, { paddingTop: insets.top + 120 }]}>
            <SvgXml xml={NORTH_STAR_BIG} width={290} height={224} />
            <Text style={styles.nsKicker}>{t('redesign.collectedAll')}</Text>
            <Text accessibilityRole="header" style={styles.nsTitle}>
              {t('redesign.youAreNorthStar')}
            </Text>
            <Text style={styles.nsBody}>{t('redesign.veryFew')}</Text>
          </View>
          <View style={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 34 }}>
            <Pressable
              onPress={() => {
                doneCelebrating();
                router.navigate('/(tabs)/profile');
              }}
              accessibilityRole="button"
              style={styles.nsButton}>
              <Text style={styles.nsButtonText}>{t('redesign.seeOnProfile')}</Text>
            </Pressable>
          </View>
        </LinearGradient>
      </Modal>

      <Modal visible={current !== null && current !== 'northStar' && open === null} transparent animationType="fade" onRequestClose={doneCelebrating}>
        <View style={[styles.celebrateBackdrop, { backgroundColor: palette.dialogScrim }]}>
          <Confetti burst={celebrate.length} />
          <View style={[styles.celebrateCard, { backgroundColor: palette.dialog }]}>
            <Pressable onPress={doneCelebrating} accessibilityRole="button" accessibilityLabel={t('redesign.close')} style={styles.celebrateClose}>
              <CloseIcon color={palette.textMuted} size={20} />
            </Pressable>
            {current?.startsWith('level:') ? (
              <>
                <LevelShield number={Number(current.slice(6))} size={90} />
                <Text style={[styles.celebrateTitle, { color: palette.text }]}>{levelName(Number(current.slice(6)))}</Text>
                <Text style={[styles.body, styles.center, { color: palette.textMuted }]}>
                  {Number(current.slice(6)) === 10 ? t('redesign.highestLevel') : t('redesign.levelNof10', { count: Number(current.slice(6)) })}
                </Text>
              </>
            ) : celebrateBadge ? (
              <>
                <BadgeArt id={celebrateBadge.id} size={110} />
                <Text style={[styles.celebrateTitle, { color: palette.text }]}>{name(celebrateBadge.id)}</Text>
                <Text style={[styles.body, styles.center, { color: palette.textMuted }]}>{t(`badges.${celebrateBadge.id}.desc`)}</Text>
                <Text style={[styles.bodyStrong, { color: palette.accentText }]}>{t('redesign.plusPoints', { count: celebrateBadge.points })}</Text>
              </>
            ) : null}
            <View style={{ alignSelf: 'stretch', marginTop: 8 }}>
              <SheetButton label={t('redesign.ok')} onPress={doneCelebrating} />
            </View>
          </View>
        </View>
      </Modal>

      <Toast message={toast} onHide={hideToast} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 12, paddingHorizontal: 16, paddingBottom: 24, gap: 26 },
  segment: { flexDirection: 'row', borderRadius: 16, padding: 4, gap: 4 },
  segmentItem: { flex: 1, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  segmentText: { fontSize: 15, fontFamily: Fonts.semibold },
  card: { borderRadius: 20, padding: 16 },
  nsClose: { position: 'absolute', right: 16, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  nsMain: { flex: 1, paddingHorizontal: 28, alignItems: 'center' },
  nsKicker: { marginTop: 34, color: '#FFD977', fontSize: 16, lineHeight: 22, fontFamily: Fonts.semibold, textAlign: 'center' },
  nsTitle: { marginTop: 6, color: '#FFFFFF', fontSize: 32, lineHeight: 39, fontFamily: Fonts.bold, letterSpacing: -0.6, textAlign: 'center' },
  nsBody: { marginTop: 12, color: '#DAD6F5', fontSize: 16, lineHeight: 24, fontFamily: Fonts.regular, textAlign: 'center' },
  nsButton: { height: 54, borderRadius: 15, backgroundColor: '#E8A93B', alignItems: 'center', justifyContent: 'center' },
  nsButtonText: { color: '#1C1405', fontSize: 17, fontFamily: Fonts.bold },
  badgeHead: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  badgeTitle: { fontSize: 21, lineHeight: 27, fontFamily: Fonts.bold, letterSpacing: -0.2 },
  badgeBar: { height: 8, borderRadius: 4 },
  badgeStateRow: { flexDirection: 'row', justifyContent: 'space-between' },
  picButton: { marginTop: 18, height: 50, borderRadius: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  picButtonText: { fontSize: 16, fontFamily: Fonts.semibold },
  pickGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, rowGap: 8 },
  pickTile: { minHeight: 96, borderRadius: 16, paddingTop: 12, paddingHorizontal: 4, paddingBottom: 11, alignItems: 'center', gap: 8 },
  swapIntro: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  groupTitle: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.semibold },
  levelCard: { gap: 9 },
  levelTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  levelLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  levelName: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.bold, flexShrink: 1 },
  levelNo: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular, marginLeft: 1 },
  levelPoints: { fontSize: 18, lineHeight: 24, fontFamily: Fonts.bold },
  levelBar: { height: 7, borderRadius: 4 },
  levelNote: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.regular },
  bar: { height: 6, borderRadius: 3, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3 },
  section: { gap: 9 },
  sectionTitle: { fontSize: 17, lineHeight: 24, fontFamily: Fonts.bold },
  slots: { flexDirection: 'row', gap: 8 },
  slotCol: { flex: 1 },
  slot: { height: 108, borderRadius: 16, paddingTop: 11, paddingHorizontal: 4, paddingBottom: 10, alignItems: 'center', gap: 7 },
  slotEmpty: { borderWidth: 1.5, borderStyle: 'dashed', justifyContent: 'center', gap: 5 },
  slotName: { fontSize: 12, lineHeight: 15, fontFamily: Fonts.medium, textAlign: 'center' },
  slotChoose: { fontSize: 13, fontFamily: Fonts.semibold },
  slotRemove: { height: 44, alignItems: 'center', justifyContent: 'center' },
  link: { fontSize: 14, fontFamily: Fonts.semibold },
  nearRow: { flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 78, paddingVertical: 12, paddingHorizontal: 14, borderTopWidth: 1 },
  nearHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  nearName: { flexShrink: 1, fontSize: 16, lineHeight: 21, fontFamily: Fonts.semibold },
  nearCount: { fontSize: 14, lineHeight: 21, fontFamily: Fonts.medium },
  count: { fontSize: 14, fontFamily: Fonts.semibold },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 20, borderWidth: 1.5, paddingVertical: 12, paddingLeft: 6, paddingRight: 16, overflow: 'hidden' },
  bannerLocked: { borderStyle: 'dashed' },
  bannerTitle: { fontSize: 18, lineHeight: 24, fontFamily: Fonts.bold },
  bannerBarRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 5 },
  levelGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 20, paddingTop: 20, paddingBottom: 18, paddingHorizontal: 8 },
  levelCell: { width: '33.33%', alignItems: 'center', gap: 9, paddingHorizontal: 2 },
  levelCellName: { fontSize: 13, lineHeight: 17, fontFamily: Fonts.semibold, textAlign: 'center' },
  levelCellNote: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.semibold, textAlign: 'center', marginTop: -8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, rowGap: 8 },
  tileCell: { width: '33.33%', paddingHorizontal: 4 },
  tile: { minHeight: 140, borderRadius: 16, paddingTop: 13, paddingHorizontal: 4, paddingBottom: 11, alignItems: 'center', gap: 6 },
  tileName: { fontSize: 13, lineHeight: 17, fontFamily: Fonts.semibold, textAlign: 'center' },
  tileCount: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.regular },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  foldHead: { flexDirection: 'row', alignItems: 'center', minHeight: 30 },
  tableRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: 1 },
  swapRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, borderTopWidth: 1 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  bodyStrong: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.semibold },
  small: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  center: { textAlign: 'center' },
  celebrateBackdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  celebrateCard: { width: '100%', borderRadius: 22, padding: 22, alignItems: 'center', gap: 8 },
  celebrateClose: { position: 'absolute', right: 6, top: 6, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  celebrateTitle: { fontSize: 22, lineHeight: 28, fontFamily: Fonts.bold, textAlign: 'center' },
});
