import { describe, expect, test } from "bun:test";
import { asksToSend, type DraftMessage, makeOutbox, readBackLine, readsBack } from "./outbox";

const goodbye: DraftMessage = { roomId: "!ana", to: "Ana", text: "Goodbye" };
const lateForLunch: DraftMessage = { roomId: "!rui", to: "Rui", text: "I will be late for lunch" };

const readBackTurn = (draft: DraftMessage, speech: string) => {
  const outbox = makeOutbox();
  outbox.hear(`Send ${draft.to} a message saying ${draft.text}.`);
  outbox.prepare(draft);
  outbox.spoke(speech);
  return outbox;
};

describe("readsBack", () => {
  test("a read-back repeats the message, whatever its case, accents and punctuation", () => {
    expect(readsBack('Shall I send Ana: "Goodbye"?', "Goodbye")).toBe(true);
    expect(readsBack("Mando ao Rui: «O almoço está pronto»?", "o almoco esta pronto")).toBe(true);
    expect(readsBack("Shall I tell Rui: I'll be late for lunch?", "I will be late for lunch")).toBe(true);
  });

  test("a reply that does not carry the message is no read-back", () => {
    expect(readsBack("What would you like to tell Ana?", "Goodbye")).toBe(false);
    expect(readsBack("Shall I send it to Rui?", "I will be late for lunch")).toBe(false);
    expect(readsBack("Anything", "")).toBe(false);
  });
});

describe("the outbox", () => {
  test("a message read back then accepted is the one approved, once", () => {
    const outbox = readBackTurn(goodbye, 'I will send Ana "Goodbye". Shall I send it?');
    outbox.hear("Yes.");
    expect(outbox.approved()).toEqual(goodbye);
    expect(outbox.take()).toEqual(goodbye);
    expect(outbox.take()).toBeNull();
  });

  test("nothing is approved on the turn the message is prepared", () => {
    const outbox = makeOutbox();
    outbox.hear("Send Ana a message saying goodbye.");
    expect(outbox.prepare(goodbye)).toBe(false);
    expect(outbox.approved()).toBeNull();
  });

  test("a yes to a reply that never read the message back approves nothing", () => {
    const outbox = readBackTurn(goodbye, "Shall I send it?");
    outbox.hear("Yes.");
    expect(outbox.approved()).toBeNull();
  });

  test("a refusal or a correction approves nothing", () => {
    for (const answer of ["No.", "No, say see you soon instead.", "Wait."]) {
      const outbox = readBackTurn(goodbye, 'Shall I send Ana "Goodbye"?');
      outbox.hear(answer);
      expect(outbox.approved()).toBeNull();
    }
  });

  test("the yes must answer the read-back itself, not a later reply", () => {
    const outbox = readBackTurn(goodbye, 'Shall I send Ana "Goodbye"?');
    outbox.hear("What time is it?");
    outbox.spoke("It is ten past nine.");
    outbox.hear("Yes.");
    expect(outbox.approved()).toBeNull();
  });

  test("a corrected message is read back again before it can be sent", () => {
    const outbox = readBackTurn(lateForLunch, "Shall I send Rui: I will be late for lunch?");
    outbox.hear("No, say I will be there at noon.");
    const corrected = { ...lateForLunch, text: "I will be there at noon" };
    expect(outbox.prepare(corrected)).toBe(false);
    outbox.spoke("Shall I send Rui: I will be there at noon?");
    outbox.hear("Yes.");
    expect(outbox.take()).toEqual(corrected);
  });

  test("a message read back in words only is approved when prepared right after the yes", () => {
    const outbox = makeOutbox();
    outbox.hear("Send Ana a message saying goodbye.");
    outbox.spoke('Shall I send Ana "Goodbye"?');
    outbox.hear("Yes, send it.");
    expect(outbox.prepare(goodbye)).toBe(true);
    expect(outbox.take()).toEqual(goodbye);
  });

  test("a words-only read-back must name the recipient and carry the text", () => {
    const unnamed = makeOutbox();
    unnamed.hear("Send Ana a message saying goodbye.");
    unnamed.spoke('Shall I send "Goodbye"?');
    unnamed.hear("Yes.");
    expect(unnamed.prepare(goodbye)).toBe(false);

    const otherText = makeOutbox();
    otherText.hear("Send Ana a message.");
    otherText.spoke("What should the message to Ana say?");
    otherText.hear("Yes.");
    expect(otherText.prepare(goodbye)).toBe(false);
  });

  test("one yes sends one message, even if the same one is prepared again", () => {
    const outbox = readBackTurn(goodbye, 'Shall I send Ana "Goodbye"?');
    outbox.hear("Yes.");
    expect(outbox.take()).toEqual(goodbye);
    expect(outbox.prepare(goodbye)).toBe(false);
    expect(outbox.take()).toBeNull();
  });

  test("speaking ends the turn and drops an approval nobody used", () => {
    const outbox = readBackTurn(goodbye, 'Shall I send Ana "Goodbye"?');
    outbox.hear("Yes.");
    outbox.spoke("Done.");
    expect(outbox.take()).toBeNull();
  });
});

describe("the spoken read-back", () => {
  test("only a reply that repeats the message and asks counts as asking to send it", () => {
    expect(asksToSend('Shall I send Ana "Goodbye"?', goodbye)).toBe(true);
    expect(asksToSend("Goodbye.", goodbye)).toBe(false);
    expect(asksToSend("Shall I send it?", goodbye)).toBe(false);
  });

  test("the fallback line repeats the message and asks, in each supported language", () => {
    for (const lang of ["en", "fr-FR", "pt-PT", "es-ES"]) {
      const line = readBackLine(lang, { ...goodbye, text: "Goodbye." }) ?? "";
      expect(asksToSend(line, goodbye)).toBe(true);
      expect(line).not.toContain("Goodbye.");
    }
    expect(readBackLine("de-DE", goodbye)).toBeNull();
  });
});
