import {
  BADGE_ICON_NAMES,
  LEVELS,
  badgeMetal,
  featuredBadges,
  fetchProfile,
  setFeaturedBadges,
  toggleFeaturedBadge,
  unseenCelebrations,
  fetchMyAchievementCounts,
  hasAchievements,
  summarise,
  type Achievements,
  type BadgeGroup,
  type BadgeId,
  type BadgeState,
  type ScoreLineId,
} from '@locastar/shared';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Confetti } from '@/components/confetti';
import { SheetRoot } from '@/components/sheet-root';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { markBadgesSeen, readSeenBadges } from '@/lib/achievements-seen';
import { maybeAskForStoreRating } from '@/lib/store-review';
import { useNotificationsBadge } from '@/lib/notifications-context';
import { useAuth } from '@/lib/auth-context';
import { useSharedProfile } from '@/lib/profile-context';
import { supabase } from '@/lib/supabase';

const AMBER = '#E8A93B';

// One list for the app and the website (packages/shared/src/badgeLook.ts).
const BADGE_ICONS = BADGE_ICON_NAMES as Record<BadgeId, keyof typeof Ionicons.glyphMap>;

const GROUPS: BadgeGroup[] = ['coverage', 'range', 'habit'];

/** I, II, III — three is as far as any badge tiers, so a table beats maths. */
const NUMERALS = ['', 'I', 'II', 'III'];

const LINE_ORDER: ScoreLineId[] = [
  'placesAdded',
  'firstPhotos',
  'eventsAdded',
  'otherPhotos',
  'reviews',
  'firstReviews',
  'reviewsWithPhoto',
  'reportsUpheld',
];

function badgeLabel(t: (key: string) => string, badge: BadgeState): string {
  const name = t(`achievements.badge.${badge.id}.name`);
  return badge.tier > 0 ? `${name} ${NUMERALS[badge.tier]}` : name;
}

/**
 * A progress bar that is honest about zero.
 *
 * A bar with nothing in it still draws its track, so "0 of 25" reads as a thing
 * not started rather than as a thing that failed to load.
 */
function Bar({ fraction, height = 6 }: { fraction: number; height?: number }) {
  const theme = useTheme();
  return (
    <View style={[styles.barTrack, { height, backgroundColor: theme.backgroundSelected }]}>
      <View
        style={[
          styles.barFill,
          { height, width: `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%` },
        ]}
      />
    </View>
  );
}

/**
 * A section header that opens and closes what follows it.
 *
 * Both the points breakdown and the level ladder are reference — worth having,
 * not worth the height they take every time the screen opens. Closed by
 * default for that reason: the card at the top already answers the only
 * urgent question, which is how far it is to the next level.
 */
function Disclosure({
  label,
  open,
  onToggle,
  tint,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  tint: string;
}) {
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      style={styles.disclosure}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={tint} />
    </Pressable>
  );
}

