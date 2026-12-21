import { describe, expect, test } from "bun:test";
import {
  asksForCurrentOfficeHolder,
  confirmationAnswer,
  farewellLine,
  isAcceptance,
  isFarewell,
  isFillerOnly,
  isSilenceHallucination,
  mentionsPlace,
  unheardReason,
} from "./utterance";

describe("isFillerOnly", () => {
  test("hesitation sounds alone are filler", () => {
    for (const text of [
      "Hmm.",
      "Hum.",
      "Euh...",
      "Heu",
      "Ah.",
      "Uh",
      "Um, uhm.",
      "Mm-hmm",
      "Hmm, hmm.",
      "Erm",
    ]) {
      expect(isFillerOnly(text)).toBe(true);
    }
  });

  test("anything with a real word is not", () => {
    for (const text of ["Ah, bom dia", "Hmm, what time is it?", "Euh, appelle Ana", "É.", "Oui", "Sim", ""]) {
      expect(isFillerOnly(text)).toBe(false);
    }
  });
});

describe("isSilenceHallucination", () => {
  test("known captions heard on silence are recognised", () => {
    for (const text of [
      "Thanks for watching!",
      "Thank you so much for watching.",
      "Please subscribe.",
      "Sous-titrage ST' 501",
      "Sous-titres réalisés par la communauté d'Amara.org",
      "Merci d'avoir regardé !",
      "Legendas pela comunidade Amara.org",
      "Obrigado por assistir!",
      "Obrigada por verem.",
      "Subtítulos realizados por la comunidad de Amara.org",
      "Gracias por ver el video.",
      "You",
    ]) {
      expect(isSilenceHallucination(text)).toBe(true);
    }
  });

  test("real requests are left alone", () => {
    for (const text of [
      "Thank you very much.",
      "What did you watch yesterday?",
      "Obrigada, é tudo.",
      "Merci beaucoup.",
      "Are you there?",
    ]) {
      expect(isSilenceHallucination(text)).toBe(false);
    }
  });
});

describe("unheardReason", () => {
  test("names why a transcript is not worth answering", () => {
    expect(unheardReason("Kazimo.")).toBe("bare wake word");
    expect(unheardReason("Hmm.")).toBe("filler only");
    expect(unheardReason("Kazimo, euh...")).toBe("filler only");
    expect(unheardReason("Thanks for watching!")).toBe("silence hallucination");
  });

  test("a question or an empty transcript has no reason", () => {
    expect(unheardReason("Kazimo, que tempo faz?")).toBeNull();
    expect(unheardReason("Tomato.")).toBeNull();
    expect(unheardReason("   ")).toBeNull();
  });
});

describe("isFarewell", () => {
  test("a clear goodbye or that is all closes, in every supported language", () => {
    for (const text of [
      "That is all, thank you.",
      "That's all.",
      "Goodbye, see you later.",
      "Bye bye.",
      "Okay, thanks, bye.",
      "Au revoir.",
      "Merci, c'est tout.",
      "Bon, à demain.",
      "Obrigada, é tudo.",
      "Adeus, até amanhã.",
      "Pronto, era só isso, obrigado.",
      "Até logo.",
      "Gracias, eso es todo.",
      "Adiós, hasta luego.",
      "Kazimo, adeus.",
    ]) {
      expect(isFarewell(text)).toBe(true);
    }
  });

  test("a goodbye inside a request, or thanks alone, does not close", () => {
    for (const text of [
      "Send Ana a message saying goodbye.",
      "diz adeus ao Rui",
      "Dis au revoir à Ana de ma part.",
      "Thank you very much.",
      "Obrigada.",
      "No, don't send it.",
      "Is that all the news?",
      "Bom dia.",
      "Boa noite.",
      "",
    ]) {
      expect(isFarewell(text)).toBe(false);
    }
  });

  test("the spoken goodbye follows the configured language", () => {
    expect(farewellLine("pt-PT")).toBe("Até logo, fica bem.");
    expect(farewellLine("fr-FR")).toBe("Au revoir, à bientôt.");
    expect(farewellLine("de-DE")).toBeNull();
  });
});

