import { describe, expect, test } from "bun:test";
import {
  type DialCapability,
  type DialEvent,
  dialLabelsCommand,
  type KioskState,
  PERSON_TINTS,
  type Person,
  type PersonTint,
  tonesOf,
} from "@kazimo/shared";
import { type DialContext, dialIntentFor, dialLabelsFor, PRESS_GRACE_MS } from "./dial";
import { type Strings, stringsFor } from "./i18n";

const WHEEL_UP: DialEvent = { t: "wheel", d: 1 };
const WHEEL_DOWN: DialEvent = { t: "wheel", d: -1 };
const GREEN: DialEvent = { t: "button", b: "green", k: "press" };
const MAGENTA: DialEvent = { t: "button", b: "magenta", k: "press" };
const GREEN_RELEASE: DialEvent = { t: "button", b: "green", k: "release" };

const at = (mode: KioskState["kind"], extra: Partial<DialContext> = {}): DialContext => ({
  mode,
  unread: 0,
  hasFaces: true,
  voicePlaying: false,
  shownForMs: 60_000,
  ...extra,
});

const pt = stringsFor("pt-PT");
const LANGS = ["en", "fr", "es", "pt-PT"];

const TINTS: Record<string, PersonTint> = { Ana: "violeta", Tiago: "tijolo" };
const DEFAULT_TINT: PersonTint = "petroleo";
const LIGHT = tonesOf(DEFAULT_TINT).light;

const person = (displayName: string): Person => ({
  userId: `@${displayName.toLowerCase().replace(/\W/g, "")}:example.org`,
  displayName,
  avatarUrl: null,
  tint: TINTS[displayName] ?? DEFAULT_TINT,
});

const screens = {
  idle: (): KioskState => ({ kind: "idle", photo: null }),
  faces: (names: string[], focused = 0): KioskState => ({
    kind: "faces",
    people: names.map(person),
    focused,
  }),
  ringing: (name: string): KioskState => ({ kind: "incoming-call", caller: person(name) }),
  inCall: (name: string): KioskState => ({ kind: "in-call", caller: person(name) }),
  message: (): KioskState => ({ kind: "message", from: person("Rui"), text: "Olá" }),
  assistant: (): KioskState => ({ kind: "assistant", tree: { kind: "text", text: "Sol" } }),
  degraded: (): KioskState => ({ kind: "degraded" }),
};

const labelsOn = (
  state: KioskState,
  { unread = 0, voicePlaying = false }: { unread?: number; voicePlaying?: boolean } = {},
  strings: Strings = pt,
) => dialLabelsFor({ state, unread, voicePlaying }, strings);

describe("wheel", () => {
  test("turning either way from idle enters the faces", () => {
    expect(dialIntentFor(WHEEL_UP, at("idle"))).toEqual({ kind: "enter-faces" });
    expect(dialIntentFor(WHEEL_DOWN, at("idle"))).toEqual({ kind: "enter-faces" });
  });

  test("without anyone to show, the wheel does nothing", () => {
    expect(dialIntentFor(WHEEL_UP, at("idle", { hasFaces: false }))).toEqual({ kind: "none" });
  });

  test("in faces one detent is one face, in its direction", () => {
    expect(dialIntentFor(WHEEL_UP, at("faces"))).toEqual({ kind: "move-face", step: 1 });
    expect(dialIntentFor(WHEEL_DOWN, at("faces"))).toEqual({ kind: "move-face", step: -1 });
  });

  test("a message or an answer on screen gives way to the faces", () => {
    expect(dialIntentFor(WHEEL_UP, at("message"))).toEqual({ kind: "enter-faces" });
    expect(dialIntentFor(WHEEL_UP, at("assistant"))).toEqual({ kind: "enter-faces" });
  });

  test("the wheel never touches a call or the degraded screen", () => {
    for (const mode of ["incoming-call", "in-call", "degraded"] as const) {
      expect(dialIntentFor(WHEEL_UP, at(mode))).toEqual({ kind: "none" });
    }
  });
});

