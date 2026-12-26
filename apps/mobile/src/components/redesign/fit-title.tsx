import { Text, type ColorValue } from 'react-native';

import { Fonts } from '@/constants/design';

/**
 * A header title that shrinks rather than clips (owner, 12-26: no cut-off
 * words). At the mockup's 24 px some Swedish titles do not fit beside the back
 * arrow — "Personer och avstängningar" became "Personer och avstängnin…".
 * A plain string headerTitle cannot shrink, so screens pass this instead:
 * `headerTitle: fitTitle(t('redesign.peopleAndBans'))`.
 */
export function fitTitle(text: string) {
  function FitTitle({ tintColor }: { tintColor?: ColorValue }) {
    return (
      <Text
        accessibilityRole="header"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        style={{ fontFamily: Fonts.bold, fontSize: 24, letterSpacing: -0.5, color: tintColor }}>
        {text}
      </Text>
    );
  }
  return FitTitle;
}
