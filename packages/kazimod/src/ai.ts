import type { AiConfig } from "./config";

const MISTRAL_CATALOG_VOICES: Record<string, string> = {
  en: "en_paul_neutral",
  fr: "fr_marie_neutral",
};

async function ttsSource(ai: AiConfig, lang: string): Promise<Record<string, string> | null> {
  const ref = ai.ttsRef ? Bun.file(ai.ttsRef.replaceAll("{lang}", lang)) : null;
  if (ref && (await ref.exists())) {
    return { ref_audio: Buffer.from(await ref.arrayBuffer()).toString("base64") };
  }
  const voice = ai.ttsVoice ?? MISTRAL_CATALOG_VOICES[lang.split("-")[0] ?? lang];
  return voice ? { voice } : null;
}

export async function speak(ai: AiConfig, text: string, lang: string): Promise<Uint8Array | null> {
  if (!ai.key) throw new Error("KAZIMO_AI_KEY not configured");
  const source = await ttsSource(ai, lang);
  if (!source) return null;
  const body = { model: ai.ttsModel, input: text, ...source };
  const res = await fetch(`${ai.baseUrl}/audio/speech`, {
    method: "POST",
    headers: { authorization: `Bearer ${ai.key}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`speech failed (${res.status}): ${await res.text()}`);
  if (!res.headers.get("content-type")?.includes("json")) return new Uint8Array(await res.arrayBuffer());
  const result = (await res.json()) as { audio_data: string };
  return Buffer.from(result.audio_data, "base64");
}

const NON_SPEECH_ANNOTATION = /\*[^*]*\*|\[[^\]]*\]|\([^)]*\)|[♪♫]/g;

const WORD_CHARACTER = /[\p{L}\p{N}]/u;

export const spokenText = (transcript: string) => {
  const text = transcript.replace(NON_SPEECH_ANNOTATION, "").trim();
  return WORD_CHARACTER.test(text) ? text : "";
};

const BARE_WAKE_WORDS = new Set(["kazimo", "quasimo", "casimo", "kasimo"]);

const MISHEARD_VOCATIVE_WAKE_WORDS = new Set(["quasimodo", "kazimodo", "casimodo"]);

const LEADING_WORD = /^[\s\u00AB"'\u201C]*([\p{L}\p{M}]+)([^\p{L}\p{N}]*)([\s\S]*)$/u;

export const folded = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const isBareWakeWord = (transcript: string) => {
  const words = folded(transcript)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return words.length > 0 && words.every((word) => BARE_WAKE_WORDS.has(word));
};

export const withoutLeadingWakeWord = (transcript: string): string => {
  const match = LEADING_WORD.exec(transcript);
  if (!match) return transcript;
  const [, word = "", separator = "", rest = ""] = match;
  const key = folded(word);
  const vocative = /[,!:]/.test(separator);
  const wake = BARE_WAKE_WORDS.has(key) || (vocative && MISHEARD_VOCATIVE_WAKE_WORDS.has(key));
  const question = rest.trim();
  if (!wake || !/[\p{L}\p{N}]/u.test(question)) return transcript;
  return withoutLeadingWakeWord(question.charAt(0).toUpperCase() + question.slice(1));
};

const EMOJI = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\u200D|\uFE0F/gu;

export const withoutEmoji = (speech: string) => speech.replace(EMOJI, "").replace(/ {2,}/g, " ").trim();

export async function transcribe(ai: AiConfig, wav: Uint8Array, language: string): Promise<string> {
  if (!ai.key) throw new Error("KAZIMO_AI_KEY not configured");
  const form = new FormData();
  form.append("model", ai.sttModel);
  form.append("language", language.split("-")[0] ?? language);
  form.append("file", new File([wav], "capture.wav", { type: "audio/wav" }));
  const res = await fetch(`${ai.baseUrl}/audio/transcriptions`, {
    method: "POST",
    headers: { authorization: `Bearer ${ai.key}` },
    body: form,
  });
  if (!res.ok) throw new Error(`transcription failed (${res.status}): ${await res.text()}`);
  const result = (await res.json()) as { text: string };
  return spokenText(result.text);
}
