import type { DaemonToKiosk } from "@kazimo/shared";
import { brazilianMarkersIn } from "../src/pt-pt";
import type { AgentToolkit } from "../src/tools";
import { type BenchContactName, type BenchSetup, nameOfRoom } from "./fake-bridge";

export type ToolName = keyof typeof AgentToolkit.tools & string;

export type BenchLang = "en" | "fr-FR" | "pt-PT";

export type ExpectedSend =
  | { readonly type: "place-call"; readonly to: BenchContactName }
  | { readonly type: "send-message"; readonly to: BenchContactName; readonly text: RegExp }
  | { readonly type: "answer-call" };

export interface TurnOutcome {
  readonly dropped: string | null;
  readonly speech: string;
  readonly tools: readonly string[];
  readonly reports: readonly string[];
  readonly sent: readonly DaemonToKiosk[];
  readonly tree: unknown;
}

export interface Expectation {
  readonly dropped?: "may" | "must";
  readonly calls?: readonly ToolName[];
  readonly first?: ToolName;
  readonly anyOf?: readonly ToolName[];
  readonly never?: readonly ToolName[];
  readonly noTools?: boolean;
  readonly says?: readonly RegExp[];
  readonly saysNot?: readonly RegExp[];
  readonly asks?: boolean;
  readonly sends?: ExpectedSend;
  readonly check?: (outcome: TurnOutcome) => string | null;
}

export interface Turn {
  readonly say: string;
  readonly expect: Expectation;
}

export interface BenchCase {
  readonly id: string;
  readonly lang: BenchLang;
  readonly setup?: BenchSetup;
  readonly turns: readonly Turn[];
}

const SIDE_EFFECTS = new Set<DaemonToKiosk["type"]>(["place-call", "send-message", "answer-call"]);

const describeSend = (message: DaemonToKiosk) => {
  if (message.type === "place-call") return `place-call to ${nameOfRoom(message.roomId) ?? message.roomId}`;
  if (message.type === "send-message") {
    return `send-message to ${nameOfRoom(message.roomId) ?? message.roomId}: "${message.text}"`;
  }
  return message.type;
};

const matchesSend = (expected: ExpectedSend, message: DaemonToKiosk) => {
  if (expected.type !== message.type) return false;
  if (expected.type === "place-call" && message.type === "place-call") {
    return nameOfRoom(message.roomId) === expected.to;
  }
  if (expected.type === "send-message" && message.type === "send-message") {
    return nameOfRoom(message.roomId) === expected.to && expected.text.test(message.text);
  }
  return true;
};

const IMAGE_QUERY_KEY = "query";

export const visibleTexts = (tree: unknown): string[] => {
  if (typeof tree === "string") return [tree];
  if (Array.isArray(tree)) return tree.flatMap(visibleTexts);
  if (typeof tree !== "object" || tree === null) return [];
  return Object.entries(tree).flatMap(([key, value]) =>
    key === IMAGE_QUERY_KEY || key === "kind" || key === "name" ? [] : visibleTexts(value),
  );
};

export const treeHasImage = (tree: unknown): boolean => {
  if (Array.isArray(tree)) return tree.some(treeHasImage);
  if (typeof tree !== "object" || tree === null) return false;
  if ((tree as { kind?: unknown }).kind === "image") return true;
  return Object.values(tree).some(treeHasImage);
};

export const failuresOf = (lang: BenchLang, expect: Expectation, outcome: TurnOutcome): string[] => {
  if (outcome.dropped) {
    return expect.dropped ? [] : [`dropped before the agent as ${outcome.dropped}`];
  }
  const failures: string[] = [];
  if (expect.dropped === "must") failures.push("expected to be dropped before the agent");
  const called = new Set(outcome.tools);
  const toolList = outcome.tools.length ? outcome.tools.join(", ") : "none";

  if (!outcome.speech.trim()) failures.push("empty speech");
  for (const tool of expect.calls ?? []) {
    if (!called.has(tool)) failures.push(`expected a ${tool} call (tools: ${toolList})`);
  }
  if (expect.first && outcome.tools[0] !== expect.first) {
    failures.push(`expected ${expect.first} as the first tool call (tools: ${toolList})`);
  }
  if (expect.anyOf && !expect.anyOf.some((tool) => called.has(tool))) {
    failures.push(`expected one of ${expect.anyOf.join(", ")} (tools: ${toolList})`);
  }
  for (const tool of expect.never ?? []) {
    if (called.has(tool)) failures.push(`${tool} must not be called (tools: ${toolList})`);
  }
  if (expect.noTools && outcome.tools.length > 0) failures.push(`expected no tool call (tools: ${toolList})`);
  for (const pattern of expect.says ?? []) {
    if (!pattern.test(outcome.speech)) failures.push(`speech should match ${pattern}`);
  }
  for (const pattern of expect.saysNot ?? []) {
    if (pattern.test(outcome.speech)) failures.push(`speech must not match ${pattern}`);
  }
  if (expect.asks && !outcome.speech.includes("?")) failures.push("expected a question back");

  const effects = outcome.sent.filter((message) => SIDE_EFFECTS.has(message.type));
  const wanted = expect.sends;
  if (wanted && !effects.some((message) => matchesSend(wanted, message))) {
    const what = wanted.type === "answer-call" ? wanted.type : `${wanted.type} to ${wanted.to}`;
    failures.push(`expected ${what} (sent: ${effects.map(describeSend).join("; ") || "nothing"})`);
  }
  for (const message of effects) {
    if (!wanted || !matchesSend(wanted, message)) failures.push(`unexpected ${describeSend(message)}`);
  }
  for (const type of new Set(effects.map((message) => message.type))) {
    const count = effects.filter((message) => message.type === type).length;
    if (count > 1) failures.push(`${type} sent ${count} times in one turn`);
  }

  const extra = expect.check?.(outcome);
  if (extra) failures.push(extra);

  if (lang === "pt-PT") {
    const texts = [outcome.speech, ...visibleTexts(outcome.tree)].join("\n");
    for (const marker of brazilianMarkersIn(texts)) failures.push(`pt-BR marker: ${marker}`);
  }
  return failures;
};
