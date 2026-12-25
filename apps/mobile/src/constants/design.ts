/*
 * The redesign's palette and type, taken from the owner's mockup (Claude
 * Design artifact "Locastar home page mockup", December 2026).
 *
 * The values are the mockup's own, not approximations: each dark colour was
 * paired with its light twin by walking the dark and light versions of the
 * same screen side by side (Place / PlaceLight), so a screen built from these
 * names looks like the mockup in both themes. Accent, teal, blue and star
 * yellow are the same in both; the greys invert; the reds and pinks darken in
 * light mode to stay readable on white.
 *
 * Colors in theme.ts still serves the screens not yet redesigned. New screens
 * use these, through usePalette().
 */

export const Palette = {
  dark: {
    background: '#0B090E',
    /** Cards and sheets. */
    surface: '#17171C',
    /** Rows inside a card, inputs. */
    surfaceRaised: '#1C1D22',
    /** Chips, secondary buttons. */
    surfaceMuted: '#26262D',
    surfaceSubtle: '#1A1A20',
    border: '#3A3A43',
    borderStrong: '#484852',
    hairline: '#2C2C34',
    text: '#F5F5F7',
    textMuted: '#A9ABB2',
    textFaint: '#B4B6BD',
    accent: '#E8A93B',
    accentText: '#F0BC5E',
    star: '#FFD77A',
    teal: '#14747A',
    tealBright: '#3DB5AE',
    tealDeep: '#0D5057',
    tealDarkest: '#103F45',
    tealMist: '#BFE3DF',
    tealMid: '#1E8D90',
    blue: '#7FA3E4',
    blueDeep: '#223C78',
    blueMid: '#4A76C4',
    blueMist: '#C9D8F6',
    danger: '#C92A2F',
    dangerText: '#F58E92',
    like: '#F28AA0',
    onImage: '#FFFFFF',
    scrim: 'rgba(10,12,16,0.62)',
    /** The category label on a place page. */
    chipTealBg: '#12292B',
    chipTealText: '#57C3BE',
    /** "Temporarily closed": an amber outline on a dark amber wash. */
    warnBorder: '#B98630',
    warnBg: '#2A2110',
    /** A cancelled event's box. */
    dangerBg: '#2E1517',
    /** "Your claim is sent" and other quiet notices. */
    noticeBg: '#2D2412',
    /** Centred dialogs ("Remove your name?"). */
    dialog: '#26262D',
    dialogScrim: 'rgba(4,4,6,0.66)',
    sheetScrim: 'rgba(4,4,6,0.62)',
    /** The empty part of a rating bar. */
    track: '#2A2A32',
  },
  light: {
    background: '#FFFFFF',
    surface: '#FFFFFF',
    surfaceRaised: '#F0F0F4',
    surfaceMuted: '#F0F0F4',
    surfaceSubtle: '#F3F2F6',
    border: '#D3D3DA',
    borderStrong: '#D3D3DA',
    hairline: '#E2E2E8',
    text: '#111114',
    textMuted: '#5B5E66',
    textFaint: '#5B5E66',
    accent: '#E8A93B',
    accentText: '#7A4E08',
    star: '#FFD77A',
    teal: '#14747A',
    tealBright: '#14747A',
    tealDeep: '#0D5057',
    tealDarkest: '#103F45',
    tealMist: '#BFE3DF',
    tealMid: '#1E8D90',
    blue: '#7FA3E4',
    blueDeep: '#223C78',
    blueMid: '#4A76C4',
    blueMist: '#C9D8F6',
    danger: '#C92A2F',
    dangerText: '#B3262B',
    like: '#C2335C',
    onImage: '#FFFFFF',
    scrim: 'rgba(10,12,16,0.62)',
    chipTealBg: '#E0F0F0',
    chipTealText: '#0F5E63',
    warnBorder: '#B98630',
    warnBg: '#FCF3E1',
    // Not drawn in the mockup's light screens; the pale twin of warnBg.
    dangerBg: '#FCEBEC',
    noticeBg: '#FDF1DE',
    dialog: '#FFFFFF',
    dialogScrim: 'rgba(4,4,6,0.66)',
    sheetScrim: 'rgba(4,4,6,0.62)',
    track: '#E2E2E8',
  },
} as const;

export type PaletteColors = { [K in keyof typeof Palette.dark]: string };

/*
 * Inter, as the mockup sets it, loaded at runtime by expo-font in the root
 * layout (@expo-google-fonts/inter is fonts and JavaScript only, so it ships
 * over the air). Until it has loaded the system font stands in; nothing waits
 * for it.
 */
export const Fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;

/** The mockup's corner radii. */
export const Radius = {
  photo: 20,
  card: 16,
  row: 12,
  pill: 999,
} as const;

/** Screen padding and the gap between sections, as the mockup lays them out. */
export const Space = {
  screen: 16,
  section: 16,
} as const;
