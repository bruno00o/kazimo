/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
  DIAL_CAPABILITIES,
  type DialCapability,
  type DialCommand,
  type DialEvent,
  type DialLabelSet,
} from "@kazimo/shared";
import { Effect, Fiber, References } from "effect";
import {
  createDialWriter,
  type DialApi,
  type DialPort,
  dialBeat,
  dialCapsAfter,
  dialComplaintOf,
  dialLink,
  dialListenCommand,
  dialStanding,
  takeDialLines,
} from "./dial";

const NO_CAPS: ReadonlySet<DialCapability> = new Set();
const ALL_CAPS: ReadonlySet<DialCapability> = new Set(DIAL_CAPABILITIES);

const RINGING: DialLabelSet = {
  plain: { green: "Atender", magenta: "Recusar" },
  rich: { green: "Atender", magenta: "Recusar", title: "João", gi: "call", mi: "hangup" },
};

const FACES: DialLabelSet = {
  plain: { green: "Ligar João", magenta: "Voltar" },
  rich: { green: "Ligar", magenta: "Voltar", title: "João", at: 2, of: 5, gi: "call", mi: "back" },
};

const HELLO = { t: "hello", fw: "2.3.1", caps: [...DIAL_CAPABILITIES] } as const;

const faceNamed = (name: string, at: number): DialLabelSet => ({
  plain: { green: `Ligar ${name}`, magenta: "Voltar" },
  rich: { green: "Ligar", magenta: "Voltar", title: name, at, of: 5 },
});

const until = async (condition: () => boolean, limitMs = 2000) => {
  const deadline = Date.now() + limitMs;
  while (!condition() && Date.now() < deadline) await Bun.sleep(1);
  expect(condition()).toBe(true);
};

interface FakeDialOptions {
  readonly buffered?: string[];
  readonly answersHello?: () => boolean;
  readonly writeDelayMs?: (index: number) => number;
  readonly writeFails?: (index: number) => boolean;
}

function fakeDial({
  buffered = [],
  answersHello = () => true,
  writeDelayMs = () => 0,
  writeFails = () => false,
}: FakeDialOptions = {}) {
  const inbound = [...buffered];
  const received: DialCommand[] = [];
  let writes = 0;
  let opens = 0;
  const say = (event: object) => inbound.push(`${JSON.stringify(event)}\n`);
  const hear = (command: DialCommand) => {
    received.push(command);
    if (command.t === "ping") say({ t: "pong" });
    if (command.t === "hello" && answersHello()) say(HELLO);
  };
  const open = async (): Promise<DialPort> => {
    opens += 1;
    return {
      read: async (into) => {
        const next = inbound.shift();
        if (next === undefined) {
          await Bun.sleep(1);
          return 0;
        }
        return new TextEncoder().encodeInto(next, into).written;
      },
      write: async (line) => {
        const index = writes;
        writes += 1;
        await Bun.sleep(writeDelayMs(index));
        if (writeFails(index)) throw new Error("EAGAIN: resource temporarily unavailable, write");
        hear(JSON.parse(line) as DialCommand);
      },
      probe: async () => {},
      close: async () => {},
    };
  };
  return {
    open,
    say,
    received,
    opens: () => opens,
    last: (kind: DialCommand["t"]) => received.filter((command) => command.t === kind).at(-1),
    count: (kind: DialCommand["t"]) => received.filter((command) => command.t === kind).length,
  };
}

const naming = (dial: ReturnType<typeof fakeDial>, title: string) => () => {
  const shown = dial.last("labels");
  return shown?.t === "labels" && shown.title === title;
};

async function withLink(
  dial: ReturnType<typeof fakeDial>,
  use: (api: DialApi) => Promise<void>,
  timing: { heartbeatMs?: number; writeLimitMs?: number } = {},
) {
  const link = dialLink({
    name: "fake",
    open: dial.open,
    heartbeatMs: 60_000,
    reconnectDelayMs: 1,
    writeLimitMs: 60_000,
    now: Date.now,
    ...timing,
  });
  const fiber = Effect.runFork(link.run.pipe(Effect.provideService(References.MinimumLogLevel, "None")));
  try {
    await use(link.api);
  } finally {
    await Effect.runPromise(Fiber.interrupt(fiber));
  }
}

