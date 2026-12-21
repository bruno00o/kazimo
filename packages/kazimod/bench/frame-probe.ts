import { Effect, Layer, ManagedRuntime } from "effect";
import { Agent } from "../src/agent";
import { speak, transcribe } from "../src/ai";
import { KioskBridge } from "../src/bridge";
import { daemonConfig } from "../src/config";
import { FrameLanguageService } from "../src/language";

const DETAIL_MAX_CHARS = 240;
const MODELS_TIMEOUT_MS = 10_000;
const MIN_TRANSCRIPT_OVERLAP = 0.7;

type ProbeLang = "en" | "fr" | "pt";

const SENTENCES: Record<ProbeLang, string> = {
  en: "Good morning, the weather is lovely today and I am going for a walk in the garden.",
  fr: "Bonjour, il fait beau aujourd'hui et je vais faire une promenade dans le jardin.",
  pt: "Bom dia, hoje está um dia bonito e vou dar um passeio no jardim.",
};

const QUESTIONS: Record<ProbeLang, string> = {
  en: "What time is it?",
  fr: "Quelle heure est-il ?",
  pt: "Que horas são?",
};

const report = (check: string, ok: boolean, ms: number, detail: string) =>
  console.log(`PROBE ${JSON.stringify({ check, ok, ms, detail: detail.slice(0, DETAIL_MAX_CHARS) })}`);

const failure = (error: unknown) => (error instanceof Error ? error.message : String(error));

const words = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

const overlap = (expected: string, heard: string) => {
  const wanted = words(expected);
  const got = new Set(words(heard));
  return wanted.filter((word) => got.has(word)).length / Math.max(wanted.length, 1);
};

async function timed<A>(run: () => Promise<A>) {
  const started = Date.now();
  const value = await run();
  return { value, ms: Date.now() - started };
}

const config = await Effect.runPromise(daemonConfig);
const prefix = config.lang.split("-")[0] ?? config.lang;
const lang: ProbeLang = prefix === "fr" || prefix === "pt" ? prefix : "en";

const listModels = async () => {
  const res = await fetch(`${config.ai.baseUrl}/models`, {
    headers: config.ai.key ? { authorization: `Bearer ${config.ai.key}` } : {},
    signal: AbortSignal.timeout(MODELS_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`GET /models answered ${res.status}`);
  const body = (await res.json()) as { data?: Array<{ id?: unknown }> };
  return (body.data ?? []).map((model) => String(model.id));
};

try {
  const { value: listed, ms } = await timed(listModels);
  const wanted = { llm: config.ai.llmModel, stt: config.ai.sttModel, tts: config.ai.ttsModel };
  const missing = Object.entries(wanted).filter(([, model]) => !listed.includes(model));
  const configured = Object.entries(wanted)
    .map(([role, model]) => `${role}=${model}`)
    .join(" ");
  report(
    "models",
    missing.length === 0,
    ms,
    missing.length === 0
      ? `${configured} all listed by ${new URL(config.ai.baseUrl).host}`
      : `not listed: ${missing.map(([role, model]) => `${role}=${model}`).join(", ")} (router lists ${listed.length} models)`,
  );
} catch (error) {
  report("models", false, 0, failure(error));
}

let audio: Uint8Array | null = null;
try {
  const { value, ms } = await timed(() => speak(config.ai, SENTENCES[lang], config.lang));
  audio = value;
  report(
    "tts",
    value !== null && value.byteLength > 0,
    ms,
    value ? `${config.ai.ttsModel}: ${value.byteLength} bytes` : "no voice configured",
  );
} catch (error) {
  report("tts", false, 0, failure(error));
}

if (audio) {
  try {
    const spoken = audio;
    const { value: heard, ms } = await timed(() => transcribe(config.ai, spoken, config.lang));
    const score = overlap(SENTENCES[lang], heard);
    report(
      "stt",
      score >= MIN_TRANSCRIPT_OVERLAP,
      ms,
      `${config.ai.sttModel}: ${Math.round(score * 100)}% of words heard: "${heard}"`,
    );
  } catch (error) {
    report("stt", false, 0, failure(error));
  }
} else {
  report("stt", false, 0, "skipped: no synthesised audio");
}

const runtime = ManagedRuntime.make(
  Agent.layer.pipe(Layer.provide(KioskBridge.layer), Layer.provide(FrameLanguageService.fromConfig)),
);
try {
  const { value: reply, ms } = await timed(() =>
    runtime.runPromise(Agent.use((agent) => agent.ask(QUESTIONS[lang]))),
  );
  const tools = reply.reports.map((line) => line.slice(0, line.indexOf(":"))).join(", ") || "no tool";
  report(
    "agent",
    reply.speech.trim().length > 0,
    ms,
    `${config.ai.llmModel} [${tools}] "${QUESTIONS[lang]}" -> "${reply.speech}"`,
  );
} catch (error) {
  report("agent", false, 0, failure(error));
} finally {
  await runtime.dispose();
}
