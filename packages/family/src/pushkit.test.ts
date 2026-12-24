import { afterEach, describe, expect, mock, test } from "bun:test";
import type { ClientLike } from "@unomed/react-native-matrix-sdk";

mock.module("react-native", () => ({
  NativeModules: {},
  Platform: { OS: "ios" },
  TurboModuleRegistry: { get: () => null, getEnforcing: () => ({}) },
}));

const { awaitVoipToken, publishRingDevice, recallCachedRings, ringUpdate, startVoipRings, voipToken } =
  await import("./pushkit");
const { createPendingRingCalls } = await import("./pending-calls");

const PHONE = "PHONE";
const token = "a".repeat(64);
const otherToken = "b".repeat(64);
const NOW = 1_700_000_000_000;

const tablet = { deviceId: "TABLET", token: otherToken, updatedAt: 1000 };

describe("ringUpdate", () => {
  test("publishes the first token of this device", () => {
    expect(ringUpdate(null, PHONE, token, NOW)).toEqual({
      deviceTokens: [{ deviceId: PHONE, token, updatedAt: NOW }],
    });
  });

  test("stays silent when the event already carries this token", () => {
    const current = { deviceTokens: [{ deviceId: PHONE, token, updatedAt: 1 }] };
    expect(ringUpdate(current, PHONE, token, NOW)).toBeNull();
  });

  test("publishes again when apns handed out a new token", () => {
    const current = { deviceTokens: [{ deviceId: PHONE, token: otherToken, updatedAt: 1 }] };
    expect(ringUpdate(current, PHONE, token, NOW)).toEqual({
      deviceTokens: [{ deviceId: PHONE, token, updatedAt: NOW }],
    });
  });

  test("never drops the other devices of the same person", () => {
    const current = { deviceTokens: [tablet] };
    expect(ringUpdate(current, PHONE, token, NOW)).toEqual({
      deviceTokens: [{ deviceId: PHONE, token, updatedAt: NOW }, tablet],
    });
  });

  test("a junk event is replaced by a clean one rather than trusted", () => {
    expect(ringUpdate({ deviceTokens: "gone" }, PHONE, token, NOW)).toEqual({
      deviceTokens: [{ deviceId: PHONE, token, updatedAt: NOW }],
    });
  });
});

describe("publishRingDevice", () => {
  const realFetch = globalThis.fetch;
  const client = {
    session: () => ({ homeserverUrl: "https://matrix.example.org", accessToken: "token" }),
    userId: () => "@ana:example.org",
  } as unknown as ClientLike;

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const publishOver = async (current: Response) => {
    const writes: { deviceTokens: { deviceId: string }[] }[] = [];
    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      if (init?.method !== "PUT") return current;
      writes.push(JSON.parse(String(init.body)));
      return Response.json({});
    }) as typeof fetch;
    await publishRingDevice(client, "!room:example.org", PHONE, token).catch(() => undefined);
    return writes.map((write) => write.deviceTokens.map((device) => device.deviceId));
  };

  test("writes nothing when the room already carries this token", async () => {
    const device = { deviceId: PHONE, token, updatedAt: 1 };
    expect(await publishOver(Response.json({ deviceTokens: [device] }))).toEqual([]);
  });

  test("puts back a token the frame dropped, next to the other devices", async () => {
    expect(await publishOver(Response.json({ deviceTokens: [tablet] }))).toEqual([[PHONE, "TABLET"]]);
    expect(await publishOver(new Response("{}", { status: 404 }))).toEqual([[PHONE]]);
  });

  test("never writes over tokens it could not read", async () => {
    expect(await publishOver(new Response("{}", { status: 502 }))).toEqual([]);
  });
});

describe("voipToken", () => {
  test("no token and no crash where pushkit does not exist", async () => {
    expect(await voipToken()).toBeNull();
  });
});

describe("awaitVoipToken", () => {
  const phone = (register: (announce: (token: string) => void) => void) => {
    let listener: ((token: string) => void) | null = null;
    return {
      listening: () => listener !== null,
      source: {
        addEventListener: (_type: unknown, handler: unknown) => {
          listener = handler as (token: string) => void;
        },
        removeEventListener: () => {
          listener = null;
        },
        registerVoipToken: () => register((value) => listener?.(value)),
      },
    };
  };

  test("waits past the empty token ios announces before apns has answered", async () => {
    const early = phone((announce) => {
      announce("");
      setTimeout(() => announce(token), 5);
    });
    expect(await awaitVoipToken(early.source, 1000)).toBe(token);
    expect(early.listening()).toBe(false);
  });

  test("gives up when apns never answers", async () => {
    const mute = phone((announce) => announce(""));
    expect(await awaitVoipToken(mute.source, 10)).toBeNull();
    expect(mute.listening()).toBe(false);
  });
});

describe("recallCachedRings", () => {
  test("keeps a push that woke the app, even if the app took too long to read it", () => {
    const pending = createPendingRingCalls();
    const data = {
      v: 1,
      roomId: "!room:kazimo.dev",
      callId: "11111111-2222-3333-4444-555555555555",
      callerName: "Vovo",
      expiresAt: 1_700_000_060,
    };
    recallCachedRings(pending, [
      { name: "RNVoipPushRemoteNotificationsRegisteredEvent", data: token },
      { name: "RNVoipPushRemoteNotificationReceivedEvent", data },
    ]);
    expect(pending.forRoom("!room:kazimo.dev")?.callerName).toBe("Vovo");
    recallCachedRings(pending, undefined);
  });
});

describe("startVoipRings", () => {
  test("no subscription and no crash where pushkit does not exist", async () => {
    const pending = createPendingRingCalls();
    const stop = await startVoipRings(pending);
    stop();
    expect(pending.forRoom("!room:kazimo.dev")).toBeNull();
  });
});
