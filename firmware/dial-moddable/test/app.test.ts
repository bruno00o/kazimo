import { describe, expect, test } from "bun:test";
import { DIAL_HEARTBEAT_MS, DIAL_SILENCE_MS } from "dial";
import { DialApp, LISTEN_GRACE_MS, LISTEN_STALE_MS, VOICE_STALE_MS, VOLUME_SHOW_MS } from "app";
import { FADE_MS } from "motion";
import { SUN_SET_MS } from "sun";
import { DialView } from "view";
import { RecordingPoco } from "./poco";

const setup = () => {
  const sent: unknown[] = [];
  const screens: boolean[] = [];
  let clock = 0;
  const poco = new RecordingPoco();
  const app = new DialApp(
    new DialView(poco),
    poco,
    { send: (text) => sent.push(JSON.parse(text)), now: () => clock, micros: () => clock * 1000, memory: () => [1, 2, 3], screen: (on) => screens.push(on) },
    "pills",
  );
  const at = (ms: number) => {
    clock = ms;
    app.tick(ms);
  };
  return { app, sent, screens, poco, at, receive: (line: string) => app.receive(line, clock) };
};

const HELLO = { t: "hello", fw: "2.3.0-moddable", caps: ["title", "icons", "listen", "volume", "tint", "screen", "sun"] };
const RINGING = '{"t":"labels","green":"Atender","magenta":"Recusar","title":"João","gi":"call","mi":"hangup"}';
const LIVE = '{"t":"labels","green":"","magenta":""}';
const CREAM = 0xf2efe9;
const LISTEN_BLUE = 0x8fb4ff;
const MARINE = 0x16213b;

describe("dial app", () => {
  test("says hello once at start and answers ping", () => {
    const { app, sent, receive } = setup();
    app.start();
    receive('{"t":"ping"}');
    expect(sent).toEqual([HELLO, { t: "pong" }]);
  });

  test("says hello again when the host asks, so a restarted daemon learns the capabilities", () => {
    const { app, sent, receive } = setup();
    app.start();
    receive('{"t":"hello"}');
    expect(sent).toEqual([
      HELLO,
      HELLO,
    ]);
  });

  test("never says hello again on its own, however long it runs", () => {
    const { app, sent, at } = setup();
    app.start();
    for (let ms = 0; ms <= 300000; ms += 1000) at(ms);
    expect(sent.filter((event) => (event as { t: string }).t === "hello")).toHaveLength(1);
  });

  test("repeated identical labels do not redraw", () => {
    const { app, poco, receive, at } = setup();
    app.start();
    receive('{"t":"labels","green":"Atender","magenta":"Recusar"}');
    for (let ms = 2; ms <= FADE_MS + 20; ms += 2) at(ms);
    const drawn = poco.areas.length;
    receive('{"t":"labels","green":"Atender","magenta":"Recusar"}');
    for (let ms = FADE_MS + 22; ms <= FADE_MS + 400; ms += 2) at(ms);
    expect(poco.areas.length).toBe(drawn);
  });

  test("hardware events go out in the shared format", () => {
    const { app, sent } = setup();
    app.wheel(1);
    app.button("green", "press");
    app.maintenance();
    expect(sent).toEqual([{ t: "wheel", d: 1 }, { t: "button", b: "green", k: "press" }, { t: "maintenance" }]);
  });

  test("the voice sun rises in small areas and sets on its own when the window closes", () => {
    const { app, poco, receive, at } = setup();
    const run = (from: number, until: number) => {
      for (let ms = from; ms <= until; ms += 2) {
        if (ms % DIAL_HEARTBEAT_MS === 0) receive('{"t":"ping"}');
        at(ms);
      }
    };
    app.start();
    receive(LIVE);
    receive('{"t":"listen","s":"wait","ms":2000}');
    run(0, FADE_MS);
    poco.areas.length = 0;
    run(FADE_MS + 2, 1000);
    expect(poco.areas.length).toBeGreaterThan(15);
    expect(poco.areas.every((area) => area.width * area.height < (240 * 240) / 4)).toBe(true);
    expect(app.frame(1000).listening.state).toBe("wait");
    const closed = 2000 + LISTEN_GRACE_MS;
    run(1002, closed);
    expect(app.frame(closed).listening.state).toBe("off");
    expect(app.frame(closed).listening.sun).not.toBeNull();
    run(closed + 2, closed + SUN_SET_MS + 40);
    expect(app.frame(closed + SUN_SET_MS + 40).listening.sun).toBeNull();
  });

  test("a voice that never says it stopped still sets after a long while", () => {
    const { app, receive, at } = setup();
    app.start();
    receive(LIVE);
    receive('{"t":"listen","s":"speak"}');
    for (let ms = DIAL_HEARTBEAT_MS; ms <= VOICE_STALE_MS; ms += DIAL_HEARTBEAT_MS) {
      receive('{"t":"ping"}');
      at(ms);
      if (ms === LISTEN_STALE_MS + DIAL_HEARTBEAT_MS) expect(app.frame(ms).listening.state).toBe("speak");
    }
    expect(app.frame(VOICE_STALE_MS).listening.state).toBe("off");
  });

  test("the volume overlay goes away on its own", () => {
    const { app, receive, at } = setup();
    receive(LIVE);
    receive('{"t":"volume","v":6,"max":10}');
    at(VOLUME_SHOW_MS - 1);
    expect(app.frame(0).volume).toEqual({ level: 6, max: 10 });
    at(VOLUME_SHOW_MS);
    expect(app.frame(0).volume).toBeNull();
  });

  test("stats report memory and render times", () => {
    const { app, sent, receive } = setup();
    app.start();
    receive('{"t":"stats"}');
    expect(sent.at(-1)).toMatchObject({ t: "stats", free: 1, minFree: 2, largest: 3, frames: 1, style: "pills" });
    expect(sent.at(-1)).toHaveProperty("maxMs");
  });
});

