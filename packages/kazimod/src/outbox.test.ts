import { describe, expect, test } from "bun:test";
import {
  askedForText,
  asksToSend,
  claimsSent,
  type DraftMessage,
  dictatedText,
  makeOutbox,
  notSentLine,
  type Recipient,
  readBackLine,
  readsBack,
  sentLine,
  settle,
  truthfulSpeech,
} from "./outbox";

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
    expect(outbox.prepare(goodbye)).toBe("prepared");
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
    expect(outbox.prepare(corrected)).toBe("prepared");
    outbox.spoke("Shall I send Rui: I will be there at noon?");
    outbox.hear("Yes.");
    expect(outbox.take()).toEqual(corrected);
  });

  test("a message read back in words only is approved when prepared right after the yes", () => {
    const outbox = makeOutbox();
    outbox.hear("Send Ana a message saying goodbye.");
    outbox.spoke('Shall I send Ana "Goodbye"?');
    outbox.hear("Yes, send it.");
    expect(outbox.prepare(goodbye)).toBe("agreed");
    expect(outbox.take()).toEqual(goodbye);
  });

  test("a words-only read-back must name the recipient and carry the text", () => {
    const unnamed = makeOutbox();
    unnamed.hear("Send Ana a message saying goodbye.");
    unnamed.spoke('Shall I send "Goodbye"?');
    unnamed.hear("Yes.");
    expect(unnamed.prepare(goodbye)).toBe("prepared");

    const otherText = makeOutbox();
    otherText.hear("Send Ana a message.");
    otherText.spoke("What should the message to Ana say?");
    otherText.hear("Yes.");
    expect(otherText.prepare(goodbye)).toBe("prepared");
  });

  test("one yes sends one message, even if the same one is prepared again", () => {
    const outbox = readBackTurn(goodbye, 'Shall I send Ana "Goodbye"?');
    outbox.hear("Yes.");
    const sent = outbox.take();
    expect(sent).toEqual(goodbye);
    outbox.delivered(goodbye);
    expect(outbox.prepare(goodbye)).toBe("repeated");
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

const bruno: Recipient = { roomId: "!bruno", to: "Bruno" };
const recipients: Recipient[] = [bruno, { roomId: "!ana", to: "Ana" }];
const howAreYou: DraftMessage = { ...bruno, text: "Comment ça va ?" };
const modelReadBack = 'Je dois envoyer le message "Comment ça va ?" à Bruno ?';

const frame = (lang = "fr-FR", online = true) => {
  const outbox = makeOutbox();
  const delivered: DraftMessage[] = [];
  const deliver = (draft: DraftMessage) => {
    if (online) delivered.push(draft);
    return online;
  };
  const say = (utterance: string, model: () => string = () => "") => {
    const heard = outbox.hear(utterance);
    const settled = settle(outbox, heard, lang, deliver);
    const speech = settled?.speech ?? model();
    outbox.spoke(speech, recipients);
    return { heard, settled, speech };
  };
  const readBackByModel = () => {
    outbox.prepare(howAreYou);
    return modelReadBack;
  };
  return { outbox, delivered, say, readBackByModel };
};

describe("the answer to a read-back, decided in code", () => {
  test("Envoie ça, oui. sends the message read back, without asking the model", () => {
    const { outbox, delivered, say, readBackByModel } = frame();
    say("Envoie un message comment ça va ?", readBackByModel);
    expect(outbox.awaiting()).toEqual(howAreYou);
    const { settled } = say("Envoie ça, oui.", () => {
      throw new Error("the model must not be asked");
    });
    expect(delivered).toEqual([howAreYou]);
    expect(settled?.speech).toBe("C'est envoyé à Bruno.");
    expect(settled?.final).toBe(true);
    expect(settled?.close).toBe(false);
    expect(outbox.sent()).toEqual(howAreYou);
  });

  test("Envoie-le, le message. sends it too", () => {
    const { delivered, say, readBackByModel } = frame();
    say("Envoie un message comment ça va ?", readBackByModel);
    expect(say("Envoie-le, le message.").settled?.reports[0]).toStartWith(
      "SendMessage: The message to Bruno",
    );
    expect(delivered).toEqual([howAreYou]);
  });

  test("Oui, c'est tout sends the message, then closes the conversation", () => {
    const { delivered, say, readBackByModel } = frame();
    say("Envoie un message comment ça va ?", readBackByModel);
    const { settled } = say("Oui, c'est tout.");
    expect(delivered).toEqual([howAreYou]);
    expect(settled?.close).toBe(true);
    expect(settled?.final).toBe(true);
  });

  test("a yes in each frame language sends", () => {
    for (const [lang, yes] of [
      ["en", "Yes, send it."],
      ["fr-FR", "Vas-y."],
      ["pt-PT", "Sim, manda."],
      ["es-ES", "Sí, envíalo ya."],
    ] as const) {
      const { delivered, say, readBackByModel } = frame(lang);
      say("Envoie un message comment ça va ?", readBackByModel);
      say(yes);
      expect(delivered).toEqual([howAreYou]);
    }
  });

  test("a refusal drops the message and says so, in each frame language", () => {
    for (const [lang, no] of [
      ["en", "No, cancel it."],
      ["fr-FR", "Non, laisse tomber."],
      ["pt-PT", "Não, não envies."],
      ["es-ES", "No, no lo envíes."],
    ] as const) {
      const { outbox, delivered, say, readBackByModel } = frame(lang);
      say("Envoie un message comment ça va ?", readBackByModel);
      const { settled } = say(no);
      expect(delivered).toEqual([]);
      expect(settled?.speech).not.toBe("");
      expect(claimsSent(settled?.speech ?? "", lang)).toBe(false);
      expect(outbox.take()).toBeNull();
      expect(outbox.awaiting()).toBeNull();
    }
  });

  test("an unclear answer goes to the model, which may send it but never read it back again", () => {
    const { outbox, delivered, say, readBackByModel } = frame();
    say("Envoie un message comment ça va ?", readBackByModel);
    const { heard } = say("Euh, attends, je sais pas", () => {
      expect(outbox.prepare(howAreYou)).toBe("repeated");
      expect(outbox.prepared()).toBeNull();
      expect(outbox.prepare({ ...howAreYou, text: "À demain" })).toBe("prepared");
      return readBackLine("fr-FR", { ...howAreYou, text: "À demain" }) ?? "";
    });
    expect(heard.kind).toBe("open");
    expect(delivered).toEqual([]);
    expect(outbox.awaiting()?.text).toBe("À demain");
  });

  test("the model may still send the held message on an unclear yes, but only in that turn", () => {
    const { outbox, say, readBackByModel } = frame();
    say("Envoie un message comment ça va ?", readBackByModel);
    outbox.hear("Bon ben ouais, fais-le");
    expect(outbox.held()).toEqual(howAreYou);
    outbox.spoke("Quelle heure est-il ?");
    outbox.hear("Oui.");
    expect(outbox.take()).toBeNull();
  });

  test("a message that could not leave is never reported as sent", () => {
    const { outbox, delivered, say, readBackByModel } = frame("fr-FR", false);
    say("Envoie un message comment ça va ?", readBackByModel);
    const { settled } = say("Oui.");
    expect(delivered).toEqual([]);
    expect(settled?.speech).toBe(notSentLine("fr-FR"));
    expect(outbox.sent()).toBeNull();
  });
});

describe("the answer to: what should the message say", () => {
  test("Comment ça va ? after asking for the text is the text, read back once, then sent at the yes", () => {
    const { outbox, delivered, say } = frame();
    say("Envoie un message à Bruno.", () => "Quel message souhaitez-vous envoyer à Bruno ?");
    expect(outbox.composing()).toEqual(bruno);
    const dictated = say("Comment ça va ?", () => {
      throw new Error("the model must not be asked");
    });
    expect(dictated.heard).toEqual({ kind: "dictated", draft: howAreYou });
    expect(dictated.speech).toBe(readBackLine("fr-FR", howAreYou) ?? "");
    expect(outbox.awaiting()).toEqual(howAreYou);
    say("Oui.");
    expect(delivered).toEqual([howAreYou]);
  });

  test("the recipient can come from the question alone", () => {
    expect(askedForText("Envoie un message à Bruno.", "Que voulez-vous lui écrire ?", recipients)).toEqual(
      bruno,
    );
    expect(askedForText("Manda uma mensagem à Ana.", "O que queres dizer à Ana?", recipients)).toEqual(
      recipients[1] ?? null,
    );
  });

  test("a reply that does not ask for the text opens no dictation", () => {
    for (const speech of [
      "Je n'ai pas compris, pouvez-vous répéter ?",
      "D'accord.",
      "Quel message souhaitez-vous envoyer ?",
    ]) {
      expect(askedForText("Quelle heure est-il ?", speech, recipients)).toBeNull();
    }
    expect(
      askedForText("Envoie un message.", "Je n'ai pas compris, pouvez-vous répéter ?", recipients),
    ).toBeNull();
    expect(askedForText("Envoie un message.", "À qui voulez-vous écrire ?", recipients)).toBeNull();
  });

  test("a dictation that asks again, refuses or only says yes is no message", () => {
    for (const [answer, kind] of [
      ["Envoie un message à Bruno.", "open"],
      ["Non, laisse tomber.", "cancel"],
      ["Oui.", "open"],
    ] as const) {
      const { outbox, say } = frame();
      say("Envoie un message à Bruno.", () => "Quel message souhaitez-vous envoyer à Bruno ?");
      expect(outbox.hear(answer).kind).toBe(kind);
      expect(outbox.prepared()).toBeNull();
    }
  });

  test("a goodbye right after asking for the text is the message, read back before anything", () => {
    const { outbox, say } = frame();
    say("Envoie un message à Bruno.", () => "Quel message souhaitez-vous envoyer à Bruno ?");
    expect(say("Bonne nuit.").heard).toEqual({ kind: "dictated", draft: { ...bruno, text: "Bonne nuit." } });
    expect(outbox.awaiting()?.text).toBe("Bonne nuit.");
  });

  test("the dictated text drops the lead-in to the message", () => {
    expect(dictatedText("dis-lui que je l'aime")).toBe("Je l'aime");
    expect(dictatedText("Tell her that I will be late")).toBe("I will be late");
    expect(dictatedText("Diz-lhe que chego às 7 horas")).toBe("Chego às 7 horas");
    expect(dictatedText("Comment ça va ?")).toBe("Comment ça va ?");
    expect(dictatedText("  ")).toBe("");
  });
});

describe("the truth about sending", () => {
  test("C'est envoyé à Bruno. without a send this turn is replaced", () => {
    const context = { lang: "fr-FR", sent: null, waiting: null, readIncoming: false };
    expect(truthfulSpeech("C'est envoyé à Bruno.", context)).toBe(notSentLine("fr-FR"));
    expect(truthfulSpeech("C'est envoyé à Bruno.", { ...context, waiting: howAreYou })).toBe(
      readBackLine("fr-FR", howAreYou) ?? "",
    );
    expect(truthfulSpeech("C'est envoyé à Bruno.", { ...context, sent: howAreYou })).toBe(
      "C'est envoyé à Bruno.",
    );
  });

  test("words about messages the family sent are left alone", () => {
    const context = { lang: "fr-FR", sent: null, waiting: null, readIncoming: true };
    expect(truthfulSpeech("Bruno vous a envoyé une photo.", context)).toBe("Bruno vous a envoyé une photo.");
  });

  test("a claim to have sent is caught in each frame language", () => {
    for (const [lang, speech] of [
      ["en", "I've sent it to Ana."],
      ["en", "Your message has been sent."],
      ["fr-FR", "C'est envoyé à Bruno."],
      ["fr-FR", "Je l'ai envoyé à Bruno."],
      ["fr-FR", "Votre message a été envoyé."],
      ["pt-PT", "Já enviei a mensagem."],
      ["pt-PT", "A mensagem foi enviada."],
      ["es-ES", "Ya se lo envié."],
      ["es-ES", "Mensaje enviado."],
    ] as const) {
      expect(claimsSent(speech, lang)).toBe(true);
    }
  });

  test("questions, refusals and other people's messages are no claim", () => {
    for (const [lang, speech] of [
      ["en", "Ana sent you a photo this morning."],
      ["en", "The message has not been sent."],
      ["fr-FR", "Le message n'est pas parti."],
      ["fr-FR", "Bruno t'a envoyé un message à 10 h."],
      ["fr-FR", "Je n'ai pas compris, pouvez-vous répéter ?"],
      ["pt-PT", "Queres que envie a mensagem?"],
      ["pt-PT", "A mensagem não foi enviada."],
      ["es-ES", "El mensaje no se ha enviado."],
    ] as const) {
      expect(claimsSent(speech, lang)).toBe(false);
    }
  });

  test("the code's own lines agree with the claim detector", () => {
    for (const lang of ["en", "fr-FR", "pt-PT", "es-ES"]) {
      expect(claimsSent(sentLine(lang, howAreYou), lang)).toBe(true);
      expect(claimsSent(notSentLine(lang), lang)).toBe(false);
    }
  });
});
