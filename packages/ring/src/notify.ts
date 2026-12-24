import { isRingDeviceToken, isRoomId } from "@kazimo/shared";
import { deliverySummary } from "./apns";
import type { RateLimiter } from "./limit";
import { type LogGate, log } from "./log";
import { type MessageDelivery, type MessagePusher, messagePayloadOf } from "./message";

export const NOTIFY_PATH = "/_matrix/push/v1/notify";
export const MAX_NOTIFY_BODY_BYTES = 16_384;
export const MAX_PUSHKEY_LENGTH = 512;
export const MAX_APP_ID_LENGTH = 128;
export const MAX_EVENT_ID_LENGTH = 255;
export const MAX_NOTIFY_DEVICES = 8;

const EVENT_ID_PATTERN = /^\$[!-~]+$/;

export interface NotifyDevice {
  appId: string;
  pushkey: string;
}

export interface Notification {
  eventId: string | null;
  roomId: string | null;
  unread: number | null;
  devices: NotifyDevice[];
}

export interface NotifyResponse {
  rejected: string[];
}

export interface MatrixErrorResponse {
  errcode: string;
  error: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isEventId = (value: unknown): value is string =>
  typeof value === "string" && value.length <= MAX_EVENT_ID_LENGTH && EVENT_ID_PATTERN.test(value);

const unreadOf = (counts: unknown): number | null => {
  if (!isRecord(counts)) return null;
  const unread = counts.unread;
  if (typeof unread !== "number" || !Number.isFinite(unread) || unread < 0) return null;
  return Math.floor(unread);
};

const deviceOf = (value: unknown): NotifyDevice | null => {
  if (!isRecord(value)) return null;
  const appId = value.app_id;
  const pushkey = value.pushkey;
  if (typeof appId !== "string" || typeof pushkey !== "string") return null;
  if (appId.length === 0 || appId.length > MAX_APP_ID_LENGTH) return null;
  if (pushkey.length === 0 || pushkey.length > MAX_PUSHKEY_LENGTH) return null;
  return { appId, pushkey };
};

export const parseNotifyRequest = (value: unknown): Notification | null => {
  if (!isRecord(value)) return null;
  const notification = value.notification;
  if (!isRecord(notification)) return null;
  const raw = notification.devices;
  if (!Array.isArray(raw) || raw.length > MAX_NOTIFY_DEVICES) return null;
  const devices: NotifyDevice[] = [];
  for (const entry of raw) {
    const device = deviceOf(entry);
    if (!device) return null;
    devices.push(device);
  }
  return {
    eventId: isEventId(notification.event_id) ? notification.event_id : null,
    roomId: isRoomId(notification.room_id) ? notification.room_id : null,
    unread: unreadOf(notification.counts),
    devices,
  };
};

export interface NotifyHandlerDeps {
  appId: string;
  pusher: MessagePusher;
  limiter: RateLimiter;
  refusals: LogGate;
  lifetimeSeconds: number;
  now?: () => number;
  onLog?: (message: string) => void;
}

const matrixError = (status: number, errcode: string, error: string): Response =>
  Response.json({ errcode, error } satisfies MatrixErrorResponse, { status });

const accepted = (rejected: string[]): Response => Response.json({ rejected } satisfies NotifyResponse);

const tooLarge = (request: Request): boolean => {
  const declared = Number(request.headers.get("content-length") ?? "0");
  return Number.isFinite(declared) && declared > MAX_NOTIFY_BODY_BYTES;
};

const suffixOf = (rejected: number, throttled: number): string =>
  (rejected > 0 ? `, ${rejected} rejected` : "") + (throttled > 0 ? `, ${throttled} throttled` : "");

export const handleNotify = async (request: Request, deps: NotifyHandlerDeps): Promise<Response> => {
  const now = deps.now ?? Date.now;
  const write = deps.onLog ?? log;
  const refuse = (errcode: string, error: string): Response => {
    const refused = deps.refusals.countToReport(now());
    if (refused > 0) write(`notifications refused: ${refused}, the last one because ${error}`);
    return matrixError(400, errcode, error);
  };
  if (tooLarge(request)) {
    return refuse("M_TOO_LARGE", "the notification is larger than a push notification can be");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return refuse("M_NOT_JSON", "the notification could not be read as json");
  }
  const notification = parseNotifyRequest(body);
  if (!notification) {
    return refuse("M_BAD_JSON", "the notification does not match the push gateway schema");
  }

  const rejected: string[] = [];
  const mine: string[] = [];
  for (const device of notification.devices) {
    if (device.appId !== deps.appId) continue;
    if (isRingDeviceToken(device.pushkey)) mine.push(device.pushkey);
    else rejected.push(device.pushkey);
  }

  const { eventId, roomId } = notification;
  if (eventId === null || roomId === null) {
    write(`notify carried no event for ${mine.length} devices, nothing to alert`);
    return accepted(rejected);
  }

  const at = now();
  const targets: string[] = [];
  let throttled = 0;
  for (const pushkey of new Set(mine)) {
    if (deps.limiter.allow(pushkey, at)) targets.push(pushkey);
    else throttled += 1;
  }
  let deliveries: MessageDelivery[] = [];
  if (targets.length > 0) {
    try {
      deliveries = await deps.pusher.push(
        targets,
        messagePayloadOf(roomId, eventId, notification.unread),
        Math.floor(at / 1000) + deps.lifetimeSeconds,
      );
    } catch (error) {
      write(`notify unavailable: ${error instanceof Error ? error.message : "unknown"}`);
      return matrixError(502, "M_UNKNOWN", "the push service is unavailable");
    }
  }

  for (const delivery of deliveries) {
    if (!delivery.ok) deps.limiter.release(delivery.pushkey, at);
    if (delivery.stale) rejected.push(delivery.pushkey);
  }
  const outcome = deliveries.length > 0 ? deliverySummary(deliveries) : "no device to alert";
  write(`notify ${eventId}: ${outcome}${suffixOf(rejected.length, throttled)}`);

  const alerted = deliveries.some((delivery) => delivery.ok);
  const worthRetrying = throttled > 0 || deliveries.some((delivery) => !delivery.ok && !delivery.stale);
  if (!alerted && worthRetrying) {
    return matrixError(502, "M_UNKNOWN", "no device was alerted, the notification can be sent again");
  }
  return accepted(rejected);
};
