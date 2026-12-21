import { isPersonTint, type PersonTint } from "./tints";

export const CONTROL_EVENT_TYPE = "dev.kazimo.control";
export const CONTACT_EVENT_TYPE = "dev.kazimo.contact";
export const FRAME_EVENT_TYPE = "dev.kazimo.frame";
export const CONTROL_ADMIN_POWER_LEVEL = 100;

export interface FrameStatusContent {
  hasAdmin?: boolean;
}

export const frameStatusOf = (content: unknown): boolean =>
  typeof content === "object" && content !== null && (content as FrameStatusContent).hasAdmin === true;

export interface ContactContent {
  name?: string;
  tint?: PersonTint;
}

export interface FrameContact {
  userId: string;
  name: string;
  tint?: PersonTint;
}

export const contactStateKeyOf = (userId: string): string => userId.replace(/^@/, "");

export const contactUserIdOf = (stateKey: string): string | null =>
  stateKey.length > 0 && !stateKey.startsWith("@") && stateKey.includes(":") ? `@${stateKey}` : null;

export const contactOf = (stateKey: string, content: unknown): FrameContact | null => {
  const userId = contactUserIdOf(stateKey);
  if (!userId) return null;
  if (typeof content !== "object" || content === null) return null;
  const name = (content as ContactContent).name;
  if (typeof name !== "string" || name.trim().length === 0) return null;
  const tint = tintOfContent(content);
  return tint ? { userId, name: name.trim(), tint } : { userId, name: name.trim() };
};

export const tintOfContent = (content: unknown): PersonTint | null => {
  if (typeof content !== "object" || content === null) return null;
  const tint = (content as ContactContent).tint;
  return isPersonTint(tint) ? tint : null;
};

export const contactContentWithTint = (content: unknown, tint: PersonTint): ContactContent => ({
  ...(typeof content === "object" && content !== null ? (content as ContactContent) : {}),
  tint,
});

export const SETTINGS_EVENT_TYPE = "dev.kazimo.settings";
export const SETTINGS_STATE_KEY = "";

export const FRAME_LANGUAGES = ["en", "fr-FR", "pt-PT", "es-ES"] as const;
export type FrameLanguage = (typeof FRAME_LANGUAGES)[number];
export const DEFAULT_FRAME_LANGUAGE: FrameLanguage = "en";

export const FRAME_LANGUAGE_NAMES: Record<FrameLanguage, string> = {
  en: "English",
  "fr-FR": "Français",
  "pt-PT": "Português (Portugal)",
  "es-ES": "Español",
};

export const isFrameLanguage = (value: unknown): value is FrameLanguage =>
  typeof value === "string" && (FRAME_LANGUAGES as readonly string[]).includes(value);

export const frameLanguageOf = (tag: string): FrameLanguage => {
  if (isFrameLanguage(tag)) return tag;
  const base = tag.split("-")[0]?.toLowerCase() ?? "";
  return FRAME_LANGUAGES.find((lang) => lang.split("-")[0] === base) ?? DEFAULT_FRAME_LANGUAGE;
};

export interface FrameSettingsContent {
  lang?: string;
  wakeWord?: unknown;
}

export interface FrameSettings {
  lang: FrameLanguage | null;
}

export const NO_FRAME_SETTINGS: FrameSettings = { lang: null };

export const frameSettingsOf = (content: unknown): FrameSettings => {
  if (typeof content !== "object" || content === null || Array.isArray(content)) return NO_FRAME_SETTINGS;
  const lang = (content as FrameSettingsContent).lang;
  return { lang: isFrameLanguage(lang) ? lang : null };
};

export const frameSettingsWith = (
  content: unknown,
  patch: Partial<FrameSettings>,
): Record<string, unknown> => {
  const current =
    typeof content === "object" && content !== null && !Array.isArray(content)
      ? (content as Record<string, unknown>)
      : {};
  const next: Record<string, unknown> = { ...current };
  if (patch.lang !== undefined) {
    if (patch.lang === null) delete next.lang;
    else next.lang = patch.lang;
  }
  return next;
};

export const frameSettingsEqual = (a: FrameSettings, b: FrameSettings): boolean => a.lang === b.lang;