describe("buttons in faces", () => {
  test("green calls the person on screen, magenta goes back to the frame", () => {
    expect(dialIntentFor(GREEN, at("faces"))).toEqual({ kind: "call-face" });
    expect(dialIntentFor(MAGENTA, at("faces"))).toEqual({ kind: "back-to-idle" });
  });

  test("releases are ignored", () => {
    expect(dialIntentFor(GREEN_RELEASE, at("faces"))).toEqual({ kind: "none" });
  });
});

describe("unread walk", () => {
  test("green in idle shows the first unread only when there is one", () => {
    expect(dialIntentFor(GREEN, at("idle", { unread: 2 }))).toEqual({ kind: "show-unread" });
    expect(dialIntentFor(GREEN, at("idle"))).toEqual({ kind: "none" });
    expect(dialIntentFor(MAGENTA, at("idle", { unread: 2 }))).toEqual({ kind: "none" });
  });

  test("green on a message shows the next unread, magenta goes back", () => {
    expect(dialIntentFor(GREEN, at("message", { unread: 1 }))).toEqual({ kind: "show-unread" });
    expect(dialIntentFor(GREEN, at("message"))).toEqual({ kind: "none" });
    expect(dialIntentFor(MAGENTA, at("message"))).toEqual({ kind: "back-to-idle" });
  });
});

describe("a message that has just arrived", () => {
  test("green waits until it could be seen before going to the next one", () => {
    const early = { unread: 1, shownForMs: PRESS_GRACE_MS - 1 };
    expect(dialIntentFor(GREEN, at("message", early))).toEqual({ kind: "none" });
    expect(dialIntentFor(MAGENTA, at("message", early))).toEqual({ kind: "back-to-idle" });
  });
});

describe("call states keep their buttons", () => {
  test("ringing: green answers, magenta declines", () => {
    expect(dialIntentFor(GREEN, at("incoming-call", { unread: 3 }))).toEqual({ kind: "answer" });
    expect(dialIntentFor(MAGENTA, at("incoming-call"))).toEqual({ kind: "decline" });
  });

  test("magenta pressed as the call arrives was meant for the screen before", () => {
    const early = { shownForMs: PRESS_GRACE_MS - 1 };
    expect(dialIntentFor(MAGENTA, at("incoming-call", early))).toEqual({ kind: "none" });
    expect(dialIntentFor(MAGENTA, at("incoming-call", { ...early, voicePlaying: true }))).toEqual({
      kind: "stop-voice",
    });
    expect(dialIntentFor(GREEN, at("incoming-call", early))).toEqual({ kind: "answer" });
    expect(dialIntentFor(MAGENTA, at("incoming-call", { shownForMs: PRESS_GRACE_MS }))).toEqual({
      kind: "decline",
    });
  });

  test("in a call: magenta hangs up, even at once, green does nothing", () => {
    expect(dialIntentFor(MAGENTA, at("in-call", { shownForMs: 0 }))).toEqual({ kind: "hang-up" });
    expect(dialIntentFor(MAGENTA, at("in-call"))).toEqual({ kind: "hang-up" });
    expect(dialIntentFor(GREEN, at("in-call", { unread: 3 }))).toEqual({ kind: "none" });
  });
});

