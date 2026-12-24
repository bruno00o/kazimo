import { describe, expect, test } from "bun:test";
import { sendDraft } from "./composer";

const composerWith = (typed: string) => {
  let draft = typed;
  return {
    draft: () => draft,
    type: (text: string) => {
      draft = text;
    },
    setDraft: (update: (typed: string) => string) => {
      draft = update(draft);
    },
  };
};

const failing = {
  send: async () => {
    throw new Error("no timeline");
  },
};

describe("sendDraft", () => {
  test("keeps what was typed while the conversation is still opening", async () => {
    const composer = composerWith("Boa noite");
    await sendDraft(null, composer.draft(), composer.setDraft);
    expect(composer.draft()).toBe("Boa noite");
  });

  test("sends the trimmed text and empties the field at once", async () => {
    const composer = composerWith("  Boa noite ");
    const sent: string[] = [];
    const sending = sendDraft(
      {
        send: async (body) => {
          sent.push(body);
        },
      },
      composer.draft(),
      composer.setDraft,
    );
    expect(composer.draft()).toBe("");
    await sending;
    expect(sent).toEqual(["Boa noite"]);
    expect(composer.draft()).toBe("");
  });

  test("gives the text back when it could not be sent", async () => {
    const composer = composerWith("Boa noite");
    await sendDraft(failing, composer.draft(), composer.setDraft);
    expect(composer.draft()).toBe("Boa noite");
  });

  test("gives it back above what was typed since", async () => {
    const composer = composerWith("Boa noite");
    const sending = sendDraft(failing, composer.draft(), composer.setDraft);
    composer.type("Até amanhã");
    await sending;
    expect(composer.draft()).toBe("Boa noite\nAté amanhã");
  });

  test("sends nothing for blank text", async () => {
    const composer = composerWith("   ");
    await sendDraft(failing, composer.draft(), composer.setDraft);
    expect(composer.draft()).toBe("   ");
  });
});
