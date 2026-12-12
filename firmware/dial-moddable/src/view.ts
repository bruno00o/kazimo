import type { Font, PocoPrototype } from "commodetto/Poco";
import parseBMF from "commodetto/parseBMF";
import { Outline } from "commodetto/outline";
import Resource from "Resource";
import { type Glyph, glyphOutlines, type LogoShape, logoShape } from "icons";
import { BREATH_FLOOR, clampUnit, type Step } from "motion";
import type { IconId, Labels, ListenState, Style } from "protocol";

export const SCREEN_SIZE = 240;
const CENTER = SCREEN_SIZE / 2;
const TAU = Math.PI * 2;
const QUARTER = Math.PI / 2;
const DEGREE = Math.PI / 180;

const CAP_RATIO = 0.706;
const DESCENT_RATIO = 0.2;
const LINE_PITCH_RATIO = 1.04;

export const CONTENT_RADIUS = 105;
const BAND_RADIUS = 114;
const BAND_WIDTH = 10;
const CUE_RADIUS = 115;
const CUE_WIDTH = 8;
const CUE_OUTER = CUE_RADIUS + CUE_WIDTH / 2;
const CUE_SPAN = 34 * DEGREE;
const BREATH_SWELL = 3;
const GREEN_BUTTON_ANGLE = 119 * DEGREE;
const MAGENTA_BUTTON_ANGLE = 61 * DEGREE;
const POSITION_RADIUS = 114;
const POSITION_DOT = 4;
const POSITION_DOT_ACTIVE = 6;
const POSITION_STEP = 9 * DEGREE;
const POSITION_MAX_DOTS = 15;
const VOLUME_RADIUS = 106;
const VOLUME_WIDTH = 16;
const VOLUME_START = 135 * DEGREE;
const VOLUME_SWEEP = 270 * DEGREE;

const PARITY_ROW_GREEN_Y = 82;
const PARITY_ROW_MAGENTA_Y = 158;
const PARITY_DOT_RADIUS = 11;
const PARITY_DOT_GAP = 14;
const PARITY_ROW_WIDTH = 190;
const PARITY_SIZES = [49, 37, 26, 19];

const ACTION_SIZES = [44, 40, 34, 30, 26];
const WRAP_SIZES = [34, 30, 26];
const THREE_LINE_SIZES = [30, 26];
const TITLE_SIZES = [40, 34, 30];
const TITLE_WRAP_SIZES = [30, 26];
const TITLE_FALLBACK = 24;
const TITLE_CAP_CENTER = 56;
const TITLE_WRAP_TOP = 34;
const TITLE_GAP = 16;

const DOT_MARKER = { radius: 12, gap: 10, rowGap: 18, icons: false };
const ICON_MARKER = { radius: 21, gap: 9, rowGap: 10, icons: true };
const MARKER_ICON_RATIO = 1.15;

const PILL_PAD_X = 14;
const PILL_PAD_Y = 10;
const PILL_GAP = 10;
const PILL_ICON = 26;
const PILL_ICON_GAP = 7;
const PILL_MIN_WIDTH = 140;
const PILL_CORNER_MAX = 28;

const LOGO_SIZE = 112;
const DARK: Rgb = [0, 0, 0];

const VOLUME_DIGITS = 84;
const VOLUME_ICON = 34;
const VOLUME_ICON_Y = 70;
const VOLUME_NUMBER_Y = 132;

export const SLIDE_DISTANCE = 56;
const SLIDE_GAP = 28;
const CROSSFADE_LEAVE_RATE = 2;
const BOUNDS_MARGIN = 2;
const OPAQUE = 255;

const TINT_MIN_CONTRAST = 4.5;
const TINT_HUE_GUARD = 30 * DEGREE;
const TINT_CHROMA_FLOOR = 0.05;

export type Rgb = readonly [number, number, number];

export const PALETTE = {
  ground: [0x16, 0x21, 0x3b],
  night: [0x0a, 0x0f, 0x1c],
  ink: [0xf2, 0xef, 0xe9],
  mist: [0xa9, 0xb8, 0xcb],
  dot: [0x67, 0x74, 0x8a],
  track: [0x36, 0x42, 0x5b],
  green: [0x2f, 0xbf, 0x57],
  magenta: [0xd6, 0x2e, 0x86],
  onGreen: [0x0a, 0x0f, 0x1c],
  onMagenta: [0xff, 0xff, 0xff],
  listen: [0x8f, 0xb4, 0xff],
  hear: [0xd2, 0xe1, 0xff],
} as const satisfies Record<string, Rgb>;

export const rgbOf = (value: number): Rgb => [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];

const hexOf = (rgb: Rgb) => ((rgb[0] << 16) | (rgb[1] << 8) | rgb[2]).toString(16);

export const mix = (from: Rgb, to: Rgb, amount: number): Rgb => {
  const share = clampUnit(amount);
  return [
    Math.round(from[0] + (to[0] - from[0]) * share),
    Math.round(from[1] + (to[1] - from[1]) * share),
    Math.round(from[2] + (to[2] - from[2]) * share),
  ];
};

const linear = (channel: number) => {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

const luminance = (rgb: Rgb) => 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);

export const contrast = (a: Rgb, b: Rgb) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

