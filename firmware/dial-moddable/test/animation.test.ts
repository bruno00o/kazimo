import { describe, expect, test } from "bun:test";
import { DialApp } from "app";
import { BREATH_PERIOD_MS, FADE_MS, SLIDE_MS, TRANSITION_FRAME_MS } from "motion";
import { SUN_BOUNDS, SUN_FRAME_MS, SUN_LIFT, SUN_RADIUS, SUN_SET_MS, SUN_SPEAK_GLOW } from "sun";
import { BREATH_BOUNDS, DialView } from "view";
import { RecordingPoco } from "./poco";

const LOOP_MS = 2;
const CUE_TOP = 190;
const SCREEN_AREA = 240 * 240;

const faces = (title: string, at: number, tint: string) =>
  JSON.stringify({ t: "labels", green: "Ligar", magenta: "Voltar", title, at, of: 5, gi: "call", mi: "back", tint });

const RINGING = JSON.stringify({ t: "labels", green: "Atender", magenta: "Recusar", title: "João", gi: "call", mi: "hangup", tint: "#f6b0a4" });
const IN_CALL = JSON.stringify({ t: "labels", green: "", magenta: "Desligar", title: "João", mi: "hangup", tint: "#f6b0a4" });

const setup = () => {
  const sent: unknown[] = [];
  let clock = 0;
  const poco = new RecordingPoco();
  const app = new DialApp(
    new DialView(poco),
    poco,
    { send: (text) => sent.push(JSON.parse(text)), now: () => clock, micros: () => clock * 1000, memory: () => [1, 2, 3], screen() {} },
    "rows",
  );
  const run = (until: number) => {
    for (let ms = clock + LOOP_MS; ms <= until; ms += LOOP_MS) {
      clock = ms;
      app.tick(ms);
    }
  };
  const receive = (line: string) => app.receive(line, clock);
  app.start();
  receive('{"t":"labels","green":"","magenta":""}');
  return { app, sent, poco, run, receive, now: () => clock };
};

const areaOf = (rect: { width: number; height: number }) => rect.width * rect.height;

describe("face step slide", () => {
  test("runs for the slide duration in partial frames, lands, then the dial goes quiet", () => {
    const { poco, run, receive, now } = setup();
    receive(faces("João", 2, "#f6b0a4"));
    run(FADE_MS + 40);
    poco.areas.length = 0;
    const start = now();
    receive(faces("Ana", 3, "#d9beac"));
    run(start + SLIDE_MS);
    const during = poco.areas.length;
    expect(during).toBeGreaterThanOrEqual(SLIDE_MS / TRANSITION_FRAME_MS - 1);
    expect(during).toBeLessThanOrEqual(SLIDE_MS / TRANSITION_FRAME_MS + 2);
    expect(poco.areas.every((area) => areaOf(area) <= SCREEN_AREA / 2)).toBe(true);
    expect(poco.texts.find((text) => text.text === "Ana")?.color).toBe(0xd9beac);
    expect(poco.texts.some((text) => text.text === "João")).toBe(false);
    run(start + 2000);
    expect(poco.areas.length).toBe(during);
  });

  test("a wheel turn in the middle of a slide jumps it to its end at once and still goes out first", () => {
    const { app, sent, poco, run, receive, now } = setup();
    receive(faces("João", 2, "#f6b0a4"));
    run(FADE_MS + 40);
    receive(faces("Ana", 3, "#d9beac"));
    run(now() + SLIDE_MS / 3);
    expect(app.animating).toBe(true);
    const resting = (() => {
      const probe = new RecordingPoco();
      new DialView(probe).draw(probe, app.frame(now()));
      return probe.texts.find((text) => text.text === "Ana")?.x;
    })();
    app.wheel(1);
    expect(sent.at(-1)).toEqual({ t: "wheel", d: 1 });
    expect(app.animating).toBe(false);
    run(now() + LOOP_MS);
    const ana = poco.texts.find((text) => text.text === "Ana");
    expect(ana?.x).toBe(resting);
    expect(ana?.color).toBe(0xd9beac);
    expect(poco.texts.some((text) => text.text === "João")).toBe(false);
  });

  test("a new step during a slide starts from where the previous one would have ended", () => {
    const { poco, run, receive, now } = setup();
    receive(faces("João", 2, "#f6b0a4"));
    run(FADE_MS + 40);
    receive(faces("Ana", 3, "#d9beac"));
    run(now() + SLIDE_MS / 3);
    receive(faces("Rui", 4, "#efb87c"));
    const seen = new Set<string>();
    for (let index = 0; index < 20; index++) {
      run(now() + LOOP_MS);
      for (const text of poco.texts) seen.add(text.text);
    }
    expect(seen.has("Ana")).toBe(true);
    expect(seen.has("Rui")).toBe(true);
    expect(seen.has("João")).toBe(false);
  });

  test("the old name leaves toward the side the new one comes from the other", () => {
    const { poco, run, receive, now } = setup();
    receive(faces("João", 2, "#f6b0a4"));
    run(FADE_MS + 40);
    const restingJoao = poco.texts.find((text) => text.text === "João")?.x ?? 0;
    receive(faces("Ana", 1, "#d9beac"));
    run(now() + TRANSITION_FRAME_MS + LOOP_MS);
    const joao = poco.texts.find((text) => text.text === "João");
    expect(joao?.x ?? 0).toBeGreaterThan(restingJoao);
    expect(joao?.x ?? 0).toBeLessThan(240);
  });
});

