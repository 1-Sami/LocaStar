import type { PublicList } from '@locastar/shared';
import { Image } from '@/components/media-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { categoryLabel } from '@/lib/categories';
import { formatDistance } from '@/lib/distance';
import type { CardLocation } from '@/types/location';
import { SmallPhoto } from '@/components/small-photo';

import { BookmarkIcon, HeartIcon, PinIcon, StarIcon, TrophyIcon } from './icons';
import { tileColor } from './place-tile';

/*
 * The pieces of the redesigned Home that are not the small tile: the section
 * header, the big photo card at the top and the list card. Sizes and colours
 * are the mockup's (Main.dc.html).
 */

export function SectionHeader({
  title,
  actionLabel,
  onAction,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const palette = usePalette();
  return (
    <View style={styles.sectionHeader}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: palette.text }]}>
        {title}
      </Text>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} accessibilityRole="link" hitSlop={8}>
          <Text style={[styles.sectionAction, { color: palette.text }]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function FilterChip({ label, onPress }: { label: string; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={[styles.chip, { backgroundColor: palette.surfaceSubtle, borderColor: palette.border }]}>
      <Text style={[styles.chipText, { color: palette.text }]}>{label}</Text>
    </Pressable>
  );
}

export const HERO_WIDTH = 340;

/**
 * The big card. Only the admin's chosen pick says "Pick of the week" (or "Ad"
 * when it is paid); the cards after it are the best-rated places near you.
 */
export function HeroCard({
  location,
  label,
  bookmarked,
  onOpen,
  onToggleBookmark,
}: {
  location: CardLocation;
  label: 'pick' | 'ad' | null;
  bookmarked: boolean;
  onOpen: () => void;
  onToggleBookmark: () => void;
}) {
  const palette = usePalette();
  const { t } = useTranslation();
  const distance = formatDistance(location.distanceM);
  const meta = [
    location.reviewCount > 0 ? `(${location.reviewCount})` : null,
    distance,
    location.address,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={[styles.hero, { backgroundColor: '#14181C' }]}>
      {location.imageUrl && (
        <Image source={{ uri: location.imageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
      )}
      <LinearGradient
        colors={['rgba(6,10,12,0)', 'rgba(6,10,12,0.72)', 'rgba(6,10,12,0.93)']}
        locations={[0, 0.36, 1]}
        style={styles.heroShade}
      />
      <View style={[styles.heroType, { backgroundColor: tileColor(location.categorySlug) }]}>
        <Text style={styles.heroTypeText}>{categoryLabel(t, location.categorySlug, location.categoryLabel)}</Text>
      </View>
      <View style={styles.heroBottom}>
        <View style={{ gap: 7 }}>
          {label && (
            <View style={styles.pickRow}>
              <TrophyIcon color="#F0BC5E" />
              <Text style={styles.pickText}>
                {label === 'ad' ? t('redesign.ad') : t('redesign.pickOfTheWeek')}
              </Text>
            </View>
          )}
          <Text numberOfLines={2} style={styles.heroName}>
            {location.name}
          </Text>
          <View style={styles.heroMeta}>
            {location.reviewCount > 0 && <StarIcon color={palette.accent} size={15} />}
            {location.reviewCount > 0 && <Text style={styles.heroRating}>{location.rating.toFixed(1)}</Text>}
            <Text numberOfLines={1} style={styles.heroMetaText}>
              {location.reviewCount > 0 ? meta : [t('redesign.noReviewsYet'), distance].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </View>
        <View style={styles.heroButtons}>
          <Pressable onPress={onOpen} accessibilityRole="button" style={[styles.heroButton, { backgroundColor: palette.teal }]}>
            <Text style={styles.heroButtonText}>{t('redesign.viewPlace')}</Text>
          </Pressable>
          <Pressable
            onPress={onToggleBookmark}
            accessibilityRole="button"
            accessibilityState={{ selected: bookmarked }}
            style={[styles.heroButton, { backgroundColor: 'rgba(255,255,255,0.2)' }]}>
            <BookmarkIcon color="#FFFFFF" size={18} filled={bookmarked} fillColor={palette.accent} />
            <Text style={styles.heroButtonText}>{t('redesign.bookmark')}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export const LIST_CARD_WIDTH = 250;

export function ListShelfCard({ list, onPress }: { list: PublicList; onPress: () => void }) {
  const { t } = useTranslation();
  const [main, ...rest] = list.previewLocations;
  const small = rest.slice(0, 2);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={styles.listCard}>
      <View style={styles.mosaic}>
        <View style={{ flex: 1.45 }}>
          {main?.imageUrl ? (
            <SmallPhoto uri={main.imageUrl} style={styles.fill} contentFit="cover" />
          ) : (
            <View style={[styles.fill, styles.noPhoto]} />
          )}
        </View>
        {small.length > 0 && (
          <View style={styles.mosaicRow}>
            {small.map((preview) =>
              preview.imageUrl ? (
                <SmallPhoto key={preview.locationId} uri={preview.imageUrl} style={styles.mosaicSmall} contentFit="cover" />
              ) : (
                <View key={preview.locationId} style={[styles.mosaicSmall, styles.noPhoto]} />
              )
            )}
          </View>
        )}
      </View>
      <View style={styles.listBody}>
        <Text numberOfLines={2} style={styles.listName}>
          {list.name}
        </Text>
        <Text style={styles.listBy}>{t('redesign.byName', { name: list.ownerUsername ?? '' })}</Text>
        <View style={styles.listStats}>
          <View style={styles.listStat}>
            <HeartIcon color="#FFFFFF" />
            <Text style={styles.listStatText}>{list.likeCount}</Text>
          </View>
          <View style={styles.listStat}>
            <PinIcon color="#FFFFFF" />
            <Text style={styles.listStatText}>{list.itemCount}</Text>
          </View>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  sectionTitle: { fontSize: 18, lineHeight: 24, fontFamily: Fonts.bold, letterSpacing: -0.18 },
  sectionAction: { fontSize: 14, lineHeight: 40, fontFamily: Fonts.regular },
  chip: {
    height: 44,
    paddingHorizontal: 17,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
  },
  chipText: { fontSize: 14, fontFamily: Fonts.semibold },
  hero: { width: HERO_WIDTH, height: 430, borderRadius: 18, overflow: 'hidden' },
  heroShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 250 },
  heroType: {
    position: 'absolute',
    left: 14,
    top: 14,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 14,
  },
  heroTypeText: { color: '#FFFFFF', fontSize: 13, lineHeight: 16, fontFamily: Fonts.semibold },
  heroBottom: { position: 'absolute', left: 16, right: 16, bottom: 16, gap: 14 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  pickText: { color: '#F0BC5E', fontSize: 13, lineHeight: 18, fontFamily: Fonts.semibold },
  heroName: { color: '#FFFFFF', fontSize: 30, lineHeight: 34, fontFamily: Fonts.bold, letterSpacing: -0.75 },
  heroMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heroRating: { color: '#FFFFFF', fontSize: 14, lineHeight: 20, fontFamily: Fonts.bold },
  heroMetaText: { flexShrink: 1, color: '#DADDE0', fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
  heroButtons: { flexDirection: 'row', gap: 10 },
  heroButton: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  heroButtonText: { color: '#FFFFFF', fontSize: 15, fontFamily: Fonts.semibold },
  listCard: { width: LIST_CARD_WIDTH, borderRadius: 16, overflow: 'hidden', backgroundColor: '#1E2947' },
  mosaic: { height: 256, gap: 3 },
  mosaicRow: { flex: 1, flexDirection: 'row', gap: 3 },
  mosaicSmall: { flex: 1, height: '100%' },
  fill: { width: '100%', height: '100%' },
  noPhoto: { backgroundColor: 'rgba(255,255,255,0.08)' },
  listBody: { paddingTop: 14, paddingHorizontal: 16, paddingBottom: 16, gap: 4 },
  listName: { minHeight: 46, color: '#FFFFFF', fontSize: 17, lineHeight: 23, fontFamily: Fonts.semibold },
  listBy: { color: '#C6CCDC', fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  listStats: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingTop: 8 },
  listStat: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  listStatText: { color: '#FFFFFF', fontSize: 14, lineHeight: 20, fontFamily: Fonts.semibold },
});
