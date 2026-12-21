import { type DialListenState, tokens } from "@kazimo/shared";

export type SunPhase = "rest" | "listening" | "followup" | "thinking" | "speaking";

export interface SunLook {
  readonly rise: number;
  readonly lift: number;
  readonly haloScale: number;
  readonly halo: number;
  readonly scale: number;
  readonly glow: number;
  readonly veil: number;
  readonly fade: number;
}

export interface SunLevel {
  readonly fast: number;
  readonly slow: number;
}

export interface SunTimeline {
  readonly phase: SunPhase;
  readonly since: number;
  readonly from: SunLook;
  readonly heardAt: number | null;
}

export const SILENT: SunLevel = { fast: 0, slow: 0 };

export const HIDDEN: SunLook = {
  rise: 0,
  lift: 0,
  haloScale: 1.45,
  halo: 0,
  scale: 1,
  glow: 0,
  veil: 0,
  fade: 0,
};

export const RESTING: SunTimeline = {
  phase: "rest",
  since: Number.NEGATIVE_INFINITY,
  from: HIDDEN,
  heardAt: null,
};

export const SUN_PULSE = 0.075;
export const SUN_INSET = 148 / 172;
export const SUN_RISEN_Y = 34 / 172;
export const SUN_HIDDEN_Y = -200 / 172;
export const SUN_LIFT = 14 / 172;
const HALO_GAIN = 2.6;
const SUN_MIN_CAP = 0.3;
export const SUN_MAX_SINK = SUN_RISEN_Y + SUN_LIFT + 1 + SUN_PULSE - SUN_MIN_CAP;

const RISE_DELAY_S = 0.1;
const RISE_S = 1.5;
const SET_S = 2.2;
const VEIL_IN_S = tokens.fade.inMs / 1000;
const VEIL_OUT_S = tokens.fade.outMs / 1000;
const VEIL_OUT_DELAY_S = 2;
const STILL_STEP_S = tokens.fade.stepMs / 1000;
const STILL_FADE_IN_S = tokens.fade.inMs / 1000;
const STILL_FADE_OUT_S = 1.2;
const BREATH_S = 4.8;
const HEARD_S = 0.4;
const LISTEN_BLEND_S = 0.8;
const LISTEN_DROP_S = 1;
const SCALE_SETTLE_S = 0.3;
const GATHER_S = 0.9;
const THINK_LIFT_S = 1.2;
const SWELL_S = 2.6;
const SWELL = 0.08;
const SPEAK_BLEND_S = 0.5;
const SPEAK_LIFT_S = 0.6;
const SETTLED_S = Math.max(SET_S, VEIL_OUT_DELAY_S + VEIL_OUT_S, STILL_FADE_OUT_S);

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const lerp = (from: number, to: number, share: number) => from + (to - from) * share;
const ease = (linear: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(linear));
const ramp = (seconds: number, start: number, end: number) => ease((seconds - start) / (end - start));
const breath = (seconds: number) => 0.5 - 0.5 * Math.cos((2 * Math.PI * seconds) / BREATH_S);

interface Live {
  readonly haloScale: number;
  readonly halo: number;
  readonly glow: number;
  readonly scale: number;
  readonly lift: number;
}

const liveOf = (phase: Exclude<SunPhase, "rest">, seconds: number, heard: number, level: SunLevel): Live => {
  const b = breath(seconds);
  switch (phase) {
    case "listening":
      return {
        haloScale: 1.45 + 0.35 * b,
        halo: 0.16 + 0.2 * b + 0.12 * heard,
        glow: 0.7 * heard,
        scale: 1,
        lift: 0,
      };
    case "followup":
      return {
        haloScale: 1.4 + 0.15 * b,
        halo: 0.1 + 0.08 * b + 0.12 * heard,
        glow: 0.7 * heard,
        scale: 1,
        lift: 0,
      };
    case "thinking": {
      const swell =
        seconds > GATHER_S ? Math.sin(Math.PI * clamp((seconds - GATHER_S) / SWELL_S)) ** 2 * SWELL : 0;
      return { haloScale: 1.18, halo: 0.34 + swell, glow: 0.16, scale: 1, lift: 1 };
    }
    case "speaking":
      return {
        haloScale: 1.32 + 0.42 * level.slow,
        halo: 0.16 + 0.32 * level.slow,
        glow: 0.28 * level.fast,
        scale: 1 + SUN_PULSE * clamp(level.fast),
        lift: 1,
      };
  }
};

