import type { LevelV2, PublicMark, Review, ReviewReply } from '@locastar/shared';
import { Image } from '@/components/media-image';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Seal } from '@/components/seal';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { SmallPhoto } from '@/components/small-photo';

import { SvgXml } from 'react-native-svg';

import { BADGE_ART } from './badge-art';
import { NORTH_STAR_MARK } from './title-art';
import { BadgeArt, LevelShield } from './badge-parts';
import { HeartIcon, MoreIcon, StarRow } from './icons';
import { Sheet } from './sheet';

/*
 * One review on a place or event page (mockup: Place, the review cards).
 *
 * Beside the name, the author's level as its shield alone; under it, the
 * badges they chose for their picture. Badge names from the old system are
 * skipped: they have no picture any more.
 *
 * The picture has no ring here, only the seal in its corner (mockup: Place).
 * The shared WithSeal drew a round ring round a square picture, which looked
 * wrong (owner, 12-26). Seal, level and every badge open the same small sheet
 * saying what they are; before, only the seal did.
 */

type Info = { art: ReactNode; title: string; text: string };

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
  const [info, setInfo] = useState<Info | null>(null);
  const mark: PublicMark | null = review.author_mark ?? null;

  return (
    <View style={[styles.card, { backgroundColor: palette.surfaceSubtle }]}>
      <View style={styles.head}>
        <View style={styles.avatarBox}>
          {review.author_avatar_url ? (
            <Image source={{ uri: review.author_avatar_url }} style={styles.avatar} contentFit="cover" />
          ) : (
            <View style={[styles.avatar, { backgroundColor: avatarColorFor(review.user_id ?? review.id) }]}>
              <Text style={styles.initial}>{(review.author_name?.[0] ?? '?').toUpperCase()}</Text>
            </View>
          )}
          {mark && (
            <Pressable
              onPress={() => setInfo({ art: <Seal mark={mark} size={64} />, title: t(`seal.${mark}Title`), text: t(`seal.${mark}Body`) })}
              accessibilityRole="button"
              accessibilityLabel={t(`seal.${mark}Title`)}
              hitSlop={8}
              style={styles.seal}>
              <Seal mark={mark} size={22} />
            </Pressable>
          )}
        </View>
        <View style={styles.who}>
          <View style={styles.nameLine}>
            <Text numberOfLines={1} style={[styles.name, { color: palette.text }]}>
              {review.author_name ?? t('redesign.formerUser')}
            </Text>
            {review.user_id && level && (
              <Pressable
                onPress={() =>
                  setInfo({
                    art: <LevelShield number={level.number} size={68} />,
                    title: t(`levels.l${level.number}`),
                    text: t('redesign.levelNof10', { count: level.number }),
                  })
                }
                accessibilityRole="button"
                accessibilityLabel={t('redesign.levelNamed', { name: t(`levels.l${level.number}`), count: level.number })}
                style={styles.tapArt}>
                <LevelShield number={level.number} size={23} />
              </Pressable>
            )}
          </View>
          {(badges.length > 0 || level?.northStar) && (
            <View style={styles.badges}>
              {level?.northStar && (
                <Pressable
                  onPress={() =>
                    setInfo({
                      art: <SvgXml xml={NORTH_STAR_MARK} width={68} height={68} />,
                      title: t('redesign.northStar'),
                      text: t('redesign.collectAll'),
                    })
                  }
                  accessibilityRole="button"
                  accessibilityLabel={t('redesign.northStar')}
                  style={[styles.tapArt, { marginRight: 6 }]}>
                  <SvgXml xml={NORTH_STAR_MARK} width={24} height={24} />
                </Pressable>
              )}
              {/* Side by side, as in the mockup; each one its own tap. */}
              {badges.map((b) => (
                <Pressable
                  key={b}
                  onPress={() => setInfo({ art: <BadgeArt id={b} size={72} />, title: t(`badges.${b}.name`), text: t(`badges.${b}.desc`) })}
                  accessibilityRole="button"
                  accessibilityLabel={t(`badges.${b}.name`)}
                  style={styles.tapArt}>
                  <BadgeArt id={b} size={20} />
                </Pressable>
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
              <SmallPhoto uri={uri} style={styles.photo} contentFit="cover" />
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

      {/* What a seal, level or badge means (mockup: Place, the badge sheet). */}
      <Sheet
        visible={info !== null}
        onClose={() => setInfo(null)}
        title={info?.title ?? ''}
        header={
          info ? (
            <View style={styles.infoRow}>
              <View style={styles.infoArt}>{info.art}</View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text accessibilityRole="header" style={[styles.infoTitle, { color: palette.text }]}>
                  {info.title}
                </Text>
                <Text style={[styles.infoText, { color: palette.textMuted }]}>{info.text}</Text>
              </View>
            </View>
          ) : null
        }>
        {null}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingTop: 14, paddingHorizontal: 16, paddingBottom: 12, borderRadius: 16, gap: 11 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingRight: 36 },
  avatarBox: { width: 56, height: 56 },
  avatar: { width: 56, height: 56, borderRadius: 13, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  seal: { position: 'absolute', right: -5, bottom: -5 },
  tapArt: { height: 32, justifyContent: 'center' },
  infoRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 15 },
  infoArt: { minWidth: 72, alignItems: 'center' },
  infoTitle: { fontSize: 20, lineHeight: 26, fontFamily: Fonts.bold, letterSpacing: -0.2 },
  infoText: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  initial: { color: '#FFFFFF', fontSize: 23, fontFamily: Fonts.bold },
  who: { flex: 1, minWidth: 0, gap: 4 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 27 },
  badges: { flexDirection: 'row', alignItems: 'center', marginTop: -4 },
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
