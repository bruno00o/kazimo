import type { Outline } from "./outline";
import type { StubFont } from "./parseBMF";

export type Font = StubFont;

export interface PocoPrototype {
  getTextWidth(text: string, font: Font): number;
  makeColor(r: number, g: number, b: number): number;
  begin(x?: number, y?: number, width?: number, height?: number): void;
  end(): void;
  fillRectangle(color: number, x: number, y: number, width: number, height: number): void;
  drawText(text: string, font: Font, color: number, x: number, y: number, width?: number): void;
  blendOutline(color: number, blend: number, outline: Outline, x?: number, y?: number): void;
}
