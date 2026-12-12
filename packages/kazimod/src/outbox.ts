import { foldedWords, isAcceptance } from "./utterance";

export interface DraftMessage {
  readonly roomId: string;
  readonly to: string;
  readonly text: string;
}

export interface Outbox {
  hear(utterance: string): void;
  prepare(draft: DraftMessage): boolean;
  spoke(speech: string): void;
  prepared(): DraftMessage | null;
  approved(): DraftMessage | null;
  take(): DraftMessage | null;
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

const READ_BACK_LINES: Record<string, (draft: DraftMessage) => string> = {
  en: ({ to, text }) => `"${text}". Shall I send this message to ${to}?`,
  fr: ({ to, text }) => `\u00AB\u00A0${text}\u00A0\u00BB. J'envoie ce message à ${to}\u00A0?`,
  pt: ({ text }) => `\u00AB${text}\u00BB. Posso enviar esta mensagem?`,
  es: ({ to, text }) => `\u00AB${text}\u00BB. ¿Envío este mensaje a ${to}?`,
};

const withoutClosingStop = (text: string) => text.replace(/[\s.!]+$/u, "");

export const readBackLine = (lang: string, draft: DraftMessage): string | null =>
  READ_BACK_LINES[lang.split("-")[0] ?? lang]?.({ ...draft, text: withoutClosingStop(draft.text) }) ?? null;

const namesRecipient = (speech: string, to: string) => {
  const said = new Set(foldedWords(speech));
  return foldedWords(to).some((word) => said.has(word));
};

export const makeOutbox = (): Outbox => {
  let previousReply = "";
  let accepting = false;
  let prepared: DraftMessage | null = null;
  let approved: DraftMessage | null = null;

  return {
    hear: (utterance) => {
      const agreed = previousReply !== "" && isAcceptance(utterance);
      approved = agreed && prepared && asksToSend(previousReply, prepared) ? prepared : null;
      accepting = agreed && approved === null;
      prepared = null;
    },
    prepare: (draft) => {
      const agreed = accepting && asksToSend(previousReply, draft) && namesRecipient(previousReply, draft.to);
      if (agreed) {
        approved = draft;
        accepting = false;
      } else {
        prepared = draft;
      }
      return agreed;
    },
    spoke: (speech) => {
      previousReply = speech;
      accepting = false;
      approved = null;
    },
    prepared: () => prepared,
    approved: () => approved,
    take: () => {
      const draft = approved;
      approved = null;
      accepting = false;
      return draft;
    },
  };
};
