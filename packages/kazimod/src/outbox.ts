import { asksForMessageText, confirmationAnswer, foldedWords, requestsMessage } from "./utterance";

export interface Recipient {
  readonly roomId: string;
  readonly to: string;
}

export interface DraftMessage extends Recipient {
  readonly text: string;
}

export type Heard =
  | { readonly kind: "send"; readonly draft: DraftMessage; readonly closing: boolean }
  | { readonly kind: "cancel"; readonly closing: boolean }
  | { readonly kind: "dictated"; readonly draft: DraftMessage }
  | { readonly kind: "open" };

export type Preparation = "agreed" | "prepared" | "repeated";

export interface Outbox {
  hear(utterance: string): Heard;
  prepare(draft: DraftMessage): Preparation;
  spoke(speech: string, recipients?: readonly Recipient[]): void;
  prepared(): DraftMessage | null;
  approved(): DraftMessage | null;
  held(): DraftMessage | null;
  awaiting(): DraftMessage | null;
  composing(): Recipient | null;
  take(): DraftMessage | null;
  delivered(draft: DraftMessage): void;
  sent(): DraftMessage | null;
}

const READ_BACK_SHARE = 0.6;

export const readsBack = (speech: string, text: string) => {
  const said = new Set(foldedWords(speech));
  const words = [...new Set(foldedWords(text))];
  if (words.length === 0) return false;
  const repeated = words.filter((word) => said.has(word)).length;
  return repeated >= READ_BACK_SHARE * words.length;
};

export const asksToSend = (speech: string, draft: DraftMessage) =>
  speech.includes("?") && readsBack(speech, draft.text);

const baseLanguage = (lang: string) => lang.split("-")[0] ?? lang;

const READ_BACK_LINES: Record<string, (draft: DraftMessage) => string> = {
  en: ({ to, text }) => `"${text}". Shall I send this message to ${to}?`,
  fr: ({ to, text }) => `« ${text} ». J'envoie ce message à ${to} ?`,
  pt: ({ text }) => `«${text}». Posso enviar esta mensagem?`,
  es: ({ to, text }) => `«${text}». ¿Envío este mensaje a ${to}?`,
};

const withoutClosingStop = (text: string) => text.replace(/[\s.!]+$/u, "");

export const readBackLine = (lang: string, draft: DraftMessage): string | null =>
  READ_BACK_LINES[baseLanguage(lang)]?.({ ...draft, text: withoutClosingStop(draft.text) }) ?? null;

const SENT_LINES: Record<string, (draft: DraftMessage) => string> = {
  en: ({ to }) => `Sent to ${to}.`,
  fr: ({ to }) => `C'est envoyé à ${to}.`,
  pt: () => "Mensagem enviada.",
  es: ({ to }) => `Enviado a ${to}.`,
};

const CANCELLED_LINES: Record<string, string> = {
  en: "All right, I won't send it.",
  fr: "D'accord, je ne l'envoie pas.",
  pt: "Está bem, não envio.",
  es: "De acuerdo, no lo envío.",
};

const NOT_SENT_LINES: Record<string, string> = {
  en: "The message has not been sent.",
  fr: "Le message n'est pas parti.",
  pt: "A mensagem não foi enviada.",
  es: "El mensaje no se ha enviado.",
};

const lineIn = <A>(lines: Record<string, A>, lang: string): A => (lines[baseLanguage(lang)] ?? lines.en) as A;

export const sentLine = (lang: string, draft: DraftMessage) => lineIn(SENT_LINES, lang)(draft);
export const cancelledLine = (lang: string) => lineIn(CANCELLED_LINES, lang);
export const notSentLine = (lang: string) => lineIn(NOT_SENT_LINES, lang);

export const sentReport = (draft: DraftMessage) => `The message to ${draft.to} was sent: "${draft.text}".`;
export const preparedReport = (draft: DraftMessage) =>
  `Not sent yet. Now ask the person, in one short question, whether to send ${draft.to} this message, repeating it word for word: "${draft.text}". It is sent only if their next answer is yes.`;
export const repeatedReport = (draft: DraftMessage) =>
  `This message to ${draft.to} was already read back once: never read it back or ask about it again. If the person's answer meant yes, call SendMessage now; otherwise say briefly that it will not be sent.`;
