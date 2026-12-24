import type { ClientLike } from "@unomed/react-native-matrix-sdk";
import {
  type CallKeyChannel,
  CallKeyStore,
  KEY_EVENT_TYPE,
  KEY_WIDGET_ID,
  type KeyDriver,
  OWN_KEY_INDEX,
  OWN_KEY_LENGTH,
  ownKeyContent,
  parseKeyMessage,
  participantIdentity,
  RECEIVE_KEYS_CAPABILITY,
  SEND_KEYS_CAPABILITY,
  splitIdentity,
} from "./call-keys";

const TO_WIDGET = "toWidget";
const FROM_WIDGET = "fromWidget";
const CAPABILITIES_ACTION = "capabilities";
const NOTIFY_CAPABILITIES_ACTION = "notify_capabilities";
const SEND_TO_DEVICE_ACTION = "send_to_device";

const NEGOTIATION_TIMEOUT_MS = 10_000;
const SHARE_RETRY_DELAYS_MS = [1000, 2000, 5000, 10_000];

const KEY_CAPABILITIES = [RECEIVE_KEYS_CAPABILITY, SEND_KEYS_CAPABILITY];

const LOG = "[e2ee]";

type WidgetEnvelope = {
  api?: unknown;
  widgetId?: unknown;
  requestId?: unknown;
  action?: unknown;
  data?: unknown;
  response?: unknown;
};

const approvedCapabilities = (data: unknown): string[] => {
  if (typeof data !== "object" || data === null) return [];
  const { approved } = data as { approved?: unknown };
  return Array.isArray(approved)
    ? approved.filter((entry): entry is string => typeof entry === "string")
    : [];
};

const responseError = (response: unknown): string | null => {
  if (typeof response !== "object" || response === null) return null;
  const { error } = response as { error?: unknown };
  if (typeof error !== "object" || error === null) return null;
  const { message } = error as { message?: unknown };
  return typeof message === "string" ? message : "widget request failed";
};

const undeliveredTo = (response: unknown): string[] => {
  if (typeof response !== "object" || response === null) return [];
  const { failures } = response as { failures?: unknown };
  return typeof failures === "object" && failures !== null ? Object.keys(failures) : [];
};

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const randomKey = (): Uint8Array => {
  const bytes = new Uint8Array(OWN_KEY_LENGTH);
  crypto.getRandomValues(bytes);
  return bytes;
};

export type CallKeyOwner = Pick<ReturnType<ClientLike["session"]>, "userId" | "deviceId">;

export type CallKeyTimings = { negotiationMs: number; shareRetriesMs: readonly number[] };

const DEFAULT_TIMINGS: CallKeyTimings = {
  negotiationMs: NEGOTIATION_TIMEOUT_MS,
  shareRetriesMs: SHARE_RETRY_DELAYS_MS,
};