const STILLS: Record<Exclude<SunPhase, "rest">, Live> = {
  listening: { haloScale: 1.6, halo: 0.28, glow: 0, scale: 1, lift: 0 },
  followup: { haloScale: 1.45, halo: 0.2, glow: 0, scale: 1, lift: 0 },
  thinking: { haloScale: 1.2, halo: 0.34, glow: 0.16, scale: 1, lift: 0 },
  speaking: { haloScale: 1.55, halo: 0.34, glow: 0.12, scale: 1, lift: 0 },
};

const BLENDS: Record<
  Exclude<SunPhase, "rest">,
  { readonly look: number; readonly lift: number; readonly scale: number }
> = {
  listening: { look: LISTEN_BLEND_S, lift: LISTEN_DROP_S, scale: SCALE_SETTLE_S },
  followup: { look: LISTEN_BLEND_S, lift: LISTEN_DROP_S, scale: SCALE_SETTLE_S },
  thinking: { look: GATHER_S, lift: THINK_LIFT_S, scale: SCALE_SETTLE_S },
  speaking: { look: SPEAK_BLEND_S, lift: SPEAK_LIFT_S, scale: SPEAK_BLEND_S },
};

const heardShare = (timeline: SunTimeline, at: number) =>
  timeline.heardAt === null ? 0 : ramp((at - timeline.heardAt) / 1000, 0, HEARD_S);

const settingLook = (from: SunLook, seconds: number, reduced: boolean): SunLook => {
  const veil = from.veil * (1 - ramp(seconds, VEIL_OUT_DELAY_S, VEIL_OUT_DELAY_S + VEIL_OUT_S));
  if (reduced) return { ...from, veil, fade: from.fade * (1 - ramp(seconds, 0, STILL_FADE_OUT_S)) };
  const set = ramp(seconds, 0, SET_S);
  return {
    rise: from.rise * (1 - set),
    lift: from.lift * (1 - set),
    haloScale: from.haloScale,
    halo: from.halo * (1 - set),
    scale: lerp(from.scale, 1, set),
    glow: from.glow * (1 - set),
    veil,
    fade: from.fade,
  };
};

export const sunLookAt = (timeline: SunTimeline, at: number, level: SunLevel, reduced: boolean): SunLook => {
  const seconds = Math.max(0, (at - timeline.since) / 1000);
  const { from, phase } = timeline;
  if (phase === "rest") return settingLook(from, seconds, reduced);
  const heard = heardShare(timeline, at);
  const veil = lerp(from.veil, 1, ramp(seconds, 0, VEIL_IN_S));
  if (reduced) {
    const still = STILLS[phase];
    const step = ramp(seconds, 0, STILL_STEP_S);
    return {
      rise: 1,
      lift: 0,
      haloScale: lerp(from.haloScale, still.haloScale, step),
      halo: lerp(from.halo, still.halo, step),
      scale: 1,
      glow: lerp(from.glow, phase === "listening" || phase === "followup" ? 0.7 * heard : still.glow, step),
      veil,
      fade: lerp(from.fade, 1, ramp(seconds, 0, STILL_FADE_IN_S)),
    };
  }
  const live = liveOf(phase, seconds, heard, level);
  const blend = BLENDS[phase];
  const look = ramp(seconds, 0, blend.look);
  return {
    rise: lerp(from.rise, 1, ramp(seconds, RISE_DELAY_S, RISE_DELAY_S + RISE_S)),
    lift: lerp(from.lift, live.lift, ramp(seconds, 0, blend.lift)),
    haloScale: lerp(from.haloScale, live.haloScale, look),
    halo: lerp(from.halo, live.halo, look),
    scale: lerp(from.scale, live.scale, ramp(seconds, 0, blend.scale)),
    glow: lerp(from.glow, live.glow, look),
    veil,
    fade: 1,
  };
};