export const DECLINED_REPORT = "The person declined: nothing was sent.";
export const UNDELIVERED_REPORT = "Nothing was sent: the screen is not connected right now.";

const SENT_CLAIMS: Record<string, readonly RegExp[]> = {
  en: [
    /\b(?:ive|i have|i) (?:just |now |already )?sent\b/g,
    /\b(?:its|it is|it has been|it was|has been|was|is) (?:now |just |already )?sent\b/g,
    /\bmessage (?:is |has been |was )?(?:now |just |already )?sent\b/g,
    /\bsent (?:it|the message|your message)\b/g,
    /^(?:all )?sent\b/g,
  ],
  fr: [
    /\bcest (?:bien |deja )?(?:envoye|envoyee|parti|partie)\b/g,
    /\bmessage (?:est |a ete )?(?:bien |deja )?(?:envoye|parti)\b/g,
    /\b(?:jai|je lai|je lui ai|je te lai|je vous lai) (?:bien |deja )?envoye/g,
    /\b(?:a|ont) ete (?:bien )?envoyee?s?\b/g,
    /\best (?:bien |deja )?envoyee?\b/g,
  ],
  pt: [
    /\b(?:ja )?(?:enviei|mandei)\b/g,
    /\b(?:foi|esta|ja esta|ficou) (?:enviada|enviado|mandada|mandado)\b/g,
    /\bmensagem (?:ja )?(?:enviada|mandada)\b/g,
  ],
  es: [
    /\b(?:ya )?(?:se lo |se la |lo |la |le )?(?:envie|mande)\b/g,
    /\b(?:lo |la |se lo )?he (?:enviado|mandado)\b/g,
    /\b(?:ha sido|fue|esta|queda) (?:enviado|enviada|mandado|mandada)\b/g,
    /\bmensaje (?:enviado|mandado)\b/g,
    /^(?:enviado|enviada|mandado|mandada)\b/g,
  ],
};

const NEGATIONS = new Set(["not", "never", "no", "pas", "ne", "jamais", "nao", "nunca", "ainda"]);

export const claimsSent = (speech: string, lang: string) => {
  const text = foldedWords(speech).join(" ");
  return lineIn(SENT_CLAIMS, lang).some((pattern) =>
    [...text.matchAll(pattern)].some((match) => {
      const before = text.slice(0, match.index).split(" ").filter(Boolean).slice(-2);
      return !before.some((word) => NEGATIONS.has(word));
    }),
  );
};

export interface TruthContext {
  readonly lang: string;
  readonly sent: DraftMessage | null;
  readonly waiting: DraftMessage | null;
  readonly readIncoming: boolean;
}

export const truthfulSpeech = (speech: string, { lang, sent, waiting, readIncoming }: TruthContext) => {
  if (sent || readIncoming || !claimsSent(speech, lang)) return speech;
  return (waiting && readBackLine(lang, waiting)) || notSentLine(lang);
};

const firstNameWord = (name: string) => foldedWords(name)[0] ?? "";

export const namedRecipient = (text: string, recipients: readonly Recipient[]): Recipient | null => {
  const said = new Set(foldedWords(text));
  const named = recipients.filter((recipient) => said.has(firstNameWord(recipient.to)));
  return named.length === 1 ? (named[0] as Recipient) : null;
};

export const askedForText = (
  question: string,
  speech: string,
  recipients: readonly Recipient[],
): Recipient | null => {
  if (!requestsMessage(question) || !asksForMessageText(speech)) return null;
  return namedRecipient(question, recipients) ?? namedRecipient(speech, recipients);
};

