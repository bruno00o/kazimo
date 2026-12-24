import { describe, expect, test } from "bun:test";
import { aloneLimitOf, callerIsThere, permissionDenied, startsWithVideo } from "./call-rules";

describe("startsWithVideo", () => {
  test("answering a relative without a video hint keeps the camera off", () => {
    expect(startsWithVideo(undefined, false)).toBe(false);
  });

  test("a call with the frame starts with the camera", () => {
    expect(startsWithVideo(undefined, true)).toBe(true);
    expect(startsWithVideo("1", false)).toBe(true);
  });

  test("an audio call stays an audio call, even with the frame", () => {
    expect(startsWithVideo("0", true)).toBe(false);
  });
});

describe("aloneLimitOf", () => {
  test("someone who answers a call that is already over is not left alone", () => {
    expect(aloneLimitOf(false)).toEqual({ afterMs: 30_000, ending: "over" });
  });

  test("an unanswered outgoing call says so after a minute", () => {
    expect(aloneLimitOf(true)).toEqual({ afterMs: 60_000, ending: "unanswered" });
  });
});

describe("callerIsThere", () => {
  const looking = (...answers: (boolean | Error)[]) => {
    let looks = 0;
    const look = async () => {
      const answer = answers[Math.min(looks, answers.length - 1)] ?? false;
      looks += 1;
      if (answer instanceof Error) throw answer;
      return answer;
    };
    return { look, looks: () => looks };
  };

  test("a caller already there is joined at once", async () => {
    const { look, looks } = looking(true);
    expect(await callerIsThere(look, 0)).toBe(true);
    expect(looks()).toBe(1);
  });

  test("a quick answer waits for the frame that is still opening its call", async () => {
    const { look, looks } = looking(false, false, true);
    expect(await callerIsThere(look, 0)).toBe(true);
    expect(looks()).toBe(3);
  });

  test("a call that is over is not joined, so the frame does not ring by itself", async () => {
    expect(await callerIsThere(looking(false).look, 0)).toBe(false);
  });

  test("the frame has the 45 seconds it gives itself to enter its own call", async () => {
    const { look, looks } = looking(false);
    await callerIsThere(look, 0);
    const lastLookAfterMs = (looks() - 1) * 2000;
    expect(lastLookAfterMs).toBeGreaterThanOrEqual(45_000);
    expect(lastLookAfterMs).toBeLessThan(50_000);
  });

  test("a check that fails does not cost the call", async () => {
    expect(await callerIsThere(looking(new Error("offline")).look, 0)).toBe(true);
  });
});

describe("permissionDenied", () => {
  test("recognises the plain object react native webrtc rejects with", async () => {
    expect(await permissionDenied(Promise.reject({ name: "SecurityError" }))).toBe(true);
    expect(await permissionDenied(Promise.reject({ name: "NotAllowedError" }))).toBe(true);
  });

  test("does not blame the permission for another failure or a success", async () => {
    expect(await permissionDenied(Promise.reject(new Error("publish timeout")))).toBe(false);
    expect(await permissionDenied(Promise.reject(undefined))).toBe(false);
    expect(await permissionDenied(Promise.resolve())).toBe(false);
  });
});
