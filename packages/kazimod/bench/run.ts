import { mkdir } from "node:fs/promises";
import { parseArgs } from "node:util";
import { ConfigProvider, type Effect, Layer, ManagedRuntime } from "effect";
import { Agent } from "../src/agent";
import { withoutLeadingWakeWord } from "../src/ai";
import { FrameLanguageService } from "../src/language";
import { unheardReason } from "../src/utterance";
import { BENCH_CASES } from "./cases";
import { type BenchCase, type BenchLang, failuresOf, type TurnOutcome } from "./expect";
import { makeFakeBridge } from "./fake-bridge";

const OUT_DIR = `${process.env.HOME}/.kazimo/bench`;
const TURN_TIMEOUT_MS = 120_000;
const RETRY_PAUSE_MS = 15_000;
const PAID_PROVIDERS = /(^|\.)mistral\.ai$/;

const { values: options } = parseArgs({
  options: {
    lang: { type: "string" },
    case: { type: "string" },
    "no-screen": { type: "boolean", default: false },
    paid: { type: "boolean", default: false },
  },
});

const baseUrl = process.env.KAZIMO_AI_BASE_URL;
if (!baseUrl) {
  console.error("KAZIMO_AI_BASE_URL is not set: load the target .env first (bun --env-file=...)");
  process.exit(2);
}
if (PAID_PROVIDERS.test(new URL(baseUrl).hostname) && !options.paid) {
  console.error(
    `refusing to run against ${new URL(baseUrl).hostname} (paid provider); pass --paid to insist`,
  );
  process.exit(2);
}

const BENCH_IDENTITY = {
  KAZIMO_HOMESERVER: "https://matrix.bench.invalid",
  KAZIMO_USER: "@kazimo:bench.invalid",
  KAZIMO_DEVICE: "BENCH",
  KAZIMO_TOKEN: "bench",
};

const DROPPED_KEYS = /^KAZIMO_(RING_|ROOM$|CONTACTS$|RECOVERY_PASSPHRASE$|DIAL_PORT$|RADAR_PORT$|MIC$)/;

const benchEnv = (lang: BenchLang): Record<string, string> => {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !DROPPED_KEYS.test(key)) env[key] = value;
  }
  return { ...env, ...BENCH_IDENTITY, KAZIMO_LANG: lang };
};

interface TurnRecord extends TurnOutcome {
  readonly say: string;
  readonly asked: string;
  readonly screenError: string | null;
  readonly failures: readonly string[];
  readonly ms: number;
}

interface CaseRecord {
  readonly id: string;
  readonly lang: BenchLang;
  readonly passed: boolean;
  readonly turns: readonly TurnRecord[];
  readonly error: string | null;
}

const toolOf = (report: string) => report.slice(0, report.indexOf(":"));

const runLanguage = async (lang: BenchLang, cases: readonly BenchCase[]): Promise<CaseRecord[]> => {
  const bridge = makeFakeBridge();
  const runtime = ManagedRuntime.make(
    Agent.layer.pipe(
      Layer.provide(bridge.layer),
      Layer.provide(FrameLanguageService.fromConfig),
      Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: benchEnv(lang) }))),
    ),
  );
  const run = <A, E>(effect: Effect.Effect<A, E, Agent>) =>
    runtime.runPromise(effect, { signal: AbortSignal.timeout(TURN_TIMEOUT_MS) });

  const playTurn = async (say: string, expect: BenchCase["turns"][number]["expect"]): Promise<TurnRecord> => {
    const started = Date.now();
    const dropped = unheardReason(say);
    if (dropped) {
      const outcome: TurnOutcome = { dropped, speech: "", tools: [], reports: [], sent: [], tree: null };
      return {
        say,
        asked: "",
        ...outcome,
        screenError: null,
        failures: failuresOf(lang, expect, outcome),
        ms: Date.now() - started,
      };
    }
    const asked = withoutLeadingWakeWord(say);
    const reply = await run(Agent.use((agent) => agent.ask(asked)));
    const sent = bridge.takeSent();
    const screen =
      options["no-screen"] || reply.screenClaimed
        ? { tree: null, error: null }
        : await run(Agent.use((agent) => agent.compose(asked, reply.reports, reply.speech))).catch(
            (error: unknown) => ({ tree: null, error: String(error) }),
          );
    const outcome: TurnOutcome = {
      dropped: null,
      speech: reply.speech,
      tools: reply.reports.map(toolOf),
      reports: reply.reports,
      sent,
      tree: screen.tree,
    };
    return {
      say,
      asked,
      ...outcome,
      screenError: screen.error,
      failures: failuresOf(lang, expect, outcome),
      ms: Date.now() - started,
    };
  };

  const playCase = async (benchCase: BenchCase): Promise<CaseRecord> => {
    bridge.reset(benchCase.setup ?? {});
    await run(Agent.use((agent) => agent.endConversation()));
    const turns: TurnRecord[] = [];
    for (const turn of benchCase.turns) turns.push(await playTurn(turn.say, turn.expect));
    return {
      id: benchCase.id,
      lang,
      passed: turns.every((turn) => turn.failures.length === 0),
      turns,
      error: null,
    };
  };

  const records: CaseRecord[] = [];
  try {
    for (const benchCase of cases) {
      let record: CaseRecord;
      try {
        record = await playCase(benchCase);
      } catch (firstError) {
        console.log(`  ${benchCase.id}: ${String(firstError).split("\n")[0]?.slice(0, 200)}, retrying once`);
        await Bun.sleep(RETRY_PAUSE_MS);
        record = await playCase(benchCase).catch((error: unknown) => ({
          id: benchCase.id,
          lang,
          passed: false,
          turns: [],
          error: String(error).slice(0, 500),
        }));
      }
      records.push(record);
      printCase(record);
    }
  } finally {
    await runtime.dispose();
  }
  return records;
};

