import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringsFor } from "../../../packages/kiosk/src/i18n";
import type { ListenState } from "../src/protocol";
import { sunAfter } from "../src/sun";
import {
  familyFaces,
  type Ground,
  IDLE,
  inCall,
  labelsLine,
  MESSAGE,
  PEOPLE,
  PERSON,
  ringing,
  type Scene,
  STATES,
  type Style,
  stateLine,
  withTint,
} from "./states";

interface Cue {
  readonly at: number;
  readonly line?: string;
  readonly wheel?: 1 | -1;
  readonly button?: "green" | "magenta";
}

interface Animation {
  readonly id: string;
  readonly caption: string;
  readonly style: Style;
  readonly every: number;
  readonly from: number;
  readonly until: number;
  readonly strip: { readonly from: number; readonly until: number; readonly every: number };
  readonly cues: readonly Cue[];
}

const scenes: Scene[] = [];

const addStates = (style: Style, lang: string, proposal: boolean, group: string) => {
  const strings = stringsFor(lang);
  STATES.forEach((spec, index) => {
    const number = String(index + 1).padStart(2, "0");
    scenes.push({
      id: `${group}-${lang}-${number}-${spec.slug}`,
      group,
      lang,
      style,
      caption: spec.caption,
      modes: spec.modes,
      line: labelsLine(spec, strings, proposal),
    });
  });
};

addStates("parity", "pt", false, "parity");
addStates("parity", "fr", false, "parity");
addStates("pills", "pt", false, "pills-actuel");
for (const style of ["rows", "pills", "icons"] as const) addStates(style, "pt", true, style);
addStates("pills", "fr", true, "pills");

const pt = stringsFor("pt");
const idleUnread = JSON.stringify({ t: "labels", green: pt.dialShowMessage, magenta: "", gi: "message" });
const empty = JSON.stringify({ t: "labels", green: "", magenta: "" });
const speaking = JSON.stringify({ t: "labels", green: "", magenta: pt.dialStop, mi: "stop" });
const PING = JSON.stringify({ t: "ping" });
const manyFaces = JSON.stringify({ t: "labels", green: pt.dialCallShort, magenta: pt.dialBack, title: PERSON, at: 7, of: 12, gi: "call", mi: "back" });

const SUN_STEP_MS = 4000;
const sunAt = (states: readonly ListenState[], seconds: number) => ({
  s: states[states.length - 1],
  sun: sunAfter(states, seconds, SUN_STEP_MS),
});

const EXTRAS: Omit<Scene, "id" | "group" | "lang" | "style">[] = [
  { caption: "Réveil : le soleil se lève", modes: "listen wait (0,7 s)", line: empty, listen: sunAt(["wait"], 0.7) },
  { caption: "Écoute : le halo respire", modes: "listen wait (2,4 s)", line: empty, listen: sunAt(["wait"], 2.4) },
  { caption: "Réflexion : le soleil monte une fois", modes: "listen think", line: empty, listen: sunAt(["wait", "hear", "think"], 1.6) },
  { caption: "Réponse : le soleil s'éclaire, Stop reste l'action", modes: "listen speak", line: speaking, listen: sunAt(["wait", "hear", "think", "speak"], 1.2) },
  { caption: "Écoute avec un non lu : l'arc vert s'efface", modes: "listen wait + idle (non lus)", line: idleUnread, listen: sunAt(["wait"], 2.4) },
  { caption: "Volume 3 sur 10 pendant la voix", modes: "volume 3/10", line: speaking, volume: { v: 3, max: 10 } },
  { caption: "Volume 8 sur 10", modes: "volume 8/10", line: speaking, volume: { v: 8, max: 10 } },
  { caption: "Volume coupé", modes: "volume 0/10", line: speaking, volume: { v: 0, max: 10 } },
  { caption: "Visages : 7e sur 12", modes: "faces (12 visages)", line: manyFaces },
];

for (const style of ["rows", "pills", "icons"] as const) {
  EXTRAS.forEach((extra, index) => {
    const number = String(index + 1).padStart(2, "0");
    scenes.push({ ...extra, id: `extra-${style}-pt-${number}`, group: `extra-${style}`, lang: "pt", style });
  });
}

const GROUNDS: readonly Ground[] = ["marinha", "night"];

