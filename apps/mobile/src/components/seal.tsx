import {
  AMBASSADOR_SEAL,
  SEAL_GOLD,
  SEAL_RING_MIN_SIZE,
  SEAL_VIEWBOX,
  STAFF_LOGO,
  STAFF_SEAL_TILE,
  sealSizeFor,
  type PublicMark,
  type SealShape,
} from '@locastar/shared';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { useTheme } from '@/hooks/use-theme';

function Shape({ shape }: { shape: SealShape }) {
  if (shape.kind === 'circle') {
    return (
      <Circle
        cx={shape.cx}
        cy={shape.cy}
        r={shape.r}
        fill={shape.fill}
        stroke={shape.stroke}
        strokeWidth={shape.strokeWidth}
      />
    );
  }
  return <Path d={shape.d} fill={shape.fill} />;
}

/** The seal alone: a compass for an Ambassador, the LocaStar mark for staff. */
export function Seal({ mark, size }: { mark: PublicMark; size: number }) {
  return (
    <Svg width={size} height={size} viewBox={SEAL_VIEWBOX}>
      {mark === 'ambassador' ? (
        AMBASSADOR_SEAL.map((shape, i) => <Shape key={i} shape={shape} />)
      ) : (
        <>
          <Shape shape={STAFF_SEAL_TILE} />
          <G
            transform={STAFF_LOGO.transform}
            fill="none"
            stroke={STAFF_LOGO.stroke}
            strokeWidth={STAFF_LOGO.strokeWidth}
            strokeLinecap="round"
            strokeMiterlimit={6}>
            {STAFF_LOGO.paths.map((d) => (
              <Path key={d} d={d} />
            ))}
          </G>
        </>
      )}
    </Svg>
  );
}

/**
 * A picture with its seal in the bottom corner, and the gold ring around it
 * when the picture is large (owner, 2026-12-19: option E).
 *
 * The seal sits on the picture, never in the row of name, level and stars, so
 * the achievements beside a name stay exactly as they were. Tapping it says
 * what it means: a native alert rather than a popover, because it is opened a
 * few times ever by each person and needs nothing more.
 *
 * Renders the picture untouched for everyone without a mark.
 */
export function WithSeal({
  mark,
  size,
  children,
}: {
  mark: PublicMark | null | undefined;
  size: number;
  children: ReactNode;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  if (!mark) return <>{children}</>;

  const seal = sealSizeFor(size);
  const ring = size >= SEAL_RING_MIN_SIZE;
  const title = t(`seal.${mark}Title`);

  return (
    <View style={{ width: size, height: size }}>
      {ring && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: -5,
            left: -5,
            width: size + 10,
            height: size + 10,
            borderRadius: (size + 10) / 2,
            borderWidth: 2,
            borderColor: SEAL_GOLD,
          }}
        />
      )}
      {children}
      <Pressable
        onPress={() => Alert.alert(title, t(`seal.${mark}Body`))}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={title}
        style={{
          position: 'absolute',
          right: -Math.round(seal * 0.18),
          bottom: -Math.round(seal * 0.18),
          // A ring of the page colour, so the seal reads as cut out of the
          // picture rather than stuck on top of whatever is behind it.
          padding: 2,
          borderRadius: seal,
          backgroundColor: theme.background,
        }}>
        <Seal mark={mark} size={seal} />
      </Pressable>
    </View>
  );
}
