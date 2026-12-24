import { describe, expect, test } from "bun:test";
import { openOutgoing } from "./call-outgoing";

const harness = (denied: { audio?: boolean; video?: boolean } = {}) => {
  const log: string[] = [];
  const local = {
    createTracks: async (options?: { audio?: unknown; video?: unknown }) => {
      const kind = options?.audio ? "audio" : "video";
      log.push(`capture ${kind}`);
      await Promise.resolve();
      if (denied[kind]) throw { name: "SecurityError" };
      return [{ kind, stop: () => log.push(`stop ${kind}`) }];
    },
    publishTrack: async (track: { kind: string }) => {
      log.push(`publish ${track.kind}`);
    },
  };
  return { log, local: local as never, hungUp: new AbortController() };
};

const sealed = (log: string[]) => async () => {
  await Promise.resolve();
  log.push("sealed");
};

describe("openOutgoing", () => {
  test("captures and publishes nothing before the call is sealed", async () => {
    const { log, local, hungUp } = harness();
    const blocked = await openOutgoing(sealed(log), local, true, hungUp.signal);
    expect(log[0]).toBe("sealed");
    expect(log.slice(1).sort()).toEqual(["capture audio", "capture video", "publish audio", "publish video"]);
    expect(blocked).toEqual({ microphone: false, camera: false });
  });

  test("publishes nothing at all when sealing fails", async () => {
    const { log, local, hungUp } = harness();
    const failing = () => Promise.reject(new Error("e2ee not enabled"));
    await expect(openOutgoing(failing, local, true, hungUp.signal)).rejects.toThrow("e2ee not enabled");
    expect(log).toEqual([]);
  });

  test("an audio call never touches the camera", async () => {
    const { log, local, hungUp } = harness();
    await openOutgoing(sealed(log), local, false, hungUp.signal);
    expect(log).toEqual(["sealed", "capture audio", "publish audio"]);
  });

  test("a refused microphone is reported and does not take the camera with it", async () => {
    const { log, local, hungUp } = harness({ audio: true });
    const blocked = await openOutgoing(sealed(log), local, true, hungUp.signal);
    expect(blocked).toEqual({ microphone: true, camera: false });
    expect(log).toContain("publish video");
    expect(log).not.toContain("publish audio");
  });

  test("hanging up while sealing opens neither microphone nor camera", async () => {
    const { log, local, hungUp } = harness();
    const opening = openOutgoing(sealed(log), local, true, hungUp.signal);
    hungUp.abort();
    await opening;
    expect(log).toEqual(["sealed"]);
  });

  test("hanging up while the devices open closes them again without publishing", async () => {
    const { log, local, hungUp } = harness();
    const opening = openOutgoing(async () => undefined, local, true, hungUp.signal);
    await Promise.resolve();
    expect(log).toEqual(["capture audio", "capture video"]);
    hungUp.abort();
    await opening;
    expect(log.slice(2).sort()).toEqual(["stop audio", "stop video"]);
  });
});