describe("crossfade between states", () => {
  test("lasts about 200 ms, never more often than one frame per 20 ms, then lands on the new state", () => {
    const { poco, run, receive, now } = setup();
    receive('{"t":"labels","green":"Ver mensagem","magenta":"","gi":"message"}');
    run(FADE_MS + 40);
    poco.areas.length = 0;
    const start = now();
    receive(RINGING);
    run(start + FADE_MS - LOOP_MS);
    expect(poco.areas.length).toBeLessThanOrEqual(FADE_MS / TRANSITION_FRAME_MS + 1);
    expect(poco.areas.length).toBeGreaterThanOrEqual(FADE_MS / TRANSITION_FRAME_MS - 2);
    run(start + FADE_MS);
    expect(poco.texts.find((text) => text.text === "Atender")?.color).toBe(0xf2efe9);
    expect(poco.texts.some((text) => text.text === "Ver mensagem")).toBe(false);
  });

  test("a button press during a crossfade lands it immediately", () => {
    const { app, poco, run, receive, now } = setup();
    receive(RINGING);
    run(now() + 40);
    app.button("green", "press");
    run(now() + LOOP_MS);
    expect(poco.texts.find((text) => text.text === "Atender")?.color).toBe(0xf2efe9);
  });
});

describe("incoming call breath", () => {
  test("only the green cue area is repainted, slowly, for as long as it rings", () => {
    const { poco, run, receive, now } = setup();
    receive(RINGING);
    run(FADE_MS + 40);
    poco.areas.length = 0;
    const start = now();
    run(start + BREATH_PERIOD_MS);
    expect(poco.areas.length).toBeGreaterThan(20);
    expect(poco.areas.length).toBeLessThanOrEqual(BREATH_PERIOD_MS / 40 + 1);
    expect(poco.areas.every((area) => area.x === BREATH_BOUNDS.x && area.y === BREATH_BOUNDS.y)).toBe(true);
    expect(areaOf(BREATH_BOUNDS)).toBeLessThan(SCREEN_AREA / 15);
  });

  test("dims toward the floor at half period and any press brings it back to full at once", () => {
    const { app, poco, run, receive, now } = setup();
    receive(RINGING);
    const start = now();
    run(start + BREATH_PERIOD_MS / 2);
    const green = () => poco.blends.find((shape) => shape.color === 0x2fbf57 && shape.bounds.y > CUE_TOP);
    expect(green()?.blend ?? 255).toBeLessThan(140);
    app.button("magenta", "press");
    run(now() + LOOP_MS);
    expect(green()?.blend).toBe(255);
  });

  test("stops once the call is answered", () => {
    const { poco, run, receive, now } = setup();
    receive(RINGING);
    run(now() + 600);
    receive(IN_CALL);
    run(now() + FADE_MS + 40);
    poco.areas.length = 0;
    run(now() + BREATH_PERIOD_MS);
    expect(poco.areas.length).toBe(0);
  });
});

