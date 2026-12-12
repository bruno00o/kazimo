import { describe, expect, test } from "bun:test";
import { PERSON_TINTS, tonesOf } from "@kazimo/shared";
import { BREATH_FLOOR } from "motion";
import { EMPTY_LABELS, type Labels, parseCommand, type Style } from "protocol";
import { contrast, DialView, type Frame, mix, PALETTE, type Rgb, rgbOf, tintInk } from "view";
import { hex, RecordingPoco, textWidth } from "./poco";

const toneOf = (hex: string) => Number.parseInt(hex.slice(1), 16);
const PERSON_LIGHT_TONES = PERSON_TINTS.map((tint) => [tint, toneOf(tonesOf(tint).light)] as const);
const PERSON_DEEP_TONES = PERSON_TINTS.map((tint) => toneOf(tonesOf(tint).deep));
const CREAM = 0xf2efe9;
const JOAO = 0xf6b0a4;
const ANA = 0xd9beac;
const GROUNDS: readonly Rgb[] = [PALETTE.ground, PALETTE.night];
const FULL_BLEND = 255;
const CUE_TOP = 190;
const QUARTER_SCREEN = (240 * 240) / 4;

const packed = (rgb: Rgb) => (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];

const facesLine = (title: string, at: number, tint?: string) =>
  JSON.stringify({ t: "labels", green: "Ligar", magenta: "Voltar", title, at, of: 5, gi: "call", mi: "back", ...(tint ? { tint } : {}) });

const ringingLine = (tint?: string) =>
  JSON.stringify({ t: "labels", green: "Atender", magenta: "Recusar", title: "João", gi: "call", mi: "hangup", ...(tint ? { tint } : {}) });

const labelsOf = (line: string): Labels => {
  const command = parseCommand(line);
  if (command?.t !== "labels") throw new Error(line);
  return command.labels;
};

const frameOf = (line: string, style: Style = "rows"): Frame => ({
  style,
  labels: labelsOf(line),
  listening: { state: "off", remaining: 0 },
  volume: null,
});

const drawn = (frame: Frame, view?: DialView) => {
  const poco = new RecordingPoco();
  (view ?? new DialView(poco)).draw(poco, frame);
  return poco;
};

const titleOf = (poco: RecordingPoco, name: string) => poco.texts.filter((text) => name.includes(text.text));

const activeDot = (poco: RecordingPoco) => poco.blends.filter((shape) => shape.bounds.width >= 11 && shape.bounds.width <= 14 && shape.bounds.y < 20);

describe("Marinha palette", () => {
  test("navy ground, warm white ink, LED blue for listening, and the button colours untouched", () => {
    expect(hex(packed(PALETTE.ground))).toBe("#16213b");
    expect(hex(packed(PALETTE.night))).toBe("#0a0f1c");
    expect(hex(packed(PALETTE.ink))).toBe("#f2efe9");
    expect(hex(packed(PALETTE.mist))).toBe("#a9b8cb");
    expect(hex(packed(PALETTE.listen))).toBe("#8fb4ff");
    expect(hex(packed(PALETTE.green))).toBe("#2fbf57");
    expect(hex(packed(PALETTE.magenta))).toBe("#d62e86");
  });

  test.each(GROUNDS.map((ground) => [hex(packed(ground)), ground] as const))("everything that carries meaning reads on %s", (_, ground) => {
    expect(contrast(PALETTE.ink, ground)).toBeGreaterThanOrEqual(13);
    expect(contrast(PALETTE.listen, ground)).toBeGreaterThanOrEqual(7);
    expect(contrast(PALETTE.hear, ground)).toBeGreaterThanOrEqual(7);
    expect(contrast(PALETTE.green, ground)).toBeGreaterThanOrEqual(3);
    expect(contrast(PALETTE.magenta, ground)).toBeGreaterThanOrEqual(3);
    expect(contrast(PALETTE.dot, ground)).toBeGreaterThanOrEqual(3);
    expect(contrast(PALETTE.onGreen, PALETTE.green)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(PALETTE.onMagenta, PALETTE.magenta)).toBeGreaterThanOrEqual(4.5);
  });

  test("every screen is drawn on the navy ground, the parity style included", () => {
    for (const style of ["parity", "rows", "pills", "icons"] as const) {
      expect(drawn(frameOf(facesLine("João", 2), style)).ground).toBe(packed(PALETTE.ground));
    }
    const poco = new RecordingPoco();
    new DialView(poco, PALETTE.night).draw(poco, frameOf(facesLine("João", 2)));
    expect(poco.ground).toBe(packed(PALETTE.night));
  });
});

