import type { ListenState } from "protocol";

export type SunPhase = "rest" | "listening" | "thinking" | "speaking";

export interface SunLook {
  readonly rise: number;
  readonly lift: number;
  readonly haloScale: number;
  readonly halo: number;
  readonly glow: number;
}

export interface SunTimeline {
  readonly phase: SunPhase;
  readonly since: number;
  readonly from: SunLook;
}

export const SUN_X = 90;
export const SUN_RADIUS = 38;
export const SUN_RISEN_Y = 222;
export const SUN_HIDDEN_Y = 290;
export const SUN_LIFT = 5;
export const SUN_SPEAK_GLOW = 0.55;
export const SUN_FRAME_MS = 40;
export const SUN_SET_MS = 2200;
export const HALO_GAIN = 2.6;
export const HALO_MAX_SCALE = 1.8;
const HALO_PROFILE: readonly (readonly [number, number])[] = [
  [0.5, 0.62],
  [0.76, 0.2],
  [1, 0],
];
const HALO_RING_COUNT = 8;
const HALO_INNER = 0.56;

const haloProfile = (share: number) => {
  const after = HALO_PROFILE.findIndex(([at]) => at >= share);
  if (after <= 0) return HALO_PROFILE[Math.max(0, after)][1];
  const [fromAt, fromAlpha] = HALO_PROFILE[after - 1];
  const [toAt, toAlpha] = HALO_PROFILE[after];
  return fromAlpha + ((toAlpha - fromAlpha) * (share - fromAt)) / (toAt - fromAt);
};

const haloRings = () => {
  const step = (1 - HALO_INNER) / HALO_RING_COUNT;
  let covered = 0;
  return Array.from({ length: HALO_RING_COUNT }, (_, index) => {
    const outer = 1 - index * step;
    const target = haloProfile(outer - step / 2);
    const weight = 1 - (1 - target) / (1 - covered);
    covered = target;
    return [outer, weight] as const;
  });
};

export const HALO_RINGS: readonly (readonly [number, number])[] = haloRings();

const RISE_DELAY_S = 0.1;
const RISE_S = 1.5;
const SET_S = SUN_SET_MS / 1000;
const BREATH_S = 4.8;
const GATHER_S = 0.9;
const SWELL_S = 2.6;
const SWELL = 0.08;
const VISIBLE_RISE = 0.001;
const BOUNDS_MARGIN = 2;
const SCREEN = 240;

export const SUN_HIDDEN: SunLook = { rise: 0, lift: 0, haloScale: 1.45, halo: 0, glow: 0 };

export const SUN_RESTING: SunTimeline = { phase: "rest", since: Number.NEGATIVE_INFINITY, from: SUN_HIDDEN };

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const lerp = (from: number, to: number, share: number) => from + (to - from) * share;
const ease = (linear: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(linear));
const ramp = (seconds: number, start: number, end: number) => ease((seconds - start) / (end - start));
const breath = (seconds: number) => 0.5 - 0.5 * Math.cos((2 * Math.PI * seconds) / BREATH_S);

export const sunPhaseOf = (state: ListenState): SunPhase => {
  switch (state) {
    case "wait":
    case "hear":
      return "listening";
    case "think":
      return "thinking";
    case "speak":
      return "speaking";
    case "off":
      return "rest";
  }
};

interface Live {
  readonly haloScale: number;
  readonly halo: number;
  readonly glow: number;
  readonly lift: number;
  readonly blend: number;
  readonly liftBlend: number;
}

const liveOf = (phase: Exclude<SunPhase, "rest">, seconds: number): Live => {
  const b = breath(seconds);
  switch (phase) {
    case "listening":
      return { haloScale: 1.45 + 0.35 * b, halo: 0.16 + 0.2 * b, glow: 0, lift: 0, blend: 0.8, liftBlend: 1 };
    case "thinking": {
      const swell = seconds > GATHER_S ? Math.sin(Math.PI * clamp((seconds - GATHER_S) / SWELL_S)) ** 2 * SWELL : 0;
      return { haloScale: 1.18, halo: 0.34 + swell, glow: 0, lift: 1, blend: GATHER_S, liftBlend: 1.2 };
    }
    case "speaking":
      return { haloScale: 1.4 + 0.2 * b, halo: 0.3 + 0.1 * b, glow: SUN_SPEAK_GLOW, lift: 1, blend: 0.5, liftBlend: 0.6 };
  }
};

export const sunLookAt = (timeline: SunTimeline, now: number): SunLook => {
  const seconds = Math.max(0, (now - timeline.since) / 1000);
  const { from, phase } = timeline;
  if (phase === "rest") {
    const set = ramp(seconds, 0, SET_S);
    return {
      rise: from.rise * (1 - set),
      lift: from.lift * (1 - set),
      haloScale: from.haloScale,
      halo: from.halo * (1 - set),
      glow: from.glow * (1 - set),
    };
  }
  const live = liveOf(phase, seconds);
  const share = ramp(seconds, 0, live.blend);
  return {
    rise: lerp(from.rise, 1, ramp(seconds, RISE_DELAY_S, RISE_DELAY_S + RISE_S)),
    lift: lerp(from.lift, live.lift, ramp(seconds, 0, live.liftBlend)),
    haloScale: lerp(from.haloScale, live.haloScale, share),
    halo: lerp(from.halo, live.halo, share),
    glow: lerp(from.glow, live.glow, share),
  };
};

export const enterSun = (timeline: SunTimeline, phase: SunPhase, now: number): SunTimeline =>
  phase === timeline.phase ? timeline : { phase, since: now, from: sunLookAt(timeline, now) };

export const sunAfter = (states: readonly ListenState[], seconds: number, stepMs: number): SunLook => {
  const now = (states.length - 1) * stepMs + seconds * 1000;
  const timeline = states.reduce((current, state, index) => enterSun(current, sunPhaseOf(state), index * stepMs), SUN_RESTING);
  return sunLookAt(timeline, now);
};

export const sunVisible = (look: SunLook) => look.rise > VISIBLE_RISE;

export const sunCenterY = (look: SunLook) => lerp(SUN_HIDDEN_Y, SUN_RISEN_Y, look.rise) - SUN_LIFT * look.lift;

export const haloAlpha = (look: SunLook) => clamp(look.halo * HALO_GAIN) * look.rise;

export const sunKey = (look: SunLook) =>
  `${Math.round(sunCenterY(look) * 2)},${Math.round(look.haloScale * SUN_RADIUS)},${Math.round(haloAlpha(look) * 64)},${Math.round(look.glow * 64)}`;

const reach = SUN_RADIUS * HALO_MAX_SCALE + BOUNDS_MARGIN;
const top = Math.floor(SUN_RISEN_Y - SUN_LIFT - reach);
const left = Math.floor(SUN_X - reach);

export const SUN_BOUNDS = {
  x: left,
  y: top,
  width: Math.ceil(SUN_X + reach) - left,
  height: SCREEN - top,
} as const;
