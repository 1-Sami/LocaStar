import type { PublicMark } from '@locastar/shared';
import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import { Seal } from '@/components/seal';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';

// The mockup's letter tiles. Picked by id so a person keeps their colour.
const TILE_COLOURS = ['#14747A', '#415A88', '#69316B', '#723E1C', '#723E5A', '#7A5518', '#34507F', '#3F6B3A'];

export function tileColour(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return TILE_COLOURS[Math.abs(hash) % TILE_COLOURS.length];
}

/**
 * A person in a list (mockup: Friends, AdminPeople, FriendsAdd): a 46 px
 * rounded square — their photo, or their initial on a colour — with a gold
 * ring and a small seal for staff.
 */
export function PersonTile({ name, id, avatarUrl, mark }: { name: string; id: string; avatarUrl?: string | null; mark?: PublicMark | null }) {
  const palette = usePalette();
  return (
    <View style={[styles.pic, { borderColor: mark ? palette.accent : 'transparent' }]}>
      {avatarUrl ? (
        <Image source={{ uri: avatarUrl }} style={styles.inner} contentFit="cover" />
      ) : (
        <View style={[styles.inner, { backgroundColor: tileColour(id) }]}>
          <Text style={styles.letter}>{(name.trim()[0] ?? '?').toUpperCase()}</Text>
        </View>
      )}
      {mark && (
        <View style={styles.seal}>
          <Seal mark={mark} size={22} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pic: { width: 46, height: 46, borderRadius: 13, borderWidth: 2 },
  inner: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: 9.5, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  letter: { color: '#FFFFFF', fontSize: 17, fontFamily: Fonts.bold },
  seal: { position: 'absolute', right: -7, bottom: -6 },
});
