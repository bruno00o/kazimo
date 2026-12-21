import { describe, expect, test } from "bun:test";
import { tokens } from "@kazimo/shared";
import {
  enterSun,
  followSignal,
  HIDDEN,
  RESTING,
  SILENT,
  SUN_INSET,
  SUN_LIFT,
  SUN_MAX_SINK,
  SUN_PULSE,
  SUN_RISEN_Y,
  type SunLevel,
  type SunPhase,
  type SunTimeline,
  sunHeight,
  sunLookAt,
  sunSettled,
  sunSinkFor,
  sunStyle,
  sunVisible,
  veilStyle,
} from "./sun";
import { SUN_FIXTURES, sunFixture } from "./sun-fixture";

const LOUD: SunLevel = { fast: 1, slow: 1 };
const s = (seconds: number) => seconds * 1000;

const after = (phases: readonly SunPhase[], step = s(4), reduced = false): SunTimeline =>
  phases.reduce<SunTimeline>(
    (timeline, phase, index) => enterSun(timeline, phase, index * step, SILENT, reduced),
    RESTING,
  );

const lastStart = (phases: readonly SunPhase[], step = s(4)) => (phases.length - 1) * step;

const spread = (timeline: SunTimeline, from: number, key: "haloScale" | "halo", reduced = false) => {
  const values = Array.from(
    { length: 60 },
    (_, index) => sunLookAt(timeline, from + index * 100, SILENT, reduced)[key],
  );
  return Math.max(...values) - Math.min(...values);
};

describe("the sun at rest", () => {
  test("there is no sun and no veil while nothing is said", () => {
    const look = sunLookAt(RESTING, s(100), SILENT, false);
    expect(sunVisible(look)).toBe(false);
    expect(look.veil).toBe(0);
    expect(sunSettled(RESTING, s(100))).toBe(true);
  });
});

describe("waking and listening", () => {
  test("the photo dims in one second and the sun rises from below the edge", () => {
    const timeline = enterSun(RESTING, "listening", 0, SILENT, false);
    expect(sunLookAt(timeline, 0, SILENT, false).rise).toBe(0);
    expect(sunLookAt(timeline, s(tokens.fade.inMs / 1000), SILENT, false).veil).toBeCloseTo(1, 5);
    expect(sunLookAt(timeline, s(0.8), SILENT, false).rise).toBeGreaterThan(0.2);
    expect(sunLookAt(timeline, s(1.6), SILENT, false).rise).toBeCloseTo(1, 5);
    expect(sunHeight(sunLookAt(timeline, 0, SILENT, false))).toBeLessThan(-1);
    expect(sunHeight(sunLookAt(timeline, s(2), SILENT, false))).toBeGreaterThan(0);
  });

  test("the halo breathes slowly, about one breath every five seconds", () => {
    const timeline = enterSun(RESTING, "listening", 0, SILENT, false);
    const at = (seconds: number) => sunLookAt(timeline, s(seconds), SILENT, false).haloScale;
    expect(at(4.8)).toBeCloseTo(1.45, 2);
    expect(at(7.2)).toBeCloseTo(1.8, 2);
    expect(at(9.6)).toBeCloseTo(1.45, 2);
  });

  test("the sun turns paler while she speaks", () => {
    const listening = enterSun(RESTING, "listening", 0, SILENT, false);
    const heard = followSignal(listening, { s: "hear", followup: false }, s(2), SILENT, false);
    expect(sunLookAt(listening, s(3), SILENT, false).glow).toBe(0);
    expect(sunLookAt(heard, s(3), SILENT, false).glow).toBeCloseTo(0.7, 5);
  });

  test("a new window forgets that she was heard", () => {
    const heard = followSignal(
      enterSun(RESTING, "listening", 0, SILENT, false),
      { s: "hear", followup: false },
      0,
      SILENT,
      false,
    );
    const again = followSignal(heard, { s: "wait", followup: false }, s(1), SILENT, false);
    expect(again.heardAt).toBeNull();
    expect(again.phase).toBe("listening");
  });
});

