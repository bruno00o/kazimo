import { describe, expect, test } from "bun:test";
import { spokenText } from "./ai";

describe("spokenText", () => {
  test("a transcript made only of sound annotations is empty", () => {
    expect(spokenText(" *laughs* ")).toBe("");
    expect(spokenText("[Musique]")).toBe("");
    expect(spokenText("(applaudissements)")).toBe("");
    expect(spokenText("♪ ♪")).toBe("");
  });

  test("a transcript with only punctuation is empty", () => {
    expect(spokenText("...")).toBe("");
    expect(spokenText(" ?! ")).toBe("");
  });

  test("annotations are removed around real speech", () => {
    expect(spokenText("*laughs* Quel temps fait-il ?")).toBe("Quel temps fait-il ?");
  });

  test("plain speech is only trimmed", () => {
    expect(spokenText(" Quel temps fait-il ? ")).toBe("Quel temps fait-il ?");
  });
});
