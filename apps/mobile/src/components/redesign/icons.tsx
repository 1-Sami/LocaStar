import type React from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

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

export function SearchIcon({ color, size = 21, strokeWidth = 2 }: IconProps & { strokeWidth?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx={10.5} cy={10.5} r={6.5} />
      <Path d="M15.5 15.5L21 21" />
    </Svg>
  );
}

/** The sliders on Search's filter button. */
export function FilterIcon({ color, size = 23 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M3 7h10M17 7h4M3 12h3M10 12h11M3 17h9M16 17h5" />
      <Circle cx={15} cy={7} r={2} />
      <Circle cx={8} cy={12} r={2} />
      <Circle cx={14} cy={17} r={2} />
    </Svg>
  );
}

export function CloseIcon({ color, size = 20, strokeWidth = 2.2 }: IconProps & { strokeWidth?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  );
}

export function SortIcon({ color, size = 17 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M8 4v16M8 20l-3.5-3.5M16 20V4M16 4l3.5 3.5" />
    </Svg>
  );
}

/** The outlined star beside "Not rated yet". */
export function StarOutlineIcon({ color, size = 14 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M12 3l2.7 6 6.3.7-4.7 4.3 1.3 6.5L12 17.2 6.4 20.5l1.3-6.5L3 9.7 9.3 9z" />
    </Svg>
  );
}

export function DirectionsIcon({ color, size = 15 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M21 3L3 10.5l7.5 3L13.5 21z" />
    </Svg>
  );
}

export function CalendarIcon({ color, size = 17 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4 6h16v14H4zM4 10.5h16M8.5 3.5v4M15.5 3.5v4" />
    </Svg>
  );
}

export function CheckIcon({ color, size = 21, strokeWidth = 2.6 }: IconProps & { strokeWidth?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M5 12.5l4.5 4.5L19.5 7" />
    </Svg>
  );
}

// Place page ------------------------------------------------------------------

type StrokeIcon = IconProps & { strokeWidth?: number };

function Stroke({ color, size, strokeWidth, children }: StrokeIcon & { size: number; strokeWidth: number; children: React.ReactNode }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </Svg>
  );
}

