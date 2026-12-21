import { syntheticLevel } from "./envelope";
import { enterSun, hearSun, RESTING, SILENT, type SunPhase, type SunTimeline } from "./sun";

export const SUN_FIXTURES = [
  "wake",
  "listening",
  "heard",
  "thinking",
  "speaking",
  "followup",
  "end",
] as const;
export type SunFixture = (typeof SUN_FIXTURES)[number];

export const isSunFixture = (value: string | null): value is SunFixture =>
  value !== null && (SUN_FIXTURES as readonly string[]).includes(value);

const DEFAULT_SECONDS: Record<SunFixture, number> = {
  wake: 0.9,
  listening: 2.4,
  heard: 1.2,
  thinking: 1,
  speaking: 1.2,
  followup: 2.4,
  end: 1.2,
};

const HISTORY: Record<SunFixture, readonly SunPhase[]> = {
  wake: ["listening"],
  listening: ["listening"],
  heard: ["listening"],
  thinking: ["listening", "thinking"],
  speaking: ["listening", "thinking", "speaking"],
  followup: ["listening", "thinking", "speaking", "followup"],
  end: ["listening", "thinking", "speaking", "rest"],
};

const STEP_MS = 4000;
const HEARD_AFTER_MS = 1200;

const heardIn = (name: SunFixture, phase: SunPhase, isLast: boolean) =>
  phase === "listening" && (name === "heard" || !isLast) && name !== "wake" && name !== "listening";

export const sunFixture = (
  name: SunFixture,
  now: number,
  seconds: number | null,
  reduced: boolean,
): SunTimeline => {
  const phases = HISTORY[name];
  const lastAt = now - (seconds ?? DEFAULT_SECONDS[name]) * 1000;
  return phases.reduce<SunTimeline>((timeline, phase, index) => {
    const isLast = index === phases.length - 1;
    const at = lastAt - (phases.length - 1 - index) * STEP_MS;
    const level = phases[index - 1] === "speaking" ? syntheticLevel(STEP_MS / 1000) : SILENT;
    const entered = enterSun(timeline, phase, at, level, reduced);
    if (!heardIn(name, phase, isLast)) return entered;
    return hearSun(entered, isLast ? at : at + HEARD_AFTER_MS);
  }, RESTING);
};