describe("person colour", () => {
  test.each(GROUNDS.map((ground) => [hex(packed(ground)), ground] as const))("every person tint the kiosk sends keeps its colour on %s", (_, ground) => {
    for (const [tint, tone] of PERSON_LIGHT_TONES) {
      expect([tint, tintInk(tone, ground)]).toEqual([tint, rgbOf(tone)]);
      expect([tint, tintInk(tone, ground)]).not.toEqual([tint, rgbOf(CREAM)]);
    }
  });

  test("no tint means warm white", () => {
    expect(tintInk(null, PALETTE.ground)).toEqual(PALETTE.ink);
  });

  test("a tint too dark to read on navy falls back to warm white", () => {
    for (const tone of [...PERSON_DEEP_TONES, 0x000000, 0x16213b]) {
      expect(tintInk(tone, PALETTE.ground)).toEqual(PALETTE.ink);
    }
  });

  test("a tint that looks like a button colour falls back to warm white", () => {
    for (const tone of [0x2fbf57, 0xd62e86, 0xa6e8b4, 0xc8f5c8, 0xf7a8d0, 0xf0a0c0, 0xffd0e8]) {
      expect(tintInk(tone, PALETTE.ground)).toEqual(PALETTE.ink);
    }
  });

  test("the name and the active dot take the person colour, the actions stay warm white", () => {
    const poco = drawn(frameOf(facesLine("João", 2, "#f6b0a4")));
    const title = titleOf(poco, "João");
    expect(title).toHaveLength(1);
    expect(title[0].color).toBe(JOAO);
    expect(poco.texts.filter((text) => text.text !== "João").every((text) => text.color === CREAM)).toBe(true);
    expect(activeDot(poco).map((shape) => shape.color)).toEqual([JOAO]);
  });

  test("without a tint the name and the active dot are warm white", () => {
    const poco = drawn(frameOf(facesLine("João", 2)));
    expect(titleOf(poco, "João")[0].color).toBe(CREAM);
    expect(activeDot(poco).map((shape) => shape.color)).toEqual([CREAM]);
  });

  test("a long name keeps the colour on both of its lines", () => {
    const poco = drawn(frameOf(facesLine("Maria do Carmo", 3, "#d3b6ef")));
    const lines = poco.texts.filter((text) => "Maria do Carmo".includes(text.text) && text.text.length > 2);
    expect(lines.length).toBe(2);
    expect(lines.every((text) => text.color === 0xd3b6ef)).toBe(true);
  });

  test("the caller's name on an incoming call takes the colour too", () => {
    expect(titleOf(drawn(frameOf(ringingLine("#86d0ee"))), "João")[0].color).toBe(0x86d0ee);
  });
});

