import { describe, expect, test } from "bun:test";
import type { Schedule } from "../idle";
import type { CallIntent } from "./call";
import {
  CALLEE_GONE_MS,
  type CallPresence,
  callPresence,
  createCallWatch,
  isJoinContent,
  isRinging,
  type MissingSide,
  membershipExpiry,
  OWN_GONE_MS,
  OWN_JOIN_MS,
  REMOTE_GONE_MS,
  RING_TIMEOUT_MS,
  type RtcMembership,
} from "./call-watch";

const FRAME = "@kazimo:example.org";
const MARIA = "@maria:example.org";
const SECOND = 1000;
const HOUR = 60 * 60 * SECOND;

function fakeCall(initial: CallPresence) {
  let now = 0;
  const pending = new Set<{ at: number; run: () => void }>();
  const schedule: Schedule = (run, delayMs) => {
    const entry = { at: now + delayMs, run };
    pending.add(entry);
    return () => pending.delete(entry);
  };
  const ended: MissingSide[] = [];
  const watch = createCallWatch(
    schedule,
    () => now,
    (missing) => ended.push(missing),
  );
  const presence = { ...initial };
  const advance = (ms: number) => {
    const until = now + ms;
    while (now < until) {
      now += SECOND;
      for (const entry of [...pending]) {
        if (entry.at > now) continue;
        pending.delete(entry);
        entry.run();
      }
    }
  };
  const start = (intent: CallIntent) => watch.start(intent, () => presence);
  return { watch, start, presence, advance, ended, pending };
}

describe("call watch, remote side", () => {
  test("an answered call whose caller left while the widget loads ends after 20 s", () => {
    const call = fakeCall({ own: false, remote: false });
    call.start("join_existing_dm");
    call.advance(REMOTE_GONE_MS - SECOND);
    expect(call.ended).toEqual([]);
    call.advance(SECOND);
    expect(call.ended).toEqual(["remote"]);
  });

  test("a call ends 20 s after the last person left", () => {
    const call = fakeCall({ own: true, remote: true });
    call.start("join_existing_dm");
    call.advance(HOUR);
    call.presence.remote = false;
    call.advance(REMOTE_GONE_MS);
    expect(call.ended).toEqual([]);
    call.advance(SECOND);
    expect(call.ended).toEqual(["remote"]);
  });

  test("someone back within 20 s keeps the call and gets a full 20 s next time", () => {
    const call = fakeCall({ own: true, remote: true });
    call.start("join_existing_dm");
    call.advance(SECOND);
    call.presence.remote = false;
    call.advance(REMOTE_GONE_MS - SECOND);
    call.presence.remote = true;
    call.advance(SECOND);
    call.presence.remote = false;
    call.advance(REMOTE_GONE_MS);
    expect(call.ended).toEqual([]);
  });

  test("an outgoing call leaves 95 s to answer, the only limit since Element Call has none", () => {
    const call = fakeCall({ own: true, remote: false });
    call.start("start_call_dm");
    call.advance(94 * SECOND);
    expect(call.ended).toEqual([]);
    call.advance(SECOND);
    expect(call.ended).toEqual(["remote"]);
  });

  test("once answered, an outgoing call ends 2 to 3 s after the callee left", () => {
    const call = fakeCall({ own: true, remote: true });
    call.start("start_call_dm");
    call.advance(SECOND);
    call.presence.remote = false;
    call.advance(CALLEE_GONE_MS);
    expect(call.ended).toEqual([]);
    call.advance(SECOND);
    expect(call.ended).toEqual(["remote"]);
  });

  test("a callee gone for one second only keeps the outgoing call", () => {
    const call = fakeCall({ own: true, remote: true });
    call.start("start_call_dm");
    call.advance(SECOND);
    call.presence.remote = false;
    call.advance(SECOND);
    call.presence.remote = true;
    call.advance(HOUR);
    expect(call.ended).toEqual([]);
  });

  test("a callee seen between two ticks has answered", () => {
    const call = fakeCall({ own: true, remote: true });
    call.start("start_call_dm");
    call.watch.look();
    expect(call.pending.size).toBe(1);
    call.presence.remote = false;
    call.advance(CALLEE_GONE_MS + SECOND);
    expect(call.ended).toEqual(["remote"]);
  });
});

