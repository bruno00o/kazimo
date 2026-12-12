import { describe, expect, test } from "bun:test";
import { systemPrompt, toolChoiceFor } from "./agent";
import { makeOutbox } from "./outbox";

describe("systemPrompt", () => {
  test("the known contacts are named so a call never waits on a Contacts lookup", () => {
    const prompt = systemPrompt("fr-FR", { contacts: ["Ana", "Rui"] });
    expect(prompt).toContain("The person's contacts are: Ana, Rui.");
    expect(prompt).toContain('BCP 47 code "fr-FR"');
  });

  test("without contacts the prompt names nobody", () => {
    expect(systemPrompt("pt-PT")).not.toContain("contacts are:");
  });

  test("the date is the local one, with its weekday", () => {
    const prompt = systemPrompt("en", { now: new Date("2026-12-12T12:00:00Z") });
    expect(prompt).toContain("Saturday");
    expect(prompt).toContain("2026-12-12");
  });

  test("the configured place is where here and nearby point", () => {
    expect(systemPrompt("en", { place: "Sampletown" })).toContain("The person lives in Sampletown");
    expect(systemPrompt("en")).not.toContain("The person lives in");
  });

  test("European Portuguese is spelled out only for pt-PT", () => {
    expect(systemPrompt("pt-PT")).toContain("autocarro, not ônibus");
    expect(systemPrompt("fr-FR")).not.toContain("autocarro");
  });
});

describe("toolChoiceFor", () => {
  const goodbye = { roomId: "!ana", to: "Ana", text: "Goodbye" };

  test("SendMessage is not even offered until a read-back is agreed to", () => {
    const outbox = makeOutbox();
    outbox.hear("Send Ana a message saying goodbye.");
    outbox.prepare(goodbye);
    const choice = toolChoiceFor(outbox, false);
    expect(choice.mode).toBe("auto");
    expect(choice.oneOf).toContain("PrepareMessage");
    expect(choice.oneOf).not.toContain("SendMessage");
  });

  test("the first yes after the read-back must send it", () => {
    const outbox = makeOutbox();
    outbox.hear("Send Ana a message saying goodbye.");
    outbox.prepare(goodbye);
    outbox.spoke('Shall I send Ana "Goodbye"?');
    outbox.hear("Yes.");
    expect(toolChoiceFor(outbox, true)).toEqual({ mode: "required", oneOf: ["SendMessage"] });
  });

  test("a question about an office holder still searches first", () => {
    expect(toolChoiceFor(makeOutbox(), true)).toEqual({ mode: "required", oneOf: ["Search"] });
  });
});
