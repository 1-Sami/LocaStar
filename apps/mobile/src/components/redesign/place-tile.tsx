import { CategoryColors } from '@locastar/shared';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { categoryLabel } from '@/lib/categories';
import { formatDistance } from '@/lib/distance';
import type { CardLocation } from '@/types/location';

import { BookmarkIcon, StarIcon } from './icons';

/*
 * The small coloured tile of Home's rows (mockup: Main, "Events", "My
 * bookmarks", "Popular near you", the seasonal rows, Top 10).
 *
 * The tile takes its category's colour, the one the app already gives every
 * category (packages/shared categoryColors.ts), so a row reads by type at a
 * glance. Text on it is always white: every category colour is dark enough.
 */

const FALLBACK_COLOR = '#33363B';
export const TILE_WIDTH = 138;

/** The lighter tint of a tile colour, for Top 10's big numbers on black (mockup's TINT). */
const RANK_TINT: Record<string, string> = {
  '#69316B': '#C980CB',
  '#723E5A': '#CD84AB',
  '#3A5B50': '#6EC4A7',
  '#594B26': '#C4AC6E',
  '#581821': '#DC7F8C',
  '#723E1C': '#D78C5B',
  '#1E2947': '#889ACE',
  '#214A5C': '#69ACC9',
  '#835C2A': '#CD9F65',
  '#623D21': '#CB9468',
};

export function tileColor(slug: string): string {
  return CategoryColors[slug] ?? FALLBACK_COLOR;
}

export function rankTint(slug: string, fallback: string): string {
  return RANK_TINT[tileColor(slug)] ?? fallback;
}

type Props = {
  location: CardLocation;
  bookmarked: boolean;
  onPress: () => void;
  onToggleBookmark: () => void;
};

export function PlaceTile({ location, bookmarked, onPress, onToggleBookmark }: Props) {
  const palette = usePalette();
  const { t } = useTranslation();
  const color = tileColor(location.categorySlug);
  const type = categoryLabel(t, location.categorySlug, location.categoryLabel);
  const distance = formatDistance(location.distanceM);
  const where = distance
    ? t('location.distanceAway', { distance })
    : (location.address ?? location.city ?? '');

  // The bookmark sits beside the tile rather than inside it: a button inside a
  // button is one control to a screen reader, and on the web it is invalid.
  return (
    <View style={[styles.tile, { backgroundColor: color }]}>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={location.name} style={styles.press}>
        <View style={styles.photoBox}>
          {location.imageUrl ? (
            <Image source={{ uri: location.imageUrl }} style={styles.photo} contentFit="cover" />
          ) : (
            <View style={[styles.photo, { backgroundColor: 'rgba(0,0,0,0.25)' }]} />
          )}
          <View style={[styles.type, { backgroundColor: color }]}>
            <Text numberOfLines={1} style={styles.typeText}>
              {type}
            </Text>
          </View>
        </View>
        <View style={styles.body}>
          <Text numberOfLines={1} style={styles.name}>
            {location.name}
          </Text>
          {location.reviewCount > 0 ? (
            <View style={styles.ratingRow}>
              <StarIcon color={palette.accent} />
              <Text style={styles.rating}>{location.rating.toFixed(1)}</Text>
              <Text style={styles.count}>({location.reviewCount})</Text>
            </View>
          ) : (
            // One line, so every tile in a row is the same height in Swedish too.
            <Text numberOfLines={1} style={styles.noReviews}>
              {t('redesign.noReviewsYet')}
            </Text>
          )}
          <Text numberOfLines={1} style={styles.where}>
            {where}
          </Text>
        </View>
      </Pressable>
      <Pressable
        onPress={onToggleBookmark}
        accessibilityRole="button"
        accessibilityLabel={t('redesign.bookmark')}
        accessibilityState={{ selected: bookmarked }}
        hitSlop={6}
        style={styles.bookmarkHit}>
        <View style={styles.bookmarkDisc}>
          <BookmarkIcon color="#FFFFFF" filled={bookmarked} fillColor={palette.accent} />
        </View>
      </Pressable>
    </View>
  );
}


const styles = StyleSheet.create({
  tile: {
    width: TILE_WIDTH,
    paddingTop: 5,
    paddingHorizontal: 5,
    paddingBottom: 12,
    borderRadius: 12,
  },
  press: { gap: 9 },
  photoBox: { height: 128 },
  photo: { width: '100%', height: '100%', borderRadius: 8 },
  type: {
    position: 'absolute',
    left: 5,
    top: 5,
    maxWidth: 78,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  typeText: { color: '#FFFFFF', fontSize: 11, lineHeight: 15, fontFamily: Fonts.medium },
  bookmarkHit: {
    position: 'absolute',
    right: 1,
    top: 1,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookmarkDisc: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(20,22,26,0.62)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { paddingHorizontal: 4, gap: 5 },
  name: { color: '#FFFFFF', fontSize: 14, lineHeight: 19, fontFamily: Fonts.semibold },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  rating: { color: '#FFFFFF', fontSize: 13, lineHeight: 17, fontFamily: Fonts.bold },
  count: { color: 'rgba(255,255,255,0.85)', fontSize: 13, lineHeight: 17, fontFamily: Fonts.regular },
  noReviews: { color: '#FFFFFF', fontSize: 13, lineHeight: 17, fontFamily: Fonts.medium },
  where: { color: 'rgba(255,255,255,0.85)', fontSize: 12, lineHeight: 16, fontFamily: Fonts.regular },
});