export default function AchievementsScreen() {
  const { t } = useTranslation();
  const { session } = useAuth();
  const theme = useTheme();
  const { width: windowWidth } = useWindowDimensions();

  // The role is already in the shared profile every screen reads from, so
  // asking the server for it again would be a second round trip for something
  // this app has had in memory since launch.
  const { role } = useSharedProfile();

  const [data, setData] = useState<Achievements | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  /*
   * The badge whose sheet is open.
   *
   * A tile said what a badge was called and nothing about what it wanted, so
   * unless it happened to be in "Closest to done" there was no way to find out
   * what any of them meant. Everything the sheet shows is already on BadgeState
   * — have, need, bonus, tier — so this is presentation, not new data.
   */
  const [openBadge, setOpenBadge] = useState<BadgeState | null>(null);
  /*
   * New badges and levels, shown one card at a time with confetti (owner,
   * 2026-12-20). Each is marked seen only when its card is closed, so leaving
   * halfway keeps the rest for next time. seenRef is the whole seen list,
   * because markBadgesSeen replaces it rather than adding to it.
   */
  const [celebrate, setCelebrate] = useState<string[]>([]);
  const [celebrateIndex, setCelebrateIndex] = useState(0);
  const seenRef = useRef<string[]>([]);
  const { refreshAttention } = useNotificationsBadge();
  // profiles.featured_badges (0188): null until the person chooses.
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [pointsOpen, setPointsOpen] = useState(false);
  const [levelsOpen, setLevelsOpen] = useState(false);

  const closeCelebration = () => {
    const key = celebrate[celebrateIndex];
    if (key && session) {
      seenRef.current = [...new Set([...seenRef.current, key])];
      void markBadgesSeen(session.user.id, seenRef.current).then(refreshAttention);
    }
    if (celebrateIndex + 1 < celebrate.length) {
      setCelebrateIndex(celebrateIndex + 1);
    } else {
      setCelebrate([]);
      setCelebrateIndex(0);
      // The last card closed: a good moment for the store rating popup, which
      // decides for itself whether it is allowed to appear (store-review.ts).
      void maybeAskForStoreRating(session?.user.created_at);
    }
  };

  const onPicture = data ? featuredBadges(data, chosen).map((b) => b.key) : [];
  const togglePicture = async (key: string) => {
    if (!data) return;
    const result = toggleFeaturedBadge(data, chosen, key);
    if ('full' in result) {
      Alert.alert(t('achievements.pictureFull'));
      return;
    }
    try {
      setChosen(await setFeaturedBadges(supabase, result.keys));
    } catch {
      Alert.alert(t('common.somethingWentWrong'));
    }
  };

  const celebrateKey = celebrate[celebrateIndex] ?? null;
  const celebrateLevel = celebrateKey?.startsWith('level:') ? celebrateKey.slice(6) : null;
  const celebrateBadge =
    celebrateKey && !celebrateLevel ? (data?.badges.find((b) => b.key === celebrateKey) ?? null) : null;

  const gridWidth = Math.min(windowWidth, MaxContentWidth) - Spacing.three * 2;
  const tileWidth = Math.floor((gridWidth - Spacing.two * 2) / 3);

  useFocusEffect(
    useCallback(() => {
      // Reachable signed out by going back far enough. Without this the screen
      // sits on its spinner forever, because nothing ever resolves to turn it
      // off — and "could not load" would be a lie, since nothing was tried.
      if (!session) {
        setLoading(false);
        setSignedOut(true);
        return;
      }
      let cancelled = false;
      setSignedOut(false);
      setLoading(true);
      fetchMyAchievementCounts(supabase)
        .then((counts) => {
          if (cancelled) return;
          setLoadFailed(false);
          const summary = summarise(counts);
          setData(summary);
          // What has not been shown yet gets its card; closing a card is what
          // makes it seen, and clears it from the red number.
          void readSeenBadges(session.user.id).then((seen) => {
            if (cancelled) return;
            seenRef.current = seen;
            const queue = unseenCelebrations(summary, seen);
            setCelebrateIndex(0);
            setCelebrate(queue);
          });
          fetchProfile(supabase, session.user.id)
            .then((p) => {
              if (!cancelled) setChosen(p.featured_badges ?? null);
            })
            .catch(() => {});
        })
        .catch((err) => {
          // Never zeros: a screen full of noughts is a statement that this
          // person has contributed nothing, which is a thing to say about them
          // rather than about a failed request.
          console.error('Failed to load achievements', err);
          if (!cancelled) setLoadFailed(true);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }, [session])
  );

  if (loading && !data) {
    return (
      <ThemedView style={styles.container}>
        <SafeAreaView style={styles.safeArea} edges={['bottom']}>
          <ActivityIndicator style={styles.spinner} />
        </SafeAreaView>
      </ThemedView>
    );
  }

  if ((signedOut || loadFailed) && !data) {
    return (
      <ThemedView style={styles.container}>
        <SafeAreaView style={styles.safeArea} edges={['bottom']}>
          <ThemedText type="default" themeColor="textSecondary" style={styles.notice}>
            {t(signedOut ? 'achievements.signedOut' : 'achievements.loadFailed')}
          </ThemedText>
        </SafeAreaView>
      </ThemedView>
    );
  }

  // Reachable by going back to a screen opened before a role changed, so it
  // says why rather than quietly showing an empty shelf.
  if (!hasAchievements(role)) {
    return (
      <ThemedView style={styles.container}>
        <SafeAreaView style={styles.safeArea} edges={['bottom']}>
          <ThemedText type="default" themeColor="textSecondary" style={styles.notice}>
            {t('achievements.notForThisAccount')}
          </ThemedText>
        </SafeAreaView>
      </ThemedView>
    );
  }

  if (!data) return null;

  const { level, closest, badges, lines } = data;

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['bottom']}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <ThemedView type="backgroundElement" style={styles.card}>
            <View style={styles.levelHead}>
              <View style={styles.medal}>
                <Ionicons name="medal" size={20} color="#201603" />
              </View>
              <View style={styles.levelText}>
                <ThemedText type="smallBold" style={styles.levelName}>
                  {t(`achievements.level.${level.id}`)}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('achievements.levelNumber', { number: level.number })}
                </ThemedText>
              </View>
              <View style={styles.pointsBlock}>
                <ThemedText style={styles.pointsValue}>{data.points}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('achievements.points')}
                </ThemedText>
              </View>
            </View>
            <Bar fraction={level.fraction} />
            <ThemedText type="small" themeColor="textSecondary">
              {level.next
                ? t('achievements.toNext', {
                    points: level.pointsToNext,
                    level: t(`achievements.level.${level.next.id}`),
                  })
                : t('achievements.atTheTop')}
            </ThemedText>
          </ThemedView>

          {closest.length > 0 && (
            <>
              <ThemedText type="smallBold" style={styles.sectionLabel}>
                {t('achievements.closest')}
              </ThemedText>
              <ThemedView type="backgroundElement" style={styles.card}>
                {closest.map((badge) => (
                  <View key={badge.key} style={styles.nearRow}>
                    <View style={[styles.nearGlyph, { backgroundColor: theme.backgroundSelected }]}>
                      <Ionicons
                        name={BADGE_ICONS[badge.id]}
                        size={15}
                        color={theme.textSecondary}
                      />
                    </View>
                    <View style={styles.nearGrow}>
                      <ThemedText type="small" style={styles.nearName}>
                        {badgeLabel(t, badge)}
                      </ThemedText>
                      {/* What the number is counting. A bar reading 2/5 with
                          only "Explorer" above it is a riddle; this is the one
                          place on the screen with room to answer it. */}
                      <ThemedText
                        type="small"
                        themeColor="textSecondary"
                        style={styles.nearNeed}
                        numberOfLines={1}
                      >
                        {t(`achievements.badge.${badge.id}.need`)}
                      </ThemedText>
                      <Bar fraction={badge.fraction} height={4} />
                    </View>
                    <ThemedText type="small" themeColor="textSecondary" style={styles.nearCount}>
                      {badge.have}/{badge.need}
                    </ThemedText>
                  </View>
                ))}
              </ThemedView>
            </>
          )}

          <ThemedText type="smallBold" style={styles.sectionLabel}>
            {t('achievements.earnedOf', { earned: data.earnedCount, total: data.totalCount })}
          </ThemedText>

          {GROUPS.map((group) => (
            <View key={group} style={styles.group}>
              <ThemedText type="small" themeColor="textSecondary" style={styles.groupLabel}>
                {t(`achievements.group.${group}`)}
              </ThemedText>
              <View style={styles.grid}>
                {badges
                  .filter((badge) => badge.group === group)
                  .map((badge) => (
                    <Pressable
                      key={badge.key}
                      onPress={() => setOpenBadge(badge)}
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.tile,
                        { width: tileWidth, backgroundColor: theme.backgroundElement },
                        // Bronze, silver, gold for a tiered badge (2026-12-20).
                        badge.earned && { borderColor: badgeMetal(badge) },
                        pressed && styles.tilePressed,
                      ]}
                    >
                      <View
                        style={[
                          styles.tileGlyph,
                          {
                            backgroundColor: badge.earned ? badgeMetal(badge) : theme.backgroundSelected,
                          },
                        ]}
                      >
                        <Ionicons
                          name={BADGE_ICONS[badge.id]}
                          size={16}
                          color={badge.earned ? '#201603' : theme.textSecondary}
                        />
                      </View>
                      <ThemedText
                        type="small"
                        style={styles.tileName}
                        numberOfLines={2}
                        themeColor={badge.earned ? 'text' : 'textSecondary'}
                      >
                        {badgeLabel(t, badge)}
                      </ThemedText>
                      <ThemedText type="small" themeColor="textSecondary" style={styles.tileMeta}>
                        {badge.earned
                          ? t('achievements.bonus', { points: badge.bonus })
                          : `${badge.have}/${badge.need}`}
                      </ThemedText>
                    </Pressable>
                  ))}
              </View>
            </View>
          ))}

          <Disclosure
            label={t('achievements.howPoints')}
            open={pointsOpen}
            onToggle={() => setPointsOpen((was) => !was)}
            tint={theme.textSecondary}
          />
          {pointsOpen && (
          <ThemedView type="backgroundElement" style={styles.card}>
            {LINE_ORDER.map((id) => {
              const entry = lines.find((candidate) => candidate.id === id);
              if (!entry) return null;
              return (
                <View key={id} style={styles.lineRow}>
                  <ThemedText type="small" style={styles.lineName}>
                    {t(`achievements.line.${id}`)}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.lineEach}>
                    {entry.count} × {entry.each}
                  </ThemedText>
                  <ThemedText type="smallBold" style={styles.linePoints}>
                    {entry.points}
                  </ThemedText>
                </View>
              );
            })}
            <View style={[styles.lineRow, styles.lineTotal, { borderTopColor: theme.backgroundSelected }]}>
              <ThemedText type="small" style={styles.lineName}>
                {t('achievements.fromBadges')}
              </ThemedText>
              <ThemedText type="smallBold" style={styles.linePoints}>
                {data.badgePoints}
              </ThemedText>
            </View>
          </ThemedView>
          )}

          <Disclosure
            label={t('achievements.levelsTitle')}
            open={levelsOpen}
            onToggle={() => setLevelsOpen((was) => !was)}
            tint={theme.textSecondary}
          />
          {levelsOpen && (
            <ThemedView type="backgroundElement" style={styles.card}>
              <View style={[styles.levelRow, styles.levelHeadRow, { borderBottomColor: theme.backgroundSelected }]}>
                <ThemedText type="small" themeColor="textSecondary" style={styles.levelCol}>
                  {t('achievements.levelsLevel')}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('achievements.levelsPoints')}
                </ThemedText>
              </View>
              {LEVELS.map((entry, index) => {
                const here = index + 1 === level.number;
                return (
                  <View
                    key={entry.id}
                    style={[
                      styles.levelRow,
                      here && { backgroundColor: theme.backgroundSelected, borderRadius: Spacing.one },
                    ]}>
                    <View style={styles.levelCol}>
                      <ThemedText type={here ? 'smallBold' : 'small'}>
                        {t('achievements.levelNumber', { number: index + 1 })} ·{' '}
                        {t(`achievements.level.${entry.id}`)}
                      </ThemedText>
                      {here && (
                        <ThemedText type="small" style={styles.youAreHere}>
                          {t('achievements.levelsYouAreHere')}
                        </ThemedText>
                      )}
                    </View>
                    <ThemedText type={here ? 'smallBold' : 'small'} themeColor={here ? 'text' : 'textSecondary'}>
                      {entry.from}
                    </ThemedText>
                  </View>
                );
              })}
            </ThemedView>
          )}

          <ThemedText type="small" themeColor="textSecondary" style={styles.footnote}>
            {t('achievements.footnote')}
          </ThemedText>
        </ScrollView>
      </SafeAreaView>

      <Modal
        visible={openBadge !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setOpenBadge(null)}>
        <SheetRoot>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpenBadge(null)} />
          {openBadge && (
            <ThemedView type="backgroundElement" style={styles.sheet}>
              <View style={styles.sheetHead}>
                <View
                  style={[
                    styles.tileGlyph,
                    { backgroundColor: openBadge.earned ? badgeMetal(openBadge) : theme.backgroundSelected },
                  ]}>
                  <Ionicons
                    name={BADGE_ICONS[openBadge.id]}
                    size={16}
                    color={openBadge.earned ? '#201603' : theme.textSecondary}
                  />
                </View>
                <ThemedText type="subtitle" style={styles.sheetTitle}>
                  {badgeLabel(t, openBadge)}
                </ThemedText>
              </View>

              <ThemedText type="default" themeColor="textSecondary" style={styles.sheetNeed}>
                {t(`achievements.badge.${openBadge.id}.need`)}
              </ThemedText>

              {/* The bar is the answer to "how far off am I", which is the
                  question a name alone could never answer. */}
              <View style={styles.sheetBarTrack}>
                <View
                  style={[
                    styles.sheetBarFill,
                    { width: `${Math.round(openBadge.fraction * 100)}%` },
                  ]}
                />
              </View>

              <View style={styles.sheetFoot}>
                <ThemedText type="small" themeColor="textSecondary">
                  {openBadge.have}/{openBadge.need}
                </ThemedText>
                <ThemedText type="small" themeColor={openBadge.earned ? 'text' : 'textSecondary'}>
                  {openBadge.earned
                    ? t('achievements.earnedAlready')
                    : t('achievements.bonus', { points: openBadge.bonus })}
                </ThemedText>
              </View>

              {openBadge.earned && (
                <Pressable style={styles.pictureButton} onPress={() => togglePicture(openBadge.key)}>
                  <ThemedText type="smallBold" style={styles.pictureButtonText}>
                    {onPicture.includes(openBadge.key)
                      ? t('achievements.removeFromPicture')
                      : t('achievements.showOnPicture')}
                  </ThemedText>
                </Pressable>
              )}

              <Pressable style={styles.sheetClose} onPress={() => setOpenBadge(null)}>
                <ThemedText type="smallBold">{t('common.close')}</ThemedText>
              </Pressable>
            </ThemedView>
          )}
        </SheetRoot>
      </Modal>

      {/* One card per new badge or level. Never open together with the sheet
          above: iOS puts a second modal behind the first (see ios_two_modals). */}
      <Modal
        visible={celebrateKey !== null && openBadge === null}
        transparent
        animationType="fade"
        onRequestClose={closeCelebration}>
        <View style={styles.celebrateBackdrop}>
          <Confetti burst={celebrateIndex} />
          {(celebrateLevel || celebrateBadge) && (
            <ThemedView type="backgroundElement" style={styles.celebrateCard}>
              <View
                style={[
                  styles.celebrateGlyph,
                  { backgroundColor: celebrateBadge ? badgeMetal(celebrateBadge) : AMBER },
                ]}>
                <Ionicons
                  name={celebrateBadge ? BADGE_ICONS[celebrateBadge.id] : 'medal'}
                  size={36}
                  color="#201603"
                />
              </View>
              <ThemedText type="smallBold" style={styles.celebrateKind}>
                {celebrateBadge ? t('achievements.celebrateBadge') : t('achievements.celebrateLevel')}
              </ThemedText>
              <ThemedText type="subtitle" style={styles.celebrateName}>
                {celebrateBadge ? badgeLabel(t, celebrateBadge) : t(`achievements.level.${celebrateLevel}`)}
              </ThemedText>
              <ThemedText type="default" themeColor="textSecondary" style={styles.celebrateLine}>
                {celebrateBadge
                  ? t(`achievements.badge.${celebrateBadge.id}.need`)
                  : t('achievements.celebrateLevelLine', { level: t(`achievements.level.${celebrateLevel}`) })}
              </ThemedText>
              {celebrateBadge && (
                <ThemedText type="smallBold" style={styles.celebrateBonus}>
                  {t('achievements.bonus', { points: celebrateBadge.bonus })}
                </ThemedText>
              )}
              {celebrate.length > 1 && (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('achievements.celebrateOf', { n: celebrateIndex + 1, total: celebrate.length })}
                </ThemedText>
              )}
              {celebrateBadge && (
                <Pressable style={styles.pictureButton} onPress={() => togglePicture(celebrateBadge.key)}>
                  <ThemedText type="smallBold" style={styles.pictureButtonText}>
                    {onPicture.includes(celebrateBadge.key)
                      ? t('achievements.removeFromPicture')
                      : t('achievements.showOnPicture')}
                  </ThemedText>
                </Pressable>
              )}
              <Pressable style={styles.celebrateNext} onPress={closeCelebration}>
                <ThemedText type="smallBold" style={styles.celebrateNextText}>
                  {celebrateIndex + 1 < celebrate.length
                    ? t('achievements.celebrateNext')
                    : t('achievements.celebrateClose')}
                </ThemedText>
              </Pressable>
            </ThemedView>
          )}
        </View>
      </Modal>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  celebrateBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  celebrateCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: Spacing.three,
    padding: Spacing.four,
    alignItems: 'center',
    gap: Spacing.two,
    borderWidth: 1.5,
    borderColor: AMBER,
  },
  celebrateGlyph: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
  celebrateKind: { color: AMBER },
  celebrateName: { textAlign: 'center', fontSize: 24, lineHeight: 30 },
  celebrateLine: { textAlign: 'center' },
  celebrateBonus: { color: AMBER },
  celebrateNext: {
    marginTop: Spacing.two,
    alignSelf: 'stretch',
    alignItems: 'center',
    paddingVertical: Spacing.two,
    borderRadius: Spacing.two,
    backgroundColor: AMBER,
  },
  celebrateNextText: { color: '#201603' },
  pictureButton: {
    alignSelf: 'stretch',
    alignItems: 'center',
    paddingVertical: Spacing.two,
    borderRadius: Spacing.two,
    borderWidth: 1,
    borderColor: AMBER,
    marginTop: Spacing.two,
  },
  pictureButtonText: { color: AMBER },
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  content: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.four * 2,
    gap: Spacing.two,
  },
  spinner: { marginTop: Spacing.four },
  notice: {
    marginTop: Spacing.four,
    paddingHorizontal: Spacing.three,
    textAlign: 'center',
  },
  card: {
    borderRadius: Spacing.two,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  levelHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  medal: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: AMBER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelText: { flex: 1 },
  levelName: { fontSize: 16, lineHeight: 21 },
  pointsBlock: { alignItems: 'flex-end' },
  pointsValue: {
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '700',
    color: AMBER,
  },
  barTrack: {
    width: '100%',
    borderRadius: 99,
    overflow: 'hidden',
  },
  barFill: {
    borderRadius: 99,
    backgroundColor: AMBER,
  },
  sectionLabel: {
    marginTop: Spacing.two,
    fontSize: 15,
    lineHeight: 20,
  },
  nearRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  nearGlyph: {
    width: 28,
    height: 28,
    borderRadius: Spacing.one,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nearGrow: { flex: 1, gap: 4 },
  nearName: { fontWeight: '600' },
  nearNeed: { fontSize: 11, lineHeight: 15 },
  nearCount: { minWidth: 44, textAlign: 'right' },
  group: { gap: Spacing.one },
  groupLabel: { marginTop: Spacing.one },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  tile: {
    borderRadius: Spacing.two,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.one,
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  tilePressed: { opacity: 0.6 },
  disclosure: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.two,
    marginTop: Spacing.three,
  },
  levelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingVertical: Spacing.one + 2,
    paddingHorizontal: Spacing.one,
  },
  levelHeadRow: { borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: Spacing.half },
  levelCol: { flex: 1 },
  youAreHere: { color: AMBER, marginTop: 1 },
  sheet: {
    borderTopLeftRadius: Spacing.three,
    borderTopRightRadius: Spacing.three,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  sheetTitle: { flex: 1 },
  sheetNeed: { lineHeight: 21 },
  /* Same track the "closest to done" rows use, so one badge does not look
     like a different kind of thing in two places on one screen. */
  sheetBarTrack: { height: 6, borderRadius: 3, backgroundColor: 'rgba(127,127,127,0.25)', overflow: 'hidden' },
  sheetBarFill: { height: '100%', borderRadius: 3, backgroundColor: AMBER },
  sheetFoot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sheetClose: { alignSelf: 'flex-end', paddingVertical: Spacing.two, paddingHorizontal: Spacing.three },
  tileGlyph: {
    width: 30,
    height: 30,
    borderRadius: Spacing.one,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileName: {
    textAlign: 'center',
    fontSize: 11,
    lineHeight: 14,
  },
  tileMeta: { fontSize: 10, lineHeight: 13 },
  lineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  lineName: { flex: 1 },
  lineEach: { minWidth: 52, textAlign: 'right' },
  linePoints: { minWidth: 40, textAlign: 'right', color: AMBER },
  lineTotal: {
    borderTopWidth: 1,
    paddingTop: Spacing.two,
    marginTop: Spacing.one,
  },
  footnote: {
    marginTop: Spacing.two,
    fontSize: 12,
    lineHeight: 17,
  },
});
