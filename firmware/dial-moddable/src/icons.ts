import { Outline } from "commodetto/outline";
import type { IconId } from "protocol";

interface Stroke {
  readonly d: string;
  readonly fill: boolean;
}

export type Glyph = IconId | "volume";

const LUCIDE_GRID = 24;
const LUCIDE_STROKE = 2;

const stroked = (d: string): Stroke => ({ d, fill: false });
const filled = (d: string): Stroke => ({ d, fill: true });

const PHONE =
  "M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384";

const GLYPHS: Record<Glyph, readonly Stroke[]> = {
  call: [filled(PHONE), stroked(PHONE)],
  hangup: [
    stroked(
      "M10.1 13.9a14 14 0 0 0 3.732 2.668 1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2 18 18 0 0 1-12.728-5.272",
    ),
    stroked("M22 2 2 22"),
    stroked(
      "M4.76 13.582A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 .244.473",
    ),
  ],
  back: [stroked("M9 14 4 9l5-5"), stroked("M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11")],
  stop: [
    filled("M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"),
    stroked("M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"),
  ],
  message: [
    stroked("M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"),
    stroked("m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7"),
  ],
  next: [stroked("m9 18 6-6-6-6")],
  volume: [
    filled(
      "M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z",
    ),
    stroked(
      "M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z",
    ),
    stroked("M16 9a5 5 0 0 1 0 6"),
    stroked("M19.364 18.364a9 9 0 0 0 0-12.728"),
  ],
};

export const glyphOutlines = (glyph: Glyph, size: number, centerX: number, centerY: number): Outline[] => {
  const scale = size / LUCIDE_GRID;
  const left = centerX - size / 2;
  const top = centerY - size / 2;
  return GLYPHS[glyph].map((stroke) => {
    const path = Outline.SVGPath(stroke.d);
    const outline = stroke.fill
      ? Outline.fill(path)
      : Outline.stroke(path, LUCIDE_STROKE, Outline.LINECAP_ROUND, Outline.LINEJOIN_ROUND);
    return outline.scale(scale).translate(left, top);
  });
};

const LOGO_STROKE = 3.4;
const LOGO_LETTER = ["M6.6 3.2V20.8", "M8.2 15.2L12.6 11", "M10.4 13.2L16.6 20.8"];
const LOGO_DOT = { x: 16.9, y: 7.1, radius: 2.5 };

export interface LogoShape {
  readonly letter: readonly Outline[];
  readonly dot: { readonly x: number; readonly y: number; readonly radius: number };
}

export const logoShape = (size: number, centerX: number, centerY: number): LogoShape => {
  const scale = size / LUCIDE_GRID;
  const left = centerX - size / 2;
  const top = centerY - size / 2;
  return {
    letter: LOGO_LETTER.map((d) =>
      Outline.stroke(Outline.SVGPath(d), LOGO_STROKE, Outline.LINECAP_ROUND, Outline.LINEJOIN_ROUND).scale(scale).translate(left, top),
    ),
    dot: { x: left + LOGO_DOT.x * scale, y: top + LOGO_DOT.y * scale, radius: LOGO_DOT.radius * scale },
  };
};