const hueOf = (rgb: Rgb) => {
  const [r, g, b] = [linear(rgb[0]), linear(rgb[1]), linear(rgb[2])];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const yellow = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { angle: Math.atan2(yellow, a), chroma: Math.hypot(a, yellow) };
};

const hueGap = (a: number, b: number) => {
  const gap = Math.abs(a - b) % TAU;
  return Math.min(gap, TAU - gap);
};

const BUTTON_HUES = [hueOf(PALETTE.green).angle, hueOf(PALETTE.magenta).angle];

export const tintInk = (tint: number | null, ground: Rgb): Rgb => {
  if (tint === null) return PALETTE.ink;
  const rgb = rgbOf(tint);
  if (contrast(rgb, ground) < TINT_MIN_CONTRAST) return PALETTE.ink;
  const { angle, chroma } = hueOf(rgb);
  if (chroma >= TINT_CHROMA_FLOOR && BUTTON_HUES.some((button) => hueGap(angle, button) < TINT_HUE_GUARD)) return PALETTE.ink;
  return rgb;
};

export interface Face {
  readonly name: string;
  readonly font: Font;
  readonly size: number;
  readonly cap: number;
  readonly ascent: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const FULL: Rect = { x: 0, y: 0, width: SCREEN_SIZE, height: SCREEN_SIZE };

export const unionRect = (a: Rect | null, b: Rect | null): Rect | null => {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
};

const clip = (rect: Rect): Rect => {
  const x = Math.max(0, Math.floor(rect.x - BOUNDS_MARGIN));
  const y = Math.max(0, Math.floor(rect.y - BOUNDS_MARGIN));
  const right = Math.min(SCREEN_SIZE, Math.ceil(rect.x + rect.width + BOUNDS_MARGIN));
  const bottom = Math.min(SCREEN_SIZE, Math.ceil(rect.y + rect.height + BOUNDS_MARGIN));
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
};

type Role = "plain" | "title" | "active" | "breath";

interface Painted {
  readonly key: string;
  readonly identity: string;
  readonly role: Role;
  readonly rgb: Rgb;
  readonly color: number;
  readonly bounds: Rect;
}

export type Item =
  | (Painted & {
      readonly k: "text";
      readonly text: string;
      readonly face: Face;
      readonly x: number;
      readonly y: number;
      readonly width: number;
    })
  | (Painted & { readonly k: "shape"; readonly outline: Outline; readonly center: Center | null });

interface Center {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

export interface Listening {
  readonly state: ListenState;
  readonly remaining: number;
}

export interface Volume {
  readonly level: number;
  readonly max: number;
}

export type Cover = "logo" | "dark";

export interface Frame {
  readonly style: Style;
  readonly labels: Labels;
  readonly listening: Listening;
  readonly volume: Volume | null;
  readonly cover?: Cover | null;
}

export interface Motion {
  readonly from: Frame | null;
  readonly progress: number;
  readonly step: Step;
  readonly breath: number;
}

export const STILL: Motion = { from: null, progress: 1, step: 0, breath: 1 };

interface Layout {
  readonly style: Style;
  readonly labels: Labels;
  readonly items: readonly Item[];
  readonly edge: readonly Item[];
}

interface Scene {
  readonly style: Style;
  readonly state: ListenState;
  readonly level: number;
  readonly max: number;
  readonly labels: Labels;
  readonly items: readonly Item[];
  readonly wait: boolean;
}

interface Plan {
  readonly from: Scene;
  readonly to: Scene;
  readonly leaving: readonly Item[];
  readonly entering: ReadonlySet<Item>;
  readonly moved: ReadonlyMap<Item, Item>;
}

interface Block {
  readonly lines: readonly string[];
  readonly face: Face;
  readonly width: number;
  readonly height: number;
}

interface Choice {
  readonly block: Block;
  readonly icon: boolean;
}

interface Fit {
  readonly choices: readonly Choice[];
  readonly tops: readonly number[];
}

type Side = "green" | "magenta";

interface Action {
  readonly side: Side;
  readonly text: string;
  readonly icon: IconId | null;
}

interface Marker {
  readonly radius: number;
  readonly gap: number;
  readonly rowGap: number;
  readonly icons: boolean;
}

interface StackRules {
  readonly regionTop: number;
  readonly gap: number;
  readonly icons: boolean;
  readonly height: (choice: Choice) => number;
  readonly room: (top: number, choice: Choice) => number;
}

const CACHE_SIZE = 3;

const MOVABLE: ReadonlySet<Role> = new Set<Role>(["plain"]);

const faces = new Map<string, Face>();

const face = (size: number, weight = "bold"): Face => {
  const name = `outfit-${weight}-${size}`;
  const cached = faces.get(name);
  if (cached) return cached;
  const font = parseBMF(new Resource(`${name}.bf4`));
  const loaded = { name, font, size, cap: Math.round(size * CAP_RATIO), ascent: font.ascent };
  faces.set(name, loaded);
  return loaded;
};

const pitchOf = (target: Face) => Math.round(target.size * LINE_PITCH_RATIO);

const blockHeight = (target: Face, lines: number) => target.cap + (lines - 1) * pitchOf(target);

const inkDepth = (block: Block) => block.height + Math.ceil(block.face.size * DESCENT_RATIO);

const halfChord = (radius: number, top: number, bottom: number) => {
  const reach = Math.max(Math.abs(top - CENTER), Math.abs(bottom - CENTER));
  return reach >= radius ? 0 : Math.sqrt(radius * radius - reach * reach);
};

const roundedHalfWidth = (radius: number, centerY: number, halfHeight: number, corner: number) => {
  const inner = radius - corner;
  const offset = Math.abs(centerY - CENTER) + halfHeight - corner;
  return offset >= inner ? corner : corner + Math.sqrt(inner * inner - offset * offset);
};

const circle = (x: number, y: number, radius: number) => {
  const path = new Outline.CanvasPath();
  path.arc(x, y, radius, 0, TAU);
  path.closePath();
  return Outline.fill(path);
};

const arc = (radius: number, width: number, from: number, to: number, cap = Outline.LINECAP_ROUND) => {
  const path = new Outline.CanvasPath();
  path.arc(CENTER, CENTER, radius, from, to);
  return Outline.stroke(path, width, cap);
};

const pillCorner = (height: number) => Math.min(height / 2, PILL_CORNER_MAX);

const pill = (left: number, top: number, width: number, height: number) =>
  Outline.fill(Outline.RoundRectPath(left, top, width, height, pillCorner(height)));

const textTop = (target: Face, capTopY: number) => Math.round(capTopY + target.cap - target.ascent);

export const arcBounds = (from: number, to: number, radius: number, halfWidth: number): Rect => {
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  let left = SCREEN_SIZE;
  let top = SCREEN_SIZE;
  let right = 0;
  let bottom = 0;
  const visit = (angle: number) => {
    const x = CENTER + Math.cos(angle) * radius;
    const y = CENTER + Math.sin(angle) * radius;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  };
  for (let angle = low; angle < high; angle += 3 * DEGREE) visit(angle);
  visit(high);
  const margin = halfWidth + 2;
  const x = Math.max(0, Math.floor(left - margin));
  const y = Math.max(0, Math.floor(top - margin));
  return {
    x,
    y,
    width: Math.min(SCREEN_SIZE, Math.ceil(right + margin)) - x,
    height: Math.min(SCREEN_SIZE, Math.ceil(bottom + margin)) - y,
  };
};

export const LISTEN_BAND = { radius: BAND_RADIUS, halfWidth: BAND_WIDTH / 2 };

export const listenHead = (remaining: number) => -QUARTER + TAU * Math.min(1, Math.max(0, remaining));

const RING_BOUNDS = arcBounds(0, TAU, BAND_RADIUS, BAND_WIDTH / 2);

const BREATH_WIDTH_MAX = CUE_WIDTH + BREATH_SWELL;

export const BREATH_BOUNDS = arcBounds(
  GREEN_BUTTON_ANGLE - CUE_SPAN / 2,
  GREEN_BUTTON_ANGLE + CUE_SPAN / 2,
  CUE_OUTER - BREATH_WIDTH_MAX / 2,
  BREATH_WIDTH_MAX / 2,
);

const breathWidth = (level: number) => CUE_WIDTH + BREATH_SWELL * clampUnit((level - BREATH_FLOOR) / (1 - BREATH_FLOOR));

const breathArc = (level: number) => {
  const width = breathWidth(level);
  return arc(CUE_OUTER - width / 2, width, GREEN_BUTTON_ANGLE - CUE_SPAN / 2, GREEN_BUTTON_ANGLE + CUE_SPAN / 2);
};

export const isRinging = (labels: Labels) => labels.green !== "" && labels.greenIcon === "call" && labels.magentaIcon === "hangup";

const positionAngle = (labels: Labels) => {
  const count = Math.min(labels.of, POSITION_MAX_DOTS);
  const active = Math.min(labels.at, count) - 1;
  return -QUARTER - ((count - 1) * POSITION_STEP) / 2 + active * POSITION_STEP;
};

const actionsOf = (labels: Labels): Action[] => {
  const result: Action[] = [];
  if (labels.green) result.push({ side: "green", text: labels.green, icon: labels.greenIcon });
  if (labels.magenta) result.push({ side: "magenta", text: labels.magenta, icon: labels.magentaIcon });
  return result;
};

const product = <T>(lists: readonly (readonly T[])[]): T[][] =>
  lists.reduce<T[][]>((combos, list) => combos.flatMap((combo) => list.map((item) => [...combo, item])), [[]]);

const lineCount = (choices: readonly Choice[]) => choices.reduce((sum, choice) => sum + choice.block.lines.length, 0);

const iconCount = (choices: readonly Choice[]) => choices.reduce((sum, choice) => sum + (choice.icon ? 1 : 0), 0);

const remember = <T>(cache: T[], entry: T) => {
  cache.unshift(entry);
  if (cache.length > CACHE_SIZE) cache.pop();
  return entry;
};

export class DialView {
  private items: Item[] = [];
  private edge: Item[] = [];
  private readonly layouts: Layout[] = [];
  private readonly scenes: Scene[] = [];
  private plan: Plan | null = null;
  private ringItems: { readonly track: Item; readonly hear: Item } | null = null;
  private logo: LogoShape | null = null;
  private person: Rgb = PALETTE.ink;
  private readonly groundColor: number;
  private readonly listenColor: number;

