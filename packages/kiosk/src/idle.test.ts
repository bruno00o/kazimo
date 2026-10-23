import { describe, expect, test } from "bun:test";
import { createIdleReturn, returnsToIdle, type Schedule } from "./idle";

const IDLE_RETURN_MS = 30_000;

function fakeClock() {
  let now = 0;
  const pending = new Set<{ at: number; run: () => void }>();
  const schedule: Schedule = (run, delayMs) => {
    const entry = { at: now + delayMs, run };
    pending.add(entry);
    return () => pending.delete(entry);
  };
  const advance = (ms: number) => {
    now += ms;
    for (const entry of [...pending]) {
      if (entry.at > now) continue;
      pending.delete(entry);
      entry.run();
    }
  };
  return { schedule, advance };
}

describe("idle return", () => {
  test("faces, messages and answers fall back to the photo frame, calls never do", () => {
    expect(returnsToIdle("faces")).toBe(true);
    expect(returnsToIdle("message")).toBe(true);
    expect(returnsToIdle("assistant")).toBe(true);
    expect(returnsToIdle("incoming-call")).toBe(false);
    expect(returnsToIdle("in-call")).toBe(false);
    expect(returnsToIdle("idle")).toBe(false);
  });

  test("30 s without input returns to idle", () => {
    const clock = fakeClock();
    let expired = 0;
    const idle = createIdleReturn(clock.schedule, IDLE_RETURN_MS, () => {
      expired += 1;
    });
    idle.arm();
    clock.advance(IDLE_RETURN_MS - 1);
    expect(expired).toBe(0);
    clock.advance(1);
    expect(expired).toBe(1);
  });

  test("each detent or press restarts the 30 s", () => {
    const clock = fakeClock();
    let expired = 0;
    const idle = createIdleReturn(clock.schedule, IDLE_RETURN_MS, () => {
      expired += 1;
    });
    idle.arm();
    clock.advance(20_000);
    idle.arm();
    clock.advance(20_000);
    expect(expired).toBe(0);
    clock.advance(10_000);
    expect(expired).toBe(1);
    clock.advance(IDLE_RETURN_MS);
    expect(expired).toBe(1);
  });

  test("disarming cancels the return", () => {
    const clock = fakeClock();
    let expired = 0;
    const idle = createIdleReturn(clock.schedule, IDLE_RETURN_MS, () => {
      expired += 1;
    });
    idle.arm();
    idle.disarm();
    clock.advance(IDLE_RETURN_MS);
    expect(expired).toBe(0);
  });
});