export const BackIcon = ({ color, size = 23 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={2.2}><Path d="M19 12H5M11 5.5L4.5 12l6.5 6.5" /></Stroke>
);
export const PhotosIcon = ({ color, size = 18 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.8}>
    <Rect x={7} y={4} width={14} height={13} rx={2} />
    <Path d="M7 14l4-3.5 3 2.5 2.5-2 4.5 4M3 8v10.5a2 2 0 0 0 2 2h12" />
  </Stroke>
);
/** The shield with a tick beside "Verified". */
export const VerifiedIcon = ({ color, size = 20 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.9}>
    <Path d="M12 3l7.5 2.8v5.7c0 4.7-3.2 8-7.5 9.5-4.3-1.5-7.5-4.8-7.5-9.5V5.8z" />
    <Path d="M8.5 11.8l2.5 2.5 4.5-4.7" />
  </Stroke>
);
export const ClockIcon = ({ color, size = 26 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.9}><Circle cx={12} cy={12} r={9} /><Path d="M12 7v5h4" /></Stroke>
);
export const AddressIcon = ({ color, size = 21 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.7}>
    <Path d="M12 21s7-6.5 7-11.5a7 7 0 0 0-14 0C5 14.5 12 21 12 21z" />
    <Circle cx={12} cy={9.5} r={2.3} />
  </Stroke>
);
export const NavigateIcon = ({ color, size = 21, strokeWidth = 1.7 }: StrokeIcon) => (
  <Stroke color={color} size={size} strokeWidth={strokeWidth}><Path d="M20.5 3.5L3.5 10.8l7 2.7 2.7 7z" /></Stroke>
);
export const GlobeIcon = ({ color, size = 21 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.7}>
    <Circle cx={12} cy={12} r={9} />
    <Path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
  </Stroke>
);
export const PhoneIcon = ({ color, size = 21 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.7}>
    <Path d="M5 4h4l1.5 5-2.5 1.5a12 12 0 0 0 5.5 5.5l1.5-2.5 5 1.5v4c0 .6-.4 1-1 1C11 20 4 13 4 5c0-.6.4-1 1-1z" />
  </Stroke>
);
export const MailIcon = ({ color, size = 21 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.7}>
    <Rect x={3} y={5.5} width={18} height={13} rx={2.5} />
    <Path d="M4 7.5l8 6 8-6" />
  </Stroke>
);
export const MoreIcon = ({ color, size = 24 }: IconProps) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
    <Circle cx={5} cy={12} r={1.6} />
    <Circle cx={12} cy={12} r={1.6} />
    <Circle cx={19} cy={12} r={1.6} />
  </Svg>
);
export const ChevronRightIcon = ({ color, size = 19 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={2.2}><Path d="M9 5l7 7-7 7" /></Stroke>
);
export const ChevronDownIcon = ({ color, size = 18 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={2.2}><Path d="M5 9l7 7 7-7" /></Stroke>
);
export const ChevronUpIcon = ({ color, size = 18 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={2.2}><Path d="M5 15l7-7 7 7" /></Stroke>
);
/** The padlock: temporarily closed, and what a restricted account cannot do. */
export const LockIcon = ({ color, size = 17 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={2}>
    <Rect x={5} y={11} width={14} height={9.5} rx={2} />
    <Path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" />
  </Stroke>
);
export const PhotoIcon = ({ color, size = 23 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.8}>
    <Rect x={3.5} y={4.5} width={17} height={15} rx={2.5} />
    <Circle cx={9} cy={10} r={1.7} />
    <Path d="M4 17.5l5-4 3.5 2.5 3.5-3.5 4.5 4" />
  </Stroke>
);
export const FlagIcon = ({ color, size = 23 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.8}><Path d="M5 21V4M5 5c5-3 8 3 14 0v9c-6 3-9-3-14 0" /></Stroke>
);
export const BlockIcon = ({ color, size = 23 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.8}><Circle cx={12} cy={12} r={9} /><Path d="M5.8 5.8l12.4 12.4" /></Stroke>
);
export const TrashIcon = ({ color, size = 23 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.8}><Path d="M4 7h16M9 7V4h6v3M6.5 7l1 13.5h9l1-13.5M10 11v5.5M14 11v5.5" /></Stroke>
);
export const AddToListIcon = ({ color, size = 23 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.8}><Path d="M4 6h9M4 11h9M4 16h6M17 11v8M13 15h8" /></Stroke>
);
export const ShareIcon = ({ color, size = 23 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.8}><Path d="M12 15V3.5M8 7l4-3.5L16 7M6 11H5v9.5h14V11h-1" /></Stroke>
);
export const LinkIcon = ({ color, size = 23 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.8}><Path d="M10 8H8a4 4 0 0 0 0 8h2M14 8h2a4 4 0 0 1 0 8h-2M8.5 12h7" /></Stroke>
);
/** The shop front beside "Claim this place". */
export const ClaimIcon = ({ color, size = 23 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.8}><Path d="M4 10v10h16V10M3 10l2-6h14l2 6zM9.5 20v-5h5v5" /></Stroke>
);
export const RemoveNameIcon = ({ color, size = 23 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.8}>
    <Circle cx={10} cy={8} r={3.7} />
    <Path d="M3 20c0-4 3-6.3 7-6.3 1.7 0 3.2.4 4.4 1.2M16 16l5 5M21 16l-5 5" />
  </Stroke>
);
export const HideIcon = ({ color, size = 23 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.8}>
    <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <Path d="M4 20L20 4" />
  </Stroke>
);
/** A person, for the moderation log's entries about people. */
export const PersonIcon = ({ color, size = 23 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.8}>
    <Circle cx={12} cy={8} r={3.7} />
    <Path d="M4.5 20c0-4 3.3-6.3 7.5-6.3s7.5 2.3 7.5 6.3" />
  </Stroke>
);
/** A person with a plus: invite (mockup: Private's Invite button). */
export const InvitePersonIcon = ({ color, size = 20 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.9}>
    <Circle cx={10} cy={8} r={3.7} />
    <Path d="M3 20c0-4 3-6.3 7-6.3 1.6 0 3 .4 4.2 1M18.5 14v6M15.5 17h6" />
  </Stroke>
);
export const PencilIcon = ({ color, size = 23 }: IconProps) => (
  <Stroke color={color} size={size} strokeWidth={1.8}><Path d="M4 20l1-4.5L16.5 4l3.5 3.5L8.5 19z" /></Stroke>
);

const STAR = 'M12 2l3 6.7 7.2.8-5.4 4.9 1.5 7.2L12 18l-6.3 3.6 1.5-7.2L1.8 9.5 9 8.7z';

/** Five stars as the mockup draws them: full, half (left half filled) or outlined. */
export function StarRow({ rating, size = 20, color, gap = 2 }: { rating: number; size?: number; color: string; gap?: number }) {
  const rounded = Math.round(rating * 2) / 2;
  return (
    <View style={{ flexDirection: 'row', gap }} accessible accessibilityRole="image">
      {[1, 2, 3, 4, 5].map((n) => {
        const full = rounded >= n;
        const half = !full && rounded >= n - 0.5;
        return (
          <Svg key={n} width={size} height={size} viewBox="0 0 24 24">
            <Path d={STAR} fill={full ? color : 'none'} stroke={color} strokeWidth={1.7} strokeLinejoin="round" />
            {half && <Path d="M12 2v16l-6.3 3.6 1.5-7.2L1.8 9.5 9 8.7z" fill={color} />}
          </Svg>
        );
      })}
    </View>
  );
}
