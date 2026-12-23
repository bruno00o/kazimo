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

const BLANK_LABELS: DialLabelSet = { plain: { green: "", magenta: "" }, rich: { green: "", magenta: "" } };

export const dialCapsAfter = (
  event: DialEvent,
  caps: ReadonlySet<DialCapability>,
): ReadonlySet<DialCapability> => (event.t === "hello" ? new Set(event.caps ?? []) : caps);

export const dialGreeting = (labels: DialLabelSet): DialCommand[] => [
  { t: "ping" },
  { t: "hello" },
  dialLabelsCommand(labels, NO_CAPS),
];

export const dialRepliesTo = (
  event: DialEvent,
  labels: DialLabelSet,
  screenOn: boolean,
  caps: ReadonlySet<DialCapability>,
): DialCommand[] => {
  if (event.t !== "hello") return [];
  const screen = dialScreenCommand(screenOn, caps);
  return screen ? [dialLabelsCommand(labels, caps), screen] : [dialLabelsCommand(labels, caps)];
};

export const dialHeartbeat = (write: (command: DialCommand) => void) =>
  Effect.sleep(DIAL_HEARTBEAT_MS).pipe(
    Effect.andThen(Effect.sync(() => write({ t: "ping" }))),
    Effect.forever,
  );

const needsSun = (listening: DialListening) => listening.s === "think" || listening.s === "speak";

export const dialListenCommand = (
  listening: DialListening,
  caps: ReadonlySet<DialCapability>,
): DialCommand | null => {
  if (!caps.has("listen")) return null;
  if (needsSun(listening) && !caps.has("sun")) return { t: "listen", s: "off" };
  return { t: "listen", ...listening };
};

const log = (message: string) => Effect.log(`dial: ${message}`);

export interface DialApi {
  readonly connected: () => boolean;
  readonly setLabels: (labels: DialLabelSet) => void;
  readonly listen: (listening: DialListening) => void;
  readonly setScreen: (on: boolean) => void;
  readonly onEvent: (listener: (event: DialEvent) => void) => () => void;
}

export class Dial extends Context.Service<Dial, DialApi>()("kazimo/kazimod/Dial") {
  static readonly layer = Layer.effect(
    Dial,
    Effect.gen(function* () {
      const config = yield* daemonConfig;

      const listeners = new Set<(event: DialEvent) => void>();
      let labels = BLANK_LABELS;
      let screenOn = true;
      let caps = NO_CAPS;
      let write: ((command: DialCommand) => void) | null = null;

      const api = Dial.of({
        connected: () => write !== null,
        setLabels: (next) => {
          labels = next;
          write?.(dialLabelsCommand(labels, caps));
        },
        listen: (listening) => {
          const command = dialListenCommand(listening, caps);
          if (command) write?.(command);
        },
        setScreen: (on) => {
          if (on === screenOn) return;
          screenOn = on;
          const command = dialScreenCommand(on, caps);
          if (command) write?.(command);
        },
        onEvent: (listener) => {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
      });

      if (config.dialPort === null) {
        yield* log("no KAZIMO_DIAL_PORT, wheel and buttons are off");
        return api;
      }

      const path = serialDevicePath(config.dialPort, process.platform);
      let lastFailure: string | null = null;

      const configurePort = Effect.tryPromise({
        try: () => configureSerialPort(path, process.platform, DIAL_BAUD_RATE),
        catch: (cause) => new DialPortError({ cause }),
      });

      const session = Effect.gen(function* () {
        const port = yield* Effect.acquireRelease(
          Effect.tryPromise({
            try: () => open(path, "r+"),
            catch: (cause) => new DialPortError({ cause }),
          }),
          (handle) => Effect.promise(() => handle.close().catch(() => undefined)),
        );

        yield* configurePort;

        const buffer = Buffer.allocUnsafe(DIAL_READ_BUFFER_BYTES);
        const readIntoBuffer = () =>
          port.read(buffer, 0, buffer.length, null).then(({ bytesRead }) => bytesRead);

        const stale = yield* drainSerialInput(readIntoBuffer, (cause) => new DialPortError({ cause }));
        if (stale > 0) yield* log(`dropped ${stale} stale bytes`);

        yield* Effect.acquireRelease(
          Effect.sync(() => {
            write = (command) => {
              void port.write(Buffer.from(encodeDialCommand(command), "utf8")).catch(() => undefined);
            };
          }),
          () =>
            Effect.sync(() => {
              write = null;
            }),
        );

        lastFailure = null;
        caps = NO_CAPS;
        yield* log(`connected on ${path}`);
        for (const command of dialGreeting(labels)) write?.(command);
        yield* Effect.forkScoped(dialHeartbeat((command) => write?.(command)));

        let pending = "";
        let idleReads = 0;

        yield* Effect.forever(
          Effect.gen(function* () {
            const bytesRead = yield* Effect.tryPromise({
              try: readIntoBuffer,
              catch: (cause) => new DialPortError({ cause }),
            });

            if (bytesRead === 0) {
              idleReads += 1;
              if (idleReads < DIAL_IDLE_READS_BEFORE_PROBE) return;
              idleReads = 0;
              yield* Effect.tryPromise({
                try: () => access(path),
                catch: (cause) => new DialPortError({ cause }),
              });
              return;
            }

            idleReads = 0;
            const taken = takeDialLines(pending, buffer.toString("utf8", 0, bytesRead));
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
              for (const reply of dialRepliesTo(event, labels, screenOn, caps)) write?.(reply);
              for (const listener of listeners) listener(event);
            }
          }),
        );
      });

      yield* Effect.forkScoped(
        session.pipe(
          Effect.scoped,
          Effect.catch((error) => {
            const complaint = describeCause(error.cause);
            if (complaint === lastFailure) return Effect.void;
            lastFailure = complaint;
            return log(`${path} unavailable: ${complaint}`);
          }),
          Effect.flatMap(() => Effect.sleep(DIAL_RECONNECT_DELAY_MS)),
          Effect.forever,
        ),
      );

      return api;
    }),
  );
}
