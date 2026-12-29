import { Image } from '@/components/media-image';
import { LinearGradient } from 'expo-linear-gradient';
import type { PublicMark } from '@locastar/shared';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Seal } from '@/components/seal';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { SmallPhoto } from '@/components/small-photo';

import { StarIcon, StarOutlineIcon } from './icons';

/*
 * The Profile tab's cards (mockup: Profile and its tabs). Two columns of
 * 218-high cards with the picture on top, list cards drawn as a stack, and
 * one-line rows for what you added and what you reviewed.
 */

/** A place or event in the two-column grid, with one round button in its corner. */
/**
 * Your own picture as the redesign draws it (mockup: Profile, ProfileMenu): a
 * rounded square, a gold square ring around it for staff, and the seal on
 * the corner. Everywhere else people stay round; this is the "you" picture.
 */
export function SquareAvatar({
  url,
  size,
  mark,
  letter,
}: {
  url: string | null;
  size: number;
  mark: PublicMark | null;
  /** With no photo: this initial on teal (mockup: SettingsAccount) instead of a silhouette. */
  letter?: string;
}) {
  const palette = usePalette();
  // The inset only makes room for the staff ring; without one the picture fills the square (mockup: ProfileNew).
  const pad = mark ? (size >= 120 ? 6 : 5) : 0;
  const inner = size - pad * 2;
  return (
    <View style={{ width: size, height: size }}>
      {mark && (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { borderRadius: size * 0.245, borderWidth: 3, borderColor: palette.accent }]}
        />
      )}
      <View style={{ position: 'absolute', left: pad, top: pad, width: inner, height: inner, borderRadius: inner * 0.226, overflow: 'hidden', backgroundColor: !url && letter ? palette.teal : palette.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>
        {url ? (
          <Image source={{ uri: url }} style={{ width: inner, height: inner }} contentFit="cover" />
        ) : letter ? (
          <Text style={{ color: '#FFFFFF', fontSize: inner * 0.43, fontFamily: Fonts.bold }}>{letter.toUpperCase()}</Text>
        ) : (
          <Svg width={inner * 0.5} height={inner * 0.5} viewBox="0 0 24 24" fill={palette.textMuted}>
            <Path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zm0 2c-4.4 0-8 2.2-8 5v1h16v-1c0-2.8-3.6-5-8-5z" />
          </Svg>
        )}
      </View>
      {mark && (
        <View style={{ position: 'absolute', right: size >= 120 ? -10 : -8, bottom: size >= 120 ? -10 : -8 }}>
          <Seal mark={mark} size={Math.round(size * (size >= 120 ? 0.33 : 0.34))} />
        </View>
      )}
    </View>
  );
}

