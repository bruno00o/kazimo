import {
  DIAL_CAPABILITIES,
  type DialCapability,
  dialLabelsCommand,
  type KioskState,
  type Person,
  type PersonTint,
  tonesOf,
} from "@kazimo/shared";
import { type DialLabelContext, dialLabelsFor } from "../../../packages/kiosk/src/dial";
import type { Strings } from "../../../packages/kiosk/src/i18n";
import type { ListenState } from "../src/protocol";
import type { SunLook } from "../src/sun";

export type Style = "parity" | "rows" | "pills" | "icons";

export interface StateSpec {
  slug: string;
  caption: string;
  modes: string;
  context: DialLabelContext;
}

export type Ground = "marinha" | "night";

export interface Scene {
  id: string;
  group: string;
  lang: string;
  style: Style;
  caption: string;
  modes: string;
  line: string;
  ground?: Ground;
  listen?: { s: ListenState; sun: SunLook };
  volume?: { v: number; max: number };
  cover?: "logo" | "dark";
}

export interface Relative {
  readonly name: string;
  readonly cor: PersonTint;
  readonly tint: string;
}

const relative = (name: string, cor: PersonTint): Relative => ({ name, cor, tint: tonesOf(cor).light });

export const PEOPLE: readonly Relative[] = [
  relative("Inês", "petroleo"),
  relative("Rui", "ambar"),
  relative("Maria do Carmo", "violeta"),
  relative("Tiago", "mimosa"),
  relative("João", "tijolo"),
  relative("Ana", "cortica"),
];

const ANONYMOUS_TINT: PersonTint = "petroleo";

export const withTint = (line: string): string => {
  const command = JSON.parse(line) as { title?: string };
  const tint = PEOPLE.find((person) => person.name === command.title)?.tint;
  return tint ? JSON.stringify({ ...command, tint }) : line;
};

export const PERSON = "João";
const LONG_PERSON = "Maria do Carmo";
const FACES_COUNT = 5;

const ALL_CAPS: ReadonlySet<DialCapability> = new Set(DIAL_CAPABILITIES);
const NO_CAPS: ReadonlySet<DialCapability> = new Set();

const person = (displayName: string): Person => ({
  userId: `@${displayName.toLowerCase().replace(/\W/g, "")}:example.org`,
  displayName,
  avatarUrl: null,
  tint: PEOPLE.find((entry) => entry.name === displayName)?.cor ?? ANONYMOUS_TINT,
});

const faces = (name: string | null, at: number): KioskState => ({
  kind: "faces",
  people: name ? Array.from({ length: FACES_COUNT }, (_, index) => person(index === at - 1 ? name : `Pessoa ${index + 1}`)) : [],
  focused: name ? at - 1 : 0,
});

export const IDLE: KioskState = { kind: "idle", photo: null };
export const MESSAGE: KioskState = { kind: "message", from: person(PERSON), text: "Olá" };
const ASSISTANT: KioskState = { kind: "assistant", tree: { kind: "text", text: "Sol" } };
const RINGING: KioskState = { kind: "incoming-call", caller: person(PERSON) };
const IN_CALL: KioskState = { kind: "in-call", caller: person(PERSON) };

const context = (state: KioskState, unread: number, voicePlaying: boolean): DialLabelContext => ({ state, unread, voicePlaying });

export const familyFaces = (focused: number): KioskState => ({ kind: "faces", people: PEOPLE.map((entry) => person(entry.name)), focused });

export const ringing = (name: string): KioskState => ({ kind: "incoming-call", caller: person(name) });

export const inCall = (name: string): KioskState => ({ kind: "in-call", caller: person(name) });

export const stateLine = (state: KioskState, strings: Strings, unread = 0, voicePlaying = false) =>
  withTint(JSON.stringify(dialLabelsCommand(dialLabelsFor(context(state, unread, voicePlaying), strings), ALL_CAPS)));

export const STATES: StateSpec[] = [
  { slug: "repos", caption: "Repos, assistant ou dégradé", modes: "idle (0 non lu), assistant, degraded", context: context(IDLE, 0, false) },
  { slug: "repos-non-lu", caption: "Repos avec non lus", modes: "idle (non lus)", context: context(IDLE, 2, false) },
  { slug: "repos-annonce", caption: "Repos, annonce à voix haute", modes: "idle (non lus, voix)", context: context(IDLE, 1, true) },
  { slug: "appel-entrant", caption: "Appel entrant", modes: "incoming-call", context: context(RINGING, 0, false) },
  { slug: "appel-en-cours", caption: "Appel en cours", modes: "in-call", context: context(IN_CALL, 0, false) },
  { slug: "visages", caption: "Visages, un nom", modes: "faces", context: context(faces(PERSON, 2), 0, false) },
  { slug: "visages-nom-long", caption: "Visages, nom long", modes: "faces", context: context(faces(LONG_PERSON, 4), 0, false) },
  { slug: "visages-voix", caption: "Visages pendant que la voix parle", modes: "faces (voix)", context: context(faces(PERSON, 2), 0, true) },
  { slug: "visages-sans-nom", caption: "Visages sans nom focalisé", modes: "faces (aucun)", context: context(faces(null, 0), 0, false) },
  { slug: "message", caption: "Message, d'autres non lus", modes: "message (non lus)", context: context(MESSAGE, 2, false) },
  { slug: "message-dernier", caption: "Message, plus de non lu", modes: "message (0 non lu)", context: context(MESSAGE, 0, false) },
  { slug: "message-voix", caption: "Message lu à voix haute", modes: "message (non lus, voix)", context: context(MESSAGE, 1, true) },
  { slug: "assistant-voix", caption: "Réponse de l'assistant à voix haute", modes: "assistant (voix)", context: context(ASSISTANT, 0, true) },
];

export const labelsLine = (spec: StateSpec, strings: Strings, proposal: boolean) =>
  JSON.stringify(dialLabelsCommand(dialLabelsFor(spec.context, strings), proposal ? ALL_CAPS : NO_CAPS));
