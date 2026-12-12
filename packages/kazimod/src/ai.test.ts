import { describe, expect, test } from "bun:test";
import { isBareWakeWord, spokenText, withoutEmoji, withoutLeadingWakeWord } from "./ai";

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

describe("withoutLeadingWakeWord", () => {
  test("a wake word said again at the start of a question is dropped", () => {
    expect(withoutLeadingWakeWord("Kazimo, que tempo faz?")).toBe("Que tempo faz?");
    expect(withoutLeadingWakeWord("Quasimo quelle heure est-il ?")).toBe("Quelle heure est-il ?");
    expect(withoutLeadingWakeWord("Quasimodo, qui est président de la France ?")).toBe(
      "Qui est président de la France ?",
    );
    expect(withoutLeadingWakeWord("Kazimo, Kazimo, liga ao Bruno.")).toBe("Liga ao Bruno.");
    expect(withoutLeadingWakeWord("« Kázimo », que horas são?")).toBe("Que horas são?");
  });

  test("anything that is not a wake word in front is kept as heard", () => {
    for (const text of [
      "Quasimodo est de qui ?",
      "Quasimodo",
      "Kazimo.",
      "Casimiro, liga-me",
      "quase morreu",
      "que tempo faz",
      "",
    ]) {
      expect(withoutLeadingWakeWord(text)).toBe(text);
    }
  });
});