describe("takeDialLines", () => {
  test("emits only complete lines and keeps the tail", () => {
    const first = takeDialLines("", '{"t":"pong"}\n{"t":"whe');
    expect(first.lines).toEqual(['{"t":"pong"}']);
    expect(first.pending).toBe('{"t":"whe');

    const second = takeDialLines(first.pending, 'el","d":1}\n');
    expect(second.lines).toEqual(['{"t":"wheel","d":1}']);
    expect(second.pending).toBe("");
  });

  test("returns nothing while a line is still arriving", () => {
    expect(takeDialLines("", "{").lines).toEqual([]);
  });

  test("drops a tail that grew past a plausible line", () => {
    expect(takeDialLines("x".repeat(600), "y").pending).toBe("");
  });
});

describe("dialStanding", () => {
  test("a firmware that has not said what it can show gets the plain labels alone", () => {
    expect(dialStanding(RINGING, true, null)).toEqual([
      { t: "labels", green: "Atender", magenta: "Recusar" },
    ]);
  });

  test("a firmware that shows titles gets the rich labels, then the screen state", () => {
    expect(dialStanding(FACES, true, ALL_CAPS)).toEqual([
      { t: "labels", ...FACES.rich },
      { t: "screen", on: true },
    ]);
  });

  test("a Dial reconnecting at night learns the main screen is off", () => {
    expect(dialStanding(RINGING, false, new Set(["screen"])).at(-1)).toEqual({ t: "screen", on: false });
  });

  test("a screen the page has not described yet is left as it is", () => {
    expect(dialStanding(RINGING, null, ALL_CAPS)).toEqual([{ t: "labels", ...RINGING.rich }]);
  });

  test("a firmware without the screen capability never hears about it", () => {
    const commands = dialStanding(FACES, false, new Set(["title"]));
    expect(commands.some((command) => command.t === "screen")).toBe(false);
  });

  test("the caller's colour reaches a Dial that announced the tint, and only that one", () => {
    const tinted: DialLabelSet = { ...RINGING, rich: { ...RINGING.rich, tint: "#e7876a" } };
    expect(dialStanding(tinted, null, new Set(["title", "icons", "tint"]))).toEqual([
      { t: "labels", ...tinted.rich },
    ]);
    expect(dialStanding(tinted, null, new Set(["title", "icons"]))).toEqual([
      { t: "labels", ...RINGING.rich },
    ]);
  });
});

describe("dialBeat", () => {
  test("asks an unknown firmware to introduce itself and shows it the old labels meanwhile", () => {
    expect(dialBeat(FACES, true, null)).toEqual([
      { t: "ping" },
      { t: "hello" },
      { t: "labels", green: "Ligar João", magenta: "Voltar" },
    ]);
  });

  test("repeats the labels and the screen to a known firmware without asking again", () => {
    expect(dialBeat(FACES, false, ALL_CAPS)).toEqual([
      { t: "ping" },
      { t: "labels", ...FACES.rich },
      { t: "screen", on: false },
    ]);
  });

  test("an old firmware that introduced itself without capabilities is known too", () => {
    expect(dialBeat(FACES, true, NO_CAPS)).toEqual([
      { t: "ping" },
      { t: "labels", green: "Ligar João", magenta: "Voltar" },
    ]);
  });
});

describe("createDialWriter", () => {
  const heldPort = () => {
    const lines: string[] = [];
    const settle: ((failure?: Error) => void)[] = [];
    const write = (line: string) =>
      new Promise<void>((resolve, reject) => {
        lines.push(line);
        settle.push((failure) => (failure ? reject(failure) : resolve()));
      });
    const settleNext = async (failure?: Error) => {
      settle.shift()?.(failure);
      await Bun.sleep(0);
    };
    return { write, settleNext, sent: () => lines.map((line) => JSON.parse(line) as DialCommand) };
  };

  test("waits for a write to land before starting the next one", async () => {
    const port = heldPort();
    const writer = createDialWriter(port.write, () => 0);
    writer.push({ t: "ping" });
    writer.push({ t: "labels", green: "Ligar", magenta: "Voltar" });
    expect(port.sent()).toEqual([{ t: "ping" }]);
    await port.settleNext();
    expect(port.sent()).toEqual([{ t: "ping" }, { t: "labels", green: "Ligar", magenta: "Voltar" }]);
  });

  test("a blocked port keeps one command of each kind, the latest", async () => {
    const port = heldPort();
    const writer = createDialWriter(port.write, () => 0);
    writer.push({ t: "ping" });
    for (let index = 0; index < 1000; index += 1) {
      writer.push({ t: "labels", green: `Ligar ${index}`, magenta: "Voltar" });
      writer.push({ t: "screen", on: index % 2 === 0 });
    }
    for (let index = 0; index < 10; index += 1) await port.settleNext();
    expect(port.sent()).toEqual([
      { t: "ping" },
      { t: "labels", green: "Ligar 999", magenta: "Voltar" },
      { t: "screen", on: false },
    ]);
  });

  test("a failed write does not hold the next ones", async () => {
    const port = heldPort();
    const writer = createDialWriter(port.write, () => 0);
    writer.push({ t: "ping" });
    writer.push({ t: "screen", on: true });
    await port.settleNext(new Error("EAGAIN"));
    expect(port.sent().at(-1)).toEqual({ t: "screen", on: true });
  });

  test("counts how long nothing has gone through, failures included", async () => {
    const port = heldPort();
    let clock = 100;
    const writer = createDialWriter(port.write, () => clock);
    expect(writer.blockedFor(5000)).toBe(0);
    writer.push({ t: "ping" });
    clock = 400;
    writer.push({ t: "hello" });
    await port.settleNext(new Error("EAGAIN"));
    expect(writer.blockedFor(600)).toBe(500);
    await port.settleNext();
    expect(writer.blockedFor(700)).toBe(0);
  });
});