for (const ground of GROUNDS) {
  STATES.forEach((spec, index) => {
    const number = String(index + 1).padStart(2, "0");
    scenes.push({
      id: `marinha-${ground}-${number}-${spec.slug}`,
      group: `marinha-${ground}`,
      lang: "pt",
      style: "rows",
      caption: spec.caption,
      modes: spec.modes,
      line: withTint(labelsLine(spec, pt, true)),
      ground,
    });
  });
  EXTRAS.forEach((extra, index) => {
    const number = String(index + 1).padStart(2, "0");
    scenes.push({ ...extra, line: withTint(extra.line), id: `marinha-${ground}-extra-${number}`, group: `marinha-${ground}-extra`, lang: "pt", style: "rows", ground });
  });
  PEOPLE.forEach((person, index) => {
    scenes.push({
      id: `marinha-${ground}-proche-${index + 1}`,
      group: `marinha-${ground}-proches`,
      lang: "pt",
      style: "rows",
      caption: person.name,
      modes: `${person.cor} ${person.tint}`,
      line: stateLine(familyFaces(index), pt),
      ground,
    });
  });
}

const face = (index: number) => stateLine(familyFaces(index), pt);

const ROBUSTNESS: Omit<Scene, "group" | "lang" | "style">[] = [
  { id: "robustesse-demarrage", caption: "Démarrage, avant les premiers libellés", modes: "logo Listening k", line: empty, cover: "logo" },
  { id: "robustesse-silence", caption: "Démon muet depuis 6 s : écran vidé", modes: "silence", line: empty },
  { id: "robustesse-nuit", caption: "Écran principal éteint : Dial noir", modes: "screen off", line: idleUnread, cover: "dark" },
];

for (const scene of ROBUSTNESS) scenes.push({ ...scene, group: "robustesse", lang: "pt", style: "rows" });

const screenLine = (on: boolean) => JSON.stringify({ t: "screen", on });
const ANIMATIONS: Animation[] = [
  {
    id: "glissement",
    caption: "Molette : un cran, un visage (le nom glisse, le point suit)",
    style: "rows",
    every: 20,
    from: 400,
    until: 3000,
    strip: { from: 500, until: 720, every: 20 },
    cues: [
      { at: 0, line: face(4) },
      { at: 500, wheel: -1 },
      { at: 520, line: face(3) },
      { at: 1100, wheel: -1 },
      { at: 1120, line: face(2) },
      { at: 1700, wheel: 1 },
      { at: 1720, line: face(3) },
      { at: 2300, wheel: 1 },
      { at: 2320, line: face(4) },
      { at: 2380, wheel: 1 },
      { at: 2400, line: face(5) },
      { at: 2440, wheel: -1 },
      { at: 2460, line: face(4) },
    ],
  },
  {
    id: "soleil",
    caption: "Voix : le soleil se lève, respire, monte une fois, s'éclaire pendant la réponse, puis se couche",
    style: "rows",
    every: 40,
    from: 200,
    until: 11600,
    strip: { from: 400, until: 11200, every: 400 },
    cues: [
      { at: 0, line: idleUnread },
      { at: 400, line: '{"t":"listen","s":"wait","ms":6000}' },
      { at: 2000, line: PING },
      { at: 2800, line: '{"t":"listen","s":"hear"}' },
      { at: 3800, line: '{"t":"listen","s":"think"}' },
      { at: 4000, line: PING },
      { at: 5400, line: speaking },
      { at: 5400, line: '{"t":"listen","s":"speak"}' },
      { at: 6000, line: PING },
      { at: 8000, line: PING },
      { at: 8200, line: idleUnread },
      { at: 8200, line: '{"t":"listen","s":"off"}' },
      { at: 10000, line: PING },
    ],
  },
  {
    id: "souffle",
    caption: "Appel entrant : l'arc vert respire sur 2,6 s, un appui le ramène au plein",
    style: "rows",
    every: 40,
    from: 200,
    until: 6200,
    strip: { from: 300, until: 2900, every: 200 },
    cues: [
      { at: 0, line: idleUnread },
      { at: 300, line: stateLine(ringing("João"), pt) },
      { at: 5500, button: "green" },
      { at: 5520, line: stateLine(inCall("João"), pt) },
    ],
  },
  {
    id: "fondu",
    caption: "Changement d'état : fondu de 200 ms au lieu d'une bascule",
    style: "rows",
    every: 20,
    from: 300,
    until: 2400,
    strip: { from: 600, until: 840, every: 20 },
    cues: [
      { at: 0, line: stateLine(IDLE, pt, 2) },
      { at: 600, button: "green" },
      { at: 620, line: stateLine(MESSAGE, pt, 2) },
      { at: 1200, line: stateLine(MESSAGE, pt, 2, true) },
      { at: 1800, button: "magenta" },
      { at: 1820, line: stateLine(IDLE, pt, 0) },
    ],
  },
];

