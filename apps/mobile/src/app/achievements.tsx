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
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Confetti } from '@/components/confetti';
import { LinearGradient } from 'expo-linear-gradient';
import { SvgXml } from 'react-native-svg';

import { LEVEL_ART } from '@/components/redesign/badge-art';
import { BadgeArt, LevelShield } from '@/components/redesign/badge-parts';
import { AMBASSADOR_BANNER, NORTH_STAR_BANNER } from '@/components/redesign/title-art';
import { ChevronDownIcon, ChevronUpIcon, CloseIcon } from '@/components/redesign/icons';
import { Sheet, SheetButton, useSheetHandoff } from '@/components/redesign/sheet';
import { Toast } from '@/components/redesign/toast';
import { Seal } from '@/components/seal';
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
        <Stack.Screen options={{ headerTitle: t('redesign.badges') }} />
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
    <Pressable key={b.id} onPress={() => setOpen(b)} accessibilityRole="button" accessibilityLabel={name(b.id)} style={styles.tile}>
      <BadgeArt id={b.id} size={64} earned={b.earned} />
      <Text style={[styles.tileName, { color: b.earned ? palette.text : palette.textMuted }]} numberOfLines={2}>
        {name(b.id)}
      </Text>
      <Text style={[styles.tileCount, { color: b.earned ? palette.tealBright : palette.textMuted }]}>
        {b.earned ? t('redesign.done') : `${b.current} / ${b.goal}`}
      </Text>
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
      <Stack.Screen options={{ headerTitle: t('redesign.badges') }} />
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
          <View style={[styles.card, styles.levelCard, { backgroundColor: palette.surface }]}>
            <LevelShield number={level.number} size={58} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={[styles.levelName, { color: palette.accentText }]}>{levelName(level.number)}</Text>
              <Text style={[styles.small, { color: palette.textMuted }]}>
                {t('redesign.levelN', { count: level.number })} · {t('redesign.pointsN', { count: data.points })}
              </Text>
              {bar(level.fraction)}
              <Text style={[styles.small, { color: palette.textMuted }]}>
                {level.next ? t('redesign.pointsToLevel', { count: level.pointsToNext, level: levelName(level.next.number) }) : t('redesign.highestLevel')}
              </Text>
            </View>
          </View>

          {/* On your picture ------------------------------------------------------ */}
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>{t('redesign.onYourPicture')}</Text>
            <View style={styles.slots}>
              {[0, 1, 2].map((i) => {
                const b = featured[i];
                return b ? (
                  <View key={b.id} style={[styles.slot, { backgroundColor: palette.surface }]}>
                    <BadgeArt id={b.id} size={52} />
                    <Text style={[styles.slotName, { color: palette.text }]} numberOfLines={2}>
                      {name(b.id)}
                    </Text>
                    <Pressable
                      onPress={() => void saveChosen(chosen.filter((x) => x !== b.id))}
                      accessibilityRole="button"
                      accessibilityLabel={t('redesign.removeFromPicture')}>
                      <Text style={[styles.link, { color: palette.tealBright }]}>{t('common.remove')}</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Pressable
                    key={`empty${i}`}
                    onPress={() => setChoosing(true)}
                    accessibilityRole="button"
                    style={[styles.slot, styles.slotEmpty, { borderColor: palette.textMuted }]}>
                    <Text style={[styles.link, { color: palette.text }]}>+ {t('redesign.choose')}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {tab === 'all' ? (
            <>
              {data.closest.length > 0 && (
                <View style={styles.section}>
                  <Text style={[styles.sectionTitle, { color: palette.text }]}>{t('redesign.closestToFinish')}</Text>
                  <View style={[styles.card, { backgroundColor: palette.surface, paddingVertical: 4 }]}>
                    {data.closest.map((b, i) => (
                      <Pressable
                        key={b.id}
                        onPress={() => setOpen(b)}
                        accessibilityRole="button"
                        style={[styles.nearRow, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                        <BadgeArt id={b.id} size={46} earned={false} />
                        <View style={{ flex: 1, gap: 3 }}>
                          <View style={styles.nearHead}>
                            <Text style={[styles.nearName, { color: palette.text }]}>{name(b.id)}</Text>
                            <Text style={[styles.small, { color: palette.textMuted }]}>
                              {b.current} / {b.goal}
                            </Text>
                          </View>
                          {bar(b.current / b.goal, palette.tealBright)}
                          <Text style={[styles.small, { color: palette.textMuted }]}>{todoText(b)}</Text>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}

              <Text style={[styles.count, { color: palette.textMuted }]}>{t('redesign.nOf37', { count: data.earnedCount })}</Text>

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
                  <Text style={[styles.sectionTitle, { color: palette.text }]}>{t(GROUP_TITLE[g])}</Text>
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
      <Sheet visible={open !== null} onClose={() => setOpen(null)} title={open ? name(open.id) : ''} onDismissed={handoff.onDismissed}>
        {open && (
          <View style={{ alignItems: 'center', gap: 10 }}>
            <BadgeArt id={open.id} size={120} earned={open.earned} />
            <Text style={[styles.body, styles.center, { color: palette.text }]}>{t(`badges.${open.id}.desc`)}</Text>
            <Text style={[styles.bodyStrong, { color: open.earned ? palette.tealBright : palette.textMuted }]}>
              {open.earned ? t('redesign.done') : t('redesign.nOfM', { count: open.current, total: open.goal })} · {t('redesign.plusPoints', { count: open.points })}
            </Text>
            {!open.earned && (
              <>
                <View style={{ alignSelf: 'stretch' }}>{bar(open.current / open.goal, palette.tealBright)}</View>
                <Text style={[styles.small, { color: palette.textMuted }]}>{todoText(open)}</Text>
              </>
            )}
            {open.earned && (
              <View style={{ alignSelf: 'stretch', marginTop: 6 }}>
                {chosen.includes(open.id) ? (
                  <SheetButton
                    tone="quiet"
                    label={t('redesign.removeFromPicture')}
                    onPress={() => {
                      const b = open;
                      setOpen(null);
                      void saveChosen(chosen.filter((x) => x !== b.id));
                    }}
                  />
                ) : (
                  <SheetButton
                    label={t('redesign.showOnPicture')}
                    onPress={() => {
                      const b = open;
                      if (chosen.length < 3) {
                        setOpen(null);
                        void saveChosen([...chosen, b.id]);
                      } else {
                        handoff.handOff(() => setOpen(null), () => setSwapping(b));
                      }
                    }}
                  />
                )}
              </View>
            )}
          </View>
        )}
      </Sheet>

      {/* Choose a badge for an empty slot ------------------------------------------------- */}
      <Sheet visible={choosing} onClose={() => setChoosing(false)} title={t('redesign.chooseBadge')}>
        <View style={styles.grid}>
          {earned
            .filter((b) => !chosen.includes(b.id))
            .map((b) => (
              <Pressable
                key={b.id}
                onPress={() => {
                  setChoosing(false);
                  void saveChosen([...chosen, b.id]);
                }}
                accessibilityRole="button"
                style={styles.tile}>
                <BadgeArt id={b.id} size={56} />
                <Text style={[styles.tileName, { color: palette.text }]} numberOfLines={2}>
                  {name(b.id)}
                </Text>
              </Pressable>
            ))}
        </View>
        {earned.length === 0 && <Text style={[styles.body, { color: palette.textMuted }]}>{t('redesign.noBadgesYet')}</Text>}
      </Sheet>

      {/* Replace one of three --------------------------------------------------------------- */}
      <Sheet visible={swapping !== null} onClose={() => setSwapping(null)} title={t('redesign.whichToReplace')}>
        {featured.map((b, i) => (
          <Pressable
            key={b.id}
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
            style={[styles.swapRow, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
            <BadgeArt id={b.id} size={44} />
            <Text style={[styles.nearName, { color: palette.text, flex: 1 }]}>{name(b.id)}</Text>
          </Pressable>
        ))}
      </Sheet>

      {/* New since last time ----------------------------------------------------------------- */}
      <Modal visible={current !== null && open === null} transparent animationType="fade" onRequestClose={doneCelebrating}>
        <View style={[styles.celebrateBackdrop, { backgroundColor: palette.dialogScrim }]}>
          <Confetti burst={celebrate.length} />
          <View style={[styles.celebrateCard, { backgroundColor: palette.dialog }]}>
            <Pressable onPress={doneCelebrating} accessibilityRole="button" accessibilityLabel={t('redesign.close')} style={styles.celebrateClose}>
              <CloseIcon color={palette.textMuted} size={20} />
            </Pressable>
            {current === 'northStar' ? (
              <>
                <Seal mark="staff" size={96} />
                <Text style={[styles.celebrateTitle, { color: palette.text }]}>{t('redesign.youAreNorthStar')}</Text>
                <Text style={[styles.body, styles.center, { color: palette.textMuted }]}>{t('redesign.collectedAll')}</Text>
                <Text style={[styles.body, styles.center, { color: palette.textMuted }]}>{t('redesign.veryFew')}</Text>
              </>
            ) : current?.startsWith('level:') ? (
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
  content: { padding: 16, gap: 18, paddingBottom: 32 },
  segment: { flexDirection: 'row', borderRadius: 12, padding: 3, gap: 3 },
  segmentItem: { flex: 1, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  segmentText: { fontSize: 14, fontFamily: Fonts.semibold },
  card: { borderRadius: 18, padding: 16 },
  levelCard: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  levelName: { fontSize: 18, lineHeight: 24, fontFamily: Fonts.bold },
  bar: { height: 6, borderRadius: 3, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3 },
  section: { gap: 10 },
  sectionTitle: { fontSize: 17, lineHeight: 24, fontFamily: Fonts.bold },
  slots: { flexDirection: 'row', gap: 10 },
  slot: { flex: 1, minHeight: 138, borderRadius: 16, padding: 10, alignItems: 'center', justifyContent: 'center', gap: 6 },
  slotEmpty: { borderWidth: 1.5, borderStyle: 'dashed' },
  slotName: { fontSize: 13, lineHeight: 17, fontFamily: Fonts.semibold, textAlign: 'center' },
  link: { fontSize: 14, fontFamily: Fonts.semibold },
  nearRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderTopWidth: 1 },
  nearHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  nearName: { fontSize: 15, fontFamily: Fonts.semibold },
  count: { fontSize: 14, fontFamily: Fonts.semibold },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 20, borderWidth: 1.5, paddingVertical: 12, paddingLeft: 6, paddingRight: 16, overflow: 'hidden' },
  bannerLocked: { borderStyle: 'dashed' },
  bannerTitle: { fontSize: 18, lineHeight: 24, fontFamily: Fonts.bold },
  bannerBarRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 5 },
  levelGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 20, paddingTop: 20, paddingBottom: 18, paddingHorizontal: 8 },
  levelCell: { width: '33.33%', alignItems: 'center', gap: 9, paddingHorizontal: 2 },
  levelCellName: { fontSize: 13, lineHeight: 17, fontFamily: Fonts.semibold, textAlign: 'center' },
  levelCellNote: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.semibold, textAlign: 'center', marginTop: -8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 16 },
  tile: { width: '33.33%', alignItems: 'center', gap: 5, paddingHorizontal: 4 },
  tileName: { fontSize: 13, lineHeight: 17, fontFamily: Fonts.semibold, textAlign: 'center' },
  tileCount: { fontSize: 12, fontFamily: Fonts.regular },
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
