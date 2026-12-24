import {
  DIAL_LABEL_MAX_LENGTH,
  type DialEvent,
  type DialIcon,
  type DialLabelSet,
  type DialLabels,
  type KioskState,
  type Person,
  tonesOf,
} from "@kazimo/shared";
import type { Strings } from "./i18n";

export type DialIntent =
  | { kind: "answer" }
  | { kind: "decline" }
  | { kind: "hang-up" }
  | { kind: "enter-faces" }
  | { kind: "move-face"; step: 1 | -1 }
  | { kind: "call-face" }
  | { kind: "show-unread" }
  | { kind: "back-to-idle" }
  | { kind: "stop-voice" }
  | { kind: "none" };

export interface DialContext {
  mode: KioskState["kind"];
  unread: number;
  hasFaces: boolean;
  voicePlaying: boolean;
  shownForMs: number;
}

export const PRESS_GRACE_MS = 700;

const WHEEL_ENTERS_FACES = new Set<KioskState["kind"]>(["idle", "message", "assistant"]);

const CALL_MODES = new Set<KioskState["kind"]>(["incoming-call", "in-call"]);

const NONE: DialIntent = { kind: "none" };

export const dialIntentFor = (event: DialEvent, context: DialContext): DialIntent => {
  const { mode } = context;
  if (event.t === "wheel") {
    if (mode === "faces") return { kind: "move-face", step: event.d };
    return WHEEL_ENTERS_FACES.has(mode) && context.hasFaces ? { kind: "enter-faces" } : NONE;
  }
  if (event.t !== "button" || event.k !== "press") return NONE;
  const green = event.b === "green";
  const surprised = context.shownForMs < PRESS_GRACE_MS;
  if (!green && context.voicePlaying && !CALL_MODES.has(mode)) return { kind: "stop-voice" };
  switch (mode) {
    case "incoming-call":
      if (green) return { kind: "answer" };
      if (surprised) return context.voicePlaying ? { kind: "stop-voice" } : NONE;
      return { kind: "decline" };
    case "in-call":
      return green ? NONE : { kind: "hang-up" };
    case "faces":
      return green ? { kind: "call-face" } : { kind: "back-to-idle" };
    case "idle":
      return green && context.unread > 0 ? { kind: "show-unread" } : NONE;
    case "message":
      if (!green) return { kind: "back-to-idle" };
      return context.unread > 0 && !surprised ? { kind: "show-unread" } : NONE;
    default:
      return NONE;
  }
};

export interface DialLabelContext {
  state: KioskState;
  unread: number;
  voicePlaying: boolean;
}

interface DialAction {
  label: string;
  icon: DialIcon;
}

interface DialScreen {
  green: DialAction | null;
  magenta: DialAction | null;
  title: string | null;
  position: { at: number; of: number } | null;
  tint: string | null;
}

const BLANK: DialScreen = { green: null, magenta: null, title: null, position: null, tint: null };

const dialTintOf = (person: Person): string => tonesOf(person.tint).light;

const fitted = (label: string) => [...label].slice(0, DIAL_LABEL_MAX_LENGTH).join("");

const screenOf = ({ state, unread }: DialLabelContext, strings: Strings, titled: boolean): DialScreen => {
  const back: DialAction = { label: strings.dialBack, icon: "back" };
  switch (state.kind) {
    case "incoming-call":
      return {
        ...BLANK,
        green: { label: strings.dialAnswer, icon: "call" },
        magenta: { label: strings.dialDecline, icon: "hangup" },
        title: state.caller.displayName,
        tint: dialTintOf(state.caller),
      };
    case "in-call":
      return {
        ...BLANK,
        magenta: { label: strings.dialHangUp, icon: "hangup" },
        title: state.caller.displayName,
        tint: dialTintOf(state.caller),
      };
    case "faces": {
      const focused = state.people[state.focused];
      const name = focused?.displayName;
      if (!focused || !name) return { ...BLANK, magenta: back };
      return {
        green: {
          label: titled ? strings.dialCallShort : strings.dialCall.replace("{name}", name),
          icon: "call",
        },
        magenta: back,
        title: name,
        position: { at: state.focused + 1, of: state.people.length },
        tint: dialTintOf(focused),
      };
    }
    case "idle":
      return { ...BLANK, green: unread > 0 ? { label: strings.dialShowMessage, icon: "message" } : null };
    case "message":
      return {
        ...BLANK,
        green: unread > 0 ? { label: strings.dialNext, icon: "next" } : null,
        magenta: back,
      };
    default:
      return BLANK;
  }
};

const screenFor = (context: DialLabelContext, strings: Strings, titled: boolean): DialScreen => {
  const screen = screenOf(context, strings, titled);
  const stoppable = context.voicePlaying && !CALL_MODES.has(context.state.kind);
  return stoppable ? { ...screen, magenta: { label: strings.dialStop, icon: "stop" } } : screen;
};

const plainLabels = ({ green, magenta }: DialScreen): DialLabels => ({
  green: fitted(green?.label ?? ""),
  magenta: fitted(magenta?.label ?? ""),
});

const richLabels = (screen: DialScreen): DialLabels => ({
  ...plainLabels(screen),
  ...(screen.title ? { title: fitted(screen.title) } : {}),
  ...screen.position,
  ...(screen.green ? { gi: screen.green.icon } : {}),
  ...(screen.magenta ? { mi: screen.magenta.icon } : {}),
  ...(screen.title && screen.tint ? { tint: screen.tint } : {}),
});

export const dialLabelsFor = (context: DialLabelContext, strings: Strings): DialLabelSet => ({
  plain: plainLabels(screenFor(context, strings, false)),
  rich: richLabels(screenFor(context, strings, true)),
});