describe("thinking", () => {
  test("the sun lifts once and gathers its halo, without a loop", () => {
    const phases: SunPhase[] = ["listening", "thinking"];
    const timeline = after(phases);
    const start = lastStart(phases);
    expect(sunLookAt(timeline, start + s(1.2), SILENT, false).lift).toBeCloseTo(1, 5);
    expect(sunLookAt(timeline, start + s(1.2), SILENT, false).haloScale).toBeCloseTo(1.18, 5);
    const settled = sunLookAt(timeline, start + s(4), SILENT, false);
    expect(sunLookAt(timeline, start + s(20), SILENT, false)).toEqual(settled);
    expect(sunLookAt(timeline, start + s(2.2), SILENT, false).halo).toBeGreaterThan(settled.halo);
  });
});

describe("speaking", () => {
  test("the sun grows with the voice, never more than 7.5 percent", () => {
    const phases: SunPhase[] = ["listening", "thinking", "speaking"];
    const timeline = after(phases);
    const start = lastStart(phases);
    expect(sunLookAt(timeline, start + s(1), LOUD, false).scale).toBeCloseTo(1 + SUN_PULSE, 5);
    expect(sunLookAt(timeline, start + s(1), { fast: 3, slow: 3 }, false).scale).toBeLessThanOrEqual(1.075);
    expect(sunLookAt(timeline, start + s(1), SILENT, false).scale).toBeCloseTo(1, 5);
    expect(sunLookAt(timeline, start + s(1), LOUD, false).lift).toBeCloseTo(1, 5);
  });
});

describe("the follow-up window", () => {
  test("keeps the sun up with a weaker breath", () => {
    const listening = after(["listening"]);
    const followup = after(["listening", "thinking", "speaking", "followup"]);
    const start = lastStart(["listening", "thinking", "speaking", "followup"]);
    expect(sunLookAt(followup, start + s(5), SILENT, false).rise).toBe(1);
    expect(spread(followup, start + s(2), "haloScale")).toBeLessThan(
      spread(listening, s(2), "haloScale") / 2,
    );
    expect(spread(followup, start + s(2), "halo")).toBeLessThan(spread(listening, s(2), "halo") / 2);
  });

  test("a follow-up wait from the daemon enters it", () => {
    const speaking = after(["listening", "thinking", "speaking"]);
    expect(followSignal(speaking, { s: "wait", followup: true }, s(20), SILENT, false).phase).toBe(
      "followup",
    );
    expect(followSignal(speaking, { s: "think", followup: false }, s(20), SILENT, false).phase).toBe(
      "thinking",
    );
    expect(followSignal(speaking, { s: "off", followup: false }, s(20), SILENT, false).phase).toBe("rest");
  });
});

describe("the end", () => {
  test("the sun sets, then the veil lifts over five seconds", () => {
    const phases: SunPhase[] = ["listening", "thinking", "speaking", "rest"];
    const timeline = after(phases);
    const start = lastStart(phases);
    expect(sunVisible(sunLookAt(timeline, start + s(1), SILENT, false))).toBe(true);
    expect(sunVisible(sunLookAt(timeline, start + s(2.2), SILENT, false))).toBe(false);
    expect(sunLookAt(timeline, start + s(2), SILENT, false).veil).toBeCloseTo(1, 5);
    expect(sunLookAt(timeline, start + s(4.5), SILENT, false).veil).toBeCloseTo(0.5, 5);
    expect(sunLookAt(timeline, start + s(2 + tokens.fade.outMs / 1000), SILENT, false).veil).toBeCloseTo(
      0,
      5,
    );
    expect(sunSettled(timeline, start + s(6))).toBe(false);
    expect(sunSettled(timeline, start + s(7))).toBe(true);
  });

  test("waking again while it sets rises from where it was", () => {
    const setting = after(["listening", "rest"]);
    const midway = sunLookAt(setting, s(5), SILENT, false);
    const again = enterSun(setting, "listening", s(5), SILENT, false);
    expect(sunLookAt(again, s(5), SILENT, false).rise).toBeCloseTo(midway.rise, 5);
    expect(sunLookAt(again, s(8), SILENT, false).rise).toBeCloseTo(1, 5);
  });
});

