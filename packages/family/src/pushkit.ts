import {
  contactStateKeyOf,
  isRingDeviceToken,
  RING_EVENT_TYPE,
  type RingDevicesContent,
  ringDeviceIsCurrent,
  withRingDevice,
} from "@kazimo/shared";
import type { ClientLike } from "@unomed/react-native-matrix-sdk";
import { NativeModules, Platform } from "react-native";
import { existingRoomStateContent, frameDirectRoom, putRoomState } from "./frame";
import { createInTurn } from "./in-turn";
import type { PendingRingCalls } from "./pending-calls";
import { isJoinedRoom } from "./rooms";

type VoipPush = typeof import("react-native-voip-push-notification").default;
type VoipCachedEvent = { name?: unknown; data?: unknown };

const NATIVE_MODULE_NAME = "RNVoipPushNotificationManager";
const TOKEN_TIMEOUT_MS = 10_000;
const NOTIFICATION_EVENT_NAME = "RNVoipPushRemoteNotificationReceivedEvent";

let pendingModule: Promise<VoipPush | null> | null = null;

const voipPush = (): Promise<VoipPush | null> => {
  pendingModule ??= (async () => {
    if (Platform.OS !== "ios") return null;
    if (!NativeModules[NATIVE_MODULE_NAME]) return null;
    try {
      return (await import("react-native-voip-push-notification")).default;
    } catch {
      return null;
    }
  })();
  return pendingModule;
};

type TokenSource = Pick<VoipPush, "addEventListener" | "removeEventListener" | "registerVoipToken">;

export const awaitVoipToken = (source: TokenSource, timeoutMs: number): Promise<string | null> =>
  new Promise((resolve) => {
    const finish = (token: string | null) => {
      clearTimeout(timer);
      source.removeEventListener("register");
      resolve(token);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    source.addEventListener("register", (token) => {
      if (isRingDeviceToken(token)) finish(token);
    });
    source.registerVoipToken();
  });

let pendingToken: Promise<string | null> | null = null;

export const voipToken = async (): Promise<string | null> => {
  const module = await voipPush();
  if (!module) return null;
  pendingToken ??= awaitVoipToken(module, TOKEN_TIMEOUT_MS).finally(() => {
    pendingToken = null;
  });
  return pendingToken;
};

export const recallCachedRings = (pending: PendingRingCalls, events: unknown): void => {
  if (!Array.isArray(events)) return;
  for (const event of events as VoipCachedEvent[]) {
    if (event?.name === NOTIFICATION_EVENT_NAME) pending.recall(event.data);
  }
};

export const startVoipRings = async (pending: PendingRingCalls): Promise<() => void> => {
  const module = await voipPush();
  if (!module) return () => {};
  module.addEventListener("notification", (payload) => {
    pending.remember(payload);
  });
  module.addEventListener("didLoadWithEvents", (events) => recallCachedRings(pending, events));
  module.registerVoipToken();
  return () => {
    module.removeEventListener("notification");
    module.removeEventListener("didLoadWithEvents");
  };
};

export const ringUpdate = (
  current: unknown,
  deviceId: string,
  token: string,
  now: number,
): RingDevicesContent | null =>
  ringDeviceIsCurrent(current, deviceId, token)
    ? null
    : withRingDevice(current, { deviceId, token, updatedAt: now });

export const publishRingDevice = async (
  client: ClientLike,
  roomId: string,
  deviceId: string,
  token: string,
): Promise<void> => {
  const stateKey = contactStateKeyOf(client.userId());
  const current = await existingRoomStateContent(client, roomId, RING_EVENT_TYPE, stateKey);
  const next = ringUpdate(current, deviceId, token, Date.now());
  if (next) await putRoomState(client, roomId, RING_EVENT_TYPE, stateKey, next);
};

const inTurn = createInTurn();

export const publishVoipToken = (
  client: ClientLike,
  deviceId: string,
  knownRoomId: string | null = null,
): Promise<void> =>
  inTurn(async () => {
    if (!deviceId) return;
    const token = await voipToken();
    if (!token) return;
    const roomId = knownRoomId ?? (await frameDirectRoom(client));
    if (!roomId || !(await isJoinedRoom(client, roomId))) return;
    await publishRingDevice(client, roomId, deviceId, token);
  });
