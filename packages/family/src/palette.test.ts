import { describe, expect, test } from "bun:test";
import { PERSON_TINTS, tonesOf } from "@kazimo/shared";
import { contrastRatio, GRAPHIC_CONTRAST, over, TEXT_CONTRAST } from "./contrast";
import { callColor, type Palette, palettes, pendingOpacity, previewBanner } from "./palette";

const ENHANCED_CONTRAST = 7;

type Role = Exclude<keyof Palette, "typingDots">;

const TEXT_ON: Record<string, readonly Role[]> = {
  ink: ["ground", "surface", "fill", "separator", "bubbleTheirs"],
  inkSoft: ["ground", "surface", "fill", "separator", "bubbleTheirs"],
  inkFaint: ["ground", "surface", "fill"],
  accent: ["ground", "surface", "fill"],
  danger: ["ground", "surface"],
  onAccent: ["accent"],
  onPrimary: ["primary"],
  onDanger: ["danger"],
  onFrameDisc: ["frameDisc"],
  onBubbleMine: ["bubbleMine"],
};

const GRAPHIC_ON: Record<string, readonly Role[]> = {
  accent: ["ground", "surface"],
  danger: ["ground", "surface"],
  inkFaint: ["surface"],
  onDanger: ["danger"],
};

const expectContrast = (foreground: string, background: string, minimum: number, label: string) => {
  const ratio = contrastRatio(foreground, background);
  expect({ label, pass: ratio >= minimum, ratio: Number(ratio.toFixed(2)) }).toEqual({
    label,
    pass: true,
    ratio: Number(ratio.toFixed(2)),
  });
};

describe("palette contrast", () => {
  for (const [name, palette] of Object.entries(palettes)) {
    test(`${name}: every text role reads at 4.5:1 on every ground it sits on`, () => {
      for (const [text, grounds] of Object.entries(TEXT_ON)) {
        for (const ground of grounds) {
          expectContrast(
            palette[text as Role],
            palette[ground],
            TEXT_CONTRAST,
            `${name} ${text} on ${ground}`,
          );
        }
      }
    });

    test(`${name}: icons and controls read at 3:1`, () => {
      for (const [graphic, grounds] of Object.entries(GRAPHIC_ON)) {
        for (const ground of grounds) {
          expectContrast(
            palette[graphic as Role],
            palette[ground],
            GRAPHIC_CONTRAST,
            `${name} ${graphic} on ${ground}`,
          );
        }
      }
    });

    test(`${name}: initials read on every person colour`, () => {
      for (const tint of PERSON_TINTS) {
        expectContrast(palette.onPerson, tonesOf(tint).light, TEXT_CONTRAST, `${name} initial on ${tint}`);
      }
    });

    test(`${name}: a message still sending stays readable`, () => {
      const text = over(palette.onBubbleMine, palette.ground, pendingOpacity);
      const bubble = over(palette.bubbleMine, palette.ground, pendingOpacity);
      expectContrast(text, bubble, TEXT_CONTRAST, `${name} pending bubble`);
    });

    if (name.endsWith("Contrast")) {
      test(`${name}: Increase Contrast reaches 7:1 for every text pair`, () => {
        for (const [text, grounds] of Object.entries(TEXT_ON)) {
          for (const ground of grounds) {
            expectContrast(
              palette[text as Role],
              palette[ground],
              ENHANCED_CONTRAST,
              `${name} ${text} on ${ground}`,
            );
          }
        }
      });
    }
  }
});

describe("call and preview contrast", () => {
  test("call text reads on the call grounds", () => {
    const control = over(callColor.control, callColor.ground);
    const pairs: [string, string, string][] = [
      ["ink on ground", callColor.ink, callColor.ground],
      ["ink on tile", callColor.ink, callColor.tile],
      ["ink on secondary", callColor.ink, callColor.secondary],
      ["ink on control", callColor.ink, control],
      ["inkSoft on ground", callColor.inkSoft, callColor.ground],
      ["inkSoft on tile", callColor.inkSoft, callColor.tile],
      ["inkMuted on ground", callColor.inkMuted, callColor.ground],
      ["onPrimary on primary", callColor.onPrimary, callColor.primary],
      ["onControlOn on controlOn", callColor.onControlOn, callColor.controlOn],
      ["danger on ground", callColor.danger, callColor.ground],
      ["ink on chip", callColor.ink, over(callColor.chip, callColor.tile)],
      ["ink on pill", callColor.ink, over(callColor.pill, callColor.tile)],
    ];
    for (const [label, text, ground] of pairs) expectContrast(text, ground, TEXT_CONTRAST, label);
  });

  test("the hang up glyph reads on its button", () => {
    expectContrast(callColor.onEnd, callColor.end, TEXT_CONTRAST, "onEnd on end");
  });

  test("the notification preview reads on both glass layers", () => {
    for (const glass of [previewBanner.glass, previewBanner.glassSoft]) {
      const ground = over(glass, previewBanner.stage);
      expectContrast(previewBanner.ink, ground, TEXT_CONTRAST, `ink on ${glass}`);
      expectContrast(previewBanner.inkSoft, ground, TEXT_CONTRAST, `inkSoft on ${glass}`);
    }
    expectContrast(previewBanner.onDisc, previewBanner.disc, TEXT_CONTRAST, "initial on disc");
  });
});