describe("boot screen", () => {
  test("shows the listening k on the marine ground until the first labels", () => {
    const { app, poco, at } = setup();
    app.start();
    expect(app.frame(0).cover).toBe("logo");
    expect(poco.ground).toBe(MARINE);
    expect(poco.texts).toHaveLength(0);
    expect(poco.blends.map((blend) => blend.color)).toEqual([CREAM, CREAM, CREAM, LISTEN_BLUE]);
    for (let ms = 2; ms <= 60000; ms += 100) at(ms);
    expect(app.frame(60000).cover).toBe("logo");
  });

  test("gives way to the first labels, even empty ones", () => {
    const { app, receive, at } = setup();
    app.start();
    receive(LIVE);
    at(2);
    expect(app.frame(2).cover ?? null).toBeNull();
  });

  test("ignores the listening ring and the volume until then", () => {
    const { app, poco, receive, at } = setup();
    app.start();
    poco.areas.length = 0;
    receive('{"t":"listen","s":"wait","ms":4000}');
    receive('{"t":"volume","v":6,"max":10}');
    for (let ms = 2; ms <= 1000; ms += 2) at(ms);
    expect(poco.areas).toHaveLength(0);
  });
});

describe("heartbeat", () => {
  const ringing = () => {
    const context = setup();
    context.app.start();
    context.receive(RINGING);
    context.receive('{"t":"listen","s":"hear"}');
    return context;
  };

  test("a daemon pinging every two seconds keeps the labels", () => {
    const { app, receive, at } = ringing();
    for (let ms = DIAL_HEARTBEAT_MS; ms <= 30000; ms += DIAL_HEARTBEAT_MS) {
      at(ms);
      receive('{"t":"ping"}');
    }
    expect(app.frame(30000).labels.green).toBe("Atender");
  });

  test("six seconds without a line empty the screen", () => {
    const { app, poco, at } = ringing();
    at(DIAL_SILENCE_MS - 2);
    expect(app.frame(DIAL_SILENCE_MS - 2).labels.green).toBe("Atender");
    at(DIAL_SILENCE_MS);
    const frame = app.frame(DIAL_SILENCE_MS);
    expect(frame.labels).toMatchObject({ green: "", magenta: "", title: "" });
    expect(frame.listening.state).toBe("off");
    expect(frame.volume).toBeNull();
    for (let ms = DIAL_SILENCE_MS + 2; ms <= DIAL_SILENCE_MS + FADE_MS + 40; ms += 2) at(ms);
    poco.areas.length = 0;
    for (let ms = DIAL_SILENCE_MS + FADE_MS + 42; ms <= DIAL_SILENCE_MS + 5000; ms += 2) at(ms);
    expect(poco.areas).toHaveLength(0);
  });

  test("any line counts, even one it cannot read", () => {
    const { app, receive, at } = ringing();
    at(DIAL_SILENCE_MS - 100);
    receive("garbage");
    at(DIAL_SILENCE_MS + 100);
    expect(app.frame(DIAL_SILENCE_MS + 100).labels.green).toBe("Atender");
  });

  test("pings alone do not bring the old labels back, the next labels do", () => {
    const { app, receive, at } = ringing();
    at(DIAL_SILENCE_MS);
    receive('{"t":"ping"}');
    at(DIAL_SILENCE_MS + 1000);
    expect(app.frame(DIAL_SILENCE_MS + 1000).labels.green).toBe("");
    receive(RINGING);
    at(DIAL_SILENCE_MS + 1002);
    expect(app.frame(DIAL_SILENCE_MS + 1002).labels.green).toBe("Atender");
  });

  test("the boot screen never falls silent", () => {
    const { app, at } = setup();
    app.start();
    at(DIAL_SILENCE_MS * 3);
    expect(app.frame(DIAL_SILENCE_MS * 3).cover).toBe("logo");
  });
});

