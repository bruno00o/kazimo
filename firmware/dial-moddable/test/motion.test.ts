import { describe, expect, test } from "bun:test";
import {
  BREATH_FLOOR,
  BREATH_PERIOD_MS,
  breathLevel,
  durationOf,
  easeOut,
  FADE_MS,
  progressAt,
  SLIDE_MS,
  slideStep,
} from "motion";
import { EMPTY_LABELS, type Labels } from "protocol";

const faces = (at: number, of = 5, title = "João"): Labels => ({ ...EMPTY_LABELS, green: "Ligar", magenta: "Voltar", title, at, of });

describe("timing curves", () => {
  test("ease-out starts fast, ends exactly on the target and never overshoots", () => {
    expect(easeOut(0)).toBe(0);
    expect(easeOut(1)).toBe(1);
    expect(easeOut(0.5)).toBeCloseTo(0.875, 5);
    expect(easeOut(-1)).toBe(0);
    expect(easeOut(3)).toBe(1);
    let previous = 0;
    for (let step = 1; step <= 100; step++) {
      const value = easeOut(step / 100);
      expect(value).toBeGreaterThanOrEqual(previous);
      expect(value).toBeLessThanOrEqual(1);
      previous = value;
    }
  });

  test("progress is clamped to the transition and a zero duration is already finished", () => {
    expect(progressAt(-5, FADE_MS)).toBe(0);
    expect(progressAt(FADE_MS / 2, FADE_MS)).toBe(0.5);
    expect(progressAt(FADE_MS * 3, FADE_MS)).toBe(1);
    expect(progressAt(0, 0)).toBe(1);
  });

  test("the breath starts at its peak, reaches the floor at half period and repeats every 2.6 s", () => {
    expect(BREATH_PERIOD_MS).toBe(2600);
    expect(breathLevel(0)).toBeCloseTo(1, 6);
    expect(breathLevel(BREATH_PERIOD_MS / 2)).toBeCloseTo(BREATH_FLOOR, 6);
    expect(breathLevel(BREATH_PERIOD_MS)).toBeCloseTo(1, 6);
    expect(breathLevel(700)).toBeCloseTo(breathLevel(700 + 3 * BREATH_PERIOD_MS), 6);
    for (let ms = 0; ms <= BREATH_PERIOD_MS; ms += 10) {
      expect(breathLevel(ms)).toBeGreaterThanOrEqual(BREATH_FLOOR - 1e-9);
      expect(breathLevel(ms)).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  test("a slide is short, a crossfade a little longer, both around 200 ms", () => {
    expect(SLIDE_MS).toBeGreaterThanOrEqual(150);
    expect(SLIDE_MS).toBeLessThanOrEqual(200);
    expect(FADE_MS).toBe(200);
    expect(durationOf(1)).toBe(SLIDE_MS);
    expect(durationOf(-1)).toBe(SLIDE_MS);
    expect(durationOf(0)).toBe(FADE_MS);
  });
});

describe("slide direction", () => {
  test("follows the move among the faces", () => {
    expect(slideStep(faces(2), faces(3, 5, "Ana"))).toBe(1);
    expect(slideStep(faces(3), faces(2, 5, "Ana"))).toBe(-1);
    expect(slideStep(faces(1, 12), faces(7, 12, "Rui"))).toBe(1);
  });

  test("anything that is not a move among the same faces is a crossfade", () => {
    expect(slideStep(faces(2), faces(2))).toBe(0);
    expect(slideStep(faces(2, 5), faces(3, 6))).toBe(0);
    expect(slideStep(EMPTY_LABELS, faces(1))).toBe(0);
    expect(slideStep(faces(1, 1), faces(1, 1, "Ana"))).toBe(0);
    expect(slideStep(faces(2), { ...EMPTY_LABELS, green: "Atender", magenta: "Recusar", title: "João" })).toBe(0);
  });
});
