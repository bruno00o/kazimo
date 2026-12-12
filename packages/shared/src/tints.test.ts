import { describe, expect, test } from "bun:test";
import { assignTints, fallbackTint, nextTint, PERSON_TINTS, type PersonTint, tonesOf } from "./tints";
import { tokens } from "./tokens";

type Lab = [number, number, number];

const channels = (hex: string): number[] =>
  [1, 3, 5].map((at) => {
    const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });

const oklab = (hex: string): Lab => {
  const [r = 0, g = 0, b = 0] = channels(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};

const deltaE = (a: string, b: string): number => {
  const [l1, a1, b1] = oklab(a);
  const [l2, a2, b2] = oklab(b);
  return 100 * Math.hypot(l1 - l2, a1 - a2, b1 - b2);
};

const hueOf = (hex: string): { degrees: number; chroma: number } => {
  const [, a, b] = oklab(hex);
  return { degrees: (Math.atan2(b, a) * 180) / Math.PI, chroma: Math.hypot(a, b) };
};

const hueGap = (a: number, b: number): number => {
  const gap = Math.abs(a - b) % 360;
  return Math.min(gap, 360 - gap);
};

const luminance = (hex: string): number => {
  const [r = 0, g = 0, b = 0] = channels(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
};

const pairs = <T>(items: readonly T[]): [T, T][] =>
  items.flatMap((first, at) => items.slice(at + 1).map((second): [T, T] => [first, second]));

const MIN_DELTA_E = 10;
const MIN_BUTTON_HUE_GAP = 40;
const FIRMWARE_CHROMA_FLOOR = 0.05;
const MIN_VOICE_DELTA_E = 12;
const MIN_TEXT_CONTRAST = 4.5;
const MIN_NIGHT_CONTRAST = 4;

const light = PERSON_TINTS.map((tint) => tonesOf(tint).light);
const deep = PERSON_TINTS.map((tint) => tonesOf(tint).deep);

describe("person palette", () => {
  test("every tint has its three tones in the tokens", () => {
    expect(Object.keys(tokens.person).sort()).toEqual([...PERSON_TINTS].sort());
  });

  test("two people never share a look: light tones and disc tones stay apart", () => {
    for (const [a, b] of pairs(light)) expect(deltaE(a, b)).toBeGreaterThanOrEqual(MIN_DELTA_E);
    for (const [a, b] of pairs(deep)) expect(deltaE(a, b)).toBeGreaterThanOrEqual(MIN_DELTA_E);
  });

  test("no person reads as the green or magenta button", () => {
    const buttons = [tokens.color.buttonGreen, tokens.color.buttonMagenta].map((hex) => hueOf(hex).degrees);
    for (const tone of light) {
      const { degrees, chroma } = hueOf(tone);
      if (chroma < FIRMWARE_CHROMA_FLOOR) continue;
      for (const button of buttons)
        expect(hueGap(degrees, button)).toBeGreaterThanOrEqual(MIN_BUTTON_HUE_GAP);
    }
  });

  test("no person reads as the listening blue", () => {
    for (const tone of light)
      expect(deltaE(tone, tokens.color.voice)).toBeGreaterThanOrEqual(MIN_VOICE_DELTA_E);
  });

  test("light tones are legible on Marinha, cream is legible on disc tones, night tones on Noite", () => {
    for (const tint of PERSON_TINTS) {
      const tones = tonesOf(tint);
      expect(contrast(tones.light, tokens.theme.day.ground)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      expect(contrast(tokens.theme.day.ink, tones.deep)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      expect(contrast(tones.night, tokens.theme.night.ground)).toBeGreaterThanOrEqual(MIN_NIGHT_CONTRAST);
    }
  });
});

const claim = (userId: string, tint: PersonTint | null = null, previous: PersonTint | null = null) => ({
  userId,
  tint,
  previous,
});

describe("tint assignment", () => {
  test("a newcomer takes the first free tint in palette order", () => {
    expect(nextTint([])).toBe("petroleo");
    expect(nextTint(["petroleo", "violeta"])).toBe("ambar");
  });

  test("stored tints never move when someone joins or leaves", () => {
    const after = assignTints([claim("@a", "petroleo"), claim("@c", "violeta"), claim("@d")]);
    expect(after.get("@a")).toBe("petroleo");
    expect(after.get("@c")).toBe("violeta");
    expect(after.get("@d")).toBe("ambar");
  });

  test("newcomers without a tint are served in arrival order", () => {
    const tints = assignTints([claim("@a", "ambar"), claim("@b"), claim("@c")]);
    expect([tints.get("@b"), tints.get("@c")]).toEqual(["petroleo", "violeta"]);
  });

  test("a contact whose tint was dropped by a rename gets it back while it is still free", () => {
    const tints = assignTints([claim("@a", "petroleo"), claim("@b", null, "tijolo")]);
    expect(tints.get("@b")).toBe("tijolo");
    const taken = assignTints([claim("@a", "tijolo"), claim("@b", null, "tijolo")]);
    expect(taken.get("@b")).toBe("petroleo");
  });

  test("from the seventh person on, the least used tint comes back, in palette order", () => {
    const people = Array.from({ length: 9 }, (_, at) => claim(`@p${at}`));
    const tints = assignTints(people);
    expect(people.map((person) => tints.get(person.userId))).toEqual([
      ...PERSON_TINTS,
      "petroleo",
      "ambar",
      "violeta",
    ]);
  });

  test("someone outside the contacts gets a stable palette tint", () => {
    expect(fallbackTint("@rui:example.org")).toBe(fallbackTint("@rui:example.org"));
    expect(PERSON_TINTS).toContain(fallbackTint("@ines:example.org"));
  });
});
