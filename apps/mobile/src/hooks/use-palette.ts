import { Palette, type PaletteColors } from '@/constants/design';
import { useThemeMode } from '@/lib/theme-mode-context';

/** The redesign's colours for the theme in use (see constants/design.ts). */
export function usePalette(): PaletteColors {
  const { resolvedScheme } = useThemeMode();
  return Palette[resolvedScheme];
}
