import { describe, expect, test } from "bun:test";
import { createEnvelope, rmsOf, syntheticLevel } from "./envelope";

const FRAME_MS = 1000 / 60;

const run = (rms: number, frames: number, envelope = createEnvelope()) => {
  let level = envelope.step(rms, FRAME_MS);
  for (let index = 1; index < frames; index++) level = envelope.step(rms, FRAME_MS);
  return level;
};

describe("speech envelope", () => {
  test("follows a syllable quickly and lets go more slowly", () => {
    const envelope = createEnvelope();
    run(0.2, 6, envelope);
    const risen = run(0.2, 1, envelope).fast;
    expect(risen).toBeGreaterThan(0.7);
    const released = run(0, 6, envelope).fast;
    expect(released).toBeGreaterThan(0.4);
    expect(run(0, 60, envelope).fast).toBeLessThan(0.05);
  });

  test("is measured against the recent peak, so a quiet voice still moves the sun", () => {
    expect(run(0.05, 60).fast).toBeCloseTo(1, 1);
    expect(run(0.4, 60).fast).toBeCloseTo(1, 1);
  });

  test("stays between zero and one", () => {
    const envelope = createEnvelope();
    for (const rms of [0, 0.9, 0.01, 2, 0.3, -1]) {
      const level = envelope.step(rms, FRAME_MS);
      expect(level.fast).toBeGreaterThanOrEqual(0);
      expect(level.fast).toBeLessThanOrEqual(1);
      expect(level.slow).toBeGreaterThanOrEqual(0);
      expect(level.slow).toBeLessThanOrEqual(1);
    }
  });

  test("starts from silence again after a reset", () => {
    const envelope = createEnvelope();
    run(0.3, 60, envelope);
    envelope.reset();
    expect(envelope.step(0, FRAME_MS)).toEqual({ fast: 0, slow: 0 });
  });

  test("measures the loudness of a frame", () => {
    expect(rmsOf(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5, 5);
    expect(rmsOf(new Float32Array(0))).toBe(0);
  });
});

describe("simple envelope", () => {
  test("moves like syllables and stays in range when the audio cannot be measured", () => {
    const levels = Array.from({ length: 300 }, (_, index) => syntheticLevel(index / 60));
    expect(Math.max(...levels.map((level) => level.fast))).toBeGreaterThan(0.8);
    expect(Math.min(...levels.map((level) => level.fast))).toBe(0);
    expect(levels.every((level) => level.fast <= 1 && level.slow >= 0 && level.slow <= 1)).toBe(true);
  });
});
