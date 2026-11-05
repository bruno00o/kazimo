import { describe, expect, test } from "bun:test";
import type { DialEvent, KioskState } from "@kazimo/shared";
import { type DialContext, dialIntentFor, dialLabelsFor } from "./dial";
import { stringsFor } from "./i18n";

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
  ...extra,
});

const pt = stringsFor("pt-PT");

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

describe("call states keep their buttons", () => {
  test("ringing: green answers, magenta declines", () => {
    expect(dialIntentFor(GREEN, at("incoming-call", { unread: 3 }))).toEqual({ kind: "answer" });
    expect(dialIntentFor(MAGENTA, at("incoming-call"))).toEqual({ kind: "decline" });
  });

  test("in a call: magenta hangs up, green does nothing", () => {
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

  test("the magenta label says stop in every language", () => {
    const expected: Record<string, string> = { en: "Stop", fr: "Arrêter", es: "Detener", "pt-PT": "Parar" };
    for (const [lang, label] of Object.entries(expected)) {
      const [, magenta] = dialLabelsFor(
        { mode: "assistant", unread: 0, focusedName: null, voicePlaying: true },
        stringsFor(lang),
      );
      expect(magenta).toBe(label);
    }
  });

  test("the call labels stay during a voice", () => {
    expect(dialLabelsFor({ mode: "in-call", unread: 0, focusedName: null, voicePlaying: true }, pt)).toEqual([
      "",
      "Desligar",
    ]);
  });
});

describe("dial labels", () => {
  const labels = (mode: KioskState["kind"], unread = 0, focusedName: string | null = null) =>
    dialLabelsFor({ mode, unread, focusedName, voicePlaying: false }, pt);

  test("faces name the person green would call", () => {
    expect(labels("faces", 0, "Maria")).toEqual(["Ligar Maria", "Voltar"]);
  });

  test("idle offers the unread only when there is one", () => {
    expect(labels("idle", 2)).toEqual(["Ver mensagem", ""]);
    expect(labels("idle")).toEqual(["", ""]);
  });

  test("a message offers the next one while some remain", () => {
    expect(labels("message", 1)).toEqual(["Mensagem seguinte", "Voltar"]);
    expect(labels("message")).toEqual(["", "Voltar"]);
  });

  test("call labels are unchanged", () => {
    expect(labels("incoming-call")).toEqual(["Atender", "Recusar"]);
    expect(labels("in-call")).toEqual(["", "Desligar"]);
    expect(labels("assistant")).toEqual(["", ""]);
  });

  test("labels never exceed what the Dial accepts", () => {
    const [green] = dialLabelsFor(
      { mode: "faces", unread: 0, focusedName: "Maria da Conceição Albuquerque", voicePlaying: false },
      pt,
    );
    expect([...green].length).toBe(24);
    expect(green.startsWith("Ligar Maria")).toBe(true);
  });

  test("every language fills the name in", () => {
    for (const lang of ["en", "fr", "es", "pt-PT"]) {
      const [green] = dialLabelsFor(
        { mode: "faces", unread: 0, focusedName: "Rui", voicePlaying: false },
        stringsFor(lang),
      );
      expect(green).toContain("Rui");
      expect(green).not.toContain("{name}");
    }
  });
});
