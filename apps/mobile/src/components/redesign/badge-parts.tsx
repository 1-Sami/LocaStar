import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { BADGE_ART, LEVEL_ART } from './badge-art';

/** A badge's picture; faded until it is earned. */
export function BadgeArt({ id, size, earned = true }: { id: string; size: number; earned?: boolean }) {
  const xml = BADGE_ART[id];
  if (!xml) return <View style={{ width: size, height: size }} />;
  return (
    <View style={{ width: size, height: size, opacity: earned ? 1 : 0.42 }}>
      <SvgXml xml={xml} width={size} height={size} />
    </View>
  );
}

/** The shield for a level, 1 to 10. */
export function LevelShield({ number, size }: { number: number; size: number }) {
  const xml = LEVEL_ART[Math.max(0, Math.min(9, number - 1))];
  return <SvgXml xml={xml} width={size} height={size * 1.13} />;
}

