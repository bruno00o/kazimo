import { describe, expect, test } from "bun:test";
import {
  createCallPresences,
  LEAVE_AFTER_SILENCE_MS,
  LEAVE_POSTPONE_MS,
  LEAVE_RETRY_DELAYS_MS,
  type PresencePort,
} from "./call-presence";

const ROOM = "!room:kazimo.test";
const SFU = "https://sfu.kazimo.test";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const harness = () => {
  const log: string[] = [];
  const failing = new Set<string>();
  const scheduled: string[] = [];
  const waits: number[] = [];
  const ticks = new Set<() => void>();
  let supported = true;
  let present = false;
  let count = 0;

  const step = async (name: string) => {
    await Promise.resolve();
    if (failing.has(name)) throw new Error(`${name} offline`);
    log.push(name);
  };
  const take = (delayId: string): boolean => {
    const index = scheduled.indexOf(delayId);
    if (index < 0) return false;
    scheduled.splice(index, 1);
    return true;
  };

  const port: PresencePort = {
    async scheduleLeave(delayMs) {
      await step("schedule");
      expect(delayMs).toBe(LEAVE_AFTER_SILENCE_MS);
      if (!supported) {
        present = false;
        return null;
      }
      count += 1;
      scheduled.push(`leave-${count}`);
      return `leave-${count}`;
    },
    scheduledLeaves: async () => [...scheduled],
    async postponeLeave(delayId) {
      await step("postpone");
      return scheduled.includes(delayId);
    },
    async sendLeave(delayId) {
      await step("send");
      if (!take(delayId)) return false;
      present = false;
      return true;
    },
    async cancelLeave(delayId) {
      await step("cancel");
      return take(delayId);
    },
    async announce() {
      await step("announce");
      present = true;
    },
    announced: async () => present,
    async clear() {
      await step("clear");
      present = false;
    },
  };

  let dropped = 0;
  const created = createCallPresences({
    wait: async (ms) => {
      waits.push(ms);
      await settle();
    },
    every: (ms, task) => {
      expect(ms).toBe(LEAVE_POSTPONE_MS);
      ticks.add(task);
      return () => ticks.delete(task);
    },
  });

  const presences = {
    hold: (roomId: string, used: PresencePort) =>
      created.hold(roomId, used, () => {
        dropped += 1;
      }),
    forgetStale: created.forgetStale,
  };

  return {
    log,
    failing,
    dropped: () => dropped,
    scheduled,
    waits,
    port,
    presences,
    isPresent: () => present,
    setPresent: (next: boolean) => {
      present = next;
    },
    withoutDelayedEvents: () => {
      supported = false;
    },
    tick: async () => {
      for (const task of ticks) task();
      await settle();
    },
    ticking: () => ticks.size,
  };
};

