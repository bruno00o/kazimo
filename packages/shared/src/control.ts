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
