import { BADGE_ICON_NAMES, badgeMetal, type BadgeState } from '@locastar/shared';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

const NUMERALS = ['', 'I', 'II', 'III'];

/*
 * Where the badges sit around the picture, in degrees (0 = right, 90 = top):
 * from the left round to the top, the opposite side from the seal at the
 * bottom right. The first, most important badge takes the middle place.
 */
const ANGLES = [135, 180, 90];

/**
 * Up to three earned badges on the rim of a profile picture (owner,
 * 2026-12-20). Small on purpose: the Ambassador seal stays the biggest thing
 * on the picture. Lay this over a box exactly the picture's size.
 *
 * Profile views only, never beside a review: there the seal stands alone.
 */
export function FeaturedBadges({ badges, size }: { badges: BadgeState[]; size: number }) {
  const theme = useTheme();
  const { t } = useTranslation();
  if (badges.length === 0) return null;

  const charm = Math.max(16, Math.round(size * 0.24));
  // Centred on the gold ring, which WithSeal draws 5 outside a large picture.
  const radius = size / 2 + 5;

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, width: size, height: size }}>
      {badges.slice(0, 3).map((badge, i) => {
        const angle = (ANGLES[i] * Math.PI) / 180;
        const cx = size / 2 + radius * Math.cos(angle);
        const cy = size / 2 - radius * Math.sin(angle);
        const name = t(`achievements.badge.${badge.id}.name`);
        const label = badge.tier > 0 ? `${name} ${NUMERALS[badge.tier]}` : name;
        return (
          <Pressable
            key={badge.key}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={() => Alert.alert(label, t(`achievements.badge.${badge.id}.need`))}
            style={{
              position: 'absolute',
              left: cx - charm / 2,
              top: cy - charm / 2,
              width: charm,
              height: charm,
              borderRadius: charm / 2,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: badgeMetal(badge),
              // The page colour round the edge, so it reads as set into the ring.
              borderWidth: 2,
              borderColor: theme.background,
            }}>
            <Ionicons
              name={BADGE_ICON_NAMES[badge.id] as keyof typeof Ionicons.glyphMap}
              size={Math.round(charm * 0.5)}
              color="#201603"
            />
          </Pressable>
        );
      })}
    </View>
  );
}
