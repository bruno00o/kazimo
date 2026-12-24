import { afterEach, describe, expect, test } from "bun:test";
import { startCallKeys } from "./call-key-channel";
import {
  type CallKeyChannel,
  encodeBase64,
  type KeyDriver,
  type MediaSession,
  OWN_KEY_INDEX,
  RECEIVE_KEYS_CAPABILITY,
  SEND_KEYS_CAPABILITY,
} from "./call-keys";

const ROOM = "!room:kazimo.test";
const ME = "@ana:kazimo.test";
const PHONE = "PHONE";
const FRAME = "@frame:kazimo.test";
const FRAME_DEVICE = "FRAMEDEVICE";
const FRAME_IDENTITY = `${FRAME}:${FRAME_DEVICE}`;
const KEY_TYPE = "io.element.call.encryption_keys";
const TIMINGS = { negotiationMs: 40, shareRetriesMs: [1] };
const CAPABILITIES = [RECEIVE_KEYS_CAPABILITY, SEND_KEYS_CAPABILITY];

type Envelope = {
  api: string;
  requestId: string;
  action: string;
  data?: { messages?: Record<string, Record<string, unknown>> };
  response?: Record<string, unknown>;
};

const settle = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

const fakeDriver = ({
  negotiates = true,
  approved = CAPABILITIES,
  failures = 0,
}: {
  negotiates?: boolean;
  approved?: string[];
  failures?: number;
} = {}) => {
  const inbox: string[] = [];
  const shared: string[] = [];
  let wake: (() => void) | null = null;
  let remaining = failures;

  const push = (envelope: object) => {
    inbox.push(JSON.stringify(envelope));
    wake?.();
  };
  const request = (action: string, data: object) =>
    push({ api: "toWidget", widgetId: "kazimo-call-keys", requestId: action, action, data });

  const driver: KeyDriver = {
    run: (signal) => {
      if (negotiates) request("capabilities", {});
      return new Promise((resolve) => signal.addEventListener("abort", () => resolve()));
    },
    send: async (raw) => {
      const envelope = JSON.parse(raw) as Envelope;
      if (envelope.action === "capabilities") {
        request("notify_capabilities", { requested: envelope.response?.capabilities, approved });
      }
      if (envelope.api === "fromWidget" && envelope.action === "send_to_device") {
        const [userId = ""] = Object.keys(envelope.data?.messages ?? {});
        const [device = ""] = Object.keys(envelope.data?.messages?.[userId] ?? {});
        shared.push(`${userId}:${device}`);
        const failed = remaining > 0;
        remaining -= 1;
        push({ ...envelope, response: failed ? { failures: { [userId]: [device] } } : {} });
      }
      return true;
    },
    receive: async (signal) => {
      while (inbox.length === 0) {
        if (signal.aborted) return undefined;
        await new Promise<void>((resolve) => {
          wake = resolve;
          signal.addEventListener("abort", () => resolve(), { once: true });
        });
      }
      return inbox.shift();
    },
  };

  const frameKey = (index: number) =>
    request("send_to_device", {
      type: KEY_TYPE,
      sender: FRAME,
      encrypted: true,
      content: {
        keys: { index, key: encodeBase64(new Uint8Array(16).fill(index + 1)) },
        room_id: ROOM,
        member: { id: FRAME_IDENTITY, claimed_device_id: FRAME_DEVICE },
        session: { call_id: "", application: "m.call", scope: "m.room" },
        sent_ts: 1,
      },
    });

  return { driver, shared, frameKey };
};

const fakeMedia = (remotes: string[] = []) => {
  const log: string[] = [];
  let joined: ((identity: string) => void) | null = null;
  const media: MediaSession = {
    localIdentity: () => `${ME}:${PHONE}`,
    remoteIdentities: () => remotes,
    watchRemotes: (onJoin) => {
      joined = onJoin;
      return () => {
        joined = null;
      };
    },
    applyKey: async (identity, _key, index) => {
      log.push(`key ${identity} ${index}`);
    },
    encryptOutgoing: async () => {
      log.push("encrypt");
    },
  };
  return { log, media, join: (identity: string) => joined?.(identity) };
};

