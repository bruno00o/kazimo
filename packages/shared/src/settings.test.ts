import { describe, expect, test } from "bun:test";
import {
  FRAME_LANGUAGE_NAMES,
  FRAME_LANGUAGES,
  frameLanguageOf,
  frameSettingsOf,
  frameSettingsWith,
  isFrameLanguage,
} from "./control";

describe("frame settings", () => {
  test("reads a known language", () => {
    expect(frameSettingsOf({ lang: "pt-PT" })).toEqual({ lang: "pt-PT" });
  });

  test("ignores unknown languages and junk", () => {
    expect(frameSettingsOf({ lang: "pt-BR" })).toEqual({ lang: null });
    expect(frameSettingsOf({ lang: 3 })).toEqual({ lang: null });
    expect(frameSettingsOf(null)).toEqual({ lang: null });
    expect(frameSettingsOf([])).toEqual({ lang: null });
  });

  test("writing the language keeps every other key, the reserved wake word included", () => {
    const previous = { lang: "en", wakeWord: { model: "future" }, extra: 1 };
    expect(frameSettingsWith(previous, { lang: "fr-FR" })).toEqual({
      lang: "fr-FR",
      wakeWord: { model: "future" },
      extra: 1,
    });
  });

  test("clearing the language removes the key", () => {
    expect(frameSettingsWith({ lang: "en" }, { lang: null })).toEqual({});
    expect(frameSettingsWith(undefined, {})).toEqual({});
  });

  test("never offers a brazilian portuguese", () => {
    expect(FRAME_LANGUAGES).not.toContain("pt-BR" as never);
    expect(isFrameLanguage("pt")).toBe(false);
  });

  test("every language has its own name", () => {
    for (const lang of FRAME_LANGUAGES) expect(FRAME_LANGUAGE_NAMES[lang].length).toBeGreaterThan(0);
  });
});

describe("frame language from a locale", () => {
  test("maps any regional tag to the frame's variant", () => {
    expect(frameLanguageOf("en-GB")).toBe("en");
    expect(frameLanguageOf("fr-CA")).toBe("fr-FR");
    expect(frameLanguageOf("pt-PT")).toBe("pt-PT");
    expect(frameLanguageOf("es-MX")).toBe("es-ES");
    expect(frameLanguageOf("de-DE")).toBe("en");
  });

  test("a brazilian phone still gets european portuguese, never a pt-BR frame", () => {
    expect(frameLanguageOf("pt-BR")).toBe("pt-PT");
  });
});
