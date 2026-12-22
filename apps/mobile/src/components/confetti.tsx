import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';

const COLORS = ['#E8A93B', '#C8834F', '#C3CDD2', '#5FD3CF', '#E5484D', '#F4F6F5'];
const PIECES = 36;

/** A small seeded generator, so each burst scatters the same way every render. */
function seeded(seed: number) {
  let s = seed * 2654435761 + 1;
  return () => {
    s = Math.imul(s ^ (s >>> 15), 2246822519);
    s = Math.imul(s ^ (s >>> 13), 3266489917);
    return ((s ^= s >>> 16) >>> 0) / 4294967296;
  };
}

/**
 * A short burst of confetti, falling from the top of whatever it is laid over.
 *
 * Plain React Native Animated on the native driver: no new native module, so
 * it ships over the air (CLAUDE.md). `burst` is a counter: change it and a new
 * burst falls, which is how each card in a row of new achievements gets its
 * own. Nothing falls for someone who has asked their phone to reduce motion.
 */
export function Confetti({ burst }: { burst: number }) {
  const { width, height } = useWindowDimensions();
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then(setReduceMotion)
      .catch(() => {});
  }, []);

  const pieces = useMemo(() => {
    const random = seeded(burst + 1);
    return Array.from({ length: PIECES }, (_, i) => ({
      key: `${burst}-${i}`,
      x: random() * width,
      drift: (random() - 0.5) * 140,
      spin: random() * 900 - 450,
      delay: random() * 300,
      color: COLORS[i % COLORS.length],
      w: 6 + random() * 5,
      h: 9 + random() * 8,
      progress: new Animated.Value(0),
    }));
  }, [burst, width]);

  useEffect(() => {
    if (reduceMotion) return;
    const run = Animated.parallel(
      pieces.map((p) =>
        Animated.timing(p.progress, {
          toValue: 1,
          duration: 1700,
          delay: p.delay,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        })
      )
    );
    run.start();
    return () => run.stop();
  }, [pieces, reduceMotion]);

  if (reduceMotion) return null;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {pieces.map((p) => (
        <Animated.View
          key={p.key}
          style={{
            position: 'absolute',
            top: -20,
            left: p.x,
            width: p.w,
            height: p.h,
            borderRadius: 2,
            backgroundColor: p.color,
            opacity: p.progress.interpolate({ inputRange: [0, 0.08, 0.8, 1], outputRange: [0, 1, 1, 0] }),
            transform: [
              { translateY: p.progress.interpolate({ inputRange: [0, 1], outputRange: [0, height * 0.75] }) },
              { translateX: p.progress.interpolate({ inputRange: [0, 1], outputRange: [0, p.drift] }) },
              {
                rotate: p.progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${p.spin}deg`] }),
              },
            ],
          }}
        />
      ))}
    </View>
  );
}
