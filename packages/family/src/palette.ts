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
  onDanger: string;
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

const MARINE = "#16213b";
const NOITE = "#0a0f1c";
const CREAM = "#f2efe9";
const VOICE = "#8fb4ff";
const VOICE_ON_LIGHT = "#2c58a8";
const DANGER_ON_DARK = "#f28b82";

export const brand = { marine: MARINE, noite: NOITE, cream: CREAM, voice: VOICE } as const;

const lightPalette: Palette = {
  ground: CREAM,
  surface: "#fbfaf7",
  fill: "#ebe6dc",
  separator: "#e4ded3",
  ink: MARINE,
  inkSoft: "#4f596b",
  inkFaint: "#596070",
  accent: VOICE_ON_LIGHT,
  onAccent: "#ffffff",
  primary: MARINE,
  onPrimary: CREAM,
  danger: "#b3261e",
  onDanger: "#ffffff",
  frameDisc: MARINE,
  onFrameDisc: CREAM,
  onPerson: MARINE,
  bubbleMine: MARINE,
  onBubbleMine: CREAM,
  bubbleTheirs: "#fbfaf7",
  inputBorder: "#ddd6ca",
  dashed: "#b8b1a3",
  typingDots: ["#8a91a0", "#a9aeb9", "#c4c8d0"],
};

const darkPalette: Palette = {
  ground: NOITE,
  surface: MARINE,
  fill: "#24314f",
  separator: "#24314f",
  ink: CREAM,
  inkSoft: "#a9b8cb",
  inkFaint: "#8e9bb1",
  accent: VOICE,
  onAccent: NOITE,
  primary: CREAM,
  onPrimary: MARINE,
  danger: DANGER_ON_DARK,
  onDanger: NOITE,
  frameDisc: CREAM,
  onFrameDisc: MARINE,
  onPerson: MARINE,
  bubbleMine: VOICE_ON_LIGHT,
  onBubbleMine: CREAM,
  bubbleTheirs: MARINE,
  inputBorder: "#2b3a5e",
  dashed: "#4a5878",
  typingDots: ["#a9b8cb", "#7d8ca3", "#56647c"],
};

const lightContrastPalette: Palette = {
  ...lightPalette,
  separator: "#d6cebf",
  inkSoft: "#2e3646",
  inkFaint: "#3b4354",
  accent: "#1d4690",
  danger: "#8f1d16",
  bubbleTheirs: "#ffffff",
  surface: "#ffffff",
  inputBorder: "#8c8473",
  dashed: "#7a7262",
  typingDots: ["#3a4354", "#5a6274", "#7a8294"],
};

const darkContrastPalette: Palette = {
  ...darkPalette,
  surface: "#1c2846",
  fill: "#2a3858",
  separator: "#34446a",
  inkSoft: "#dce3ed",
  inkFaint: "#c8d1de",
  accent: "#c2d6ff",
  danger: "#ffb4ab",
  bubbleMine: "#1d4690",
  bubbleTheirs: "#1c2846",
  inputBorder: "#5b6e9c",
  dashed: "#7d8aa6",
  typingDots: ["#e1e7f0", "#b4c0d1", "#8e9bb1"],
};

export const palettes = {
  light: lightPalette,
  dark: darkPalette,
  lightContrast: lightContrastPalette,
  darkContrast: darkContrastPalette,
} as const;

export const previewBanner = {
  stage: MARINE,
  glass: "rgba(242, 239, 233, 0.94)",
  glassSoft: "rgba(242, 239, 233, 0.86)",
  ink: MARINE,
  inkSoft: lightPalette.inkSoft,
  disc: MARINE,
  onDisc: CREAM,
} as const;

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
  end: "#d6342f",
  danger: DANGER_ON_DARK,
  onEnd: "#ffffff",
  pill: "rgba(10, 15, 28, 0.55)",
  chip: "rgba(10, 15, 28, 0.65)",
  scrim: "rgba(10, 15, 28, 0.75)",
  speaking: VOICE,
  selfEdge: "rgba(242, 239, 233, 0.35)",
} as const;

export const pendingOpacity = 0.8;
