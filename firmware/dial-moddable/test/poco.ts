import type { StubFont } from "./stubs/commodetto/parseBMF";
import type { Bounds } from "./stubs/commodetto/outline";
import type { PocoPrototype } from "./stubs/commodetto/Poco";

export interface DrawnText {
  readonly text: string;
  readonly font: StubFont;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly color: number;
}

export interface DrawnShape {
  readonly bounds: Bounds;
  readonly color: number;
  readonly blend: number;
}

export const textWidth = (text: string, font: StubFont) =>
  [...text].reduce((sum, character) => sum + (font.advances.get(character.codePointAt(0) ?? 0) ?? 0), 0);

export const hex = (value: number) => `#${value.toString(16).padStart(6, "0")}`;

export class RecordingPoco implements PocoPrototype {
  texts: DrawnText[] = [];
  shapes: Bounds[] = [];
  blends: DrawnShape[] = [];
  areas: Bounds[] = [];
  ground = -1;
  getTextWidth(text: string, font: StubFont) {
    return textWidth(text, font);
  }
  makeColor(r: number, g: number, b: number) {
    return (r << 16) | (g << 8) | b;
  }
  begin(x: number, y: number, width: number, height: number) {
    this.texts = [];
    this.shapes = [];
    this.blends = [];
    this.areas.push({ x, y, width, height });
  }
  end() {}
  fillRectangle(color: number) {
    this.ground = color;
  }
  drawText(text: string, font: StubFont, color: number, x: number, y: number, width: number) {
    this.texts.push({ text, font, x, y, width, color });
  }
  blendOutline(color: number, blend: number, outline: { bounds: Bounds }) {
    this.shapes.push(outline.bounds);
    this.blends.push({ bounds: outline.bounds, color, blend });
  }
}