describe("asksForCurrentOfficeHolder", () => {
  test("who holds an office today is recognised", () => {
    for (const text of [
      "Quem é o atual Presidente da República Portuguesa?",
      "Who is the current president of France?",
      "Who's the prime minister?",
      "Qui est le Premier ministre ?",
      "Quem é o primeiro-ministro?",
      "Who is the pope now?",
      "¿Quién es el presidente de España?",
    ]) {
      expect(asksForCurrentOfficeHolder(text)).toBe(true);
    }
  });

  test("history and other questions are not", () => {
    for (const text of [
      "Who was the first president of the United States?",
      "What is the capital of Italy?",
      "Who painted the Mona Lisa?",
      "Call Ana.",
    ]) {
      expect(asksForCurrentOfficeHolder(text)).toBe(false);
    }
  });
});

describe("mentionsPlace", () => {
  test("a place counts only when it was actually said, accents and case aside", () => {
    expect(mentionsPlace("Que tempo faz em Évora?", "evora")).toBe(true);
    expect(mentionsPlace("And in PORTO tomorrow?", "Porto, Portugal")).toBe(true);
    expect(mentionsPlace("What's the weather like?", "London")).toBe(false);
    expect(mentionsPlace("Will it rain in Portorož?", "Porto")).toBe(false);
  });
});

describe("isAcceptance", () => {
  test("a short yes to a read-back is an acceptance, in every supported language", () => {
    for (const text of [
      "Yes.",
      "Yes, send it.",
      "Yes please.",
      "Okay, go ahead.",
      "Sure, thank you.",
      "Kazimo, yes.",
      "That's right.",
      "Oui.",
      "Oui, envoie-le.",
      "Vas-y.",
      "D'accord, merci.",
      "C'est parfait.",
      "Sim.",
      "Sim, manda.",
      "Pode ser.",
      "Envia.",
      "Está bem, obrigada.",
      "Sim, podes mandar.",
      "Claro que sim.",
      "Sí.",
      "Sí, envíalo.",
      "Vale, gracias.",
      "De acuerdo.",
      "Adelante, por favor.",
    ]) {
      expect(isAcceptance(text)).toBe(true);
    }
  });

  test("a refusal, a correction, a question or a new request is not", () => {
    for (const text of [
      "No.",
      "No, don't send it.",
      "Wait.",
      "Cancel it.",
      "Yes, but say I will be late.",
      "Send Rui a message.",
      "Okay?",
      "Thank you.",
      "Non.",
      "Non, change le message.",
      "Oui mais dis plutôt lundi.",
      "Attends.",
      "Não.",
      "Não mandes.",
      "Sim, mas muda para segunda.",
      "Espera.",
      "Obrigada.",
      "No, no lo envíes.",
      "Sí, pero cambia el mensaje.",
      "Bem.",
      "",
      "Yes yes yes yes yes yes yes yes yes.",
    ]) {
      expect(isAcceptance(text)).toBe(false);
    }
  });
});

describe("confirmationAnswer", () => {
  test("the answers heard on the frame after a read-back are a yes", () => {
    for (const text of [
      "Envoie ça, oui.",
      "Envoie-le, le message.",
      "Oui, envoie-le maintenant.",
      "Manda lá a mensagem.",
    ]) {
      expect(confirmationAnswer(text)).toEqual({ answer: "yes", closing: false });
    }
  });

  test("a yes that also ends the conversation says both", () => {
    for (const text of [
      "Oui, c'est tout.",
      "Yes, that's all.",
      "Sim, é tudo, obrigada.",
      "Sí, eso es todo.",
    ]) {
      expect(confirmationAnswer(text)).toEqual({ answer: "yes", closing: true });
    }
  });

  test("a refusal is a no, in each frame language", () => {
    for (const text of [
      "No.",
      "No, don't send it.",
      "Cancel it.",
      "Non.",
      "Non, annule.",
      "N'envoie pas.",
      "Laisse tomber.",
      "Não.",
      "Não mandes.",
      "Esquece.",
      "No, no lo envíes.",
    ]) {
      expect(confirmationAnswer(text).answer).toBe("no");
    }
    expect(confirmationAnswer("Non, c'est tout.")).toEqual({ answer: "no", closing: true });
  });

  test("a correction, a question or a mixed answer stays unclear", () => {
    for (const text of [
      "Non, envoie-le.",
      "Oui mais dis plutôt lundi.",
      "Envoie ?",
      "Wait.",
      "Comment ça va ?",
      "Au revoir.",
      "",
    ]) {
      expect(confirmationAnswer(text).answer).toBe("unclear");
    }
  });
});
