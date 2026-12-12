import type { Labels } from "protocol";

export const FADE_MS = 200;
export const SLIDE_MS = 180;
export const BREATH_PERIOD_MS = 2600;
export const BREATH_FLOOR = 0.45;
export const TRANSITION_FRAME_MS = 20;
export const BREATH_FRAME_MS = 40;
export const BREATH_REDRAW_STEP = 1 / 32;
export const LISTEN_FRAME_MS = 16;

export type Step = -1 | 0 | 1;

const TAU = Math.PI * 2;

export const clampUnit = (value: number) => Math.min(1, Math.max(0, value));

export const easeOut = (linear: number) => 1 - (1 - clampUnit(linear)) ** 3;

export const progressAt = (elapsed: number, duration: number) => (duration > 0 ? clampUnit(elapsed / duration) : 1);

export const breathLevel = (elapsed: number) =>
  BREATH_FLOOR + (1 - BREATH_FLOOR) * (0.5 + 0.5 * Math.cos((TAU * Math.max(0, elapsed)) / BREATH_PERIOD_MS));

export const slideStep = (before: Labels, after: Labels): Step => {
  if (before.of < 2 || before.of !== after.of || before.at === after.at) return 0;
  return after.at > before.at ? 1 : -1;
};

export const durationOf = (step: Step) => (step === 0 ? FADE_MS : SLIDE_MS);
