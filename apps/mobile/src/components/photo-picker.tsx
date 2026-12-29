import { Image } from '@/components/media-image';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { ChevronRightIcon, CloseIcon, PhotoIcon } from '@/components/redesign/icons';
import { Sheet, SheetRow } from '@/components/redesign/sheet';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { pickImages, takePhoto } from '@/lib/media-upload';

export function PhotoPicker({ uris, onChange }: { uris: string[]; onChange: (uris: string[]) => void }) {
  const { t } = useTranslation();
  const palette = usePalette();
  const [sourceMenuVisible, setSourceMenuVisible] = useState(false);

  const handleChooseFromLibrary = async () => {
    const picked = await pickImages();
    if (picked.length > 0) onChange([...uris, ...picked]);
  };

  const handleTakePhoto = async () => {
    const taken = await takePhoto();
    if (taken) onChange([...uris, taken]);
  };

  const closeMenuThen = async (action: () => Promise<void>) => {
    setSourceMenuVisible(false);
    // iOS won't present the camera/library sheet while this menu is still
    // animating out, so let that finish first.
    if (Platform.OS === 'ios') await new Promise((resolve) => setTimeout(resolve, 300));
    await action();
  };

  const handleAdd = () => {
    // Web has no reliable camera capture, so skip the menu and go to the library.
    if (Platform.OS === 'web') {
      void handleChooseFromLibrary();
      return;
    }
    setSourceMenuVisible(true);
  };

  const handleRemove = (index: number) => {
    onChange(uris.filter((_, i) => i !== index));
  };

  /**
   * Swaps a photo with its neighbour.
   *
   * Order is not cosmetic: photos are uploaded in this order and location_photos
   * ties break on created_at, so the first one becomes the cover shown on every
   * search card. Before this the only way to fix a wrong order was to remove
   * every photo and re-add them in sequence.
   */
  const move = (index: number, by: -1 | 1) => {
    const target = index + by;
    if (target < 0 || target >= uris.length) return;
    const next = [...uris];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  return (
    <View style={styles.row}>
      {uris.map((uri, index) => (
        <View key={`${uri}-${index}`} style={styles.slot}>
          <Image source={{ uri }} style={styles.image} contentFit="cover" />

          {index === 0 && uris.length > 1 && (
            <View style={styles.coverBadge}>
              <Text style={styles.coverBadgeText}>{t('components.cover')}</Text>
            </View>
          )}

          {uris.length > 1 && (
            <View style={styles.reorderBar}>
              <Pressable
                onPress={() => move(index, -1)}
                disabled={index === 0}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={t('redesign.moveEarlier')}
                style={[styles.reorderButton, { transform: [{ scaleX: -1 }], opacity: index === 0 ? 0.35 : 1 }]}>
                <ChevronRightIcon color="#FFFFFF" size={16} />
              </Pressable>
              <Pressable
                onPress={() => move(index, 1)}
                disabled={index === uris.length - 1}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={t('redesign.moveLater')}
                style={[styles.reorderButton, { opacity: index === uris.length - 1 ? 0.35 : 1 }]}>
                <ChevronRightIcon color="#FFFFFF" size={16} />
              </Pressable>
            </View>
          )}

          <Pressable
            style={styles.removeButton}
            onPress={() => handleRemove(index)}
            accessibilityRole="button"
            accessibilityLabel={t('redesign.removePhoto')}>
            <View style={styles.removeDot}>
              <CloseIcon color="#FFFFFF" size={15} />
            </View>
          </Pressable>
        </View>
      ))}
      <Pressable
        style={[styles.slot, styles.addSlot, { borderColor: palette.textMuted }]}
        onPress={handleAdd}
        accessibilityRole="button"
        accessibilityLabel={t('redesign.addPhoto')}>
        <Svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={2} strokeLinecap="round">
          <Path d="M12 5v14M5 12h14" />
        </Svg>
      </Pressable>

      {uris.length > 1 && (
        <Text style={[styles.reorderHint, { color: palette.textMuted }]}>{t('components.firstPhotoHint')}</Text>
      )}

      <Sheet visible={sourceMenuVisible} onClose={() => setSourceMenuVisible(false)} title={t('components.addAPhoto')}>
        <SheetRow
          first
          icon={
            <Svg width={23} height={23} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              <Path d="M4 8h3l2-3h6l2 3h3v11H4z" />
              <Path d="M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z" />
            </Svg>
          }
          label={t('components.takePhoto')}
          onPress={() => void closeMenuThen(handleTakePhoto)}
        />
        <SheetRow
          icon={<PhotoIcon color={palette.text} />}
          label={t('components.chooseFromLibrary')}
          onPress={() => void closeMenuThen(handleChooseFromLibrary)}
        />
      </Sheet>
    </View>
  );
}

const SLOT = 96;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  slot: { width: SLOT, height: SLOT },
  image: { width: SLOT, height: SLOT, borderRadius: 15 },
  // A 40-point target around a 26-point dot, half outside the corner.
  removeButton: { position: 'absolute', right: -2, top: -2, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  removeDot: { width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(10,12,16,0.74)', alignItems: 'center', justifyContent: 'center' },
  coverBadge: { position: 'absolute', top: 6, left: 6, backgroundColor: 'rgba(10,12,16,0.74)', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6 },
  coverBadgeText: { color: '#FFFFFF', fontSize: 10, fontFamily: Fonts.bold, letterSpacing: 0.4 },
  reorderBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(10,12,16,0.6)',
    borderBottomLeftRadius: 15,
    borderBottomRightRadius: 15,
  },
  reorderButton: { paddingVertical: 3, paddingHorizontal: 9 },
  reorderHint: { width: '100%', fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  addSlot: { borderWidth: 1.5, borderStyle: 'dashed', borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
});
