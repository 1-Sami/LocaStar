import { CategoryColors } from '@locastar/shared';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { categoryLabel } from '@/lib/categories';
import { formatDistance } from '@/lib/distance';
import type { CardLocation } from '@/types/location';
import { SmallPhoto } from '@/components/small-photo';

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

/** The lighter tint of a tile colour, as the mockup gives it (Main's TINT, Search's CAT). */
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
  // From the Search mockup's list.
  '#496A35': '#9CC47F',
  '#415A88': '#8FAEE6',
  '#6B2D1B': '#DE8F74',
  '#3F5A56': '#83B8B0',
  '#33363B': '#A6ABB4',
  '#5C4A2E': '#CBAE80',
};

export function tileColor(slug: string): string {
  return CategoryColors[slug] ?? FALLBACK_COLOR;
}

/*
 * The lighter twin of a category colour: the outline of a result card and the
 * dot in the filter list on dark, the big Top 10 numbers. The mockup gives a
 * handful exactly (RANK_TINT); the rest follow the rule those share — same hue,
 * at least 42 % saturation, lightness 64 % — so a category added later still
 * gets one.
 */
export function categoryTint(slug: string): string {
  const base = tileColor(slug);
  const exact = RANK_TINT[base];
  if (exact) return exact;
  const n = parseInt(base.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  h = (h * 60 + 360) % 360;
  return hsl(h, Math.max(s, 0.42), 0.64);
}

function hsl(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const hex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return "#" + hex(r) + hex(g) + hex(b);
}

export function rankTint(slug: string): string {
  return categoryTint(slug);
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
  // No category means a private event (they are added without one, owner 12-17);
  // the fallback was the English word "Other" in a Swedish app.
  const type =
    location.categorySlug === 'default'
      ? location.kind === 'activity'
        ? t('common.private')
        : t('categories.other')
      : categoryLabel(t, location.categorySlug, location.categoryLabel);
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
            <SmallPhoto uri={location.imageUrl} style={styles.photo} contentFit="cover" />
          ) : (
            <View style={[styles.photo, { backgroundColor: 'rgba(0,0,0,0.25)' }]} />
          )}
          <View style={[styles.type, { backgroundColor: color }]}>
            {/* "Offentlig konst" only just misses beside the bookmark; shrink a little before cutting. */}
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.typeText}>
              {type}
            </Text>
          </View>
        </View>
        <View style={styles.body}>
          {/* Two lines, as in the mockup: one cut most Swedish names short. */}
          <Text numberOfLines={2} style={styles.name}>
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
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.noReviews}>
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