describe("reduced motion", () => {
  test("the sun appears and leaves by fades, and each state is a still", () => {
    const listening = enterSun(RESTING, "listening", 0, SILENT, true);
    expect(sunLookAt(listening, 0, SILENT, true).rise).toBe(1);
    expect(sunLookAt(listening, 0, SILENT, true).fade).toBe(0);
    expect(sunLookAt(listening, s(1), SILENT, true).fade).toBeCloseTo(1, 5);
    expect(spread(listening, s(1), "haloScale", true)).toBe(0);
    const phases: SunPhase[] = ["listening", "thinking", "speaking"];
    const speaking = after(phases, s(4), true);
    const start = lastStart(phases);
    expect(sunLookAt(speaking, start + s(1), LOUD, true).scale).toBe(1);
    expect(sunLookAt(speaking, start + s(1), LOUD, true).lift).toBe(0);
    const ending = enterSun(speaking, "rest", start + s(4), SILENT, true);
    expect(sunLookAt(ending, start + s(4.6), SILENT, true).rise).toBe(1);
    expect(sunVisible(sunLookAt(ending, start + s(5.3), SILENT, true))).toBe(false);
  });
});

describe("styles", () => {
  test("the halo follows the rise so it never shows ahead of the sun", () => {
    expect(sunStyle({ ...HIDDEN, halo: 0.3, fade: 1 }, false)["--halo-alpha"]).toBe("0.0000");
  });

  test("the night dims the sun and the veil uses the token", () => {
    const risen = { ...HIDDEN, rise: 1, fade: 1, veil: 1 };
    expect(Number(sunStyle(risen, true)["--sun-fade"])).toBeCloseTo(tokens.opacity.sunNight, 4);
    expect(Number(sunStyle(risen, false)["--sun-fade"])).toBe(1);
    expect(Number(veilStyle(risen)["--sun-veil"])).toBeCloseTo(tokens.opacity.sunVeil, 4);
  });
});

describe("dev fixtures", () => {
  test("every fixture lands in its own phase", () => {
    const phases = SUN_FIXTURES.map((name) => sunFixture(name, s(100), null, false).phase);
    expect(phases).toEqual([
      "listening",
      "listening",
      "listening",
      "thinking",
      "speaking",
      "followup",
      "rest",
    ]);
    expect(sunFixture("heard", s(100), null, false).heardAt).not.toBeNull();
    expect(sunVisible(sunLookAt(sunFixture("end", s(100), 1.2, false), s(100), SILENT, false))).toBe(true);
  });
});

describe("room for the answer", () => {
  const W = 1920;
  const H = 1080;
  const S = 172;

  test("an answer that keeps clear of the corner leaves the sun where it is", () => {
    expect(sunSinkFor([{ left: 200, top: 300, right: 1000, bottom: 700 }], W, H, S, 20)).toBe(0);
  });

  test("text in the corner pushes the sun down just enough to clear it", () => {
    const step = { left: 1300, top: 830, right: 1700, bottom: 900 };
    const sink = sunSinkFor([step], W, H, S, 20);
    expect(sink).toBeGreaterThan(0);
    const centerY = H - (SUN_RISEN_Y + SUN_LIFT - sink) * S;
    const centerX = W - SUN_INSET * S;
    const nearestX = Math.min(Math.max(centerX, step.left), step.right);
    const gap = Math.hypot(centerX - nearestX, centerY - step.bottom) - S * (1 + SUN_PULSE);
    expect(gap).toBeCloseTo(20, 3);
  });

  test("the sun always keeps a sliver above the edge", () => {
    expect(sunSinkFor([{ left: 1500, top: 900, right: 1900, bottom: 1060 }], W, H, S, 20)).toBe(SUN_MAX_SINK);
    expect(SUN_MAX_SINK).toBeLessThan(SUN_RISEN_Y + SUN_LIFT + 1 + SUN_PULSE);
  });
});