describe("dialCapsAfter", () => {
  test("a hello sets what the firmware can show", () => {
    expect(dialCapsAfter({ t: "hello", fw: "2.0", caps: ["title", "listen"] }, null)).toEqual(
      new Set<DialCapability>(["title", "listen"]),
    );
  });

  test("a hello without capabilities means the old firmware, even after a richer one", () => {
    expect(dialCapsAfter({ t: "hello", fw: "1.0.0" }, ALL_CAPS)).toEqual(new Set());
  });

  test("every other event keeps what is known", () => {
    expect(dialCapsAfter({ t: "wheel", d: -1 }, ALL_CAPS)).toBe(ALL_CAPS);
    expect(dialCapsAfter({ t: "pong" }, ALL_CAPS)).toBe(ALL_CAPS);
    expect(dialCapsAfter({ t: "pong" }, null)).toBeNull();
  });
});

describe("dialListenCommand", () => {
  test("follows the capture window on a firmware that draws the ring", () => {
    const caps = new Set<DialCapability>(["listen"]);
    expect(dialListenCommand({ s: "wait", ms: 8000 }, caps)).toEqual({ t: "listen", s: "wait", ms: 8000 });
    expect(dialListenCommand({ s: "hear" }, caps)).toEqual({ t: "listen", s: "hear" });
    expect(dialListenCommand({ s: "off" }, caps)).toEqual({ t: "listen", s: "off" });
  });

  test("a firmware that draws the sun follows the voice through thinking and speaking", () => {
    const caps = new Set<DialCapability>(["listen", "sun"]);
    expect(dialListenCommand({ s: "think" }, caps)).toEqual({ t: "listen", s: "think" });
    expect(dialListenCommand({ s: "speak" }, caps)).toEqual({ t: "listen", s: "speak" });
  });

  test("an older ring firmware closes its ring instead of meeting a state it cannot parse", () => {
    const caps = new Set<DialCapability>(["listen"]);
    expect(dialListenCommand({ s: "think" }, caps)).toEqual({ t: "listen", s: "off" });
    expect(dialListenCommand({ s: "speak" }, caps)).toEqual({ t: "listen", s: "off" });
  });

  test("sends nothing to a firmware that did not announce the ring", () => {
    expect(dialListenCommand({ s: "wait", ms: 8000 }, null)).toBeNull();
    expect(dialListenCommand({ s: "wait", ms: 8000 }, NO_CAPS)).toBeNull();
    expect(dialListenCommand({ s: "off" }, new Set<DialCapability>(["title", "icons"]))).toBeNull();
  });
});