  constructor(
    private readonly measure: PocoPrototype,
    readonly ground: Rgb = PALETTE.ground,
  ) {
    this.groundColor = this.colorOf(ground);
    this.listenColor = this.colorOf(PALETTE.listen);
  }

  private width(text: string, target: Face) {
    return this.measure.getTextWidth(text, target.font);
  }

  private single(text: string, target: Face): Block {
    return { lines: [text], face: target, width: this.width(text, target), height: target.cap };
  }

  private wrapped(text: string, target: Face, count: number): Block | null {
    const words = text.split(" ");
    if (words.length < count) return null;
    let best: Block | null = null;
    const visit = (from: number, lines: string[]) => {
      if (lines.length === count - 1) {
        const all = [...lines, words.slice(from).join(" ")];
        const width = Math.max(...all.map((line) => this.width(line, target)));
        if (!best || width < best.width) best = { lines: all, face: target, width, height: blockHeight(target, count) };
        return;
      }
      for (let cut = from + 1; cut <= words.length - (count - lines.length - 1); cut++) {
        visit(cut, [...lines, words.slice(from, cut).join(" ")]);
      }
    };
    visit(0, []);
    return best;
  }

  private blocksAt(text: string, size: number, weight = "bold"): Block[] {
    const target = face(size, weight);
    const result = [this.single(text, target)];
    const counts = [WRAP_SIZES.includes(size) ? 2 : 0, THREE_LINE_SIZES.includes(size) ? 3 : 0];
    for (const count of counts) {
      const block = count > 0 ? this.wrapped(text, target, count) : null;
      if (block) result.push(block);
    }
    return result;
  }

