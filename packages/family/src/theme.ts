import { useSyncExternalStore } from "react";
import {
  AccessibilityInfo,
  type ColorSchemeName,
  StyleSheet,
  type TextStyle,
  useColorScheme,
  useWindowDimensions,
} from "react-native";
import { type Palette, palettes } from "./palette";

export { brand, callColor, type Palette, palettes, pendingOpacity, previewBanner } from "./palette";

export type Theme = { dark: boolean; increasedContrast: boolean; color: Palette };

export const lightTheme: Theme = { dark: false, increasedContrast: false, color: palettes.light };
const darkTheme: Theme = { dark: true, increasedContrast: false, color: palettes.dark };
const lightContrastTheme: Theme = { dark: false, increasedContrast: true, color: palettes.lightContrast };
const darkContrastTheme: Theme = { dark: true, increasedContrast: true, color: palettes.darkContrast };

export const space = {
  hair: 2,
  xs: 4,
  sm: 6,
  md: 8,
  gap: 10,
  lg: 12,
  xl: 14,
  edge: 16,
  xxl: 20,
  section: 24,
  wide: 32,
  empty: 40,
} as const;

export const radius = {
  input: 12,
  button: 14,
  group: 16,
  photo: 18,
  bubble: 20,
  tail: 6,
  card: 22,
  viewfinder: 24,
  pill: 999,
} as const;

export const size = {
  touch: 44,
  bar: 52,
  button: 52,
  buttonSmall: 48,
  input: 50,
  control: 56,
  ringControl: 60,
  hangUp: 76,
} as const;

export const mono = "Menlo";
export const wordmarkFont = "Outfit-SemiBold";

const textStyles = {
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: "700", letterSpacing: -0.34 },
  title1: { fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.28 },
  title2: { fontSize: 22, lineHeight: 28, fontWeight: "700" },
  title3: { fontSize: 20, lineHeight: 25, fontWeight: "600" },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  body: { fontSize: 17, lineHeight: 22, fontWeight: "400" },
  callout: { fontSize: 16, lineHeight: 21, fontWeight: "400" },
  subheadline: { fontSize: 15, lineHeight: 20, fontWeight: "400" },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: "400" },
  caption1: { fontSize: 12, lineHeight: 16, fontWeight: "400" },
  caption2: { fontSize: 11, lineHeight: 13, fontWeight: "400" },
} as const satisfies Record<string, TextStyle>;

export type TextVariant = keyof typeof textStyles;

export const type: Record<TextVariant, TextStyle> = textStyles;

export const maxScale: Partial<Record<TextVariant, number>> = {
  largeTitle: 1.4,
  title1: 1.5,
  title2: 1.6,
  title3: 1.7,
};

const LARGE_TEXT_SCALE = 1.6;

export const themeOf = (scheme: ColorSchemeName | null | undefined, increasedContrast: boolean): Theme => {
  if (scheme === "dark") return increasedContrast ? darkContrastTheme : darkTheme;
  return increasedContrast ? lightContrastTheme : lightTheme;
};

let increasedContrast = false;
const contrastListeners = new Set<() => void>();

const setIncreasedContrast = (enabled: boolean) => {
  if (enabled === increasedContrast) return;
  increasedContrast = enabled;
  for (const listener of contrastListeners) listener();
};

if (process.env.EXPO_OS === "ios") {
  void AccessibilityInfo.isDarkerSystemColorsEnabled()
    .then(setIncreasedContrast)
    .catch(() => {});
  AccessibilityInfo.addEventListener("darkerSystemColorsChanged", setIncreasedContrast);
}

const subscribeContrast = (listener: () => void) => {
  contrastListeners.add(listener);
  return () => {
    contrastListeners.delete(listener);
  };
};

const increasedContrastNow = () => increasedContrast;

export const useIncreasedContrast = (): boolean =>
  useSyncExternalStore(subscribeContrast, increasedContrastNow, increasedContrastNow);

export const useTheme = (): Theme => themeOf(useColorScheme(), useIncreasedContrast());

export const useLargeText = (): boolean => useWindowDimensions().fontScale >= LARGE_TEXT_SCALE;

const ICON_MAX_SCALE = 1.8;

export const useIconScale = (): number => Math.min(useWindowDimensions().fontScale, ICON_MAX_SCALE);

type StyleSet = Parameters<typeof StyleSheet.create>[0];

export const makeStyles = <S extends StyleSet>(
  build: (theme: Theme) => S & StyleSet,
): (() => Readonly<S>) => {
  const made = new Map<Theme, Readonly<S>>();
  return () => {
    const theme = useTheme();
    const known = made.get(theme);
    if (known) return known;
    const styles = StyleSheet.create(build(theme));
    made.set(theme, styles);
    return styles;
  };
};
