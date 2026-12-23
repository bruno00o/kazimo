import {
  DIAL_CAPABILITIES,
  DIAL_ICONS,
  DIAL_LABEL_MAX_LENGTH,
  DIAL_LISTEN_STATES,
  type DialCommand,
  type DialEvent,
  type DialIcon,
  type DialLabels,
  type DialListenState,
  isDialTint,
} from "dial";

export const FIRMWARE_VERSION = "2.3.1-moddable";

export const STYLES = ["parity", "rows", "pills", "icons"] as const;
export type Style = (typeof STYLES)[number];

export const ICONS = DIAL_ICONS;
export type IconId = DialIcon;

export const LISTEN_STATES = DIAL_LISTEN_STATES;
export type ListenState = DialListenState;

export const CAPABILITIES = DIAL_CAPABILITIES;
export type Capability = (typeof CAPABILITIES)[number];

export const VOLUME_MAX_STEPS = 20;
export const LISTEN_MAX_MS = 60000;
export const FACES_MAX_POSITIONS = 99;

export interface Labels {
  readonly green: string;
  readonly magenta: string;
  readonly title: string;
  readonly at: number;
  readonly of: number;
  readonly greenIcon: IconId | null;
  readonly magentaIcon: IconId | null;
  readonly tint: number | null;
}

export const EMPTY_LABELS: Labels = {
  green: "",
  magenta: "",
  title: "",
  at: 0,
  of: 0,
  greenIcon: null,
  magentaIcon: null,
  tint: null,
};

export type Command =
  | { readonly t: "ping" }
  | { readonly t: "hello" }
  | { readonly t: "labels"; readonly labels: Labels }
  | { readonly t: "listen"; readonly state: ListenState; readonly ms: number }
  | { readonly t: "screen"; readonly on: boolean }
  | { readonly t: "volume"; readonly level: number; readonly max: number }
  | { readonly t: "stats" }
  | { readonly t: "style"; readonly style: Style };

export type ProposedLabels = { t: "labels" } & DialLabels;

export type ProposedCommand = DialCommand | ProposedLabels | { t: "volume"; v: number; max: number };

export interface Hello {
  t: "hello";
  fw: string;
  caps: readonly Capability[];
}

export interface Stats {
  t: "stats";
  fw: string;
  style: Style;
  uptimeMs: number;
  free: number;
  minFree: number;
  largest: number;
  frames: number;
  fullMs: number;
  partialMs: number;
  maxMs: number;
}

export type Outbound = DialEvent | Hello | Stats;

const isOneOf = <T extends string>(values: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (values as readonly string[]).includes(value);

const clampInteger = (value: unknown, low: number, high: number, fallback: number): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(high, Math.max(low, Math.round(value)));
};

export const fitLabel = (value: unknown): string => {
  if (typeof value !== "string") return "";
  const visible = [...value].filter((character) => character >= " ");
  return visible.slice(0, DIAL_LABEL_MAX_LENGTH).join("").trim();
};

export const parseTint = (value: unknown): number | null => (isDialTint(value) ? Number.parseInt(value.slice(1), 16) : null);

const parseLabels = (message: Record<string, unknown>): Labels => {
  const of = clampInteger(message.of, 0, FACES_MAX_POSITIONS, 0);
  return {
    green: fitLabel(message.green),
    magenta: fitLabel(message.magenta),
    title: fitLabel(message.title),
    of,
    at: of > 0 ? clampInteger(message.at, 1, of, 1) : 0,
    greenIcon: isOneOf(ICONS, message.gi) ? message.gi : null,
    magentaIcon: isOneOf(ICONS, message.mi) ? message.mi : null,
    tint: parseTint(message.tint),
  };
};

export const parseCommand = (line: string): Command | null => {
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
    case "ping":
      return { t: "ping" };
    case "hello":
      return { t: "hello" };
    case "labels":
      return { t: "labels", labels: parseLabels(message) };
    case "listen":
      return isOneOf(LISTEN_STATES, message.s)
        ? { t: "listen", state: message.s, ms: clampInteger(message.ms, 0, LISTEN_MAX_MS, 0) }
        : null;
    case "screen":
      return typeof message.on === "boolean" ? { t: "screen", on: message.on } : null;
    case "volume": {
      const max = clampInteger(message.max, 1, VOLUME_MAX_STEPS, 0);
      return max > 0 ? { t: "volume", level: clampInteger(message.v, 0, max, 0), max } : null;
    }
    case "stats":
      return { t: "stats" };
    case "style":
      return isOneOf(STYLES, message.v) ? { t: "style", style: message.v } : null;
    default:
      return null;
  }
};

export const hello = (): Hello => ({ t: "hello", fw: FIRMWARE_VERSION, caps: CAPABILITIES });

export const encode = (message: Outbound): string => `${JSON.stringify(message)}\n`;
