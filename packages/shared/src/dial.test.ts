/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
  DIAL_CAPABILITIES,
  type DialCapability,
  type DialCommand,
  type DialLabelSet,
  dialLabelsCommand,
  dialScreenCommand,
  encodeDialCommand,
  isDialTint,
  parseDialEvent,
} from "./dial";

describe("parseDialEvent", () => {
  test("reads every upstream message", () => {
    expect(parseDialEvent('{"t":"hello","fw":"1.0.0"}')).toEqual({ t: "hello", fw: "1.0.0" });
    expect(parseDialEvent('{"t":"wheel","d":1}')).toEqual({ t: "wheel", d: 1 });
    expect(parseDialEvent('{"t":"wheel","d":-1}')).toEqual({ t: "wheel", d: -1 });
    expect(parseDialEvent('{"t":"button","b":"green","k":"press"}')).toEqual({
      t: "button",
      b: "green",
      k: "press",
    });
    expect(parseDialEvent('{"t":"button","b":"magenta","k":"release"}')).toEqual({
      t: "button",
      b: "magenta",
      k: "release",
    });
    expect(parseDialEvent('{"t":"maintenance"}')).toEqual({ t: "maintenance" });
    expect(parseDialEvent('{"t":"pong"}')).toEqual({ t: "pong" });
  });

  test("tolerates carriage returns and surrounding spaces", () => {
    expect(parseDialEvent('  {"t":"pong"}\r')).toEqual({ t: "pong" });
  });

  test("ignores boot noise, malformed lines and unknown types", () => {
    expect(parseDialEvent("")).toBeNull();
    expect(parseDialEvent("ets Jul 29 2019 12:21:46")).toBeNull();
    expect(parseDialEvent('{"t":"wheel"')).toBeNull();
    expect(parseDialEvent("[1,2,3]")).toBeNull();
    expect(parseDialEvent('{"t":"screensaver"}')).toBeNull();
  });

  test("a hello may announce what the firmware can show", () => {
    expect(parseDialEvent('{"t":"hello","fw":"2.0.0","caps":["title","icons","listen","volume"]}')).toEqual({
      t: "hello",
      fw: "2.0.0",
      caps: ["title", "icons", "listen", "volume"],
    });
  });

  test("unknown capabilities are dropped and a malformed list counts as none", () => {
    expect(parseDialEvent('{"t":"hello","fw":"3.0","caps":["title","hologram",7]}')).toEqual({
      t: "hello",
      fw: "3.0",
      caps: ["title"],
    });
    expect(parseDialEvent('{"t":"hello","fw":"3.0","caps":"title"}')).toEqual({ t: "hello", fw: "3.0" });
  });

  test("the person colour and the night screen are known capabilities", () => {
    expect(parseDialEvent('{"t":"hello","fw":"2.2.0","caps":["title","tint","screen"]}')).toEqual({
      t: "hello",
      fw: "2.2.0",
      caps: ["title", "tint", "screen"],
    });
  });

  test("refuses upstream messages whose payload is off", () => {
    expect(parseDialEvent('{"t":"hello"}')).toBeNull();
    expect(parseDialEvent('{"t":"wheel","d":3}')).toBeNull();
    expect(parseDialEvent('{"t":"wheel","d":"1"}')).toBeNull();
    expect(parseDialEvent('{"t":"button","b":"blue","k":"press"}')).toBeNull();
    expect(parseDialEvent('{"t":"button","b":"green","k":"hold"}')).toBeNull();
  });
});

describe("encodeDialCommand", () => {
  test("frames one command per line", () => {
    expect(encodeDialCommand({ t: "ping" })).toBe('{"t":"ping"}\n');
    expect(encodeDialCommand({ t: "labels", green: "Atender", magenta: "Desligar" })).toBe(
      '{"t":"labels","green":"Atender","magenta":"Desligar"}\n',
    );
  });

  test("keeps a label with a newline inside a single line", () => {
    const encoded = encodeDialCommand({ t: "labels", green: "a\nb", magenta: "" });
    expect(encoded.indexOf("\n")).toBe(encoded.length - 1);
  });

  test("round trips through the parser for shared shapes", () => {
    const command: DialCommand = { t: "labels", green: "Ligar", magenta: "Cancelar" };
    expect(JSON.parse(encodeDialCommand(command))).toEqual(command);
  });

  test("frames the listening ring and the hello request", () => {
    expect(encodeDialCommand({ t: "listen", s: "wait", ms: 8000 })).toBe(
      '{"t":"listen","s":"wait","ms":8000}\n',
    );
    expect(encodeDialCommand({ t: "listen", s: "off" })).toBe('{"t":"listen","s":"off"}\n');
    expect(encodeDialCommand({ t: "hello" })).toBe('{"t":"hello"}\n');
  });

  test("frames the screen switch", () => {
    expect(encodeDialCommand({ t: "screen", on: false })).toBe('{"t":"screen","on":false}\n');
  });
});

