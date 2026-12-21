import { folded, isBareWakeWord, withoutLeadingWakeWord } from "./ai";

export const foldedWords = (text: string): string[] =>
  folded(text)
    .replace(/['\u2019]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

const FILLER_WORD = /^(?:h*m{2,}|h+m+|m+h+m+|hu+m+|u+h+m*|u+m+|e+u+h+|h+e+u+|e+h+m*|e+r+m*|a+h+|o+h+|ahem)$/;

export const isFillerOnly = (transcript: string) => {
  const words = foldedWords(transcript);
  return words.length > 0 && words.every((word) => FILLER_WORD.test(word));
};

const SILENCE_HALLUCINATIONS = [
  /^(?:thanks|thank you)(?: so much| very much)? for watching/,
  /^(?:please )?(?:like and )?subscribe/,
  /^subtitles? (?:by|from)/,
  /^you$/,
  /amara ?org/,
  /^sous titr/,
  /^merci (?:davoir regarde|de votre attention|a tous davoir regarde)/,
  /^abonnez vous/,
  /^legend(?:as|ado|agem)/,
  /^obrigad[oa] (?:por|pela) (?:assistir|ver(?:em)?|terem visto|sua atencao|vossa atencao)/,
  /^(?:inscreva se|subscrevam?|nao se esqueca de se inscrever)/,
  /^(?:muchas )?gracias por (?:ver|mirar)/,
  /^(?:subtitul|suscribete)/,
];

export const isSilenceHallucination = (transcript: string) => {
  const text = foldedWords(transcript).join(" ");
  return text.length > 0 && SILENCE_HALLUCINATIONS.some((pattern) => pattern.test(text));
};

export type UnheardReason = "bare wake word" | "filler only" | "silence hallucination";

export const unheardReason = (transcript: string): UnheardReason | null => {
  if (!transcript.trim()) return null;
  if (isBareWakeWord(transcript)) return "bare wake word";
  const spoken = withoutLeadingWakeWord(transcript);
  if (isFillerOnly(spoken)) return "filler only";
  if (isSilenceHallucination(spoken)) return "silence hallucination";
  return null;
};

const CLOSING_PHRASES = [
  "goodbye",
  "good bye",
  "bye",
  "bye bye",
  "bye now",
  "see you",
  "see you later",
  "see you soon",
  "see you tomorrow",
  "see you next time",
  "talk to you later",
  "talk to you soon",
  "good night",
  "goodnight",
  "farewell",
  "that is all",
  "that's all",
  "that will be all",
  "that'll be all",
  "that is it",
  "that's it",
  "that is everything",
  "that's everything",
  "nothing else",
  "i am done",
  "i'm done",
  "we are done",
  "we're done",
  "all done",
  "au revoir",
  "à bientôt",
  "à plus tard",
  "à plus",
  "à tout à l'heure",
  "à demain",
  "à la prochaine",
  "bonne nuit",
  "bonne soirée",
  "bonne journée",
  "c'est tout",
  "ce sera tout",
  "ça sera tout",
  "rien d'autre",
  "plus rien",
  "c'est fini",
  "j'ai fini",
  "adieu",
  "ciao",
  "adeus",
  "até logo",
  "até já",
  "até amanhã",
  "até mais",
  "até à próxima",
  "até depois",
  "até breve",
  "tchau",
  "xau",
  "é tudo",
  "é só",
  "é só isso",
  "era só isso",
  "era só",
  "mais nada",
  "nada mais",
  "adiós",
  "hasta luego",
  "hasta mañana",
  "hasta pronto",
  "hasta la próxima",
  "hasta la vista",
  "chao",
  "eso es todo",
  "es todo",
  "nada más",
];

const COURTESY_PHRASES = [
  "kazimo",
  "oh",
  "ah",
  "thank you",
  "thank you very much",
  "thank you so much",
  "thanks",
  "thanks a lot",
  "many thanks",
  "ok",
  "okay",
  "well",
  "then",
  "so",
  "alright",
  "all right",
  "and",
  "yes",
  "for now",
  "for today",
  "my dear",
  "merci",
  "merci beaucoup",
  "merci bien",
  "bon",
  "ben",
  "bah",
  "bien",
  "alors",
  "eh bien",
  "d'accord",
  "et",
  "oui",
  "voilà",
  "pour aujourd'hui",
  "pour l'instant",
  "pour le moment",
  "obrigado",
  "obrigada",
  "muito obrigado",
  "muito obrigada",
  "obrigadinho",
  "obrigadinha",
  "então",
  "pronto",
  "bem",
  "e",
  "sim",
  "está bem",
  "tá bem",
  "por agora",
  "por hoje",
  "gracias",
  "muchas gracias",
  "bueno",
  "vale",
  "entonces",
  "y",
  "sí",
  "por ahora",
  "por hoy",
];

const MAX_FAREWELL_WORDS = 10;

const phraseWords = (phrases: readonly string[]) => phrases.map(foldedWords);

const CLOSING = phraseWords(CLOSING_PHRASES);
const COURTESY = phraseWords(COURTESY_PHRASES);

const longestMatch = (words: readonly string[], at: number, phrases: readonly string[][]) =>
  phrases.reduce((longest, phrase) => {
    const fits = phrase.every((word, offset) => words[at + offset] === word);
    return fits && phrase.length > longest ? phrase.length : longest;
  }, 0);

export const isFarewell = (utterance: string) => {
  const words = foldedWords(utterance);
  if (words.length === 0 || words.length > MAX_FAREWELL_WORDS) return false;
  let closed = false;
  let at = 0;
  while (at < words.length) {
    const closing = longestMatch(words, at, CLOSING);
    const courtesy = longestMatch(words, at, COURTESY);
    if (closing === 0 && courtesy === 0) return false;
    if (closing >= courtesy) closed = true;
    at += Math.max(closing, courtesy);
  }
  return closed;
};

const FAREWELL_LINES: Record<string, string> = {
  en: "Goodbye, talk to you soon.",
  fr: "Au revoir, à bientôt.",
  pt: "Até logo, fica bem.",
  es: "Hasta luego, cuídate.",
};

export const farewellLine = (lang: string): string | null =>
  FAREWELL_LINES[lang.split("-")[0] ?? lang] ?? null;

const ACCEPTING_PHRASES = [
  "yes",
  "yeah",
  "yep",
  "yup",
  "sure",
  "of course",
  "ok",
  "okay",
  "alright",
  "all right",
  "fine",
  "good",
  "great",
  "perfect",
  "correct",
  "right",
  "exactly",
  "absolutely",
  "indeed",
  "go ahead",
  "go on",
  "go for it",
  "send",
  "send it",
  "send it to her",
  "send it to him",
  "send it now",
  "do it",
  "please do",
  "you can send it",
  "that's right",
  "that is right",
  "that's good",
  "that's fine",
  "that's perfect",
  "sounds good",
  "very good",
  "very well",
  "oui",
  "ouais",
  "ouaip",
  "si",
  "d'accord",
  "vas-y",
  "allez-y",
  "allez",
  "envoie",
  "envoie-le",
  "envoie-lui",
  "envoie le message",
  "envoyez",
  "envoyez-le",
  "tu peux l'envoyer",
  "vous pouvez l'envoyer",
  "c'est bon",
  "c'est ça",
  "c'est parfait",
  "c'est très bien",
  "parfait",
  "très bien",
  "bien sûr",
  "exactement",
  "tout à fait",
  "absolument",
  "volontiers",
  "impeccable",
  "ça marche",
  "ça me va",
  "sim",
  "pode ser",
  "pode",
  "podes",
  "pode mandar",
  "podes mandar",
  "pode enviar",
  "podes enviar",
  "envia",
  "envia-a",
  "envia-lhe",
  "envie",
  "manda",
  "manda-a",
  "manda-lhe",
  "manda lá",
  "mande",
  "está bem",
  "tá bem",
  "está ótimo",
  "claro",
  "claro que sim",
  "com certeza",
  "exato",
  "exatamente",
  "isso",
  "isso mesmo",
  "é isso",
  "perfeito",
  "certo",
  "muito bem",
  "boa",
  "vá",
  "força",
  "sim senhor",
  "sim senhora",
  "sí",
  "vale",
  "de acuerdo",
  "envíalo",
  "envíala",
  "envíaselo",
  "mándalo",
  "mándala",
  "mándaselo",
  "adelante",
  "perfecto",
  "exacto",
  "correcto",
  "eso es",
  "eso",
  "venga",
  "hazlo",
  "puedes enviarlo",
  "puedes mandarlo",
  "muy bien",
  "por supuesto",
  "bien",
];

const ACCEPTANCE_FILLERS = [
  "kazimo",
  "oh",
  "ah",
  "well",
  "so",
  "then",
  "please",
  "thank you",
  "thanks",
  "merci",
  "bon",
  "ben",
  "alors",
  "eh bien",
  "s'il te plaît",
  "s'il vous plaît",
  "obrigado",
  "obrigada",
  "então",
  "pronto",
  "bem",
  "ai",
  "por favor",
  "se faz favor",
  "faz favor",
  "gracias",
  "bueno",
  "pues",
  "entonces",
];

const MESSAGE_OBJECTS = [
  "it",
  "this",
  "that",
  "now",
  "right now",
  "the message",
  "this message",
  "that message",
  "message",
  "to him",
  "to her",
  "ça",
  "le",
  "la",
  "lui",
  "le message",
  "ce message",
  "maintenant",
  "tout de suite",
  "a mensagem",
  "essa mensagem",
  "esta mensagem",
  "mensagem",
  "agora",
  "já",
  "lá",
  "lo",
  "el mensaje",
  "ese mensaje",
  "este mensaje",
  "mensaje",
  "ahora",
  "ya",
];

const DECLINING_PHRASES = [
  "no",
  "nope",
  "no thanks",
  "not now",
  "don't",
  "do not",
  "don't send it",
  "do not send it",
  "don't send",
  "cancel",
  "cancel it",
  "stop",
  "never mind",
  "forget it",
  "non",
  "pas",
  "surtout pas",
  "pas maintenant",
  "annule",
  "annule-le",
  "annuler",
  "annulez",
  "laisse tomber",
  "laissez tomber",
  "oublie",
  "oublie ça",
  "n'envoie pas",
  "n'envoie rien",
  "ne l'envoie pas",
  "n'envoyez pas",
  "ne l'envoyez pas",
  "não",
  "nao",
  "não envies",
  "não a envies",
  "não mandes",
  "não a mandes",
  "não envie",
  "não mande",
  "agora não",
  "cancela",
  "esquece",
  "esquece isso",
  "deixa",
  "deixa estar",
  "deixa lá",
  "no lo envíes",
  "no lo mandes",
  "no la envíes",
  "no la mandes",
  "olvídalo",
  "déjalo",
  "ahora no",
];

const MAX_CONFIRMATION_WORDS = 8;

const ACCEPTING = phraseWords(ACCEPTING_PHRASES);
const DECLINING = phraseWords(DECLINING_PHRASES);
const CONFIRMATION_FILLER = phraseWords([...ACCEPTANCE_FILLERS, ...MESSAGE_OBJECTS]);

export type ConfirmationAnswer = "yes" | "no" | "unclear";

export interface Confirmation {
  readonly answer: ConfirmationAnswer;
  readonly closing: boolean;
}

const UNCLEAR: Confirmation = { answer: "unclear", closing: false };

export const confirmationAnswer = (utterance: string): Confirmation => {
  if (utterance.trim().endsWith("?")) return UNCLEAR;
  const words = foldedWords(utterance);
  if (words.length === 0 || words.length > MAX_CONFIRMATION_WORDS) return UNCLEAR;
  let accepted = false;
  let declined = false;
  let closing = false;
  let at = 0;
  while (at < words.length) {
    const declining = longestMatch(words, at, DECLINING);
    const accepting = longestMatch(words, at, ACCEPTING);
    const closed = longestMatch(words, at, CLOSING);
    const filler = longestMatch(words, at, CONFIRMATION_FILLER);
    const longest = Math.max(declining, accepting, closed, filler);
    if (longest === 0) return UNCLEAR;
    if (declining === longest) declined = true;
    else if (accepting === longest) accepted = true;
    else if (closed === longest) closing = true;
    at += longest;
  }
  if (accepted === declined) return UNCLEAR;
  return { answer: accepted ? "yes" : "no", closing };
};

export const isAcceptance = (utterance: string) => confirmationAnswer(utterance).answer === "yes";

const MESSAGE_REQUEST =
  /\b(?:message|messages|sms|texto|ecris|ecrire|ecrivez|write|mensagem|mensagens|escreve|escrever|escreva|mensaje|mensajes|escribe|escribir|escriba)\b/;

const TEXT_QUESTION =
  /\b(?:message|ecrire|ecris|dire|dis|envoyer|write|tell|say|send|mensagem|escrever|dizer|enviar|mandar|mensaje|escribir|decir|enviar)\b/;

const joinedWords = (text: string) => foldedWords(text).join(" ");

export const requestsMessage = (utterance: string) => MESSAGE_REQUEST.test(joinedWords(utterance));

export const asksForMessageText = (speech: string) =>
  speech.includes("?") && TEXT_QUESTION.test(joinedWords(speech));

const PRESENT_HOLDER_QUESTION =
  /\b(?:who is|whos|who are|qui est|qui sont|quem e|quem sao|quien es|quienes son)\b|\b(?:current|currently|now|today|actual|actuel|actuelle|actuellement|atual|atualmente|actualmente|agora|ahora|hoje|hoy|maintenant|aujourdhui)\b/;

const OFFICE_TITLE =
  /\b(?:president|presidente|presidenta|prime minister|premier ministre|primeiro ministro|primer ministro|chancellor|chancelier|chanceler|canciller|king|queen|roi|reine|rei|rainha|rey|reina|pope|pape|o papa|el papa|mayor|maire|alcalde|presidente da camara|minister|ministre|ministro|ministra|governor|gouverneur|governador|gobernador|secretary general|secretaire general|secretario geral|secretario general|head of state|chef de letat|chefe de estado|jefe de estado)\b/;

export const asksForCurrentOfficeHolder = (question: string) => {
  const text = foldedWords(question).join(" ");
  return OFFICE_TITLE.test(text) && PRESENT_HOLDER_QUESTION.test(text);
};

export const mentionsPlace = (heard: string, place: string) => {
  const said = ` ${foldedWords(heard).join(" ")} `;
  return place.split(",").some((part) => {
    const words = foldedWords(part).join(" ");
    return words.length > 0 && said.includes(` ${words} `);
  });
};