  private textItem(text: string, target: Face, x: number, y: number, limit: number, rgb: Rgb, measured: number, role: Role = "plain"): Item {
    const width = Math.floor(limit);
    const bounds = clip({ x, y, width: Math.min(width, measured), height: target.font.height });
    const identity = `t${target.name},${hexOf(rgb)},${role}|${text}`;
    const color = this.colorOf(rgb);
    return { k: "text", key: `${x},${y},${identity}`, identity, role, rgb, color, bounds, text, face: target, x, y, width };
  }

  private shapeItem(outline: Outline, shape: string, rgb: Rgb, role: Role = "plain", center: Center | null = null): Item {
    const key = `${shape},${hexOf(rgb)},${role}`;
    const identity = center ? `c${center.radius},${hexOf(rgb)},${role}` : key;
    return { k: "shape", key, identity, role, rgb, color: this.colorOf(rgb), bounds: clip(outline.bounds), outline, center };
  }

  private text(lines: readonly string[], target: Face, top: number, align: "left" | "center" | "right", anchor: number, rgb: Rgb, limit: number, role: Role = "plain") {
    lines.forEach((line, index) => {
      const measured = this.width(line, target);
      const width = Math.min(limit, measured);
      const x = align === "left" ? anchor : align === "right" ? anchor - width : anchor - width / 2;
      const y = textTop(target, top + index * pitchOf(target));
      this.items.push(this.textItem(line, target, Math.round(x), y, limit, rgb, measured, role));
    });
  }

  private icon(glyph: Glyph, size: number, x: number, y: number, rgb: Rgb) {
    glyphOutlines(glyph, size, x, y).forEach((outline, index) => {
      this.items.push(this.shapeItem(outline, `g${glyph},${size},${x},${y},${index}`, rgb));
    });
  }

  private disc(x: number, y: number, radius: number, rgb: Rgb, role: Role = "plain") {
    return this.shapeItem(circle(x, y, radius), `c${x},${y},${radius}`, rgb, role, { x, y, radius });
  }

  private stack(actions: readonly Action[], rules: StackRules): Fit {
    const place = (choices: readonly Choice[]) => {
      const total = choices.reduce((sum, choice) => sum + rules.height(choice), 0) + rules.gap * (choices.length - 1);
      let top = Math.max(CENTER - total / 2, rules.regionTop);
      return choices.map((choice) => {
        const at = top;
        top += rules.height(choice) + rules.gap;
        return at;
      });
    };
    const fits = (choices: readonly Choice[], tops: readonly number[]) =>
      choices.every((choice, index) => choice.block.width <= rules.room(tops[index], choice));
    const iconModes = rules.icons ? [true, false] : [false];
    let last: Choice[] = [];
    for (const size of ACTION_SIZES) {
      for (const choices of this.combos(actions, size, iconModes)) {
        const tops = place(choices);
        if (fits(choices, tops)) return { choices, tops };
        last = choices;
      }
    }
    return { choices: last, tops: place(last) };
  }

  private combos(actions: readonly Action[], size: number, iconModes: readonly boolean[]): Choice[][] {
    const options = actions.map((action) => {
      const blocks = this.blocksAt(action.text, size);
      const withIcons = action.icon ? iconModes : [false];
      return blocks.flatMap((block) => withIcons.map((icon) => ({ block, icon })));
    });
    const uniform = (choices: readonly Choice[]) =>
      new Set(choices.filter((_, index) => actions[index].icon).map((choice) => choice.icon)).size <= 1;
    return product(options)
      .filter(uniform)
      .sort((a, b) => lineCount(a) - lineCount(b) || iconCount(b) - iconCount(a));
  }

