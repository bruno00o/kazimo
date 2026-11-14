export const DIAL_BAUD_RATE = 115200;
export const DIAL_LABEL_MAX_LENGTH = 24;

export const DIAL_BUTTONS = ["green", "magenta"] as const;
export type DialButton = (typeof DIAL_BUTTONS)[number];

export const DIAL_BUTTON_KINDS = ["press", "release"] as const;
export type DialButtonKind = (typeof DIAL_BUTTON_KINDS)[number];

export const DIAL_ICONS = ["call", "hangup", "back", "stop", "message", "next"] as const;
export type DialIcon = (typeof DIAL_ICONS)[number];

export const DIAL_LISTEN_STATES = ["wait", "hear", "off"] as const;
export type DialListenState = (typeof DIAL_LISTEN_STATES)[number];

export const DIAL_CAPABILITIES = ["title", "icons", "listen", "volume"] as const;
export type DialCapability = (typeof DIAL_CAPABILITIES)[number];

export type DialEvent =
  | { t: "hello"; fw: string; caps?: readonly DialCapability[] }
  | { t: "wheel"; d: 1 | -1 }
  | { t: "button"; b: DialButton; k: DialButtonKind }
  | { t: "maintenance" }
  | { t: "pong" };

export interface DialLabels {
  green: string;
  magenta: string;
  title?: string;
  at?: number;
  of?: number;
  gi?: DialIcon;
  mi?: DialIcon;
}

export interface DialLabelSet {
  plain: DialLabels;
  rich: DialLabels;
}

export type DialCommand =
  | ({ t: "labels" } & DialLabels)
  | { t: "listen"; s: DialListenState; ms?: number }
  | { t: "hello" }
  | { t: "ping" };

const isOneOf = <T extends string>(values: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (values as readonly string[]).includes(value);

const helloOf = (message: Record<string, unknown>): DialEvent | null => {
  if (typeof message.fw !== "string") return null;
  if (!Array.isArray(message.caps)) return { t: "hello", fw: message.fw };
  const caps = message.caps.filter((cap): cap is DialCapability => isOneOf(DIAL_CAPABILITIES, cap));
  return { t: "hello", fw: message.fw, caps };
};

export const parseDialEvent = (line: string): DialEvent | null => {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const message = parsed as Record<string, unknown>;
  switch (message.t) {
    case "hello":
      return helloOf(message);
    case "wheel":
      return message.d === 1 || message.d === -1 ? { t: "wheel", d: message.d } : null;
    case "button":
      return isOneOf(DIAL_BUTTONS, message.b) && isOneOf(DIAL_BUTTON_KINDS, message.k)
        ? { t: "button", b: message.b, k: message.k }
        : null;
    case "maintenance":
      return { t: "maintenance" };
    case "pong":
      return { t: "pong" };
    default:
      return null;
  }
};

const withoutIcons = ({ gi: _green, mi: _magenta, ...labels }: DialLabels): DialLabels => labels;

const iconsOf = ({ gi, mi }: DialLabels): Pick<DialLabels, "gi" | "mi"> => ({
  ...(gi ? { gi } : {}),
  ...(mi ? { mi } : {}),
});

export const dialLabelsCommand = (set: DialLabelSet, caps: ReadonlySet<DialCapability>): DialCommand => ({
  t: "labels",
  ...withoutIcons(caps.has("title") ? set.rich : set.plain),
  ...(caps.has("icons") ? iconsOf(set.rich) : {}),
});

export const encodeDialCommand = (command: DialCommand): string => `${JSON.stringify(command)}\n`;