const CHECKS: Animation[] = [
  {
    id: "demarrage",
    caption: "Démarrage : le logo tient jusqu'aux premiers libellés du démon",
    style: "rows",
    every: 40,
    from: 0,
    until: 1800,
    strip: { from: 0, until: 1600, every: 200 },
    cues: [{ at: 1200, line: stateLine(IDLE, pt, 2) }],
  },
  {
    id: "silence",
    caption: "Démon mort pendant une sonnerie : 6 s sans ligne, le Dial se vide, puis reprend",
    style: "rows",
    every: 40,
    from: 9000,
    until: 12800,
    strip: { from: 9600, until: 10400, every: 80 },
    cues: [
      { at: 0, line: stateLine(ringing("João"), pt) },
      { at: 2000, line: PING },
      { at: 4000, line: PING },
      { at: 12000, line: stateLine(IDLE, pt, 2) },
    ],
  },
  {
    id: "nuit",
    caption: "Nuit : écran éteint, la molette rallume l'écran principal et le Dial",
    style: "rows",
    every: 40,
    from: 0,
    until: 2400,
    strip: { from: 600, until: 2000, every: 200 },
    cues: [
      { at: 0, line: stateLine(IDLE, pt, 2) },
      { at: 800, line: screenLine(false) },
      { at: 1600, wheel: -1 },
      { at: 1620, line: face(2) },
      { at: 1620, line: screenLine(true) },
    ],
  },
];

const out = process.argv[2];
mkdirSync(out, { recursive: true });
mkdirSync(join(out, "..", "meta"), { recursive: true });
writeFileSync(join(out, "..", "meta", "scenes.json"), `${JSON.stringify(scenes, null, 2)}\n`);
writeFileSync(join(out, "..", "meta", "animations.json"), `${JSON.stringify(ANIMATIONS, null, 2)}\n`);
writeFileSync(join(out, "..", "meta", "checks.json"), `${JSON.stringify(CHECKS, null, 2)}\n`);
writeFileSync(
  join(out, "scenes.ts"),
  `export interface Scene {
  readonly id: string;
  readonly style: string;
  readonly line: string;
  readonly ground?: string;
  readonly listen?: {
    readonly s: string;
    readonly sun: { readonly rise: number; readonly lift: number; readonly haloScale: number; readonly halo: number; readonly glow: number };
  };
  readonly volume?: { readonly v: number; readonly max: number };
  readonly cover?: "logo" | "dark";
}

export interface Cue {
  readonly at: number;
  readonly line?: string;
  readonly wheel?: 1 | -1;
  readonly button?: "green" | "magenta";
}

export interface Animation {
  readonly id: string;
  readonly style: string;
  readonly every: number;
  readonly from: number;
  readonly until: number;
  readonly cues: readonly Cue[];
}

export const SCENES: readonly Scene[] = ${JSON.stringify(
    scenes.map(({ id, style, line, ground, listen, volume, cover }) => ({ id, style, line, ground, listen, volume, cover })),
    null,
    2,
  )};

export const ANIMATIONS: readonly Animation[] = ${JSON.stringify(
    ANIMATIONS.map(({ id, style, every, from, until, cues }) => ({ id, style, every, from, until, cues })),
    null,
    2,
  )};

export const CHECKS: readonly Animation[] = ${JSON.stringify(
    CHECKS.map(({ id, style, every, from, until, cues }) => ({ id, style, every, from, until, cues })),
    null,
    2,
  )};
`,
);
console.log(`${scenes.length} scenes, ${ANIMATIONS.length} animations, ${CHECKS.length} checks`);
