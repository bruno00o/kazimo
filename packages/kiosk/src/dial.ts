import { DIAL_LABEL_MAX_LENGTH, type DialEvent, type KioskState } from "@kazimo/shared";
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
}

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
  if (!green && context.voicePlaying && !CALL_MODES.has(mode)) return { kind: "stop-voice" };
  switch (mode) {
    case "incoming-call":
      return green ? { kind: "answer" } : { kind: "decline" };
    case "in-call":
      return green ? NONE : { kind: "hang-up" };
    case "faces":
      return green ? { kind: "call-face" } : { kind: "back-to-idle" };
    case "idle":
      return green && context.unread > 0 ? { kind: "show-unread" } : NONE;
    case "message":
      if (!green) return { kind: "back-to-idle" };
      return context.unread > 0 ? { kind: "show-unread" } : NONE;
    default:
      return NONE;
  }
};

export interface DialLabelContext {
  mode: KioskState["kind"];
  unread: number;
  focusedName: string | null;
  voicePlaying: boolean;
}

const fitted = (label: string) => [...label].slice(0, DIAL_LABEL_MAX_LENGTH).join("");

const labelsOf = (context: DialLabelContext, strings: Strings): [string, string] => {
  switch (context.mode) {
    case "incoming-call":
      return [strings.dialAnswer, strings.dialDecline];
    case "in-call":
      return ["", strings.dialHangUp];
    case "faces":
      return [
        context.focusedName ? strings.dialCall.replace("{name}", context.focusedName) : "",
        strings.dialBack,
      ];
    case "idle":
      return [context.unread > 0 ? strings.dialShowMessage : "", ""];
    case "message":
      return [context.unread > 0 ? strings.dialNextMessage : "", strings.dialBack];
    default:
      return ["", ""];
  }
};

export const dialLabelsFor = (context: DialLabelContext, strings: Strings): [string, string] => {
  const [green, magenta] = labelsOf(context, strings);
  const stoppable = context.voicePlaying && !CALL_MODES.has(context.mode);
  return [fitted(green), fitted(stoppable ? strings.dialStop : magenta)];
};
