import { beforeEach, describe, expect, test } from "bun:test";
import type { SyncServiceState } from "@unomed/react-native-matrix-sdk";
import { type After, createSyncLink, type SyncLink } from "./sync-link";

const IDLE = 0;
const RUNNING = 1;
const TERMINATED = 2;
const ERROR = 3;
const OFFLINE = 4;

type Planned = { due: number; run: () => void };

const clock = () => {
  let now = 0;
  const planned = new Set<Planned>();
  const after: After = (ms, run) => {
    const task = { due: now + ms, run };
    planned.add(task);
    return () => {
      planned.delete(task);
    };
  };
  const advance = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      const next = [...planned].filter((task) => task.due <= end).sort((a, b) => a.due - b.due)[0];
      if (!next) break;
      now = next.due;
      planned.delete(next);
      next.run();
      await settle();
    }
    now = end;
  };
  return { after, advance, waiting: () => planned.size };
};

const settle = async () => {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};

let time: ReturnType<typeof clock>;
let link: SyncLink;
let emit: (state: number) => void;
let queueFails: () => void;
let log: string[];
let seen: boolean[];
let startFails: boolean;

beforeEach(() => {
  time = clock();
  log = [];
  seen = [];
  startFails = false;
  const handleOf = (name: string) => ({ cancel: () => log.push(`cancel:${name}`) }) as never;
  link = createSyncLink(
    {
      enableAllSendQueues: async (enable) => {
        log.push(`queues:${enable}`);
      },
      subscribeToSendQueueStatus: (listener) => {
        queueFails = () => listener.onError("!room:example.org", {} as never);
        return handleOf("queues");
      },
    },
    {
      start: async () => {
        log.push("start");
        if (startFails) throw new Error("offline");
      },
      stop: async () => {
        log.push("stop");
      },
      state: (listener) => {
        emit = (state) => listener.onUpdate(state as SyncServiceState);
        return handleOf("state");
      },
    },
    time.after,
  );
  link.watchOffline((offline) => seen.push(offline));
});

const connect = async () => {
  await link.start();
  emit(RUNNING);
  await time.advance(2000);
  log = [];
};

describe("the sync after a network cut", () => {
  test("coming back to the app restarts a sync that went offline", async () => {
    await connect();
    emit(OFFLINE);
    link.wake();
    await settle();
    expect(log).toEqual(["start"]);
  });

  test("a sync already running is never started twice", async () => {
    await connect();
    link.wake();
    await link.start();
    await settle();
    expect(log.filter((entry) => entry === "start")).toEqual([]);
  });

  test("a sync that stopped on an error is started again, less and less often", async () => {
    await connect();
    emit(ERROR);
    await time.advance(5000);
    expect(log).toEqual(["start"]);
    emit(TERMINATED);
    await time.advance(9999);
    expect(log).toEqual(["start"]);
    await time.advance(1);
    expect(log).toEqual(["start", "start"]);
  });

  test("an offline sync is left to recover by itself", async () => {
    await connect();
    emit(OFFLINE);
    await time.advance(120_000);
    expect(log).toEqual([]);
  });

  test("a failed start does not throw at the person who taps retry", async () => {
    startFails = true;
    link.wake();
    await settle();
    expect(log).toEqual(["start"]);
  });
});

describe("the offline banner", () => {
  test("shows when the cut lasts and goes when the sync runs again", async () => {
    await connect();
    emit(OFFLINE);
    await time.advance(2000);
    emit(RUNNING);
    expect(seen).toEqual([false, true, false]);
  });

  test("does not flash for a blip", async () => {
    await connect();
    emit(OFFLINE);
    await time.advance(500);
    emit(RUNNING);
    await time.advance(5000);
    expect(seen).toEqual([false]);
  });

  test("tells a screen that opens during the cut, and forgets one that closed", async () => {
    await connect();
    emit(OFFLINE);
    await time.advance(2000);
    const late: boolean[] = [];
    const leave = link.watchOffline((offline) => late.push(offline));
    leave();
    emit(RUNNING);
    expect(late).toEqual([true]);
  });
});

describe("the messages waiting to leave", () => {
  test("leave once the sync is back", async () => {
    await connect();
    emit(OFFLINE);
    queueFails();
    await time.advance(60_000);
    expect(log).toEqual([]);
    emit(RUNNING);
    await time.advance(1000);
    expect(log).toEqual(["queues:true"]);
  });

  test("leave after a failure that the sync did not notice", async () => {
    await connect();
    queueFails();
    queueFails();
    await time.advance(5000);
    expect(log).toEqual(["queues:true"]);
    queueFails();
    await time.advance(9999);
    expect(log).toEqual(["queues:true"]);
    await time.advance(1);
    expect(log).toEqual(["queues:true", "queues:true"]);
  });

  test("leave when the person comes back to the app", async () => {
    await connect();
    link.wake();
    await settle();
    expect(log).toEqual(["queues:true"]);
  });
});

describe("a stopped link", () => {
  test("never starts again after the session was revoked", async () => {
    await connect();
    emit(ERROR);
    await link.stop();
    log = [];
    emit(ERROR);
    emit(OFFLINE);
    queueFails();
    link.wake();
    await link.start();
    await time.advance(600_000);
    expect(log).toEqual([]);
    expect(time.waiting()).toBe(0);
  });

  test("stops the sync once, however many times it is asked", async () => {
    await connect();
    await Promise.all([link.stop(), link.stop()]);
    emit(IDLE);
    expect(log.filter((entry) => entry === "stop")).toEqual(["stop"]);
    expect(log).toContain("cancel:state");
    expect(log).toContain("cancel:queues");
  });
});
