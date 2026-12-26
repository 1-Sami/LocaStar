import type { LevelV2, Review, ReviewReply } from '@locastar/shared';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { WithSeal } from '@/components/seal';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';

import { SvgXml } from 'react-native-svg';

import { BADGE_ART } from './badge-art';
import { NORTH_STAR_MARK } from './title-art';
import { BadgeArt, LevelShield } from './badge-parts';
import { HeartIcon, MoreIcon, StarRow } from './icons';

/*
 * One review on a place or event page (mockup: Place, the review cards).
 *
 * Beside the name, the author's level as its shield alone; under it, the
 * badges they chose for their picture, overlapping a little (mockup). Badge
 * names from the old system are skipped: they have no picture any more.
 */

const AVATAR_COLORS = ['#723E5A', '#1E2947', '#3A5B50', '#594B26', '#69316B', '#623D21', '#214A5C'];
function avatarColorFor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function formatReviewDate(iso: string, language: string): string {
  return new Date(iso).toLocaleDateString(language === 'sv' ? 'sv-SE' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

type Props = {
  review: Review;
  reply: ReviewReply | undefined;
  organisationName: string | null;
  level: LevelV2 | null;
  onToggleLike: () => void;
  onMore: () => void;
  onOpenPhoto: (uri: string) => void;
};

export function ReviewArticle({ review, reply, organisationName, level, onToggleLike, onMore, onOpenPhoto }: Props) {
  const palette = usePalette();
  const { t, i18n } = useTranslation();
  const badges = review.author_badges.filter((b) => BADGE_ART[b]).slice(0, 3);

  return (
    <View style={[styles.card, { backgroundColor: palette.surfaceSubtle }]}>
      <View style={styles.head}>
        <WithSeal mark={review.author_mark} size={56}>
          {review.author_avatar_url ? (
            <Image source={{ uri: review.author_avatar_url }} style={styles.avatar} contentFit="cover" />
          ) : (
            <View style={[styles.avatar, { backgroundColor: avatarColorFor(review.user_id ?? review.id) }]}>
              <Text style={styles.initial}>{(review.author_name?.[0] ?? '?').toUpperCase()}</Text>
            </View>
          )}
        </WithSeal>
        <View style={styles.who}>
          <View style={styles.nameLine}>
            <Text numberOfLines={1} style={[styles.name, { color: palette.text }]}>
              {review.author_name ?? t('redesign.formerUser')}
            </Text>
            {review.user_id && level && (
              <View accessible accessibilityRole="image" accessibilityLabel={t('redesign.levelNamed', { name: t(`levels.l${level.number}`), count: level.number })}>
                <LevelShield number={level.number} size={23} />
              </View>
            )}
          </View>
          {(badges.length > 0 || level?.northStar) && (
            <View style={styles.badges} accessible accessibilityLabel={[level?.northStar ? t('redesign.northStar') : null, ...badges.map((b) => t(`badges.${b}.name`))].filter(Boolean).join(', ')}>
              {level?.northStar && (
                <View style={{ marginRight: 6 }}>
                  <SvgXml xml={NORTH_STAR_MARK} width={24} height={24} />
                </View>
              )}
              {badges.map((b, i) => (
                <View key={b} style={[styles.badgeRing, { borderColor: palette.surfaceSubtle, marginLeft: i ? -5 : 0 }]}>
                  <BadgeArt id={b} size={20} />
                </View>
              ))}
            </View>
          )}
        </View>
      </View>

      <View style={styles.meta}>
        <StarRow rating={review.rating} size={16} color={palette.accent} />
        <Text style={[styles.date, { color: palette.textMuted }]}>{formatReviewDate(review.created_at, i18n.language)}</Text>
      </View>

      {(review.title || review.body) && (
        <View style={{ gap: 3 }}>
          {review.title ? <Text style={[styles.title, { color: palette.text }]}>{review.title}</Text> : null}
          {review.body ? <Text style={[styles.body, { color: palette.text }]}>{review.body}</Text> : null}
        </View>
      )}

      {review.photos.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {review.photos.map((uri) => (
            <Pressable key={uri} onPress={() => onOpenPhoto(uri)} accessibilityRole="imagebutton" accessibilityLabel={t('redesign.reviewPhoto')}>
              <Image source={{ uri }} style={styles.photo} contentFit="cover" />
            </Pressable>
          ))}
        </ScrollView>
      )}

      {reply && (
        <View style={[styles.reply, { borderLeftColor: palette.teal }]}>
          <Text style={[styles.replyWho, { color: palette.tealBright }]}>
            {t('location.replyFrom', { name: reply.organisation?.name ?? organisationName ?? '' })}
          </Text>
          <Text style={[styles.body, { color: palette.text }]}>{reply.body}</Text>
          <Text style={[styles.date, { color: palette.textMuted }]}>{formatReviewDate(reply.updated_at, i18n.language)}</Text>
        </View>
      )}

      <Pressable
        onPress={onToggleLike}
        accessibilityRole="button"
        accessibilityLabel={t('redesign.likeReview')}
        accessibilityState={{ selected: review.likedByMe }}
        style={styles.like}>
        <HeartIcon color={review.likedByMe ? palette.like : palette.textMuted} filled={review.likedByMe} size={20} />
        <Text style={[styles.likeCount, { color: review.likedByMe ? palette.like : palette.textMuted }]}>{review.likeCount}</Text>
      </Pressable>

      <Pressable onPress={onMore} accessibilityRole="button" accessibilityLabel={t('redesign.more')} style={styles.more}>
        <MoreIcon color={palette.textMuted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingTop: 14, paddingHorizontal: 16, paddingBottom: 12, borderRadius: 16, gap: 11 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingRight: 36 },
  avatar: { width: 56, height: 56, borderRadius: 13, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  initial: { color: '#FFFFFF', fontSize: 23, fontFamily: Fonts.bold },
  who: { flex: 1, minWidth: 0, gap: 4 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 27 },
  badges: { flexDirection: 'row', alignItems: 'center', marginTop: -2 },
  badgeRing: { borderWidth: 1.5, borderRadius: 12 },
  name: { flexShrink: 1, fontSize: 16, lineHeight: 22, fontFamily: Fonts.semibold },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  date: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  title: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.bold },
  body: { fontSize: 15, lineHeight: 22, fontFamily: Fonts.regular },
  photo: { width: 92, height: 92, borderRadius: 13 },
  reply: { borderLeftWidth: 3, paddingVertical: 1, paddingLeft: 13, gap: 4 },
  replyWho: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.bold },
  like: { alignSelf: 'flex-start', height: 40, marginTop: -4, marginBottom: -8, marginLeft: -2, flexDirection: 'row', alignItems: 'center', gap: 7 },
  likeCount: { fontSize: 14, fontFamily: Fonts.semibold },
  more: { position: 'absolute', right: 4, top: 4, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
