/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
  DIAL_CAPABILITIES,
  type DialCapability,
  type DialCommand,
  type DialEvent,
  type DialLabelSet,
  parseDialEvent,
} from "@kazimo/shared";
import { Effect } from "effect";
import {
  DialPortError,
  dialCapsAfter,
  dialGreeting,
  dialListenCommand,
  dialReplyTo,
  takeDialLines,
} from "./dial";
import { drainSerialInput } from "./serial";

const FAKE_PORT_BUFFER_BYTES = 512;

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

function fakePort(buffered: string[]) {
  const queue = [...buffered];
  const buffer = Buffer.allocUnsafe(FAKE_PORT_BUFFER_BYTES);
  const written: DialCommand[] = [];
  let reads = 0;
  return {
    buffer,
    written,
    readCount: () => reads,
    push: (chunk: string) => queue.push(chunk),
    read: async () => {
      reads += 1;
      const next = queue.shift();
      return next === undefined ? 0 : buffer.write(next, 0, "utf8");
    },
    write: (command: DialCommand) => {
      written.push(command);
    },
  };
}

async function pump(
  port: ReturnType<typeof fakePort>,
  labels: DialLabelSet,
): Promise<{ seen: DialEvent[]; caps: ReadonlySet<DialCapability> }> {
  const seen: DialEvent[] = [];
  let caps = NO_CAPS;
  let pending = "";
  for (;;) {
    const bytesRead = await port.read();
    if (bytesRead === 0) return { seen, caps };
    const taken = takeDialLines(pending, port.buffer.toString("utf8", 0, bytesRead));
    pending = taken.pending;
    for (const line of taken.lines) {
      const event = parseDialEvent(line);
      if (event === null) continue;
      caps = dialCapsAfter(event, caps);
      const reply = dialReplyTo(event, labels, caps);
      if (reply) port.write(reply);
      seen.push(event);
    }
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

describe("dialReplyTo", () => {
  test("rewrites the cached labels when the firmware reintroduces itself", () => {
    expect(dialReplyTo({ t: "hello", fw: "1.0" }, RINGING, NO_CAPS)).toEqual({
      t: "labels",
      green: "Atender",
      magenta: "Recusar",
    });
  });

  test("a firmware that shows titles gets the rich labels back", () => {
    expect(dialReplyTo({ t: "hello", fw: "2.0", caps: [...DIAL_CAPABILITIES] }, FACES, ALL_CAPS)).toEqual({
      t: "labels",
      ...FACES.rich,
    });
  });

  test("stays quiet for every other event", () => {
    expect(dialReplyTo({ t: "wheel", d: 1 }, RINGING, ALL_CAPS)).toBeNull();
    expect(dialReplyTo({ t: "button", b: "green", k: "press" }, RINGING, ALL_CAPS)).toBeNull();
    expect(dialReplyTo({ t: "maintenance" }, RINGING, ALL_CAPS)).toBeNull();
    expect(dialReplyTo({ t: "pong" }, RINGING, ALL_CAPS)).toBeNull();
  });
});

describe("dialCapsAfter", () => {
  test("a hello sets what the firmware can show", () => {
    expect([...dialCapsAfter({ t: "hello", fw: "2.0", caps: ["title", "listen"] }, NO_CAPS)]).toEqual([
      "title",
      "listen",
    ]);
  });

  test("a hello without capabilities means the old firmware, even after a richer one", () => {
    expect(dialCapsAfter({ t: "hello", fw: "1.0.0" }, ALL_CAPS).size).toBe(0);
  });

  test("every other event keeps what is known", () => {
    expect(dialCapsAfter({ t: "wheel", d: -1 }, ALL_CAPS)).toBe(ALL_CAPS);
    expect(dialCapsAfter({ t: "pong" }, ALL_CAPS)).toBe(ALL_CAPS);
  });
});

describe("dialGreeting", () => {
  test("pings, asks the firmware to introduce itself, and shows the old labels until it does", () => {
    expect(dialGreeting(FACES)).toEqual([
      { t: "ping" },
      { t: "hello" },
      { t: "labels", green: "Ligar João", magenta: "Voltar" },
    ]);
  });
});

describe("dialListenCommand", () => {
  test("follows the capture window on a firmware that draws the ring", () => {
    const caps = new Set<DialCapability>(["listen"]);
    expect(dialListenCommand({ s: "wait", ms: 8000 }, caps)).toEqual({ t: "listen", s: "wait", ms: 8000 });
    expect(dialListenCommand({ s: "hear" }, caps)).toEqual({ t: "listen", s: "hear" });
    expect(dialListenCommand({ s: "off" }, caps)).toEqual({ t: "listen", s: "off" });
  });

  test("sends nothing to a firmware that did not announce the ring", () => {
    expect(dialListenCommand({ s: "wait", ms: 8000 }, NO_CAPS)).toBeNull();
    expect(dialListenCommand({ s: "off" }, new Set<DialCapability>(["title", "icons"]))).toBeNull();
  });
});

describe("a daemon restart on a port that kept talking", () => {
  test("ignores the replayed press and relabels when the firmware says hello", async () => {
    const port = fakePort(['{"t":"button","b":"magenta","k":"press"}\n']);
    expect(
      await Effect.runPromise(drainSerialInput(port.read, (cause) => new DialPortError({ cause }))),
    ).toBeGreaterThan(0);

    port.push('{"t":"hello","fw":"1.0"}\n{"t":"button","b":"green","k":"press"}\n');
    const { seen, caps } = await pump(port, RINGING);

    expect(seen).toEqual([
      { t: "hello", fw: "1.0" },
      { t: "button", b: "green", k: "press" },
    ]);
    expect(port.written).toEqual([{ t: "labels", green: "Atender", magenta: "Recusar" }]);
    expect(dialListenCommand({ s: "wait", ms: 4000 }, caps)).toBeNull();
  });

  test("a firmware answering the hello request switches to rich labels and the ring", async () => {
    const port = fakePort([]);
    for (const command of dialGreeting(FACES)) port.write(command);

    port.push(
      '{"t":"pong"}\n{"t":"hello","fw":"2.0.0-moddable","caps":["title","icons","listen","volume"]}\n',
    );
    const { caps } = await pump(port, FACES);

    expect(port.written.at(-1)).toEqual({ t: "labels", ...FACES.rich });
    expect(dialListenCommand({ s: "wait", ms: 4000 }, caps)).toEqual({ t: "listen", s: "wait", ms: 4000 });
  });
});