describe("motion drawing", () => {
  const view = (poco: RecordingPoco) => new DialView(poco);

  test("the ringing green cue breathes in width and light, the magenta cue stays still", () => {
    const poco = new RecordingPoco();
    const dial = view(poco);
    const frame = frameOf(ringingLine());
    const cues = () => poco.blends.filter((shape) => shape.bounds.y > CUE_TOP);
    dial.draw(poco, frame, undefined, { from: null, progress: 1, step: 0, breath: 1 });
    const peak = cues();
    dial.draw(poco, frame, undefined, { from: null, progress: 1, step: 0, breath: BREATH_FLOOR });
    const trough = cues();
    const green = (shapes: typeof peak) => shapes.find((shape) => shape.color === packed(PALETTE.green));
    const magenta = (shapes: typeof peak) => shapes.find((shape) => shape.color === packed(PALETTE.magenta));
    expect(green(peak)?.blend).toBe(FULL_BLEND);
    expect(green(trough)?.blend).toBe(Math.round(BREATH_FLOOR * FULL_BLEND));
    expect(green(peak)?.bounds.height ?? 0).toBeGreaterThan(green(trough)?.bounds.height ?? 0);
    expect(magenta(trough)?.blend).toBe(FULL_BLEND);
    expect(magenta(trough)?.bounds).toEqual(magenta(peak)?.bounds);
    expect(magenta(peak)).toBeDefined();
  });

  test("outside a call the green cue never breathes", () => {
    const poco = new RecordingPoco();
    const dial = view(poco);
    dial.draw(poco, frameOf(facesLine("João", 2)), undefined, { from: null, progress: 1, step: 0, breath: BREATH_FLOOR });
    expect(poco.blends.every((shape) => shape.blend === FULL_BLEND)).toBe(true);
    expect(dial.breathes(frameOf(facesLine("João", 2)))).toBe(false);
    expect(dial.breathes(frameOf(ringingLine()))).toBe(true);
    expect(dial.breathes(frameOf(ringingLine(), "pills"))).toBe(false);
  });

  test("in a crossfade the old words leave twice as fast as the new ones arrive, the shared one stays solid", () => {
    const poco = new RecordingPoco();
    const dial = view(poco);
    const from = frameOf('{"t":"labels","green":"Ligar","magenta":"Voltar","gi":"call","mi":"back"}');
    const to = frameOf('{"t":"labels","green":"Ligar","magenta":"Parar","gi":"call","mi":"stop"}');
    const colorOf = (word: string) => poco.texts.find((text) => text.text === word)?.color;
    const ground = packed(PALETTE.ground);
    const between = (alpha: number) => packed(mix(PALETTE.ground, PALETTE.ink, alpha));
    dial.draw(poco, to, undefined, { from, progress: 0.25, step: 0, breath: 1 });
    expect(colorOf("Ligar")).toBe(CREAM);
    expect(colorOf("Voltar")).toBe(between(0.5));
    expect(colorOf("Parar")).toBe(between(0.25));
    dial.draw(poco, to, undefined, { from, progress: 0.5, step: 0, breath: 1 });
    expect(colorOf("Voltar")).toBeUndefined();
    expect(colorOf("Parar")).toBe(between(0.5));
    expect(colorOf("Parar")).not.toBe(ground);
  });

  test("a step to the next face slides the new name in from the right and the old one out to the left", () => {
    const poco = new RecordingPoco();
    const dial = view(poco);
    const from = frameOf(facesLine("João", 2, "#f6b0a4"));
    const to = frameOf(facesLine("Ana", 3, "#d9beac"));
    dial.draw(poco, to);
    const restingAna = titleOf(poco, "Ana")[0].x;
    dial.draw(poco, from);
    const restingJoao = titleOf(poco, "João")[0].x;
    const distance = dial.slideDistance(from, to);
    expect(distance).toBe(dial.slideDistance(to, from));
    dial.draw(poco, to, undefined, { from, progress: 0.5, step: 1, breath: 1 });
    expect(titleOf(poco, "Ana")[0].x).toBe(restingAna + Math.round(distance * 0.5));
    expect(titleOf(poco, "João")[0].x).toBe(restingJoao - Math.round(distance * 0.5));
    dial.draw(poco, from, undefined, { from: to, progress: 0.25, step: -1, breath: 1 });
    expect(titleOf(poco, "João")[0].x).toBe(restingJoao - Math.round(distance * 0.75));
    expect(titleOf(poco, "Ana")[0].x).toBe(restingAna + Math.round(distance * 0.25));
  });

  test("during a step the two names sit side by side like on a strip and never overlap", () => {
    const poco = new RecordingPoco();
    const dial = view(poco);
    const pairs = [
      [facesLine("João", 2, "#f6b0a4"), facesLine("Ana", 3, "#d9beac")],
      [facesLine("Tiago", 4, "#b9bffb"), facesLine("Maria do Carmo", 3, "#d3b6ef")],
      [facesLine("Maria do Carmo", 3, "#d3b6ef"), facesLine("Rui", 2, "#efb87c")],
    ];
    for (const [before, after] of pairs) {
      const from = frameOf(before);
      const to = frameOf(after);
      const fromName = labelsOf(before).title;
      const toName = labelsOf(after).title;
      for (const step of [1, -1] as const) {
        for (let tenth = 1; tenth < 10; tenth++) {
          dial.draw(poco, to, undefined, { from, progress: tenth / 10, step, breath: 1 });
          const span = (name: string) => {
            const lines = poco.texts.filter((text) => text.text.length > 1 && name.includes(text.text));
            return { left: Math.min(...lines.map((text) => text.x)), right: Math.max(...lines.map((text) => text.x + textWidth(text.text, text.font))) };
          };
          const [left, right] = step === 1 ? [span(fromName), span(toName)] : [span(toName), span(fromName)];
          expect(left.right).toBeLessThanOrEqual(right.left);
        }
      }
    }
  });

  test("when the new name wraps to two lines the action rows glide down once instead of doubling", () => {
    const poco = new RecordingPoco();
    const dial = view(poco);
    const from = frameOf(facesLine("Tiago", 4, "#b9bffb"));
    const to = frameOf(facesLine("Maria do Carmo", 3, "#d3b6ef"));
    const resting = (frame: Frame, word: string) => {
      dial.draw(poco, frame);
      return poco.texts.find((text) => text.text === word)?.y ?? 0;
    };
    for (const word of ["Ligar", "Voltar"]) {
      const top = resting(from, word);
      const bottom = resting(to, word);
      expect(bottom).toBeGreaterThan(top);
      dial.draw(poco, to, undefined, { from, progress: 0.5, step: -1, breath: 1 });
      const drawnNow = poco.texts.filter((text) => text.text === word);
      expect(drawnNow).toHaveLength(1);
      expect(drawnNow[0].y).toBe(Math.round(top + (bottom - top) * 0.5));
      expect(drawnNow[0].color).toBe(CREAM);
    }
    const markers = poco.blends.filter((shape) => shape.bounds.width >= 20 && shape.bounds.width <= 30);
    expect(markers.map((shape) => shape.color).sort()).toEqual([packed(PALETTE.green), packed(PALETTE.magenta)].sort());
  });

  test("the active dot glides between the two places with a colour between the two people", () => {
    const poco = new RecordingPoco();
    const dial = view(poco);
    const from = frameOf(facesLine("João", 2, "#f6b0a4"));
    const to = frameOf(facesLine("Ana", 3, "#d9beac"));
    dial.draw(poco, from);
    const start = activeDot(poco)[0].bounds.x;
    dial.draw(poco, to);
    const end = activeDot(poco)[0].bounds.x;
    dial.draw(poco, to, undefined, { from, progress: 0.5, step: 1, breath: 1 });
    const dots = activeDot(poco);
    expect(dots).toHaveLength(1);
    expect(dots[0].bounds.x).toBeGreaterThan(start);
    expect(dots[0].bounds.x).toBeLessThan(end);
    expect([JOAO, ANA]).not.toContain(dots[0].color);
  });

  test("a face step only repaints the name band and the dots, never the action rows", () => {
    const poco = new RecordingPoco();
    const dial = view(poco);
    const area = dial.transitionBounds(frameOf(facesLine("João", 2)), frameOf(facesLine("Ana", 3)), 1);
    expect(area).not.toBeNull();
    expect((area?.y ?? 0) + (area?.height ?? 240)).toBeLessThan(100);
    expect(area?.width).toBe(240);
  });

  test("a crossfade repaints only what changed", () => {
    const poco = new RecordingPoco();
    const dial = view(poco);
    const from = frameOf('{"t":"labels","green":"Ligar","magenta":"Voltar","gi":"call","mi":"back"}');
    const to = frameOf('{"t":"labels","green":"Ligar","magenta":"Parar","gi":"call","mi":"stop"}');
    const area = dial.transitionBounds(from, to, 0);
    expect(area).not.toBeNull();
    expect((area?.width ?? 0) * (area?.height ?? 0)).toBeLessThan(QUARTER_SCREEN);
    expect(dial.transitionBounds(from, from, 0)).toBeNull();
  });

  test("a tint without a title changes nothing on screen", () => {
    const dial = view(new RecordingPoco());
    const plain = frameOf('{"t":"labels","green":"Ver mensagem","magenta":"","gi":"message"}');
    const tinted = frameOf('{"t":"labels","green":"Ver mensagem","magenta":"","gi":"message","tint":"#f6b0a4"}');
    expect(dial.transitionBounds(plain, tinted, 0)).toBeNull();
  });

  test("labels without the tint field parse to the warm white fallback", () => {
    expect(labelsOf(facesLine("João", 2)).tint).toBeNull();
    expect(EMPTY_LABELS.tint).toBeNull();
  });
});