describe("a voice is playing", () => {
  test("magenta stops it outside calls, whatever the screen", () => {
    for (const mode of ["idle", "message", "assistant", "faces", "degraded"] as const) {
      expect(dialIntentFor(MAGENTA, at(mode, { voicePlaying: true }))).toEqual({ kind: "stop-voice" });
    }
  });

  test("magenta keeps its call meaning", () => {
    expect(dialIntentFor(MAGENTA, at("incoming-call", { voicePlaying: true }))).toEqual({ kind: "decline" });
    expect(dialIntentFor(MAGENTA, at("in-call", { voicePlaying: true }))).toEqual({ kind: "hang-up" });
  });

  test("green keeps its meaning", () => {
    expect(dialIntentFor(GREEN, at("faces", { voicePlaying: true }))).toEqual({ kind: "call-face" });
    expect(dialIntentFor(GREEN, at("idle", { voicePlaying: true, unread: 1 }))).toEqual({
      kind: "show-unread",
    });
  });

  test("the magenta label says stop in every language, with the stop icon", () => {
    const expected: Record<string, string> = { en: "Stop", fr: "Arrêter", es: "Detener", "pt-PT": "Parar" };
    for (const [lang, label] of Object.entries(expected)) {
      const { plain, rich } = labelsOn(screens.assistant(), { voicePlaying: true }, stringsFor(lang));
      expect(plain).toEqual({ green: "", magenta: label });
      expect(rich).toEqual({ green: "", magenta: label, mi: "stop" });
    }
  });

  test("in faces the voice takes magenta, green still calls the person", () => {
    expect(labelsOn(screens.faces(["Rui", "Maria"], 1), { voicePlaying: true }).rich).toEqual({
      green: "Ligar",
      magenta: "Parar",
      title: "Maria",
      at: 2,
      of: 2,
      gi: "call",
      mi: "stop",
      tint: LIGHT,
    });
  });

  test("the call labels stay during a voice", () => {
    const { plain, rich } = labelsOn(screens.inCall("João"), { voicePlaying: true });
    expect(plain).toEqual({ green: "", magenta: "Desligar" });
    expect(rich).toEqual({ green: "", magenta: "Desligar", title: "João", mi: "hangup", tint: LIGHT });
  });
});

describe("plain labels, for a Dial without the extension", () => {
  test("faces name the person green would call", () => {
    expect(labelsOn(screens.faces(["Maria"])).plain).toEqual({ green: "Ligar Maria", magenta: "Voltar" });
  });

  test("idle offers the unread only when there is one", () => {
    expect(labelsOn(screens.idle(), { unread: 2 }).plain).toEqual({ green: "Ver mensagem", magenta: "" });
    expect(labelsOn(screens.idle()).plain).toEqual({ green: "", magenta: "" });
  });

  test("a message offers the next one while some remain", () => {
    expect(labelsOn(screens.message(), { unread: 1 }).plain).toEqual({
      green: "Seguinte",
      magenta: "Voltar",
    });
    expect(labelsOn(screens.message()).plain).toEqual({ green: "", magenta: "Voltar" });
  });

  test("call labels are unchanged", () => {
    expect(labelsOn(screens.ringing("João")).plain).toEqual({ green: "Atender", magenta: "Recusar" });
    expect(labelsOn(screens.inCall("João")).plain).toEqual({ green: "", magenta: "Desligar" });
    expect(labelsOn(screens.assistant()).plain).toEqual({ green: "", magenta: "" });
  });

  test("labels never exceed what the Dial accepts", () => {
    const { green } = labelsOn(screens.faces(["Maria da Conceição Albuquerque"])).plain;
    expect([...green].length).toBe(24);
    expect(green.startsWith("Ligar Maria")).toBe(true);
  });

  test("every language fills the name in", () => {
    for (const lang of LANGS) {
      const { green } = labelsOn(screens.faces(["Rui"]), {}, stringsFor(lang)).plain;
      expect(green).toContain("Rui");
      expect(green).not.toContain("{name}");
    }
  });
});