  private composeParity(labels: Labels) {
    const budget = PARITY_ROW_WIDTH - PARITY_DOT_RADIUS * 2 - PARITY_DOT_GAP;
    const row = (y: number, rgb: Rgb, text: string) => {
      if (!text) return;
      const fitting = PARITY_SIZES.map((size) => face(size)).find((target) => this.width(text, target) <= budget);
      const target = fitting ?? face(PARITY_SIZES[PARITY_SIZES.length - 1]);
      const textWidth = this.width(text, target);
      const left = CENTER - Math.floor((PARITY_DOT_RADIUS * 2 + PARITY_DOT_GAP + textWidth) / 2);
      this.items.push(this.disc(left + PARITY_DOT_RADIUS, y, PARITY_DOT_RADIUS, rgb));
      const x = left + PARITY_DOT_RADIUS * 2 + PARITY_DOT_GAP;
      this.items.push(this.textItem(text, target, x, textTop(target, y - target.cap / 2), SCREEN_SIZE, PALETTE.ink, textWidth));
    };
    row(PARITY_ROW_GREEN_Y, PALETTE.green, labels.green);
    row(PARITY_ROW_MAGENTA_Y, PALETTE.magenta, labels.magenta);
  }

  private composeTitle(labels: Labels): number {
    if (!labels.title) return 0;
    const lineRoom = (target: Face, top: number) => 2 * halfChord(CONTENT_RADIUS, top, top + target.cap + Math.ceil(target.size * DESCENT_RATIO));
    const topOf = (block: Block) => (block.lines.length === 1 ? TITLE_CAP_CENTER - block.face.cap / 2 : TITLE_WRAP_TOP);
    const fits = (block: Block) =>
      block.lines.every((line, index) => this.width(line, block.face) <= lineRoom(block.face, topOf(block) + index * pitchOf(block.face)));
    const candidates = [
      ...TITLE_SIZES.map((size) => this.single(labels.title, face(size))),
      ...TITLE_WRAP_SIZES.flatMap((size) => this.wrapped(labels.title, face(size), 2) ?? []),
      this.single(labels.title, face(TITLE_FALLBACK, "semibold")),
    ];
    const block = candidates.find(fits) ?? candidates[candidates.length - 1];
    const top = topOf(block);
    const ink = this.person;
    block.lines.forEach((line, index) => {
      const lineTop = top + index * pitchOf(block.face);
      this.text([line], block.face, lineTop, "center", CENTER, ink, lineRoom(block.face, lineTop), "title");
    });
    const singleBottom = TITLE_CAP_CENTER + face(TITLE_SIZES[0]).cap / 2;
    return Math.max(singleBottom, top + block.height) + TITLE_GAP;
  }

  private composeRows(labels: Labels, marker: Marker) {
    const actions = actionsOf(labels);
    const regionTop = this.composeTitle(labels);
    if (actions.length === 0) return;
    const reserve = marker.radius * 2 + marker.gap;
    const height = (choice: Choice) => Math.max(choice.block.height, marker.radius * 2);
    const textTopOf = (top: number, choice: Choice) => top + (height(choice) - choice.block.height) / 2;
    const markerReach = (top: number, choice: Choice) => {
      const inner = CONTENT_RADIUS - marker.radius;
      const offset = top + height(choice) / 2 - CENTER;
      return inner > Math.abs(offset) ? marker.radius + Math.sqrt(inner * inner - offset * offset) : 0;
    };
    const room = (top: number, choice: Choice) => {
      const textTop = textTopOf(top, choice);
      const textReach = halfChord(CONTENT_RADIUS, textTop, textTop + inkDepth(choice.block));
      return 2 * Math.min(textReach, markerReach(top, choice)) - reserve;
    };
    const { choices, tops } = this.stack(actions, { regionTop, gap: marker.rowGap, icons: false, height, room });
    actions.forEach((action, index) => {
      const choice = choices[index];
      const { block } = choice;
      const top = tops[index];
      const limit = room(top, choice);
      const width = Math.min(block.width, limit);
      const left = CENTER - (reserve + width) / 2;
      const right = CENTER + (reserve + width) / 2;
      const markerY = top + height(choice) / 2;
      const markerX = action.side === "green" ? left + marker.radius : right - marker.radius;
      this.items.push(this.disc(markerX, markerY, marker.radius, PALETTE[action.side]));
      if (marker.icons && action.icon) {
        const ink = action.side === "green" ? PALETTE.onGreen : PALETTE.onMagenta;
        this.icon(action.icon, Math.round(marker.radius * MARKER_ICON_RATIO), markerX, markerY, ink);
      }
      const textTop = textTopOf(top, choice);
      if (action.side === "green") this.text(block.lines, block.face, textTop, "left", left + reserve, PALETTE.ink, limit);
      else this.text(block.lines, block.face, textTop, "right", right - reserve, PALETTE.ink, limit);
    });
  }