describe("voice sun", () => {
  const LISTEN_BLUE = 0x8fb4ff;
  const GREEN = 0x2fbf57;
  const UNREAD = JSON.stringify({ t: "labels", green: "Mostrar", magenta: "", gi: "message" });
  const STOP = JSON.stringify({ t: "labels", green: "", magenta: "Parar", mi: "stop" });

  const discOf = (poco: RecordingPoco) => poco.blends.find((shape) => shape.blend === 255 && shape.bounds.width === SUN_RADIUS * 2);
  const cueDrawn = (poco: RecordingPoco) => poco.blends.some((shape) => shape.color === GREEN && shape.bounds.y > CUE_TOP);

  test("rises from below in small areas, at most one frame per 40 ms", () => {
    const { poco, run, receive } = setup();
    receive('{"t":"listen","s":"wait","ms":8000}');
    run(FADE_MS);
    poco.areas.length = 0;
    run(FADE_MS + 1000);
    expect(poco.areas.length).toBeGreaterThan(15);
    expect(poco.areas.length).toBeLessThanOrEqual(1000 / SUN_FRAME_MS + 1);
    expect(poco.areas.every((area) => areaOf(area) <= areaOf(SUN_BOUNDS))).toBe(true);
    expect(SUN_BOUNDS.y + SUN_BOUNDS.height).toBe(240);
  });

  test("keeps its own blue while listening, even when speech is heard", () => {
    const { app, poco, run, receive, now } = setup();
    receive('{"t":"listen","s":"wait","ms":8000}');
    run(1000);
    receive('{"t":"listen","s":"hear"}');
    run(now() + 2000);
    expect(discOf(poco)?.color).toBe(LISTEN_BLUE);
    expect(app.frame(now()).listening.sun?.glow).toBe(0);
  });

  test("thinking lifts it once, a few pixels, and it stays there", () => {
    const { poco, run, receive, now } = setup();
    receive('{"t":"listen","s":"wait","ms":8000}');
    run(2000);
    const listening = discOf(poco)?.bounds.y ?? 0;
    receive('{"t":"listen","s":"think"}');
    run(now() + 2000);
    const lifted = discOf(poco)?.bounds.y ?? 0;
    expect(listening - lifted).toBeCloseTo(SUN_LIFT, 0);
    run(now() + 3000);
    expect(discOf(poco)?.bounds.y ?? 0).toBeCloseTo(lifted, 0);
  });

  test("brightens only while Kazimo speaks, with Stop still the action", () => {
    const { app, poco, run, receive, now } = setup();
    receive(STOP);
    receive('{"t":"listen","s":"think"}');
    run(now() + 2000);
    expect(discOf(poco)?.color).toBe(LISTEN_BLUE);
    receive('{"t":"listen","s":"speak"}');
    run(now() + 1000);
    expect(discOf(poco)?.color).not.toBe(LISTEN_BLUE);
    expect(app.frame(now()).listening.sun?.glow).toBeCloseTo(SUN_SPEAK_GLOW, 2);
    expect(app.frame(now()).labels.magenta).toBe("Parar");
  });

  test("the green cue gives way to the sun and comes back once it has set", () => {
    const { app, poco, run, receive, now } = setup();
    receive(UNREAD);
    run(now() + FADE_MS + 40);
    expect(cueDrawn(poco)).toBe(true);
    receive('{"t":"listen","s":"wait","ms":8000}');
    run(now() + 2000);
    expect(cueDrawn(poco)).toBe(false);
    receive('{"t":"listen","s":"off"}');
    run(now() + SUN_SET_MS / 2);
    expect(app.frame(now()).listening.sun).not.toBeNull();
    run(now() + SUN_SET_MS + FADE_MS + 100);
    expect(app.frame(now()).listening.sun).toBeNull();
    app.wheel(1);
    run(now() + 40);
    expect(cueDrawn(poco)).toBe(true);
  });

  test("a follow-up window during the sunset brings it back up from where it was", () => {
    const { app, run, receive, now } = setup();
    receive('{"t":"listen","s":"speak"}');
    run(3000);
    receive('{"t":"listen","s":"off"}');
    run(now() + SUN_SET_MS / 2);
    const half = app.frame(now()).listening.sun?.rise ?? 0;
    expect(half).toBeGreaterThan(0.2);
    expect(half).toBeLessThan(0.8);
    receive('{"t":"listen","s":"wait","ms":8000}');
    run(now() + 40);
    expect(app.frame(now()).listening.sun?.rise ?? 0).toBeGreaterThanOrEqual(half - 0.05);
    run(now() + 2000);
    expect(app.frame(now()).listening.sun?.rise).toBeCloseTo(1, 2);
  });

  test("the volume overlay hides it and it comes back after", () => {
    const { poco, run, receive, now } = setup();
    receive('{"t":"listen","s":"speak"}');
    run(2000);
    receive('{"t":"volume","v":6,"max":10}');
    run(now() + 100);
    expect(discOf(poco)).toBeUndefined();
    run(now() + 2000);
    expect(discOf(poco)).toBeDefined();
  });
});

describe("input is never held back", () => {
  test("wheel and buttons go out the moment they happen, mid animation included", () => {
    const { app, sent, run, receive, now } = setup();
    receive(RINGING);
    run(now() + 30);
    app.wheel(-1);
    app.button("green", "press");
    app.button("green", "release");
    expect(sent.slice(-3)).toEqual([
      { t: "wheel", d: -1 },
      { t: "button", b: "green", k: "press" },
      { t: "button", b: "green", k: "release" },
    ]);
  });

  test("the loop renders at most one frame per tick and leaves ticks free between animation frames", () => {
    const { poco, run, receive, now } = setup();
    receive(RINGING);
    poco.areas.length = 0;
    const start = now();
    run(start + FADE_MS);
    const ticks = FADE_MS / LOOP_MS;
    expect(poco.areas.length).toBeLessThan(ticks / 5);
  });
});
