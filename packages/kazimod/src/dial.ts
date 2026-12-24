import { constants } from "node:fs";
import { access, open } from "node:fs/promises";
import {
  DIAL_BAUD_RATE,
  DIAL_HEARTBEAT_MS,
  type DialCapability,
  type DialCommand,
  type DialEvent,
  type DialLabelSet,
  dialLabelsCommand,
  dialScreenCommand,
  encodeDialCommand,
  parseDialEvent,
} from "@kazimo/shared";
import { Context, Effect, Layer, Schema } from "effect";
import { daemonConfig } from "./config";
import { configureSerialPort, describeCause, drainSerialInput, serialDevicePath } from "./serial";

const DIAL_RECONNECT_DELAY_MS = 2000;
const DIAL_WRITE_LIMIT_MS = 10_000;
const DIAL_READ_BUFFER_BYTES = 512;
const DIAL_MAX_LINE_LENGTH = 512;
const DIAL_IDLE_READS_BEFORE_PROBE = 10;
const DIAL_COMPLAINT_MAX_CHARS = 200;

export class DialPortError extends Schema.TaggedError<DialPortError>()("DialPortError", {
  cause: Schema.Defect(),
}) {}

export const takeDialLines = (pending: string, chunk: string): { lines: string[]; pending: string } => {
  const parts = (pending + chunk).split("\n");
  const rest = parts.pop() ?? "";
  return { lines: parts, pending: rest.length > DIAL_MAX_LINE_LENGTH ? "" : rest };
};

export const dialComplaintOf = (line: string): string | null => {
  const text = line.replace(/[^\x20-\x7e]/g, "").trim();
  return text === "" || text.startsWith("{") ? null : text.slice(0, DIAL_COMPLAINT_MAX_CHARS);
};

export type DialListening =
  | { readonly s: "wait"; readonly ms: number }
  | { readonly s: "hear" | "think" | "speak" | "off" };

const NO_CAPS: ReadonlySet<DialCapability> = new Set();

export const BLANK_DIAL_LABELS: DialLabelSet = {
  plain: { green: "", magenta: "" },
  rich: { green: "", magenta: "" },
};

export type KnownDialCaps = ReadonlySet<DialCapability> | null;

export const dialCapsAfter = (event: DialEvent, caps: KnownDialCaps): KnownDialCaps =>
  event.t === "hello" ? new Set(event.caps ?? []) : caps;

export const dialStanding = (
  labels: DialLabelSet,
  screenOn: boolean | null,
  caps: KnownDialCaps,
): DialCommand[] => {
  const known = caps ?? NO_CAPS;
  const screen = screenOn === null ? null : dialScreenCommand(screenOn, known);
  return [dialLabelsCommand(labels, known), ...(screen ? [screen] : [])];
};

export const dialBeat = (
  labels: DialLabelSet,
  screenOn: boolean | null,
  caps: KnownDialCaps,
): DialCommand[] => [
  { t: "ping" },
  ...(caps === null ? [{ t: "hello" } as const] : []),
  ...dialStanding(labels, screenOn, caps),
];

export interface DialWriter {
  readonly push: (command: DialCommand) => void;
  readonly blockedFor: (now: number) => number;
}

export const createDialWriter = (write: (line: string) => Promise<void>, now: () => number): DialWriter => {
  const waiting = new Map<DialCommand["t"], DialCommand>();
  let busy = false;
  let blockedSince: number | null = null;

  const drain = async () => {
    busy = true;
    for (const [kind, command] of waiting) {
      waiting.delete(kind);
      blockedSince ??= now();
      await write(encodeDialCommand(command)).then(
        () => {
          blockedSince = null;
        },
        () => undefined,
      );
    }
    busy = false;
  };

  return {
    push: (command) => {
      waiting.set(command.t, command);
      if (!busy) void drain();
    },
    blockedFor: (at) => (blockedSince === null ? 0 : at - blockedSince),
  };
};

const needsSun = (listening: DialListening) => listening.s === "think" || listening.s === "speak";

export const dialListenCommand = (listening: DialListening, caps: KnownDialCaps): DialCommand | null => {
  if (!caps?.has("listen")) return null;
  if (needsSun(listening) && !caps.has("sun")) return { t: "listen", s: "off" };
  return { t: "listen", ...listening };
};

const log = (message: string) => Effect.log(`dial: ${message}`);

const portFailure = (cause: unknown) => new DialPortError({ cause });

export interface DialApi {
  readonly connected: () => boolean;
  readonly setLabels: (labels: DialLabelSet) => void;
  readonly listen: (listening: DialListening) => void;
  readonly setScreen: (on: boolean) => void;
  readonly onEvent: (listener: (event: DialEvent) => void) => () => void;
}

export interface DialPort {
  readonly read: (into: Uint8Array) => Promise<number>;
  readonly write: (line: string) => Promise<void>;
  readonly probe: () => Promise<void>;
  readonly close: () => Promise<void>;
}

export interface DialLinkOptions {
  readonly name: string;
  readonly open: () => Promise<DialPort>;
  readonly heartbeatMs: number;
  readonly reconnectDelayMs: number;
  readonly writeLimitMs: number;
  readonly now: () => number;
}

