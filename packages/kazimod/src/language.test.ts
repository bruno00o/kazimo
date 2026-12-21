import { describe, expect, test } from "bun:test";
import { createFrameLanguage, effectiveLanguage } from "./language";

describe("frame language", () => {
  test("the environment pins the language", () => {
    expect(effectiveLanguage("pt-PT", "fr-FR")).toBe("pt-PT");
  });

  test("otherwise the control room decides, then english", () => {
    expect(effectiveLanguage(null, "fr-FR")).toBe("fr-FR");
    expect(effectiveLanguage(null, null)).toBe("en");
  });

  test("a change from the control room notifies once", () => {
    const language = createFrameLanguage(null, "pt-PT");
    const heard: string[] = [];
    language.onChange((lang) => heard.push(lang));
    expect(language.current()).toBe("pt-PT");
    expect(language.request("fr-FR")).toBe(true);
    expect(language.request("fr-FR")).toBe(false);
    expect(language.current()).toBe("fr-FR");
    expect(heard).toEqual(["fr-FR"]);
  });

  test("a pinned language ignores the control room", () => {
    const language = createFrameLanguage("pt-PT", null);
    const heard: string[] = [];
    language.onChange((lang) => heard.push(lang));
    expect(language.pinned).toBe(true);
    expect(language.request("es-ES")).toBe(false);
    expect(language.current()).toBe("pt-PT");
    expect(heard).toEqual([]);
  });

  test("clearing the setting falls back to english", () => {
    const language = createFrameLanguage(null, "es-ES");
    expect(language.request(null)).toBe(true);
    expect(language.current()).toBe("en");
  });
});