describe("call watch, own side", () => {
  test("a frame that never joins hangs up after 45 s", () => {
    const call = fakeCall({ own: false, remote: true });
    call.start("join_existing_dm");
    call.advance(OWN_JOIN_MS - SECOND);
    expect(call.ended).toEqual([]);
    call.advance(SECOND);
    expect(call.ended).toEqual(["own"]);
  });

  test("a frame dropped from the call hangs up after 30 s, not before", () => {
    const call = fakeCall({ own: true, remote: true });
    call.start("join_existing_dm");
    call.advance(HOUR);
    call.presence.own = false;
    call.advance(OWN_GONE_MS);
    expect(call.ended).toEqual([]);
    call.advance(SECOND);
    expect(call.ended).toEqual(["own"]);
  });

  test("a healthy call never ends on its own", () => {
    const call = fakeCall({ own: true, remote: true });
    call.start("join_existing_dm");
    call.advance(3 * HOUR);
    expect(call.ended).toEqual([]);
  });
});

describe("call watch lifecycle", () => {
  test("a stopped watch hangs nothing up and leaves no timer", () => {
    const call = fakeCall({ own: false, remote: false });
    call.start("join_existing_dm");
    call.watch.stop();
    call.watch.look();
    expect(call.pending.size).toBe(0);
    call.advance(OWN_JOIN_MS);
    expect(call.ended).toEqual([]);
  });

  test("a second call starts from fresh deadlines", () => {
    const call = fakeCall({ own: false, remote: false });
    call.start("join_existing_dm");
    call.advance(REMOTE_GONE_MS - SECOND);
    call.start("join_existing_dm");
    expect(call.pending.size).toBe(1);
    call.advance(REMOTE_GONE_MS - SECOND);
    expect(call.ended).toEqual([]);
    call.advance(SECOND);
    expect(call.ended).toEqual(["remote"]);
    expect(call.pending.size).toBe(0);
  });
});

describe("rtc memberships", () => {
  const membership = (overrides: Partial<RtcMembership>): RtcMembership => ({
    eventId: "$event",
    sender: MARIA,
    joined: true,
    expiresAt: HOUR,
    ageMs: 0,
    ...overrides,
  });
  const nobody = { own: false, remote: false };

  test("expiry follows the sdk: creation date, else sending date, plus 4 h unless told otherwise", () => {
    expect(membershipExpiry({}, 1000)).toBe(1000 + 4 * HOUR);
    expect(membershipExpiry({ expires: HOUR }, 1000)).toBe(1000 + HOUR);
    expect(membershipExpiry({ created_ts: 500, expires: 2 * HOUR }, 1000)).toBe(500 + 2 * HOUR);
  });

  test("an emptied membership, sticky key aside, is a departure", () => {
    expect(isJoinContent({})).toBe(false);
    expect(isJoinContent({ msc4354_sticky_key: "device" })).toBe(false);
    expect(isJoinContent({ application: "m.call" })).toBe(true);
  });

  test("a phone that died counts until its membership expires", () => {
    const dead = [membership({})];
    expect(callPresence(dead, FRAME, new Set(), HOUR - 1).remote).toBe(true);
    expect(callPresence(dead, FRAME, new Set(), HOUR)).toEqual(nobody);
  });

  test("a presence as old as the longest ringing no longer rings", () => {
    expect(isRinging(membership({ ageMs: RING_TIMEOUT_MS - 1 }), 0)).toBe(true);
    expect(isRinging(membership({ ageMs: RING_TIMEOUT_MS }), 0)).toBe(false);
    expect(isRinging(membership({ joined: false }), 0)).toBe(false);
  });

  test("a presence the caller of the watch declares stale is nobody, whoever it belongs to", () => {
    const dead = membership({ eventId: "$dead" });
    expect(callPresence([dead], FRAME, new Set(["$dead"]), 0)).toEqual(nobody);
  });

  test("the frame is not its own remote side", () => {
    expect(callPresence([membership({ sender: FRAME })], FRAME, new Set(), 0)).toEqual({
      own: true,
      remote: false,
    });
  });

  test("an own membership left by a crash before the mount does not count", () => {
    const stale = membership({ sender: FRAME, eventId: "$stale" });
    expect(callPresence([stale], FRAME, new Set(["$stale"]), 0)).toEqual(nobody);
    const fresh = { ...stale, eventId: "$fresh" };
    expect(callPresence([fresh], FRAME, new Set(["$stale"]), 0).own).toBe(true);
  });

  test("a departed membership is nobody", () => {
    expect(callPresence([membership({ joined: false })], FRAME, new Set(), 0)).toEqual(nobody);
  });
});