const open: CallKeyChannel[] = [];
const start = async (driver: KeyDriver) => {
  const channel = await startCallKeys(driver, ROOM, { userId: ME, deviceId: PHONE }, TIMINGS);
  open.push(channel);
  return channel;
};

afterEach(() => {
  for (const channel of open.splice(0)) channel.stop();
});

describe("startCallKeys", () => {
  test("fails when the channel is never negotiated, so the call cannot go on in clear", async () => {
    await expect(start(fakeDriver({ negotiates: false }).driver)).rejects.toThrow("not negotiated");
  });

  test.each([
    ["none", []],
    ["receiving only", [RECEIVE_KEYS_CAPABILITY]],
    ["sending only", [SEND_KEYS_CAPABILITY]],
  ])("fails when the granted capabilities are %s", async (_name, approved) => {
    await expect(start(fakeDriver({ approved }).driver)).rejects.toThrow("not negotiated");
  });

  test("fails when the driver stops at once", async () => {
    const { driver } = fakeDriver({ negotiates: false });
    await expect(start({ ...driver, run: () => Promise.reject(new Error("crypto down")) })).rejects.toThrow(
      "not negotiated",
    );
  });

  test("seals with its own key before turning encryption on, with nobody else there yet", async () => {
    const channel = await start(fakeDriver().driver);
    const { log, media } = fakeMedia();
    channel.attach(media);
    await channel.seal(media);
    expect(log).toEqual([`key ${ME}:${PHONE} ${OWN_KEY_INDEX}`, "encrypt"]);
  });

  test("does not seal when the key cannot be set", async () => {
    const channel = await start(fakeDriver().driver);
    const { log, media } = fakeMedia();
    const broken = { ...media, applyKey: () => Promise.reject(new Error("no native key")) };
    await expect(channel.seal(broken)).rejects.toThrow("no native key");
    expect(log).toEqual([]);
  });

  test("a frame that joins later gets our key, and its own keys apply whenever they come", async () => {
    const { driver, shared, frameKey } = fakeDriver();
    const channel = await start(driver);
    const { log, media, join } = fakeMedia();
    channel.attach(media);
    await channel.seal(media);
    expect(shared).toEqual([]);
    join(FRAME_IDENTITY);
    await settle();
    expect(shared).toEqual([FRAME_IDENTITY]);
    frameKey(0);
    await settle();
    frameKey(1);
    await settle();
    expect(log.slice(2)).toEqual([`key ${FRAME_IDENTITY} 0`, `key ${FRAME_IDENTITY} 1`]);
    expect(shared).toEqual([FRAME_IDENTITY]);
  });

  test("keys received before the media session are kept for it", async () => {
    const { driver, frameKey } = fakeDriver();
    const channel = await start(driver);
    frameKey(0);
    await settle();
    const { log, media } = fakeMedia([FRAME_IDENTITY]);
    channel.attach(media);
    expect(log).toEqual([`key ${FRAME_IDENTITY} 0`]);
  });

  test("a frame that restarts and comes back gets our key again", async () => {
    const { driver, shared } = fakeDriver();
    const channel = await start(driver);
    const { media, join } = fakeMedia([FRAME_IDENTITY]);
    channel.attach(media);
    await settle();
    join(FRAME_IDENTITY);
    await settle();
    expect(shared).toEqual([FRAME_IDENTITY, FRAME_IDENTITY]);
  });

  test("a key the server could not deliver is sent again until it is", async () => {
    const { driver, shared } = fakeDriver({ failures: 6 });
    const channel = await start(driver);
    channel.attach(fakeMedia([FRAME_IDENTITY]).media);
    await settle(60);
    expect(shared).toHaveLength(7);
  });
});
