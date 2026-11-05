import { describe, expect, test } from "bun:test";
import { isBareWakeWord, spokenText, withoutEmoji } from "./ai";

describe("withoutEmoji", () => {
  test("emojis are removed from a reply", () => {
    expect(withoutEmoji("Je vous connecte à Bruno tout de suite. 📞✨")).toBe(
      "Je vous connecte à Bruno tout de suite.",
    );
    expect(withoutEmoji("Bien 👍🏽 merci 👨‍👩‍👧 et vous ❤️ ?")).toBe("Bien merci et vous ?");
  });

  test("a reply made only of emojis is empty", () => {
    expect(withoutEmoji(" 😊 ")).toBe("");
  });

  test("numbers and accents are kept", () => {
    expect(withoutEmoji("Il fait 13°C à Póvoa, 2 + 2 = 4 #1.")).toBe("Il fait 13°C à Póvoa, 2 + 2 = 4 #1.");
  });
});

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

describe("isBareWakeWord", () => {
  test("the name alone and its transcription variants match", () => {
    for (const text of [
      "Kazimo",
      "Quasimo.",
      "casimo!",
      "KASIMO?",
      "Kázimo...",
      "  Quasímo  ",
      "Kazimo, Kazimo.",
      "« Casimo »",
    ]) {
      expect(isBareWakeWord(text)).toBe(true);
    }
  });

  test("anything else goes to the agent", () => {
    for (const text of [
      "",
      "...",
      "Kazimo, que tempo faz?",
      "Quasimodo",
      "quase morreu",
      "casino",
      "Casimiro",
      "que tempo faz",
    ]) {
      expect(isBareWakeWord(text)).toBe(false);
    }
  });
});
