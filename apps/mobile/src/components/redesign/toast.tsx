import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Fonts } from '@/constants/design';

/**
 * The bar at the bottom after an action ("Your event is cancelled"). The
 * parent owns the text; this clears it after three seconds.
 */
export function Toast({ message, onHide, bottom = 24 }: { message: string | null; onHide: () => void; bottom?: number }) {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onHide, 3000);
    return () => clearTimeout(timer);
  }, [message, onHide]);

  if (!message) return null;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" pointerEvents="none" style={[styles.toast, { bottom }]}>
      <Text style={styles.text}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    minHeight: 54,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 16,
    // The same dark bar in both themes, as in the mockup.
    backgroundColor: '#2E2E36',
    justifyContent: 'center',
  },
  text: { color: '#FFFFFF', fontSize: 15, lineHeight: 21, fontFamily: Fonts.medium },
});
