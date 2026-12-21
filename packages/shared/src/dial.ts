export const DIAL_BAUD_RATE = 115200;
export const DIAL_LABEL_MAX_LENGTH = 24;
export const DIAL_HEARTBEAT_MS = 2000;
export const DIAL_SILENCE_MS = 6000;

export const DIAL_BUTTONS = ["green", "magenta"] as const;
export type DialButton = (typeof DIAL_BUTTONS)[number];

export const DIAL_BUTTON_KINDS = ["press", "release"] as const;
export type DialButtonKind = (typeof DIAL_BUTTON_KINDS)[number];

export const DIAL_ICONS = ["call", "hangup", "back", "stop", "message", "next"] as const;
export type DialIcon = (typeof DIAL_ICONS)[number];

export const DIAL_LISTEN_STATES = ["wait", "hear", "think", "speak", "off"] as const;
export type DialListenState = (typeof DIAL_LISTEN_STATES)[number];

export const DIAL_CAPABILITIES = ["title", "icons", "listen", "volume", "tint", "screen", "sun"] as const;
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
  tint?: string;
}

export interface DialLabelSet {
  plain: DialLabels;
  rich: DialLabels;
}

export type DialCommand =
  | ({ t: "labels" } & DialLabels)
  | { t: "listen"; s: DialListenState; ms?: number }
  | { t: "screen"; on: boolean }
  | { t: "hello" }
  | { t: "ping" };

const DIAL_TINT_PATTERN = /^#[0-9a-fA-F]{6}$/;

export const isDialTint = (value: unknown): value is string =>
  typeof value === "string" && DIAL_TINT_PATTERN.test(value);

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

const withoutExtras = ({ gi: _green, mi: _magenta, tint: _tint, ...labels }: DialLabels): DialLabels =>
  labels;

const iconsOf = ({ gi, mi }: DialLabels): Pick<DialLabels, "gi" | "mi"> => ({
  ...(gi ? { gi } : {}),
  ...(mi ? { mi } : {}),
});

export const dialLabelsCommand = (set: DialLabelSet, caps: ReadonlySet<DialCapability>): DialCommand => ({
  t: "labels",
  ...withoutExtras(caps.has("title") ? set.rich : set.plain),
  ...(caps.has("icons") ? iconsOf(set.rich) : {}),
  ...(caps.has("tint") && isDialTint(set.rich.tint) ? { tint: set.rich.tint } : {}),
});

export const dialScreenCommand = (on: boolean, caps: ReadonlySet<DialCapability>): DialCommand | null =>
  caps.has("screen") ? { t: "screen", on } : null;

export const encodeDialCommand = (command: DialCommand): string => `${JSON.stringify(command)}\n`;