const printCase = (record: CaseRecord) => {
  const seconds = (record.turns.reduce((total, turn) => total + turn.ms, 0) / 1000).toFixed(1);
  console.log(`${record.passed ? "PASS" : "FAIL"} ${record.lang}/${record.id} (${seconds}s)`);
  if (record.error) console.log(`     error: ${record.error}`);
  if (record.passed) return;
  for (const turn of record.turns) {
    const tools = turn.tools.length ? turn.tools.join(", ") : "no tool";
    console.log(`     > ${turn.say}`);
    console.log(turn.dropped ? `     < (dropped: ${turn.dropped})` : `     < [${tools}] ${turn.speech}`);
    for (const failure of turn.failures) console.log(`       - ${failure}`);
  }
};

const languages = options.lang
  ? (options.lang.split(",").map((lang) => lang.trim()) as BenchLang[])
  : [...new Set(BENCH_CASES.map((benchCase) => benchCase.lang))];
const selected = BENCH_CASES.filter(
  (benchCase) => languages.includes(benchCase.lang) && (!options.case || benchCase.id.includes(options.case)),
);

console.log(
  `model ${process.env.KAZIMO_AI_LLM_MODEL ?? "(default)"} at ${new URL(baseUrl).host}, ${selected.length} cases`,
);

const records: CaseRecord[] = [];
for (const lang of languages) {
  const cases = selected.filter((benchCase) => benchCase.lang === lang);
  if (cases.length === 0) continue;
  console.log(`\n== ${lang} (${cases.length} cases)`);
  records.push(...(await runLanguage(lang, cases)));
}

console.log("\n== summary");
for (const lang of languages) {
  const ofLang = records.filter((record) => record.lang === lang);
  if (ofLang.length === 0) continue;
  const passed = ofLang.filter((record) => record.passed).length;
  console.log(`${lang}: ${passed}/${ofLang.length} passed`);
}
const passed = records.filter((record) => record.passed).length;
const screenErrors = records.flatMap((record) => record.turns).filter((turn) => turn.screenError).length;
console.log(
  `total: ${passed}/${records.length} passed (${Math.round((100 * passed) / Math.max(records.length, 1))}%)`,
);
if (screenErrors > 0) console.log(`composer errors (not scored): ${screenErrors}`);

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const report = {
  at: new Date().toISOString(),
  model: process.env.KAZIMO_AI_LLM_MODEL ?? null,
  host: new URL(baseUrl).host,
  passed,
  total: records.length,
  cases: records,
};
await mkdir(OUT_DIR, { recursive: true });
await Bun.write(`${OUT_DIR}/eval-${stamp}.json`, JSON.stringify(report, null, 2));
await Bun.write(`${OUT_DIR}/latest.json`, JSON.stringify(report, null, 2));
console.log(`wrote ${OUT_DIR}/eval-${stamp}.json`);
process.exit(passed === records.length ? 0 : 1);