describe("dialLink", () => {
  test("ignores a press replayed from before the restart and hears the next one", async () => {
    const dial = fakeDial({ buffered: ['{"t":"button","b":"magenta","k":"press"}\n'] });
    const seen: DialEvent[] = [];
    await withLink(dial, async (api) => {
      api.onEvent((event) => seen.push(event));
      await until(() => seen.some((event) => event.t === "hello"));
      dial.say({ t: "button", b: "green", k: "press" });
      await until(() => seen.some((event) => event.t === "button"));
    });
    expect(seen.filter((event) => event.t === "button")).toEqual([{ t: "button", b: "green", k: "press" }]);
  });

  test("a firmware answering the hello request switches to rich labels", async () => {
    const dial = fakeDial();
    await withLink(dial, async (api) => {
      api.setLabels(FACES);
      await until(naming(dial, "João"));
      expect(dial.last("labels")).toEqual({ t: "labels", ...FACES.rich });
    });
  });

  test("a fast turn of the wheel ends on the name the frame shows, even when early writes are slow", async () => {
    const dial = fakeDial({ writeDelayMs: (index) => (index % 2 === 0 ? 12 : 1) });
    await withLink(dial, async (api) => {
      api.setScreen(true);
      await until(() => dial.count("screen") > 0);
      for (let turn = 0; turn < 5; turn += 1) {
        const before = dial.count("labels");
        for (const [index, name] of ["Ana", "João", "Marta"].entries())
          api.setLabels(faceNamed(name, index + 1));
        await until(() => dial.count("labels") > before);
        await Bun.sleep(40);
        expect(dial.last("labels")).toMatchObject({ title: "Marta" });
      }
    });
  });

  test("every beat repeats the labels and the screen, so a Dial that dropped them shows them again", async () => {
    const dial = fakeDial();
    await withLink(
      dial,
      async (api) => {
        api.setLabels(RINGING);
        api.setScreen(false);
        await until(() => dial.count("screen") > 0);
        dial.received.length = 0;
        await until(() => dial.count("labels") >= 3 && dial.count("screen") >= 3);
        expect(dial.last("labels")).toEqual({ t: "labels", ...RINGING.rich });
        expect(dial.last("screen")).toEqual({ t: "screen", on: false });
        expect(dial.count("hello")).toBe(0);
      },
      { heartbeatMs: 5 },
    );
  });

  test("a lost introduction is asked for again until it comes", async () => {
    let asked = 0;
    const dial = fakeDial({
      answersHello: () => {
        asked += 1;
        return asked > 3;
      },
    });
    await withLink(
      dial,
      async (api) => {
        api.setLabels(FACES);
        await until(naming(dial, "João"));
        expect(dial.last("labels")).toEqual({ t: "labels", ...FACES.rich });
        await Bun.sleep(20);
        const askedSoFar = asked;
        await Bun.sleep(40);
        expect(asked).toBe(askedSoFar);
      },
      { heartbeatMs: 5 },
    );
  });

  test("a daemon restarted at night does not light the Dial before the page speaks", async () => {
    const dial = fakeDial();
    await withLink(
      dial,
      async (api) => {
        await until(() => dial.count("labels") >= 4);
        expect(dial.count("screen")).toBe(0);
        api.setScreen(false);
        await until(() => dial.count("screen") > 0);
        expect(dial.received.filter((command) => command.t === "screen" && command.on)).toEqual([]);
      },
      { heartbeatMs: 5 },
    );
  });

  test("a write that never lands closes the port, and the reopened one shows the latest labels", async () => {
    const dial = fakeDial({ writeDelayMs: (index) => (index === 0 ? 600_000 : 0) });
    await withLink(
      dial,
      async (api) => {
        api.setLabels(faceNamed("Ana", 1));
        api.setLabels(faceNamed("Marta", 3));
        await until(naming(dial, "Marta"));
        expect(dial.opens()).toBe(2);
      },
      { writeLimitMs: 30 },
    );
  });

  test("a port that refuses one write in two still ends on the latest labels", async () => {
    const dial = fakeDial({ writeFails: (index) => index % 2 === 0 });
    await withLink(
      dial,
      async (api) => {
        api.setLabels(faceNamed("Marta", 3));
        await until(naming(dial, "Marta"));
      },
      { heartbeatMs: 5 },
    );
  });
});

describe("dialComplaintOf", () => {
  test("keeps what the firmware prints when it crashes, without its colour codes", () => {
    expect(dialComplaintOf("\u001b[0;31mE (5312) task_wdt:  - IDLE0 (CPU 0)\r")).toContain(
      "task_wdt:  - IDLE0 (CPU 0)",
    );
  });

  test("stays quiet on blank lines and on messages from a newer protocol", () => {
    expect(dialComplaintOf("\r")).toBeNull();
    expect(dialComplaintOf('{"t":"stats","fw":"9"}')).toBeNull();
  });

  test("cuts an endless line", () => {
    expect(dialComplaintOf("x".repeat(500))).toHaveLength(200);
  });
});