const DICTATION_PREFIX =
  /^(?:(?:dis|dites|écris|écrivez)[- ]lui(?: que)?|le message (?:c'est|est)|tell (?:him|her)(?: that)?|say(?: that)?|diz[- ]lhe(?: que)?|escreve[- ]lhe(?: que)?|a mensagem é|dile(?: que)?|escríbele(?: que)?)[\s,:]+/iu;

export const dictatedText = (utterance: string) => {
  const text = utterance.trim().replace(DICTATION_PREFIX, "").trim();
  return text ? `${text.charAt(0).toLocaleUpperCase()}${text.slice(1)}` : "";
};

const sameDraft = (a: DraftMessage, b: DraftMessage) =>
  a.roomId === b.roomId && foldedWords(a.text).join(" ") === foldedWords(b.text).join(" ");

const namesRecipient = (speech: string, to: string) => {
  const said = new Set(foldedWords(speech));
  return foldedWords(to).some((word) => said.has(word));
};

export const makeOutbox = (): Outbox => {
  let previousReply = "";
  let lastHeard = "";
  let accepting = false;
  let prepared: DraftMessage | null = null;
  let approved: DraftMessage | null = null;
  let held: DraftMessage | null = null;
  let awaiting: DraftMessage | null = null;
  let composing: Recipient | null = null;
  let sent: DraftMessage | null = null;

  const dictation = (utterance: string, recipient: Recipient): Heard => {
    if (requestsMessage(utterance) && namesRecipient(utterance, recipient.to)) {
      return { kind: "open" };
    }
    const text = dictatedText(utterance);
    if (!text) return { kind: "open" };
    prepared = { ...recipient, text };
    return { kind: "dictated", draft: prepared };
  };

  return {
    hear: (utterance) => {
      const waiting = awaiting;
      const asked = composing;
      lastHeard = utterance;
      accepting = false;
      prepared = null;
      approved = null;
      held = null;
      awaiting = null;
      composing = null;
      sent = null;
      const { answer, closing } = confirmationAnswer(utterance);
      if (waiting) {
        if (answer === "yes") {
          approved = waiting;
          return { kind: "send", draft: waiting, closing };
        }
        if (answer === "no") return { kind: "cancel", closing };
        held = waiting;
        return { kind: "open" };
      }
      if (asked) {
        if (answer === "no") return { kind: "cancel", closing };
        if (answer === "yes") return { kind: "open" };
        return dictation(utterance, asked);
      }
      accepting = previousReply !== "" && answer === "yes";
      return { kind: "open" };
    },
    prepare: (draft) => {
      if ((held && sameDraft(held, draft)) || (sent && sameDraft(sent, draft))) return "repeated";
      const agreed = accepting && asksToSend(previousReply, draft) && namesRecipient(previousReply, draft.to);
      if (agreed) {
        approved = draft;
        accepting = false;
        return "agreed";
      }
      prepared = draft;
      return "prepared";
    },
    spoke: (speech, recipients = []) => {
      previousReply = speech;
      awaiting = prepared && asksToSend(speech, prepared) ? prepared : null;
      composing = !prepared && !sent ? askedForText(lastHeard, speech, recipients) : null;
      accepting = false;
      approved = null;
      held = null;
    },
    prepared: () => prepared,
    approved: () => approved,
    held: () => held,
    awaiting: () => awaiting,
    composing: () => composing,
    take: () => {
      const draft = approved ?? held;
      approved = null;
      held = null;
      accepting = false;
      return draft;
    },
    delivered: (draft) => {
      sent = draft;
    },
    sent: () => sent,
  };
};

export interface Settled {
  readonly speech: string;
  readonly reports: readonly string[];
  readonly final: boolean;
  readonly close: boolean;
}

export const settle = (
  outbox: Outbox,
  heard: Heard,
  lang: string,
  deliver: (draft: DraftMessage) => boolean,
): Settled | null => {
  switch (heard.kind) {
    case "send": {
      const draft = outbox.take();
      if (!draft) return null;
      if (!deliver(draft)) {
        return {
          speech: notSentLine(lang),
          reports: [`SendMessage: ${UNDELIVERED_REPORT}`],
          final: heard.closing,
          close: heard.closing,
        };
      }
      outbox.delivered(draft);
      return {
        speech: sentLine(lang, draft),
        reports: [`SendMessage: ${sentReport(draft)}`],
        final: true,
        close: heard.closing,
      };
    }
    case "cancel":
      return {
        speech: cancelledLine(lang),
        reports: [`Outbox: ${DECLINED_REPORT}`],
        final: heard.closing,
        close: heard.closing,
      };
    case "dictated":
      return {
        speech: readBackLine(lang, heard.draft) ?? readBackLine("en", heard.draft) ?? heard.draft.text,
        reports: [`PrepareMessage: ${preparedReport(heard.draft)}`],
        final: false,
        close: false,
      };
    case "open":
      return null;
  }
};
