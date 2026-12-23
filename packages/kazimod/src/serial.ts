import { Effect } from "effect";

const PORT_SETUP_LIMIT_MS = 3000;

export const serialDevicePath = (configured: string, platform: string): string =>
  platform === "darwin" ? configured.replace(/^\/dev\/tty\./, "/dev/cu.") : configured;

export const serialPortSettings = (path: string, platform: string, baudRate: number): string[] => [
  "stty",
  platform === "darwin" ? "-f" : "-F",
  path,
  String(baudRate),
  "raw",
  "-echo",
  "-echoe",
  "-echok",
  "-crtscts",
  "clocal",
  "min",
  "0",
  "time",
  "1",
  ...(platform === "darwin" ? [] : ["-drain"]),
];

export const runWithin = async (command: string[], limitMs: number) => {
  const child = Bun.spawn(command, {
    stdout: "ignore",
    stderr: "pipe",
    timeout: limitMs,
    killSignal: "SIGKILL",
  });
  const complaint = await new Response(child.stderr).text();
  const status = await child.exited;
  if (child.signalCode !== null) throw new Error(`${command[0]} stopped by ${child.signalCode}`);
  if (status !== 0) throw new Error(complaint.trim() || `${command[0]} exited with ${status}`);
};

export const configureSerialPort = (path: string, platform: string, baudRate: number) =>
  runWithin(serialPortSettings(path, platform, baudRate), PORT_SETUP_LIMIT_MS);

export const drainSerialInput = <E>(read: () => Promise<number>, onError: (cause: unknown) => E) =>
  Effect.gen(function* () {
    let dropped = 0;
    while (true) {
      const bytesRead = yield* Effect.tryPromise({ try: read, catch: onError });
      if (bytesRead === 0) return dropped;
      dropped += bytesRead;
    }
  });

export const describeCause = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);
