import Svg, { Circle, Path } from 'react-native-svg';

/*
 * The mockup's icons, as the mockup draws them: the same paths, stroke widths
 * and sizes, so a redesigned screen matches it line for line. Each takes a
 * colour; sizes default to the mockup's and can be overridden.
 */

type IconProps = { color: string; size?: number };

export function BellIcon({ color, size = 26 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9" />
      <Path d="M10 20a2.2 2.2 0 0 0 4 0" />
    </Svg>
  );
}

/** The trophy beside "Pick of the week". */
export function TrophyIcon({ color, size = 16 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Path d="M6 3h12v2h3v3a4 4 0 0 1-4 4 5 5 0 0 1-4 3v3h4v3H7v-3h4v-3a5 5 0 0 1-4-3 4 4 0 0 1-4-4V5h3z" />
    </Svg>
  );
}

export function StarIcon({ color, size = 14 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Path d="M12 2l3 6.7 7.2.8-5.4 4.9 1.5 7.2L12 18l-6.3 3.6 1.5-7.2L1.8 9.5 9 8.7z" />
    </Svg>
  );
}

/** Filled in the accent colour when bookmarked, outlined otherwise. */
export function BookmarkIcon({ color, size = 16, filled, fillColor }: IconProps & { filled: boolean; fillColor: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? fillColor : 'none'} stroke={color} strokeWidth={2} strokeLinejoin="round">
      <Path d="M6 3h12v18l-6-5-6 5z" />
    </Svg>
  );
}

export function HeartIcon({ color, size = 18, filled = false }: IconProps & { filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? color : 'none'} stroke={color} strokeWidth={1.8} strokeLinejoin="round">
      <Path d="M12 20.5S3.5 15 3.5 9A4.7 4.7 0 0 1 12 6.3 4.7 4.7 0 0 1 20.5 9c0 6-8.5 11.5-8.5 11.5z" />
    </Svg>
  );
}

export function PinIcon({ color, size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8}>
      <Path d="M12 22s7-7 7-12.5a7 7 0 0 0-14 0C5 15 12 22 12 22z" />
      <Circle cx={12} cy={9.5} r={2.3} />
    </Svg>
  );
}
