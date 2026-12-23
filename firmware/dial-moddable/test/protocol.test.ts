import { describe, expect, test } from "bun:test";
import { DIAL_CAPABILITIES, dialLabelsCommand, encodeDialCommand, parseDialEvent } from "dial";
import { CAPABILITIES, encode, fitLabel, hello, parseCommand, parseTint, type ProposedLabels } from "protocol";

describe("commands from the host", () => {
  test("ping and labels from the current protocol", () => {
    expect(parseCommand(encodeDialCommand({ t: "ping" }))).toEqual({ t: "ping" });
    const command = parseCommand(encodeDialCommand({ t: "labels", green: "Atender", magenta: "Recusar" }));
    expect(command?.t === "labels" && command.labels.green).toBe("Atender");
    expect(command?.t === "labels" && command.labels.title).toBe("");
  });

  test("labels keep accents and are cut at 24 code points", () => {
    expect(fitLabel("Ligar João")).toBe("Ligar João");
    expect(fitLabel("Mensagem seguinte e mais uma coisa")).toHaveLength(24);
    expect(fitLabel("a\u0007b")).toBe("ab");
    expect(fitLabel(42)).toBe("");
  });

  test("proposed fields are validated", () => {
    const command = parseCommand('{"t":"labels","green":"Ligar","magenta":"Voltar","title":"João","at":9,"of":5,"gi":"call","mi":"rocket"}');
    expect(command).toEqual({
      t: "labels",
      labels: { green: "Ligar", magenta: "Voltar", title: "João", at: 5, of: 5, greenIcon: "call", magentaIcon: null, tint: null },
    });
    expect(parseCommand('{"t":"listen","s":"wait","ms":8000}')).toEqual({ t: "listen", state: "wait", ms: 8000 });
    expect(parseCommand('{"t":"listen","s":"maybe"}')).toBeNull();
    expect(parseCommand('{"t":"volume","v":14,"max":10}')).toEqual({ t: "volume", level: 10, max: 10 });
    expect(parseCommand('{"t":"volume","v":3}')).toBeNull();
    expect(parseCommand('{"t":"style","v":"pills"}')).toEqual({ t: "style", style: "pills" });
  });

  test("every command the host sends in the shared format is understood", () => {
    expect(parseCommand(encodeDialCommand({ t: "hello" }))).toEqual({ t: "hello" });
    expect(parseCommand(encodeDialCommand({ t: "listen", s: "wait", ms: 3680 }))).toEqual({ t: "listen", state: "wait", ms: 3680 });
    expect(parseCommand(encodeDialCommand({ t: "listen", s: "hear" }))).toEqual({ t: "listen", state: "hear", ms: 0 });
    expect(parseCommand(encodeDialCommand({ t: "listen", s: "off" }))).toEqual({ t: "listen", state: "off", ms: 0 });
    expect(parseCommand(encodeDialCommand({ t: "listen", s: "think" }))).toEqual({ t: "listen", state: "think", ms: 0 });
    expect(parseCommand(encodeDialCommand({ t: "listen", s: "speak" }))).toEqual({ t: "listen", state: "speak", ms: 0 });
    const rich = encodeDialCommand({ t: "labels", green: "Ligar", magenta: "Voltar", title: "João", at: 2, of: 5, gi: "call", mi: "back" });
    expect(parseCommand(rich)).toEqual({
      t: "labels",
      labels: { green: "Ligar", magenta: "Voltar", title: "João", at: 2, of: 5, greenIcon: "call", magentaIcon: "back", tint: null },
    });
  });

  test("the person tint is a strict #rrggbb, anything else falls back to none", () => {
    expect(parseTint("#f6b0a4")).toBe(0xf6b0a4);
    expect(parseTint("#F6B0A4")).toBe(0xf6b0a4);
    expect(parseTint("#000000")).toBe(0);
    for (const wrong of ["f6b0a4", "#f6b0a", "#f6b0a4ff", "#fb0", "#ggb0a4", " #f6b0a4", "#f6b0a4 ", "red", "", 0xf6b0a4, null, ["#f6b0a4"], { r: 1 }]) {
      expect(parseTint(wrong)).toBeNull();
    }
  });

  test("labels carry the tint the daemon will send in phase 2", () => {
    const line: ProposedLabels = { t: "labels", green: "Ligar", magenta: "Voltar", title: "João", at: 2, of: 5, gi: "call", mi: "back", tint: "#f6b0a4" };
    const command = parseCommand(JSON.stringify(line));
    expect(command?.t === "labels" && command.labels.tint).toBe(0xf6b0a4);
    const broken = parseCommand('{"t":"labels","green":"Ligar","magenta":"Voltar","title":"João","tint":"#f6b0a"}');
    expect(broken?.t === "labels" && broken.labels).toMatchObject({ title: "João", tint: null });
  });

  test("the screen switch needs a real boolean", () => {
    expect(parseCommand(encodeDialCommand({ t: "screen", on: false }))).toEqual({ t: "screen", on: false });
    expect(parseCommand(encodeDialCommand({ t: "screen", on: true }))).toEqual({ t: "screen", on: true });
    expect(parseCommand('{"t":"screen"}')).toBeNull();
    expect(parseCommand('{"t":"screen","on":0}')).toBeNull();
    expect(parseCommand('{"t":"screen","on":"false"}')).toBeNull();
  });

  test("a tint sent through the shared labels command reaches the firmware", () => {
    const line = encodeDialCommand(
      dialLabelsCommand(
        { plain: { green: "Ligar Ana", magenta: "Voltar" }, rich: { green: "Ligar", magenta: "Voltar", title: "Ana", tint: "#86d0ee" } },
        new Set(DIAL_CAPABILITIES),
      ),
    );
    const command = parseCommand(line);
    expect(command?.t === "labels" && command.labels.tint).toBe(0x86d0ee);
  });

  test("garbage is ignored", () => {
    expect(parseCommand("ESP-ROM:esp32s3-20210327")).toBeNull();
    expect(parseCommand("{broken")).toBeNull();
    expect(parseCommand("[1,2]")).toBeNull();
    expect(parseCommand('{"t":"reboot"}')).toBeNull();
  });
});

describe("events to the host", () => {
  test("the firmware advertises the person colour and the night screen", () => {
    expect(hello()).toEqual({ t: "hello", fw: "2.3.1-moddable", caps: ["title", "icons", "listen", "volume", "tint", "screen", "sun"] });
    expect(CAPABILITIES).toContain("tint");
    expect(CAPABILITIES).toContain("screen");
  });

  test("the daemon parser accepts every event the firmware sends, capabilities included", () => {
    expect(parseDialEvent(encode(hello()))).toEqual({
      t: "hello",
      fw: "2.3.1-moddable",
      caps: ["title", "icons", "listen", "volume", "tint", "screen", "sun"],
    });
    expect(parseDialEvent(encode({ t: "wheel", d: -1 }))).toEqual({ t: "wheel", d: -1 });
    expect(parseDialEvent(encode({ t: "button", b: "magenta", k: "release" }))).toEqual({ t: "button", b: "magenta", k: "release" });
    expect(parseDialEvent(encode({ t: "maintenance" }))).toEqual({ t: "maintenance" });
    expect(parseDialEvent(encode({ t: "pong" }))).toEqual({ t: "pong" });
  });

  test("every line ends with a newline", () => {
    expect(encode({ t: "pong" })).toBe('{"t":"pong"}\n');
  });
});