describe("call presence", () => {
  test("leaves room for several missed postponements before the server gives up on the phone", () => {
    expect(LEAVE_AFTER_SILENCE_MS / LEAVE_POSTPONE_MS).toBeGreaterThanOrEqual(5);
    expect(LEAVE_AFTER_SILENCE_MS).toBeLessThanOrEqual(5 * 60_000);
  });

  test("the server holds our departure before anyone sees us arrive", async () => {
    const { presences, port, log, scheduled } = harness();
    await presences.hold(ROOM, port).join(SFU);
    expect(log).toEqual(["schedule", "announce"]);
    expect(scheduled).toEqual(["leave-1"]);
  });

  test("the departure is pushed back during the call and stops being so afterwards", async () => {
    const { presences, port, log, tick, ticking, isPresent, scheduled } = harness();
    const held = presences.hold(ROOM, port);
    await held.join(SFU);
    await tick();
    await tick();
    expect(log).toEqual(["schedule", "announce", "postpone", "postpone"]);
    await held.release();
    expect(ticking()).toBe(0);
    expect(isPresent()).toBe(false);
    expect(scheduled).toEqual([]);
  });

  test("a departure that fails is tried again until it lands", async () => {
    const { presences, port, failing, waits, isPresent } = harness();
    const held = presences.hold(ROOM, port);
    await held.join(SFU);
    failing.add("send");
    const released = held.release();
    await settle();
    await settle();
    expect(isPresent()).toBe(true);
    failing.clear();
    await released;
    expect(isPresent()).toBe(false);
    expect(waits.length).toBeGreaterThan(0);
    expect(waits).toEqual(LEAVE_RETRY_DELAYS_MS.slice(0, waits.length));
  });

  test("hanging up while joining still leaves", async () => {
    const { presences, port, isPresent } = harness();
    const held = presences.hold(ROOM, port);
    const joining = held.join(SFU);
    await settle();
    await Promise.all([joining, held.release()]);
    expect(isPresent()).toBe(false);
  });

  test("a join whose answer got lost is still taken back", async () => {
    const { presences, port, isPresent, setPresent } = harness();
    const held = presences.hold(ROOM, {
      ...port,
      announce: async () => {
        setPresent(true);
        throw new Error("answer lost");
      },
    });
    await expect(held.join(SFU)).rejects.toThrow("answer lost");
    await held.release();
    expect(isPresent()).toBe(false);
  });

  test("calling again cancels the departure of the previous call", async () => {
    const { presences, port, scheduled, isPresent } = harness();
    scheduled.push("left-by-a-dead-app");
    await presences.hold(ROOM, port).join(SFU);
    expect(scheduled).toEqual(["leave-1"]);
    expect(isPresent()).toBe(true);
  });

  test("a late departure never ends the call placed right after", async () => {
    const { presences, port, failing, isPresent } = harness();
    const first = presences.hold(ROOM, port);
    await first.join(SFU);
    failing.add("send");
    const released = first.release();
    await settle();
    const second = presences.hold(ROOM, port);
    failing.clear();
    await second.join(SFU);
    await released;
    expect(isPresent()).toBe(true);
    await second.release();
    expect(isPresent()).toBe(false);
  });

  test("a call cancelled before it is announced takes back what the previous one left", async () => {
    const { presences, port, setPresent, isPresent, scheduled } = harness();
    setPresent(true);
    await presences.hold(ROOM, port).release();
    expect(isPresent()).toBe(false);
    expect(scheduled).toEqual([]);
  });

  test("once the server ended our presence the call ends here and is never announced again", async () => {
    const { presences, port, log, scheduled, setPresent, tick, ticking, isPresent, dropped } = harness();
    const held = presences.hold(ROOM, port);
    await held.join(SFU);
    scheduled.length = 0;
    setPresent(false);
    await tick();
    expect(dropped()).toBe(1);
    expect(ticking()).toBe(0);
    await tick();
    await held.release();
    expect(isPresent()).toBe(false);
    expect(log.filter((entry) => entry === "announce")).toHaveLength(1);
    expect(scheduled).toEqual([]);
  });

  test("a server that only forgot the departure gets a new one, without a new arrival", async () => {
    const { presences, port, log, scheduled, tick, dropped } = harness();
    await presences.hold(ROOM, port).join(SFU);
    scheduled.length = 0;
    await tick();
    expect(dropped()).toBe(0);
    expect(scheduled).toEqual(["leave-2"]);
    expect(log.filter((entry) => entry === "announce")).toHaveLength(1);
  });

  test("nothing is announced again after hanging up, even with a request still on its way", async () => {
    const { presences, port, log, tick, isPresent, dropped } = harness();
    const held = presences.hold(ROOM, port);
    await held.join(SFU);
    const ticking = tick();
    await held.release();
    await ticking;
    await tick();
    expect(isPresent()).toBe(false);
    expect(dropped()).toBe(0);
    expect(log.filter((entry) => entry === "announce")).toHaveLength(1);
  });

  test("hanging up while the server is asked about our presence does not end a second time", async () => {
    const { presences, port, scheduled, tick, dropped } = harness();
    let answer: ((present: boolean) => void) | null = null;
    const held = presences.hold(ROOM, {
      ...port,
      announced: () => new Promise((resolve) => (answer = resolve)),
    });
    await held.join(SFU);
    scheduled.length = 0;
    await tick();
    await held.release();
    (answer as unknown as (present: boolean) => void)(false);
    await settle();
    expect(dropped()).toBe(0);
  });

  test("a call hung up before it was announced is never announced", async () => {
    const { presences, port, log } = harness();
    const held = presences.hold(ROOM, port);
    const released = held.release();
    await held.join(SFU);
    await released;
    expect(log).not.toContain("announce");
  });

  test("a server without delayed events still lets the call happen", async () => {
    const { presences, port, withoutDelayedEvents, tick, isPresent, log } = harness();
    withoutDelayedEvents();
    const held = presences.hold(ROOM, port);
    await held.join(SFU);
    expect(isPresent()).toBe(true);
    await tick();
    expect(log.filter((entry) => entry === "schedule")).toHaveLength(1);
    expect(isPresent()).toBe(true);
    await held.release();
    expect(isPresent()).toBe(false);
  });
});

describe("a presence left behind by a dead app", () => {
  test("is cleared once at launch", async () => {
    const { presences, port, log, setPresent, isPresent } = harness();
    setPresent(true);
    await presences.forgetStale(ROOM, port);
    await presences.forgetStale(ROOM, port);
    expect(isPresent()).toBe(false);
    expect(log).toEqual(["clear"]);
  });

  test("is not confused with the call going on", async () => {
    const { presences, port, isPresent } = harness();
    await presences.hold(ROOM, port).join(SFU);
    await presences.forgetStale(ROOM, port);
    expect(isPresent()).toBe(true);
  });

  test("is looked for again when the network was down", async () => {
    const { presences, port, failing, setPresent, isPresent } = harness();
    setPresent(true);
    failing.add("clear");
    await presences.forgetStale(ROOM, port);
    expect(isPresent()).toBe(true);
    failing.clear();
    await presences.forgetStale(ROOM, port);
    expect(isPresent()).toBe(false);
  });

  test("leaves another device of the same person alone", async () => {
    const { presences, port, log } = harness();
    await presences.forgetStale(ROOM, port);
    expect(log).toEqual([]);
  });
});