export const enterSun = (
  timeline: SunTimeline,
  phase: SunPhase,
  at: number,
  level: SunLevel,
  reduced: boolean,
): SunTimeline => {
  if (phase === timeline.phase) return timeline;
  return { phase, since: at, from: sunLookAt(timeline, at, level, reduced), heardAt: null };
};

export const hearSun = (timeline: SunTimeline, at: number): SunTimeline =>
  timeline.heardAt === null && (timeline.phase === "listening" || timeline.phase === "followup")
    ? { ...timeline, heardAt: at }
    : timeline;

export const followSignal = (
  timeline: SunTimeline,
  signal: { readonly s: DialListenState; readonly followup: boolean },
  at: number,
  level: SunLevel,
  reduced: boolean,
): SunTimeline => {
  switch (signal.s) {
    case "wait": {
      const phase = signal.followup ? "followup" : "listening";
      const entered = enterSun(timeline, phase, at, level, reduced);
      return entered === timeline ? { ...timeline, heardAt: null } : entered;
    }
    case "hear":
      return hearSun(
        enterSun(timeline, timeline.phase === "followup" ? "followup" : "listening", at, level, reduced),
        at,
      );
    case "think":
      return enterSun(timeline, "thinking", at, level, reduced);
    case "speak":
      return enterSun(timeline, "speaking", at, level, reduced);
    case "off":
      return enterSun(timeline, "rest", at, level, reduced);
  }
};

export const sunSettled = (timeline: SunTimeline, at: number) =>
  timeline.phase === "rest" && (at - timeline.since) / 1000 >= SETTLED_S;

export const sunVisible = (look: SunLook) => look.fade * look.rise > 0.001;

export const sunHeight = (look: SunLook) => lerp(SUN_HIDDEN_Y, SUN_RISEN_Y, look.rise) + SUN_LIFT * look.lift;

export const sunStyle = (look: SunLook, night: boolean): Record<string, string> => ({
  "--sun-inset": SUN_INSET.toFixed(4),
  "--sun-risen": SUN_RISEN_Y.toFixed(4),
  "--sun-drop": (SUN_RISEN_Y - sunHeight(look)).toFixed(4),
  "--sun-scale": look.scale.toFixed(4),
  "--halo-scale": look.haloScale.toFixed(4),
  "--halo-alpha": (clamp(look.halo * HALO_GAIN) * look.rise).toFixed(4),
  "--sun-glow": clamp(look.glow).toFixed(4),
  "--sun-fade": (look.fade * (night ? tokens.opacity.sunNight : 1)).toFixed(4),
});

export const veilStyle = (look: SunLook): Record<string, string> => ({
  "--sun-veil": (look.veil * tokens.opacity.sunVeil).toFixed(4),
  "--sun-dim": look.veil.toFixed(4),
});

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export const sunSinkFor = (
  boxes: readonly Box[],
  width: number,
  height: number,
  size: number,
  gap: number,
) => {
  if (size <= 0) return 0;
  const centerX = width - SUN_INSET * size;
  const centerY = height - (SUN_RISEN_Y + SUN_LIFT) * size;
  const reach = size * (1 + SUN_PULSE) + gap;
  const sink = boxes.reduce((deepest, box) => {
    const dx = Math.max(box.left - centerX, 0, centerX - box.right);
    if (dx >= reach || box.top >= height) return deepest;
    const clearY = box.bottom + Math.sqrt(reach * reach - dx * dx);
    return Math.max(deepest, (clearY - centerY) / size);
  }, 0);
  return Math.min(SUN_MAX_SINK, sink);
};
