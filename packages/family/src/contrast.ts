type Rgba = { red: number; green: number; blue: number; alpha: number };

const HEX_COLOR = /^#([0-9a-f]{6})$/i;
const RGBA_COLOR = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i;
const OPAQUE = 1;

export const TEXT_CONTRAST = 4.5;
export const GRAPHIC_CONTRAST = 3;

const parse = (color: string): Rgba => {
  const hex = HEX_COLOR.exec(color);
  if (hex?.[1]) {
    const value = Number.parseInt(hex[1], 16);
    return { red: (value >> 16) & 0xff, green: (value >> 8) & 0xff, blue: value & 0xff, alpha: OPAQUE };
  }
  const rgba = RGBA_COLOR.exec(color);
  if (rgba) {
    const [, red = "0", green = "0", blue = "0", alpha] = rgba;
    return {
      red: Number(red),
      green: Number(green),
      blue: Number(blue),
      alpha: alpha === undefined ? OPAQUE : Number(alpha),
    };
  }
  throw new Error(`unsupported colour ${color}`);
};

const toHex = ({ red, green, blue }: Rgba): string =>
  `#${[red, green, blue].map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;

export const over = (top: string, under: string, opacity = OPAQUE): string => {
  const above = parse(top);
  const below = parse(under);
  const weight = above.alpha * opacity;
  const blend = (front: number, back: number) => front * weight + back * (1 - weight);
  return toHex({
    red: blend(above.red, below.red),
    green: blend(above.green, below.green),
    blue: blend(above.blue, below.blue),
    alpha: OPAQUE,
  });
};

const linear = (channel: number): number => {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

const luminance = (color: string): number => {
  const { red, green, blue } = parse(color);
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
};

export const contrastRatio = (first: string, second: string): number => {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
};
