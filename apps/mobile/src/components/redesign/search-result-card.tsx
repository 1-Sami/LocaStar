import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { categoryLabel } from '@/lib/categories';
import { openDirections } from '@/lib/directions';
import { formatDistance } from '@/lib/distance';
import { useThemeMode } from '@/lib/theme-mode-context';
import type { CardLocation } from '@/types/location';
import { SmallPhoto } from '@/components/small-photo';

import { BookmarkIcon, DirectionsIcon, HeartIcon, StarIcon, StarOutlineIcon } from './icons';
import { categoryTint, tileColor } from './place-tile';

/*
 * One result in Search (mockup: Search). The outline takes the category's
 * colour — its lighter twin on dark, the colour itself on light — so a list of
 * mixed results still reads by type.
 *
 * Like, bookmark and Directions sit beside the card's press area, not inside
 * it: a button inside a button is one control to a screen reader.
 */

type Props = {
  location: CardLocation;
  liked: boolean;
  bookmarked: boolean;
  onPress: () => void;
  onToggleLike: () => void;
  onToggleBookmark: () => void;
};

/** "Snösätravägen, 124 57 Stockholm" → street and the rest, as the mockup shows them on two lines. */
function splitAddress(address: string | null, city: string | null): { street: string | null; town: string | null } {
  if (!address) return { street: null, town: city };
  const comma = address.indexOf(',');
  if (comma === -1) return { street: address, town: city };
  return { street: address.slice(0, comma).trim(), town: address.slice(comma + 1).trim() || city };
}

export function SearchResultCard({ location, liked, bookmarked, onPress, onToggleLike, onToggleBookmark }: Props) {
  const palette = usePalette();
  const { resolvedScheme } = useThemeMode();
  const { t } = useTranslation();
  const line = resolvedScheme === 'dark' ? categoryTint(location.categorySlug) : tileColor(location.categorySlug);
  const { street, town } = splitAddress(location.address, location.city);
  const showStreet = Boolean(street) && street !== location.name;
  const distance = formatDistance(location.distanceM);
  const rated = location.reviewCount > 0;

  return (
    <View style={[styles.card, { borderColor: line, backgroundColor: palette.surface }]}>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={location.name} style={styles.press}>
        <View style={styles.photoBox}>
          {location.imageUrl ? (
            <SmallPhoto uri={location.imageUrl} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: tileColor(location.categorySlug) }]} />
          )}
          <View style={[styles.type, { backgroundColor: tileColor(location.categorySlug) }]}>
            <Text numberOfLines={1} style={styles.typeText}>
              {categoryLabel(t, location.categorySlug, location.categoryLabel)}
            </Text>
          </View>
        </View>
        <View style={styles.body}>
          <Text numberOfLines={2} style={[styles.name, { color: palette.text }]}>
            {location.name}
          </Text>
          <View style={styles.ratingRow}>
            {rated ? <StarIcon color={palette.accent} size={15} /> : <StarOutlineIcon color={palette.textMuted} />}
            <Text
              style={[
                styles.rating,
                { color: rated ? palette.text : palette.textMuted, fontFamily: rated ? Fonts.bold : Fonts.regular },
              ]}>
              {rated ? location.rating.toFixed(1) : t('redesign.notRatedYet')}
            </Text>
            {rated && <Text style={[styles.rating, { color: palette.textMuted }]}>({location.reviewCount})</Text>}
          </View>
          {showStreet && (
            <Text numberOfLines={2} style={[styles.meta, { color: palette.textMuted, marginTop: 3 }]}>
              {street}
            </Text>
          )}
          {town ? (
            <Text numberOfLines={1} style={[styles.meta, { color: palette.textMuted, marginTop: showStreet ? 0 : 3 }]}>
              {town}
            </Text>
          ) : null}
          <View style={styles.bottomRow}>
            <Text style={[styles.distance, { color: palette.text }]}>{distance ?? ''}</Text>
          </View>
        </View>
      </Pressable>
      <Pressable
        onPress={() => openDirections(location.coords, location.name)}
        accessibilityRole="button"
        accessibilityLabel={t('redesign.directionsTo', { place: location.name })}
        hitSlop={6}
        style={styles.directions}>
        <DirectionsIcon color={palette.tealBright} />
        <Text style={[styles.directionsText, { color: palette.tealBright }]}>{t('components.directions')}</Text>
      </Pressable>
      <View style={styles.actions}>
        <Pressable
          onPress={onToggleLike}
          accessibilityRole="button"
          accessibilityLabel={t('redesign.like')}
          accessibilityState={{ selected: liked }}
          style={styles.action}>
          <HeartIcon color={liked ? palette.like : palette.text} size={20} filled={liked} />
        </Pressable>
        <Pressable
          onPress={onToggleBookmark}
          accessibilityRole="button"
          accessibilityLabel={t('redesign.bookmark')}
          accessibilityState={{ selected: bookmarked }}
          style={styles.action}>
          <BookmarkIcon color={bookmarked ? palette.accent : palette.text} size={20} filled={bookmarked} fillColor={palette.accent} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { minHeight: 112, borderRadius: 16, overflow: 'hidden', borderWidth: 1.5 },
  press: { flexDirection: 'row', flex: 1 },
  photoBox: { width: 112 },
  type: {
    position: 'absolute',
    left: 6,
    top: 6,
    maxWidth: 100,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  typeText: { color: '#FFFFFF', fontSize: 11, lineHeight: 15, fontFamily: Fonts.medium },
  body: { flex: 1, minWidth: 0, paddingTop: 10, paddingRight: 12, paddingLeft: 13 },
  name: { paddingRight: 62, fontSize: 16, lineHeight: 21, fontFamily: Fonts.bold, letterSpacing: -0.16 },
  ratingRow: { marginTop: 3, flexDirection: 'row', alignItems: 'center', gap: 5 },
  rating: { fontSize: 13, lineHeight: 18 },
  meta: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  bottomRow: {
    marginTop: 'auto',
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  distance: { fontSize: 14, fontFamily: Fonts.medium },
  directions: { position: 'absolute', right: 12, bottom: 0, height: 36, flexDirection: 'row', alignItems: 'center', gap: 6 },
  directionsText: { fontSize: 14, fontFamily: Fonts.semibold },
  actions: { position: 'absolute', right: 4, top: 0, flexDirection: 'row' },
  action: { width: 34, height: 42, alignItems: 'center', justifyContent: 'center' },
});