export const startCallKeys = async (
  driver: KeyDriver,
  roomId: string,
  { userId, deviceId }: CallKeyOwner,
  { negotiationMs, shareRetriesMs }: CallKeyTimings = DEFAULT_TIMINGS,
): Promise<CallKeyChannel> => {
  const ownIdentity = participantIdentity(userId, deviceId);
  const ownKey = randomKey();
  const ownContent = ownKeyContent(roomId, userId, deviceId, ownKey);

  const store = new CallKeyStore();
  const controller = new AbortController();
  const pending = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  const shareRounds = new Map<string, number>();

  let unwatch: (() => void) | null = null;
  let requestCount = 0;
  let markNegotiated: ((granted: boolean) => void) | null = null;
  const negotiated = new Promise<boolean>((resolve) => {
    markNegotiated = resolve;
  });

  const post = (message: object): Promise<boolean> => driver.send(JSON.stringify(message), controller.signal);

  const ask = async (action: string, data: unknown): Promise<unknown> => {
    requestCount += 1;
    const requestId = `${KEY_WIDGET_ID}-${requestCount}`;
    const answered = new Promise<unknown>((resolve, reject) => {
      pending.set(requestId, { resolve, reject });
    });
    await post({ api: FROM_WIDGET, widgetId: KEY_WIDGET_ID, requestId, action, data });
    return answered;
  };

  const sendOwnKey = async (peerUserId: string, peerDeviceId: string): Promise<void> => {
    const response = await ask(SEND_TO_DEVICE_ACTION, {
      type: KEY_EVENT_TYPE,
      encrypted: true,
      messages: { [peerUserId]: { [peerDeviceId]: ownContent } },
    });
    if (undeliveredTo(response).length > 0) throw new Error("key not delivered");
  };

  const shareOwnKey = async (peerUserId: string, peerDeviceId: string): Promise<void> => {
    if (peerUserId === userId && peerDeviceId === deviceId) return;
    const peer = participantIdentity(peerUserId, peerDeviceId);
    const round = (shareRounds.get(peer) ?? 0) + 1;
    shareRounds.set(peer, round);
    for (let attempt = 0; !controller.signal.aborted && shareRounds.get(peer) === round; attempt += 1) {
      try {
        await sendOwnKey(peerUserId, peerDeviceId);
        console.log(`${LOG} own key shared`, peer, OWN_KEY_INDEX);
        return;
      } catch (error) {
        console.log(`${LOG} own key share failed`, peer, String(error));
      }
      await wait(shareRetriesMs[Math.min(attempt, shareRetriesMs.length - 1)] ?? 0);
    }
  };

  const shareWithIdentity = (identity: string): void => {
    const peer = splitIdentity(identity);
    if (!peer) {
      console.log(`${LOG} unparsable remote identity`, identity);
      return;
    }
    void shareOwnKey(peer.userId, peer.deviceId);
  };

  const receive = (data: unknown): void => {
    const key = parseKeyMessage(roomId, data);
    if (!key) return;
    console.log(`${LOG} key received`, key.identity, key.index);
    store.add(key);
    if (!shareRounds.has(key.identity)) void shareOwnKey(key.userId, key.deviceId);
  };

  const settle = (envelope: WidgetEnvelope): void => {
    const requestId = typeof envelope.requestId === "string" ? envelope.requestId : "";
    const waiter = pending.get(requestId);
    if (!waiter) return;
    pending.delete(requestId);
    const failure = responseError(envelope.response);
    if (failure) waiter.reject(new Error(failure));
    else waiter.resolve(envelope.response);
  };

  const answer = async (envelope: WidgetEnvelope): Promise<void> => {
    const action = envelope.action;
    let data: Record<string, unknown> = {};
    if (action === CAPABILITIES_ACTION) {
      data = { capabilities: KEY_CAPABILITIES };
    } else if (action === SEND_TO_DEVICE_ACTION) {
      receive(envelope.data);
    }
    await post({ ...envelope, response: data });
    if (action === NOTIFY_CAPABILITIES_ACTION) {
      const approved = approvedCapabilities(envelope.data);
      console.log(`${LOG} capabilities granted`, approved);
      markNegotiated?.(KEY_CAPABILITIES.every((capability) => approved.includes(capability)));
    }
  };

  const pump = async (): Promise<void> => {
    for (;;) {
      const raw = await driver.receive(controller.signal);
      if (raw === undefined) return;
      let envelope: WidgetEnvelope;
      try {
        envelope = JSON.parse(raw) as WidgetEnvelope;
      } catch {
        continue;
      }
      if (envelope.api === FROM_WIDGET || envelope.response !== undefined) {
        settle(envelope);
        continue;
      }
      if (envelope.api !== TO_WIDGET) continue;
      await answer(envelope);
    }
  };

  const stop = (): void => {
    store.detach();
    unwatch?.();
    unwatch = null;
    for (const waiter of pending.values()) waiter.reject(new Error("key channel stopped"));
    pending.clear();
    controller.abort();
    console.log(`${LOG} key channel stopped`, roomId, store.count);
  };

  void driver
    .run(controller.signal)
    .catch(() => undefined)
    .then(() => markNegotiated?.(false));
  void pump().catch(() => markNegotiated?.(false));

  console.log(`${LOG} key channel started`, roomId, ownIdentity);
  if (!(await Promise.race([negotiated, wait(negotiationMs).then(() => false)]))) {
    stop();
    throw new Error("key channel not negotiated");
  }

  return {
    attach: (media) => {
      unwatch?.();
      store.attach((key) => {
        void media
          .applyKey(key.identity, key.key, key.index)
          .then(() => console.log(`${LOG} key applied`, key.identity, key.index))
          .catch((error) => console.log(`${LOG} key apply failed`, key.identity, String(error)));
      });
      const remotes = media.remoteIdentities();
      console.log(`${LOG} media session attached`, remotes);
      for (const identity of remotes) if (!shareRounds.has(identity)) shareWithIdentity(identity);
      unwatch = media.watchRemotes(shareWithIdentity);
    },
    seal: async (media) => {
      const identity = media.localIdentity();
      if (identity.length === 0) throw new Error("no local identity to seal");
      await media.applyKey(identity, ownKey, OWN_KEY_INDEX);
      await media.encryptOutgoing();
      console.log(`${LOG} outgoing encryption enabled`, identity, OWN_KEY_INDEX);
    },
    stop,
  };
};
