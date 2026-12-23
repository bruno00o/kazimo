import { describe, expect, test } from "bun:test";
import { pace, type Timers } from "pace";

const INTERVAL_MS = 2;
const SLOW_MS = 3;
const QUICK_MS = 0.5;
const CONVERSATION_MS = 60_000;
const QUIET_MS = 20_000;

const board = () => {
  let now = 0;
  let due = 0;
  let every = 0;
  let fire = () => {};
  const timers: Timers<string> = {
    repeat(callback, intervalMs) {
      fire = callback;
      due = now + intervalMs;
      every = intervalMs;
      return "loop";
    },
    schedule(_id, delayMs, intervalMs) {
      due = now + delayMs;
      every = intervalMs;
    },
  };
  const pass = () => {
    now += now < CONVERSATION_MS ? SLOW_MS : QUICK_MS;
  };
  const longestWithoutPause = () => {
    let longest = 0;
    let busySince = 0;
    let passes = 0;
    while (now < CONVERSATION_MS + QUIET_MS) {
      if (due > now) {
        if (now >= CONVERSATION_MS) longest = Math.max(longest, now - Math.max(busySince, CONVERSATION_MS));
        now = due;
        busySince = now;
      }
      due += every;
      fire();
      passes += 1;
    }
    return { longest, passes };
  };
  return { timers, pass, longestWithoutPause };
};

describe("pace", () => {
  test("a plain repeating timer pays its late passes back without a pause, long enough to trip the watchdog", () => {
    const { timers, pass, longestWithoutPause } = board();
    timers.repeat(pass, INTERVAL_MS);
    expect(longestWithoutPause().longest).toBeGreaterThan(5000);
  });

  test("a paced loop pauses after every pass, even after a long slow stretch", () => {
    const { timers, pass, longestWithoutPause } = board();
    pace(timers, pass, INTERVAL_MS);
    const { longest, passes } = longestWithoutPause();
    expect(longest).toBeLessThanOrEqual(SLOW_MS);
    expect(passes).toBeGreaterThan(5000);
  });
});
