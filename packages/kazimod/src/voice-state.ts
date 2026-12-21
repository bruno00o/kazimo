import type { DialListenState } from "@kazimo/shared";

export const VOICE_REST_GRACE_MS = 600;

export type VoiceSignal =
  | { readonly s: "wait"; readonly ms: number; readonly followup: boolean }
  | { readonly s: Exclude<DialListenState, "wait"> };

export type VoiceSchedule = (run: () => void, delayMs: number) => () => void;

export interface VoiceState {
  current(): DialListenState;
  windowOpened(waitMs: number, followup: boolean): void;
  speechHeard(): void;
  windowClosed(): void;
  thinking(on: boolean): void;
  voice(playing: boolean): void;
  reset(): void;
  dispose(): void;
}

export function createVoiceState(emit: (signal: VoiceSignal) => void, schedule: VoiceSchedule): VoiceState {
  let current: DialListenState = "off";
  let cancelRest: (() => void) | null = null;

  const cancelPending = () => {
    cancelRest?.();
    cancelRest = null;
  };

  const show = (signal: VoiceSignal) => {
    cancelPending();
    if (signal.s !== "wait" && signal.s === current) return;
    current = signal.s;
    emit(signal);
  };

  const rest = () => {
    if (current === "off" || cancelRest) return;
    cancelRest = schedule(() => {
      cancelRest = null;
      show({ s: "off" });
    }, VOICE_REST_GRACE_MS);
  };

  return {
    current: () => current,
    windowOpened(waitMs, followup) {
      show({ s: "wait", ms: waitMs, followup });
    },
    speechHeard() {
      show({ s: "hear" });
    },
    windowClosed() {
      if (current === "wait" || current === "hear") rest();
    },
    thinking(on) {
      if (on) show({ s: "think" });
      else if (current === "think") rest();
    },
    voice(playing) {
      if (playing) show({ s: "speak" });
      else if (current === "speak") rest();
    },
    reset() {
      show({ s: "off" });
    },
    dispose() {
      cancelPending();
      if (current !== "off") show({ s: "off" });
    },
  };
}