  private composePills(labels: Labels) {
    const actions = actionsOf(labels);
    const regionTop = this.composeTitle(labels);
    if (actions.length === 0) return;
    const iconReserve = (choice: Choice) => (choice.icon ? PILL_ICON + PILL_ICON_GAP : 0);
    const half = (choice: Choice) => choice.block.height / 2 + PILL_PAD_Y;
    const outer = (top: number, choice: Choice) =>
      2 * roundedHalfWidth(CONTENT_RADIUS, top + half(choice), half(choice), pillCorner(half(choice) * 2));
    const room = (top: number, choice: Choice) =>
      outer(top, choice) - Math.max(PILL_PAD_X, pillCorner(half(choice) * 2) * 0.6) * 2 - iconReserve(choice);
    const height = (choice: Choice) => half(choice) * 2;
    const { choices, tops } = this.stack(actions, { regionTop, gap: PILL_GAP, icons: true, height, room });
    actions.forEach((action, index) => {
      const choice = choices[index];
      const { block } = choice;
      const top = tops[index];
      const centerY = top + half(choice);
      const limit = room(top, choice);
      const content = Math.min(block.width, limit) + iconReserve(choice);
      const width = Math.min(outer(top, choice), Math.max(PILL_MIN_WIDTH, content + (outer(top, choice) - limit - iconReserve(choice))));
      const ink = action.side === "green" ? PALETTE.onGreen : PALETTE.onMagenta;
      const left = CENTER - width / 2;
      const pillHeight = half(choice) * 2;
      this.items.push(this.shapeItem(pill(left, top, width, pillHeight), `p${left},${top},${width},${pillHeight}`, PALETTE[action.side]));
      const textLeft = CENTER - content / 2;
      const textTopY = top + PILL_PAD_Y;
      if (!choice.icon || !action.icon) {
        this.text(block.lines, block.face, textTopY, "center", CENTER, ink, limit);
      } else if (action.side === "green") {
        this.icon(action.icon, PILL_ICON, textLeft + PILL_ICON / 2, centerY, ink);
        this.text(block.lines, block.face, textTopY, "left", textLeft + PILL_ICON + PILL_ICON_GAP, ink, limit);
      } else {
        this.icon(action.icon, PILL_ICON, textLeft + content - PILL_ICON / 2, centerY, ink);
        this.text(block.lines, block.face, textTopY, "left", textLeft, ink, limit);
      }
    });
  }

  private composeCues(labels: Labels) {
    const cue = (text: string, angle: number, rgb: Rgb, role: Role) => {
      if (!text) return;
      const from = angle - CUE_SPAN / 2;
      const to = angle + CUE_SPAN / 2;
      const outline = role === "breath" ? breathArc(1) : arc(CUE_RADIUS, CUE_WIDTH, from, to);
      this.edge.push(this.shapeItem(outline, `a${angle}`, rgb, role));
    };
    cue(labels.green, GREEN_BUTTON_ANGLE, PALETTE.green, isRinging(labels) ? "breath" : "plain");
    cue(labels.magenta, MAGENTA_BUTTON_ANGLE, PALETTE.magenta, "plain");
  }

  private composePositions(labels: Labels) {
    if (labels.of < 2) return;
    const count = Math.min(labels.of, POSITION_MAX_DOTS);
    const start = -QUARTER - ((count - 1) * POSITION_STEP) / 2;
    for (let index = 0; index < count; index++) {
      const angle = start + index * POSITION_STEP;
      this.edge.push(this.disc(CENTER + Math.cos(angle) * POSITION_RADIUS, CENTER + Math.sin(angle) * POSITION_RADIUS, POSITION_DOT, PALETTE.dot));
    }
    const angle = positionAngle(labels);
    const ink = this.person;
    this.edge.push(this.disc(CENTER + Math.cos(angle) * POSITION_RADIUS, CENTER + Math.sin(angle) * POSITION_RADIUS, POSITION_DOT_ACTIVE, ink, "active"));
  }

  private layoutOf(style: Style, labels: Labels): Layout {
    const hit = this.layouts.find((entry) => entry.style === style && entry.labels === labels);
    if (hit) return hit;
    this.items = [];
    this.edge = [];
    this.person = tintInk(labels.tint, this.ground);
    if (style === "parity") this.composeParity(labels);
    else if (style === "rows") this.composeRows(labels, DOT_MARKER);
    else if (style === "pills") this.composePills(labels);
    else this.composeRows(labels, ICON_MARKER);
    if (style === "rows") this.composeCues(labels);
    if (style !== "parity") this.composePositions(labels);
    return remember(this.layouts, { style, labels, items: this.items, edge: this.edge });
  }

  private rings() {
    if (!this.ringItems) {
      const band = (rgb: Rgb) =>
        this.shapeItem(arc(BAND_RADIUS, BAND_WIDTH, 0, TAU, Outline.LINECAP_BUTT), `r${BAND_RADIUS}`, rgb);
      this.ringItems = { track: band(PALETTE.track), hear: band(PALETTE.hear) };
    }
    return this.ringItems;
  }