describe("rich labels, for a Dial that shows a title", () => {
  test("faces put the focused name in the title, its place among the faces, and a short call", () => {
    expect(labelsOn(screens.faces(["Rui", "Maria", "Ana"], 1)).rich).toEqual({
      green: "Ligar",
      magenta: "Voltar",
      title: "Maria",
      at: 2,
      of: 3,
      gi: "call",
      mi: "back",
      tint: LIGHT,
    });
  });

  test("the short call is a plain verb in every language", () => {
    const expected: Record<string, string> = { en: "Call", fr: "Appeler", es: "Llamar", "pt-PT": "Ligar" };
    for (const [lang, verb] of Object.entries(expected)) {
      const { green, title } = labelsOn(screens.faces(["Rui"]), {}, stringsFor(lang)).rich;
      expect(green).toBe(verb);
      expect(title).toBe("Rui");
    }
  });

  test("faces without anyone focused only offer to go back", () => {
    expect(labelsOn(screens.faces([])).rich).toEqual({ green: "", magenta: "Voltar", mi: "back" });
  });

  test("a ringing call and a call in progress name the caller", () => {
    expect(labelsOn(screens.ringing("João")).rich).toEqual({
      green: "Atender",
      magenta: "Recusar",
      title: "João",
      gi: "call",
      mi: "hangup",
      tint: LIGHT,
    });
    expect(labelsOn(screens.inCall("João")).rich).toEqual({
      green: "",
      magenta: "Desligar",
      title: "João",
      mi: "hangup",
      tint: LIGHT,
    });
  });

  test("the unread walk has icons but no title", () => {
    expect(labelsOn(screens.idle(), { unread: 2 }).rich).toEqual({
      green: "Ver mensagem",
      magenta: "",
      gi: "message",
    });
    expect(labelsOn(screens.message(), { unread: 1 }).rich).toEqual({
      green: "Seguinte",
      magenta: "Voltar",
      gi: "next",
      mi: "back",
    });
    expect(labelsOn(screens.message()).rich).toEqual({ green: "", magenta: "Voltar", mi: "back" });
  });

  test("an empty label never carries an icon", () => {
    for (const state of [screens.idle(), screens.assistant(), screens.degraded()]) {
      expect(labelsOn(state).rich).toEqual({ green: "", magenta: "" });
    }
  });

  test("the title is cut to what the Dial accepts", () => {
    const { title } = labelsOn(screens.ringing("Maria da Conceição Albuquerque")).rich;
    expect([...(title ?? "")].length).toBe(24);
    expect(title?.startsWith("Maria da Conceição")).toBe(true);
  });

  test("every language gives the same title, position and icons", () => {
    for (const lang of LANGS) {
      const { rich } = labelsOn(screens.faces(["Rui", "Ana"], 1), { voicePlaying: true }, stringsFor(lang));
      expect(rich).toMatchObject({ title: "Ana", at: 2, of: 2, gi: "call", mi: "stop" });
    }
  });
});

describe("the person colour", () => {
  test("follows the focused face, as the light tone of its tint", () => {
    expect(labelsOn(screens.faces(["Rui", "Ana"], 1)).rich.tint).toBe(tonesOf("violeta").light);
    expect(labelsOn(screens.faces(["Rui", "Ana"], 0)).rich.tint).toBe(LIGHT);
  });

  test("colours the caller while ringing and during the call", () => {
    expect(labelsOn(screens.ringing("Tiago")).rich.tint).toBe(tonesOf("tijolo").light);
    expect(labelsOn(screens.inCall("Tiago")).rich.tint).toBe(tonesOf("tijolo").light);
  });

  test("stays out of the plain labels and of screens without a name", () => {
    expect(labelsOn(screens.ringing("Tiago")).plain).not.toHaveProperty("tint");
    expect(labelsOn(screens.message(), { unread: 1 }).rich).not.toHaveProperty("tint");
    expect(labelsOn(screens.faces([])).rich).not.toHaveProperty("tint");
  });

  test("every person tint survives the trip to a Dial that shows colours", () => {
    const caps = new Set<DialCapability>(["title", "icons", "tint"]);
    for (const tint of PERSON_TINTS) {
      const state: KioskState = { kind: "incoming-call", caller: { ...person("Rui"), tint } };
      expect(dialLabelsCommand(labelsOn(state), caps)).toMatchObject({
        title: "Rui",
        tint: tonesOf(tint).light,
      });
    }
  });
});