export function GridCard({
  name,
  type,
  line,
  rated,
  imageUrl,
  color,
  fresh,
  freshLabel,
  corner,
  onPress,
}: {
  name: string;
  type: string;
  line: string;
  rated: boolean;
  imageUrl: string | null;
  color: string;
  /** "New" in the corner: shared with you since you last looked. */
  fresh?: boolean;
  freshLabel?: string;
  corner?: { icon: ReactNode; label: string; onPress: () => void };
  onPress: () => void;
}) {
  return (
    <View style={[styles.card, { backgroundColor: color }]}>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={name} style={StyleSheet.absoluteFill}>
        {imageUrl ? (
          <SmallPhoto uri={imageUrl} style={styles.cardImage} contentFit="cover" />
        ) : (
          <View style={[styles.cardImage, { backgroundColor: 'rgba(0,0,0,0.2)' }]} />
        )}
        {/* Into the card's own colour, so the words below sit on something solid. */}
        <LinearGradient colors={['transparent', color]} locations={[0.35, 0.8]} style={StyleSheet.absoluteFill} />
        <View style={styles.cardText}>
          <Text style={styles.cardName} numberOfLines={2}>
            {name}
          </Text>
          <Text style={styles.cardType} numberOfLines={1}>
            {type}
          </Text>
          <View style={styles.cardLine}>
            {rated ? <StarIcon color="#FFFFFF" size={14} /> : <StarOutlineIcon color="#FFFFFF" size={14} />}
            <Text style={styles.cardLineText} numberOfLines={1}>
              {line}
            </Text>
          </View>
        </View>
      </Pressable>
      {fresh ? (
        <View style={[styles.fresh, { backgroundColor: '#C92A2F' }]}>
          <Text style={styles.freshText}>{freshLabel}</Text>
        </View>
      ) : null}
      {corner ? (
        <Pressable onPress={corner.onPress} accessibilityRole="button" accessibilityLabel={corner.label} style={styles.corner}>
          <View style={styles.cornerDisc}>{corner.icon}</View>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A list, drawn as a stack of three cards with up to three pictures on top. */
export function StackListCard({
  name,
  sub,
  images,
  colors,
  onPress,
  corner,
}: {
  name: string;
  sub: string;
  images: (string | null)[];
  colors: [string, string, string];
  onPress: () => void;
  corner?: { icon: ReactNode; label: string; onPress: () => void };
}) {
  const palette = usePalette();
  const [main, ...rest] = images;
  return (
    <View style={styles.listWrap}>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={name} style={{ gap: 9 }}>
        <View style={styles.stack}>
          <View style={[styles.stackBack, { backgroundColor: colors[2], borderColor: palette.background }]} />
          <View style={[styles.stackMid, { backgroundColor: colors[1], borderColor: palette.background }]} />
          <View style={[styles.stackFront, { backgroundColor: colors[0] }]}>
            <View style={styles.mosaic}>
              {main ? <SmallPhoto uri={main} style={{ flex: 1.5 }} contentFit="cover" /> : <View style={{ flex: 1.5, backgroundColor: 'rgba(0,0,0,0.25)' }} />}
              {rest.length > 0 && (
                <View style={styles.mosaicRow}>
                  {rest.slice(0, 2).map((src, i) =>
                    src ? (
                      <SmallPhoto key={i} uri={src} style={{ flex: 1 }} contentFit="cover" />
                    ) : (
                      <View key={i} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.25)' }} />
                    )
                  )}
                </View>
              )}
            </View>
          </View>
        </View>
        <View style={{ paddingHorizontal: 3, gap: 3 }}>
          <Text style={[styles.listName, { color: palette.text }]} numberOfLines={2}>
            {name}
          </Text>
          <Text style={[styles.listSub, { color: palette.textMuted }]} numberOfLines={1}>
            {sub}
          </Text>
        </View>
      </Pressable>
      {corner ? (
        <Pressable onPress={corner.onPress} accessibilityRole="button" accessibilityLabel={corner.label} style={[styles.corner, { top: 15 }]}>
          <View style={styles.cornerDisc}>{corner.icon}</View>
        </Pressable>
      ) : null}
    </View>
  );
}

/** The dashed "New list" tile beside your lists. */
export function NewListTile({ label, onPress }: { label: string; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={[styles.newList, { borderColor: palette.textMuted }]}>
      <Svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={2} strokeLinecap="round">
        <Path d="M12 5v14M5 12h14" />
      </Svg>
      <Text style={[styles.newListText, { color: palette.text }]}>{label}</Text>
    </Pressable>
  );
}

/** A place or event you added: picture on the left, coloured card, "Ended" when it is over. */
export function RowCard({
  name,
  info,
  line,
  rated,
  imageUrl,
  color,
  badge,
  dim,
  onPress,
}: {
  name: string;
  info: string;
  line: string;
  rated: boolean;
  imageUrl: string | null;
  color: string;
  badge?: string;
  dim?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={name} style={[styles.row, { backgroundColor: color }]}>
      <View style={styles.rowImageBox}>
        {imageUrl ? (
          <SmallPhoto uri={imageUrl} style={[StyleSheet.absoluteFill, dim && { opacity: 0.55 }]} contentFit="cover" />
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.25)' }]} />
        )}
      </View>
      <View style={styles.rowText}>
        <Text style={styles.cardName} numberOfLines={1}>
          {name}
        </Text>
        <Text style={styles.cardType} numberOfLines={1}>
          {info}
        </Text>
        <View style={styles.cardLine}>
          {rated ? <StarIcon color="#FFFFFF" size={14} /> : <StarOutlineIcon color="#FFFFFF" size={14} />}
          <Text style={[styles.cardLineText, { flex: 1 }]} numberOfLines={1}>
            {line}
          </Text>
          {badge ? (
            <View style={styles.rowBadge}>
              <Text style={styles.rowBadgeText}>{badge}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

/** All / Places / Lists: the small filter buttons above a tab's content. */
export function Chips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
}) {
  const palette = usePalette();
  return (
    <View accessibilityRole="radiogroup" style={styles.chips}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={[
              styles.chip,
              { borderColor: on ? palette.teal : palette.hairline, backgroundColor: on ? palette.teal : palette.surfaceRaised },
            ]}>
            <Text style={[styles.chipText, { color: on ? '#FFFFFF' : palette.text }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** What an empty tab says, with one thing to do about it. */
export function EmptyTab({
  title,
  body,
  action,
  image,
}: {
  title: string;
  body: string;
  action?: { label: string; onPress: () => void };
  /** A first-time invitation as a teal card with a picture (mockup: ProfileNew, ProfileLikedNew). */
  image?: string | null;
}) {
  const palette = usePalette();
  if (image !== undefined) {
    return (
      <View style={styles.invite}>
        {image ? <Image source={{ uri: image }} style={styles.inviteImage} contentFit="cover" contentPosition={{ top: '60%' }} /> : null}
        <View style={styles.inviteBody}>
          <Text style={styles.inviteTitle}>{title}</Text>
          <Text style={styles.inviteText}>{body}</Text>
          {action ? (
            <Pressable onPress={action.onPress} accessibilityRole="button" style={styles.inviteButton}>
              <Text style={styles.inviteButtonText}>{action.label}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  }
  return (
    <View style={styles.empty}>
      <Text style={[styles.emptyTitle, { color: palette.text }]}>{title}</Text>
      <Text style={[styles.emptyBody, { color: palette.textMuted }]}>{body}</Text>
      {action ? (
        <Pressable onPress={action.onPress} accessibilityRole="button" style={[styles.emptyButton, { backgroundColor: palette.teal }]}>
          <Text style={styles.emptyButtonText}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { height: 218, borderRadius: 18, overflow: 'hidden' },
  cardImage: { position: 'absolute', left: 0, top: 0, right: 0, height: 172 },
  cardText: { position: 'absolute', left: 14, right: 12, bottom: 13, gap: 3 },
  cardName: { color: '#FFFFFF', fontSize: 16, lineHeight: 20, fontFamily: Fonts.bold, letterSpacing: -0.2 },
  cardType: { color: '#FFFFFF', fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  cardLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  cardLineText: { flexShrink: 1, color: '#FFFFFF', fontSize: 13, lineHeight: 18, fontFamily: Fonts.semibold },
  corner: { position: 'absolute', right: 4, top: 4, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  cornerDisc: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(16,18,22,0.66)', alignItems: 'center', justifyContent: 'center' },
  fresh: { position: 'absolute', left: 12, top: 12, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 11 },
  freshText: { color: '#FFFFFF', fontSize: 12, lineHeight: 16, fontFamily: Fonts.semibold },
  listWrap: { minWidth: 0 },
  stack: { height: 172 },
  stackBack: { position: 'absolute', left: 20, right: 20, top: 0, height: 60, borderRadius: 13, borderWidth: 1 },
  stackMid: { position: 'absolute', left: 10, right: 10, top: 7, height: 60, borderRadius: 14, borderWidth: 1 },
  stackFront: { position: 'absolute', left: 0, right: 0, top: 14, bottom: 0, borderRadius: 17, padding: 5 },
  mosaic: { flex: 1, borderRadius: 12, overflow: 'hidden', gap: 3 },
  mosaicRow: { flex: 1, flexDirection: 'row', gap: 3 },
  listName: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.semibold },
  listSub: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  newList: {
    height: 158,
    marginTop: 14,
    borderRadius: 17,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  newListText: { fontSize: 15, fontFamily: Fonts.semibold },
  row: { minHeight: 88, borderRadius: 16, overflow: 'hidden', flexDirection: 'row' },
  rowImageBox: { width: 92 },
  rowText: { flex: 1, minWidth: 0, paddingVertical: 11, paddingLeft: 14, paddingRight: 13, justifyContent: 'center', gap: 3 },
  rowBadge: { paddingHorizontal: 9, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.2)' },
  rowBadgeText: { color: '#FFFFFF', fontSize: 12, lineHeight: 20, fontFamily: Fonts.semibold },
  chips: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 16 },
  chip: { height: 44, paddingHorizontal: 17, borderRadius: 14, borderWidth: 1, justifyContent: 'center' },
  chipText: { fontSize: 14, fontFamily: Fonts.semibold },
  empty: { alignItems: 'center', paddingHorizontal: 28, paddingVertical: 32, gap: 8 },
  emptyTitle: { fontSize: 18, lineHeight: 25, fontFamily: Fonts.bold, textAlign: 'center' },
  emptyBody: { fontSize: 15, lineHeight: 22, fontFamily: Fonts.regular, textAlign: 'center' },
  emptyButton: { marginTop: 8, height: 48, paddingHorizontal: 22, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  emptyButtonText: { color: '#FFFFFF', fontSize: 15, fontFamily: Fonts.semibold },
  invite: { marginHorizontal: 16, borderRadius: 18, overflow: 'hidden', backgroundColor: '#22494F' },
  inviteImage: { width: '100%', height: 220 },
  inviteBody: { padding: 20, gap: 8 },
  inviteTitle: { color: '#FFFFFF', fontSize: 22, lineHeight: 28, fontFamily: Fonts.bold, letterSpacing: -0.4 },
  inviteText: { color: '#E2EDEE', fontSize: 15, lineHeight: 23, fontFamily: Fonts.regular },
  inviteButton: { marginTop: 10, height: 48, borderRadius: 12, backgroundColor: '#E8A93B', alignItems: 'center', justifyContent: 'center' },
  inviteButtonText: { color: '#1C1405', fontSize: 15, fontFamily: Fonts.bold },
});