describe("night screen", () => {
  test("off goes dark, switches the backlight and stops drawing", () => {
    const { app, poco, screens, receive, at } = setup();
    app.start();
    receive(RINGING);
    receive('{"t":"screen","on":false}');
    at(2);
    expect(screens).toEqual([false]);
    expect(app.frame(2).cover).toBe("dark");
    expect(poco.ground).toBe(0);
    poco.areas.length = 0;
    for (let ms = 4; ms <= 4000; ms += 2) at(ms);
    receive('{"t":"labels","green":"Ligar","magenta":"Voltar","title":"Rui","at":1,"of":3}');
    for (let ms = 4002; ms <= 5000; ms += 2) at(ms);
    expect(poco.areas).toHaveLength(0);
  });

  test("the wheel and the green button still speak while dark", () => {
    const { app, sent, receive } = setup();
    app.start();
    receive(LIVE);
    receive('{"t":"screen","on":false}');
    app.wheel(-1);
    app.button("green", "press");
    expect(sent.slice(-2)).toEqual([{ t: "wheel", d: -1 }, { t: "button", b: "green", k: "press" }]);
  });

  test("on redraws the latest labels and lights up again", () => {
    const { app, poco, screens, receive, at } = setup();
    app.start();
    receive(LIVE);
    receive('{"t":"screen","on":false}');
    at(2);
    receive(RINGING);
    receive('{"t":"screen","on":true}');
    at(4);
    expect(screens).toEqual([false, true]);
    expect(app.frame(4).cover ?? null).toBeNull();
    expect(poco.areas.at(-1)).toEqual({ x: 0, y: 0, width: 240, height: 240 });
    expect(poco.texts.map((text) => text.text)).toContain("João");
  });

  test("a repeated state is not sent to the backlight again", () => {
    const { app, screens, receive } = setup();
    app.start();
    receive('{"t":"screen","on":true}');
    receive('{"t":"screen","on":false}');
    receive('{"t":"screen","on":false}');
    expect(screens).toEqual([false]);
  });

  test("a dark screen stays dark through a silence", () => {
    const { app, receive, at } = setup();
    app.start();
    receive(RINGING);
    receive('{"t":"screen","on":false}');
    at(DIAL_SILENCE_MS * 2);
    expect(app.frame(DIAL_SILENCE_MS * 2).cover).toBe("dark");
  });
});
