import { describe, expect, test } from "bun:test";
import { stringsFor } from "../../../packages/kiosk/src/i18n";
import { labelsLine, STATES } from "../tools/states";
import { parseCommand, type Style } from "protocol";
import { DialView, type Frame } from "view";
import { RecordingPoco, textWidth } from "./poco";

const LANGS = ["pt", "fr", "en", "es"];
const CENTER = 120;
const SAFE_RADIUS = 108;
const CAP_RATIO = 0.706;
const DESCENT_RATIO = 0.2;

const sizeOf = (name: string) => Number(name.split("-").at(-1));

const frameFor = (line: string, style: Style): Frame => {
  const command = parseCommand(line);
  if (command?.t !== "labels") throw new Error(line);
  return { style, labels: command.labels, listening: { state: "off", remaining: 0 }, volume: null };
};

const MARKER_MAX = 50;
const ICON_MIN = 20;
const ICON_MAX = 34;
const ICON_CLUSTER = 8;
const PARITY_BUDGET = 190 - 22 - 14;
const PARITY_SIZES = [49, 37, 26, 19];

const record = (line: string, style: Style) => {
  const poco = new RecordingPoco();
  new DialView(poco).draw(poco, frameFor(line, style));
  return poco;
};

const render = (line: string, style: Style) =>
  record(line, style).texts.map((text) => {
    const size = sizeOf(text.font.name);
    const top = text.y + text.font.ascent - Math.round(size * CAP_RATIO);
    const bottom = text.y + text.font.ascent + Math.ceil(size * DESCENT_RATIO);
    return { ...text, size, top, bottom, right: text.x + textWidth(text.text, text.font) };
  });

const inside = (x: number, y: number) => Math.hypot(x - CENTER, y - CENTER) <= SAFE_RADIUS;

const cases = (proposal: boolean) =>
  LANGS.flatMap((lang) => STATES.map((spec) => ({ name: `${lang} ${spec.slug}`, line: labelsLine(spec, stringsFor(lang), proposal) })));

describe.each([
  ["rows", true, 26],
  ["pills", true, 26],
  ["pills", false, 26],
  ["icons", true, 26],
] as const)("style %s, proposal %p", (style, proposal, minimum) => {
  test.each(cases(proposal))("$name stays whole, inside the circle and large", ({ line }) => {
    const texts = render(line, style);
    const labels = frameFor(line, style).labels;
    const isTitle = (fragment: string) =>
      labels.title !== "" && labels.title.includes(fragment) && !labels.green.includes(fragment) && !labels.magenta.includes(fragment);
    if (style !== "pills") {
      for (const shape of record(line, style).shapes.filter((bounds) => bounds.width <= MARKER_MAX)) {
        for (const text of texts) {
          const apart = shape.x + shape.width <= text.x || text.right <= shape.x || shape.y + shape.height <= text.top || text.bottom <= shape.y;
          expect(apart).toBe(true);
        }
      }
    }
    for (const text of texts) {
      expect(textWidth(text.text, text.font)).toBeLessThanOrEqual(text.width);
      expect(inside(text.x, text.top) && inside(text.right, text.top)).toBe(true);
      expect(inside(text.x, text.bottom) && inside(text.right, text.bottom)).toBe(true);
      if (!isTitle(text.text)) expect(text.size).toBeGreaterThanOrEqual(minimum);
    }
    for (const [index, a] of texts.entries()) {
      for (const b of texts.slice(index + 1)) {
        const apart = a.right <= b.x || b.right <= a.x || a.bottom <= b.top || b.bottom <= a.top;
        expect(apart).toBe(true);
      }
    }
  });
});

describe("pills icons", () => {
  test.each(cases(true))("$name shows icons on every pill or on none", ({ line }) => {
    const labels = frameFor(line, "pills").labels;
    const pills = [labels.green, labels.magenta].filter(Boolean).length;
    const icons = new Set(
      record(line, "pills")
        .shapes.filter((bounds) => bounds.width >= ICON_MIN && bounds.width <= ICON_MAX)
        .map((bounds) => `${Math.round((bounds.x + bounds.width / 2) / ICON_CLUSTER)},${Math.round((bounds.y + bounds.height / 2) / ICON_CLUSTER)}`),
    ).size;
    const iconPills = [labels.greenIcon, labels.magentaIcon].filter(Boolean).length;
    if (iconPills === pills) expect([0, pills]).toContain(icons);
  });
});

describe("parity with the C++ firmware", () => {
  test.each(cases(false))("$name picks the largest size of the cascade that fits, rows at y 82 and 158", ({ line }) => {
    const texts = render(line, "parity");
    const labels = frameFor(line, "parity").labels;
    const expected = [labels.green, labels.magenta].filter(Boolean);
    expect(texts.map((text) => text.text)).toEqual(expected);
    for (const text of texts) {
      expect(PARITY_SIZES).toContain(text.size);
      if (text.size !== PARITY_SIZES.at(-1)) expect(textWidth(text.text, text.font)).toBeLessThanOrEqual(PARITY_BUDGET);
    }
    const centers = texts.map((text) => Math.round((text.top + text.y + text.font.ascent) / 2));
    const rows = [labels.green ? 82 : null, labels.magenta ? 158 : null].filter((row) => row !== null);
    expect(centers.length).toBe(rows.length);
    centers.forEach((center, index) => expect(Math.abs(center - rows[index])).toBeLessThanOrEqual(1));
  });

  test("an empty label draws nothing", () => {
    expect(render('{"t":"labels","green":"","magenta":""}', "parity")).toHaveLength(0);
  });
});