  private volumeItems(volume: Volume): Item[] {
    const fraction = volume.max > 0 ? volume.level / volume.max : 0;
    const sweep = (to: number, rgb: Rgb) =>
      this.shapeItem(arc(VOLUME_RADIUS, VOLUME_WIDTH, VOLUME_START, to), `v${to}`, rgb);
    const result = [sweep(VOLUME_START + VOLUME_SWEEP, PALETTE.track)];
    if (fraction > 0) result.push(sweep(VOLUME_START + VOLUME_SWEEP * fraction, PALETTE.ink));
    glyphOutlines("volume", VOLUME_ICON, CENTER, VOLUME_ICON_Y).forEach((outline, index) => {
      result.push(this.shapeItem(outline, `gvolume${index}`, PALETTE.mist));
    });
    const digits = face(VOLUME_DIGITS);
    const text = String(volume.level);
    const width = this.width(text, digits);
    const y = textTop(digits, VOLUME_NUMBER_Y - digits.cap / 2);
    result.push(this.textItem(text, digits, Math.round(CENTER - width / 2), y, SCREEN_SIZE, PALETTE.ink, width));
    return result;
  }

  private sceneOf(frame: Frame): Scene {
    const { style, labels, listening, volume } = frame;
    const state = listening.state;
    const level = volume ? volume.level : -1;
    const max = volume ? volume.max : -1;
    for (const entry of this.scenes) {
      if (entry.labels === labels && entry.style === style && entry.state === state && entry.level === level && entry.max === max) return entry;
    }
    const base = { style, state, level, max, labels };
    if (volume) return remember(this.scenes, { ...base, items: this.volumeItems(volume), wait: false });
    const layout = this.layoutOf(style, labels);
    const items = [...layout.items];
    if (state === "off") items.push(...layout.edge);
    else items.push(state === "hear" ? this.rings().hear : this.rings().track);
    return remember(this.scenes, { ...base, items, wait: state === "wait" });
  }

  private planOf(from: Scene, to: Scene): Plan {
    if (this.plan?.from === from && this.plan.to === to) return this.plan;
    const fromKeys = new Set(from.items.map((item) => item.key));
    const toKeys = new Set(to.items.map((item) => item.key));
    const gone = from.items.filter((item) => !toKeys.has(item.key));
    const moved = new Map<Item, Item>();
    const paired = new Set<Item>();
    for (const item of to.items) {
      if (fromKeys.has(item.key) || !MOVABLE.has(item.role)) continue;
      const origin = gone.find((candidate) => !paired.has(candidate) && candidate.identity === item.identity);
      if (!origin) continue;
      paired.add(origin);
      moved.set(item, origin);
    }
    const leaving = gone.filter((item) => !paired.has(item));
    const entering = new Set(to.items.filter((item) => !fromKeys.has(item.key) && !moved.has(item)));
    this.plan = { from, to, leaving, entering, moved };
    return this.plan;
  }

  breathes(frame: Frame) {
    return !frame.cover && frame.style === "rows" && frame.listening.state === "off" && frame.volume === null && isRinging(frame.labels);
  }

  private titleSpan(scene: Scene) {
    return scene.items.reduce((widest, item) => (item.role === "title" ? Math.max(widest, item.bounds.width) : widest), 0);
  }

  slideDistance(from: Frame, to: Frame) {
    const leaving = this.titleSpan(this.sceneOf(from));
    const entering = this.titleSpan(this.sceneOf(to));
    return leaving > 0 && entering > 0 ? Math.round((leaving + entering) / 2) + SLIDE_GAP : SLIDE_DISTANCE;
  }

  private glides(from: Frame, to: Frame, step: Step) {
    return step !== 0 && from.style === to.style && from.style !== "parity" && from.labels.of >= 2 && to.labels.of >= 2;
  }

  transitionBounds(from: Frame, to: Frame, step: Step): Rect | null {
    const plan = this.planOf(this.sceneOf(from), this.sceneOf(to));
    const gliding = this.glides(from, to, step);
    let area: Rect | null = null;
    const add = (item: Item) => {
      if (gliding && item.role === "active") return;
      const { bounds } = item;
      area = unionRect(area, step !== 0 && item.role === "title" ? { x: 0, y: bounds.y, width: SCREEN_SIZE, height: bounds.height } : bounds);
    };
    plan.leaving.forEach(add);
    plan.entering.forEach(add);
    plan.moved.forEach((origin, item) => {
      add(origin);
      add(item);
    });
    if (gliding) {
      area = unionRect(area, arcBounds(positionAngle(from.labels), positionAngle(to.labels), POSITION_RADIUS, POSITION_DOT_ACTIVE));
    }
    if (plan.from.wait !== plan.to.wait) area = unionRect(area, RING_BOUNDS);
    return area;
  }

  private color(poco: PocoPrototype, rgb: Rgb) {
    return poco.makeColor(rgb[0], rgb[1], rgb[2]);
  }

  private colorOf(rgb: Rgb) {
    return this.color(this.measure, rgb);
  }

  private paint(poco: PocoPrototype, item: Item, alpha: number, shift: number, breath: number) {
    if (alpha <= 0) return;
    if (item.k === "text") {
      const color = alpha >= 1 ? item.color : this.color(poco, mix(this.ground, item.rgb, alpha));
      poco.drawText(item.text, item.face.font, color, item.x + Math.round(shift), item.y, item.width);
      return;
    }
    if (item.role !== "breath" || breath >= 1) {
      poco.blendOutline(item.color, alpha >= 1 ? OPAQUE : Math.round(alpha * OPAQUE), item.outline, 0, 0);
      return;
    }
    poco.blendOutline(item.color, Math.round(clampUnit(alpha * breath) * OPAQUE), breathArc(breath), 0, 0);
  }

