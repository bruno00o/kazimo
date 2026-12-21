import type { SunLevel } from "./sun";

const ATTACK_MS = 70;
const RELEASE_MS = 240;
const AVERAGE_MS = 600;
const PEAK_DECAY_MS = 3000;
const PEAK_FLOOR = 0.02;
const LOUDNESS_CURVE = 0.75;
const MAX_STEP_MS = 100;

const SYLLABLE_HZ = 4.3;
const PHRASE_HZ = 0.9;
const AVERAGE_HZ = 0.35;

export interface Envelope {
  step(rms: number, dtMs: number): SunLevel;
  reset(): void;
}

const share = (dtMs: number, timeMs: number) => 1 - Math.exp(-dtMs / timeMs);

export function createEnvelope(): Envelope {
  let fast = 0;
  let slow = 0;
  let peak = PEAK_FLOOR;
  return {
    step(rms, dtMs) {
      const dt = Math.min(MAX_STEP_MS, Math.max(0, dtMs));
      const level = Math.max(0, rms);
      peak = Math.max(level, PEAK_FLOOR, peak * Math.exp(-dt / PEAK_DECAY_MS));
      const loudness = level / peak;
      fast += share(dt, loudness > fast ? ATTACK_MS : RELEASE_MS) * (loudness - fast);
      slow += share(dt, AVERAGE_MS) * (loudness - slow);
      return { fast: fast ** LOUDNESS_CURVE, slow };
    },
    reset() {
      fast = 0;
      slow = 0;
      peak = PEAK_FLOOR;
    },
  };
}

export const rmsOf = (samples: Float32Array) => {
  let energy = 0;
  for (const sample of samples) energy += sample * sample;
  return samples.length ? Math.sqrt(energy / samples.length) : 0;
};

export const syntheticLevel = (seconds: number): SunLevel => {
  const syllable = Math.max(0, Math.sin(2 * Math.PI * SYLLABLE_HZ * seconds)) ** 0.6;
  const phrase = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(2 * Math.PI * PHRASE_HZ * seconds + 1));
  return { fast: syllable * phrase, slow: 0.55 + 0.25 * Math.sin(2 * Math.PI * AVERAGE_HZ * seconds) };
};
