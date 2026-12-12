import {
  type ColorSchemeName,
  StyleSheet,
  type TextStyle,
  useColorScheme,
  useWindowDimensions,
} from "react-native";

export type Palette = {
  ground: string;
  surface: string;
  fill: string;
  separator: string;
  ink: string;
  inkSoft: string;
  inkFaint: string;
  accent: string;
  onAccent: string;
  primary: string;
  onPrimary: string;
  danger: string;
  frameDisc: string;
  onFrameDisc: string;
  onPerson: string;
  bubbleMine: string;
  onBubbleMine: string;
  bubbleTheirs: string;
  inputBorder: string;
  dashed: string;
  typingDots: readonly [string, string, string];
};

export type Theme = { dark: boolean; color: Palette };

const MARINE = "#16213b";
const NOITE = "#0a0f1c";
const CREAM = "#f2efe9";
const VOICE = "#8fb4ff";
const DANGER_ON_DARK = "#f28b82";

export const brand = { marine: MARINE, noite: NOITE, cream: CREAM, voice: VOICE } as const;

export const lightTheme: Theme = {
  dark: false,
  color: {
    ground: CREAM,
    surface: "#fbfaf7",
    fill: "#ebe6dc",
    separator: "#e4ded3",
    ink: MARINE,
    inkSoft: "#4f596b",
    inkFaint: "#8a8f9a",
    accent: "#2c58a8",
    onAccent: "#ffffff",
    primary: MARINE,
    onPrimary: CREAM,
    danger: "#b3261e",
    frameDisc: MARINE,
    onFrameDisc: CREAM,
    onPerson: MARINE,
    bubbleMine: MARINE,
    onBubbleMine: CREAM,
    bubbleTheirs: "#fbfaf7",
    inputBorder: "#ddd6ca",
    dashed: "#b8b1a3",
    typingDots: ["#8a91a0", "#a9aeb9", "#c4c8d0"],
  },
};

const darkTheme: Theme = {
  dark: true,
  color: {
    ground: NOITE,
    surface: MARINE,
    fill: "#24314f",
    separator: "#24314f",
    ink: CREAM,
    inkSoft: "#a9b8cb",
    inkFaint: "#6f7d93",
    accent: VOICE,
    onAccent: NOITE,
    primary: CREAM,
    onPrimary: MARINE,
    danger: DANGER_ON_DARK,
    frameDisc: CREAM,
    onFrameDisc: MARINE,
    onPerson: MARINE,
    bubbleMine: "#2c58a8",
    onBubbleMine: CREAM,
    bubbleTheirs: MARINE,
    inputBorder: "#2b3a5e",
    dashed: "#4a5878",
    typingDots: ["#a9b8cb", "#7d8ca3", "#56647c"],
  },
};

export const callColor = {
  ground: NOITE,
  tile: "#1c2742",
  self: "#2b3a5e",
  disc: MARINE,
  discEdge: "#26365c",
  ink: CREAM,
  inkSoft: "#a9b8cb",
  inkMuted: "#c9d3e0",
  ring: VOICE,
  control: "rgba(242, 239, 233, 0.18)",
  controlOn: CREAM,
  onControlOn: NOITE,
  secondary: "#1f2c4a",
  primary: CREAM,
  onPrimary: MARINE,
  end: "#eb3b3b",
  danger: DANGER_ON_DARK,
  onEnd: "#ffffff",
  pill: "rgba(10, 15, 28, 0.55)",
  chip: "rgba(10, 15, 28, 0.65)",
  scrim: "rgba(10, 15, 28, 0.75)",
  speaking: VOICE,
  selfEdge: "rgba(242, 239, 233, 0.35)",
} as const;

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

const themeOf = (scheme: ColorSchemeName | null | undefined): Theme =>
  scheme === "dark" ? darkTheme : lightTheme;

export const useTheme = (): Theme => themeOf(useColorScheme());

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