export const dialLink = (options: DialLinkOptions) => {
  const listeners = new Set<(event: DialEvent) => void>();
  let labels = BLANK_DIAL_LABELS;
  let screenOn: boolean | null = null;
  let caps: KnownDialCaps = null;
  let writer: DialWriter | null = null;
  let lastFailure: string | null = null;

  const send = (commands: readonly DialCommand[]) => {
    for (const command of commands) writer?.push(command);
  };

  const api: DialApi = {
    connected: () => writer !== null,
    setLabels: (next) => {
      labels = next;
      send([dialLabelsCommand(labels, caps ?? NO_CAPS)]);
    },
    listen: (listening) => {
      const command = dialListenCommand(listening, caps);
      if (command) send([command]);
    },
    setScreen: (on) => {
      if (on === screenOn) return;
      screenOn = on;
      const command = dialScreenCommand(on, caps ?? NO_CAPS);
      if (command) send([command]);
    },
    onEvent: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  const session = Effect.gen(function* () {
    const port = yield* Effect.acquireRelease(
      Effect.tryPromise({ try: options.open, catch: portFailure }),
      (handle) => Effect.promise(() => handle.close().catch(() => undefined)),
    );

    const buffer = new Uint8Array(DIAL_READ_BUFFER_BYTES);
    const stale = yield* drainSerialInput(() => port.read(buffer), portFailure);
    if (stale > 0) yield* log(`dropped ${stale} stale bytes`);

    const mine = createDialWriter(port.write, options.now);
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        writer = mine;
      }),
      () =>
        Effect.sync(() => {
          writer = null;
        }),
    );

    lastFailure = null;
    caps = null;
    yield* log(`connected on ${options.name}`);
    const beat = Effect.sync(() => send(dialBeat(labels, screenOn, caps)));
    yield* Effect.forkScoped(beat.pipe(Effect.andThen(Effect.sleep(options.heartbeatMs)), Effect.forever));

    let pending = "";
    let idleReads = 0;

    yield* Effect.forever(
      Effect.gen(function* () {
        const bytesRead = yield* Effect.tryPromise({ try: () => port.read(buffer), catch: portFailure });

        const blockedFor = mine.blockedFor(options.now());
        if (blockedFor > options.writeLimitMs) {
          return yield* Effect.fail(
            portFailure(new Error(`nothing written for ${Math.round(blockedFor / 1000)}s`)),
          );
        }

        if (bytesRead === 0) {
          idleReads += 1;
          if (idleReads < DIAL_IDLE_READS_BEFORE_PROBE) return;
          idleReads = 0;
          yield* Effect.tryPromise({ try: port.probe, catch: portFailure });
          return;
        }

        idleReads = 0;
        const taken = takeDialLines(pending, Buffer.from(buffer.subarray(0, bytesRead)).toString("utf8"));
        pending = taken.pending;
        for (const line of taken.lines) {
          const event = parseDialEvent(line);
          if (event === null) {
            const complaint = dialComplaintOf(line);
            if (complaint !== null) yield* log(`says ${complaint}`);
            continue;
          }
          if (event.t !== "pong") yield* log(JSON.stringify(event));
          caps = dialCapsAfter(event, caps);
          if (event.t === "hello") send(dialStanding(labels, screenOn, caps));
          for (const listener of listeners) listener(event);
        }
      }),
    );
  });

  const run = session.pipe(
    Effect.scoped,
    Effect.catch((error) => {
      const complaint = describeCause(error.cause);
      if (complaint === lastFailure) return Effect.void;
      lastFailure = complaint;
      return log(`${options.name} unavailable: ${complaint}`);
    }),
    Effect.flatMap(() => Effect.sleep(options.reconnectDelayMs)),
    Effect.forever,
  );

  return { api, run };
};

const openDialPort = async (path: string): Promise<DialPort> => {
  const input = await open(path, "r+");
  try {
    await configureSerialPort(path, process.platform, DIAL_BAUD_RATE);
    const output = await open(path, constants.O_WRONLY | constants.O_NONBLOCK | constants.O_NOCTTY);
    return {
      read: (into) => input.read(into, 0, into.length, null).then(({ bytesRead }) => bytesRead),
      write: (line) => output.write(Buffer.from(line, "utf8")).then(() => undefined),
      probe: () => access(path),
      close: () => {
        void output.close().catch(() => undefined);
        return input.close();
      },
    };
  } catch (error) {
    await input.close().catch(() => undefined);
    throw error;
  }
};

export class Dial extends Context.Service<Dial, DialApi>()("kazimo/kazimod/Dial") {
  static readonly layer = Layer.effect(
    Dial,
    Effect.gen(function* () {
      const config = yield* daemonConfig;
      const path = serialDevicePath(config.dialPort ?? "", process.platform);
      const link = dialLink({
        name: path,
        open: () => openDialPort(path),
        heartbeatMs: DIAL_HEARTBEAT_MS,
        reconnectDelayMs: DIAL_RECONNECT_DELAY_MS,
        writeLimitMs: DIAL_WRITE_LIMIT_MS,
        now: Date.now,
      });

      if (config.dialPort === null) yield* log("no KAZIMO_DIAL_PORT, wheel and buttons are off");
      else yield* Effect.forkScoped(link.run);

      return Dial.of(link.api);
    }),
  );
}