describe("isDialTint", () => {
  test("accepts only a six digit hex colour", () => {
    expect(isDialTint("#86d0ee")).toBe(true);
    expect(isDialTint("#ABCDEF")).toBe(true);
    expect(isDialTint("#abc")).toBe(false);
    expect(isDialTint("86d0ee")).toBe(false);
    expect(isDialTint("#86d0eeff")).toBe(false);
    expect(isDialTint("#86d0eg")).toBe(false);
    expect(isDialTint(0x86d0ee)).toBe(false);
    expect(isDialTint(undefined)).toBe(false);
  });
});

describe("dialScreenCommand", () => {
  test("switches the screen only on a Dial that announced it", () => {
    expect(dialScreenCommand(false, new Set<DialCapability>(["screen"]))).toEqual({ t: "screen", on: false });
    expect(dialScreenCommand(true, new Set<DialCapability>(["screen"]))).toEqual({ t: "screen", on: true });
    expect(dialScreenCommand(false, new Set<DialCapability>(["title", "tint"]))).toBeNull();
  });
});

describe("dialLabelsCommand", () => {
  const faces: DialLabelSet = {
    plain: { green: "Ligar João", magenta: "Voltar" },
    rich: { green: "Ligar", magenta: "Voltar", title: "João", at: 2, of: 5, gi: "call", mi: "back" },
  };
  const capable = (...caps: DialCapability[]) => new Set(caps);

  test("a Dial that announced nothing gets exactly the old message", () => {
    expect(dialLabelsCommand(faces, capable())).toEqual({
      t: "labels",
      green: "Ligar João",
      magenta: "Voltar",
    });
  });

  test("a Dial with every capability gets the title, the position and the icons", () => {
    expect(dialLabelsCommand(faces, new Set(DIAL_CAPABILITIES))).toEqual({
      t: "labels",
      green: "Ligar",
      magenta: "Voltar",
      title: "João",
      at: 2,
      of: 5,
      gi: "call",
      mi: "back",
    });
  });

  test("each capability unlocks only its own fields", () => {
    expect(dialLabelsCommand(faces, capable("title"))).toEqual({
      t: "labels",
      green: "Ligar",
      magenta: "Voltar",
      title: "João",
      at: 2,
      of: 5,
    });
    expect(dialLabelsCommand(faces, capable("icons"))).toEqual({
      t: "labels",
      green: "Ligar João",
      magenta: "Voltar",
      gi: "call",
      mi: "back",
    });
  });

  test("a missing icon is left out rather than sent empty", () => {
    const inCall: DialLabelSet = {
      plain: { green: "", magenta: "Desligar" },
      rich: { green: "", magenta: "Desligar", title: "João", mi: "hangup" },
    };
    expect(dialLabelsCommand(inCall, capable("icons"))).toEqual({
      t: "labels",
      green: "",
      magenta: "Desligar",
      mi: "hangup",
    });
  });

  test("the person colour goes only to a Dial that announced it", () => {
    const tinted: DialLabelSet = { ...faces, rich: { ...faces.rich, tint: "#86d0ee" } };
    expect(dialLabelsCommand(tinted, capable("title", "tint"))).toEqual({
      t: "labels",
      green: "Ligar",
      magenta: "Voltar",
      title: "João",
      at: 2,
      of: 5,
      tint: "#86d0ee",
    });
    expect(dialLabelsCommand(tinted, capable("title"))).toEqual({
      t: "labels",
      green: "Ligar",
      magenta: "Voltar",
      title: "João",
      at: 2,
      of: 5,
    });
    expect(dialLabelsCommand(tinted, capable())).toEqual({
      t: "labels",
      green: "Ligar João",
      magenta: "Voltar",
    });
  });

  test("a malformed colour is left out", () => {
    for (const tint of ["#abc", "blue", "#86d0eeff", ""]) {
      const set: DialLabelSet = { ...faces, rich: { ...faces.rich, tint } };
      expect(dialLabelsCommand(set, capable("tint"))).not.toHaveProperty("tint");
    }
  });
});