  private paintStill(poco: PocoPrototype, item: Item, breath: number) {
    if (item.k === "text") poco.drawText(item.text, item.face.font, item.color, item.x, item.y, item.width);
    else if (item.role === "breath" && breath < 1) this.paint(poco, item, 1, 0, breath);
    else poco.blendOutline(item.color, OPAQUE, item.outline, 0, 0);
  }

  private paintWait(poco: PocoPrototype, listening: Listening, alpha: number) {
    if (alpha <= 0 || listening.remaining <= 0) return;
    const outline = arc(BAND_RADIUS, BAND_WIDTH, -QUARTER, listenHead(listening.remaining));
    poco.blendOutline(this.listenColor, Math.round(clampUnit(alpha) * OPAQUE), outline, 0, 0);
  }

  private paintMoved(poco: PocoPrototype, origin: Item, item: Item, eased: number) {
    const along = (from: number, to: number) => from + (to - from) * eased;
    if (item.k === "text" && origin.k === "text") {
      const x = Math.round(along(origin.x, item.x));
      const y = Math.round(along(origin.y, item.y));
      poco.drawText(item.text, item.face.font, item.color, x, y, Math.max(origin.width, item.width));
      return;
    }
    if (item.k !== "shape" || origin.k !== "shape" || !item.center || !origin.center) return;
    const outline = circle(along(origin.center.x, item.center.x), along(origin.center.y, item.center.y), item.center.radius);
    poco.blendOutline(item.color, OPAQUE, outline, 0, 0);
  }

  private paintBetween(poco: PocoPrototype, from: Frame, to: Frame, motion: Motion) {
    const plan = this.planOf(this.sceneOf(from), this.sceneOf(to));
    const eased = motion.progress;
    const gliding = this.glides(from, to, motion.step);
    const slide = motion.step === 0 ? 0 : motion.step * this.slideDistance(from, to);
    const remaining = 1 - clampUnit(eased * (motion.step === 0 ? CROSSFADE_LEAVE_RATE : 1));
    for (const item of plan.leaving) {
      if (gliding && item.role === "active") continue;
      this.paint(poco, item, remaining, item.role === "title" ? -slide * eased : 0, motion.breath);
    }
    if (plan.from.wait && !plan.to.wait) this.paintWait(poco, from.listening, remaining);
    for (const item of plan.to.items) {
      if (gliding && item.role === "active") continue;
      const origin = plan.moved.get(item);
      if (origin) {
        this.paintMoved(poco, origin, item, eased);
        continue;
      }
      const entering = plan.entering.has(item);
      const shift = entering && item.role === "title" ? slide * (1 - eased) : 0;
      this.paint(poco, item, entering ? eased : 1, shift, motion.breath);
    }
    if (plan.to.wait) this.paintWait(poco, to.listening, plan.from.wait ? 1 : eased);
    if (!gliding) return;
    const fromDot = plan.from.items.find((item) => item.role === "active");
    const toDot = plan.to.items.find((item) => item.role === "active");
    if (!fromDot || !toDot) return;
    const angle = positionAngle(from.labels) + (positionAngle(to.labels) - positionAngle(from.labels)) * eased;
    const outline = circle(CENTER + Math.cos(angle) * POSITION_RADIUS, CENTER + Math.sin(angle) * POSITION_RADIUS, POSITION_DOT_ACTIVE);
    poco.blendOutline(this.color(poco, mix(fromDot.rgb, toDot.rgb, eased)), OPAQUE, outline, 0, 0);
  }

  private paintScene(poco: PocoPrototype, frame: Frame, breath: number) {
    const scene = this.sceneOf(frame);
    for (const item of scene.items) this.paintStill(poco, item, breath);
    if (scene.wait) this.paintWait(poco, frame.listening, 1);
  }

  private paintCover(poco: PocoPrototype, cover: Cover) {
    if (cover === "dark") {
      poco.fillRectangle(this.color(poco, DARK), 0, 0, SCREEN_SIZE, SCREEN_SIZE);
      return;
    }
    poco.fillRectangle(this.groundColor, 0, 0, SCREEN_SIZE, SCREEN_SIZE);
    this.logo ??= logoShape(LOGO_SIZE, CENTER, CENTER);
    const ink = this.color(poco, PALETTE.ink);
    for (const outline of this.logo.letter) poco.blendOutline(ink, OPAQUE, outline, 0, 0);
    const { x, y, radius } = this.logo.dot;
    poco.blendOutline(this.listenColor, OPAQUE, circle(x, y, radius), 0, 0);
  }

  draw(poco: PocoPrototype, frame: Frame, area: Rect = FULL, motion: Motion = STILL) {
    poco.begin(area.x, area.y, area.width, area.height);
    if (frame.cover) {
      this.paintCover(poco, frame.cover);
      poco.end();
      return;
    }
    poco.fillRectangle(this.groundColor, 0, 0, SCREEN_SIZE, SCREEN_SIZE);
    if (motion.from && motion.progress < 1) this.paintBetween(poco, motion.from, frame, motion);
    else this.paintScene(poco, frame, motion.breath);
    poco.end();
  }
}
