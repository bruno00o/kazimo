import { setTimeout as sleep } from "node:timers/promises";
import {
  type Contact,
  RING_MAX_CALLER_NAME_LENGTH,
  RING_MAX_DEVICE_TOKENS,
  RING_PATH,
  type RingDevices,
  type RingRequest,
  type RingResponse,
  type RingResult,
} from "@kazimo/shared";
import type { KioskBridgeApi } from "./bridge";
import type { RingConfig } from "./config";
import { describeCause } from "./serial";

export const RING_TIMEOUT_MS = 6000;
export const RING_FIRST_RETRY_MS = 2000;
export const RING_LONGEST_RETRY_MS = 16_000;
export const RING_GIVE_UP_MS = 90_000;

const SERVER_FAULT_STATUS = 500;
const NO_ANSWER_STATUS = 0;
const TOO_MANY_STATUS = 429;
const LOGGABLE_WORD = /^[\w.]{1,40}$/;

export interface RingTransport {
  readonly send: typeof fetch;
  readonly wait: (ms: number, unless: AbortSignal) => Promise<void>;
  readonly now: () => number;
}

export const systemRingTransport: RingTransport = {
  send: fetch,
  wait: (ms, unless) => sleep(ms, undefined, { signal: unless }).catch(() => undefined),
  now: Date.now,
};

export interface RingDeviceBook {
  readonly tokens: (userId: string) => string[];
  readonly forget: (userId: string, tokens: readonly string[]) => void;
  readonly reportStale: (userId: string, tokens: string[]) => void;
}

const log = (message: string) => console.log(`[kazimod] ${new Date().toISOString()} ring: ${message}`);

export const ringUrl = (base: string): string => `${base.replace(/\/$/, "")}${RING_PATH}`;

export const mergedDeviceTokens = (
  config: RingConfig,
  userId: string,
  dynamic: readonly string[],
): string[] =>
  [...new Set([...(config.deviceTokens[userId] ?? []), ...dynamic])].slice(0, RING_MAX_DEVICE_TOKENS);

export const prunedRingDevices = (
  devices: RingDevices,
  userId: string,
  tokens: readonly string[],
): RingDevices => {
  const known = devices[userId];
  if (!known) return devices;
  const dead = new Set(tokens);
  const kept = known.filter((token) => !dead.has(token));
  if (kept.length === known.length) return devices;
  const next = { ...devices };
  if (kept.length === 0) delete next[userId];
  else next[userId] = kept;
  return next;
};

export const ringRequestFor = (
  config: RingConfig,
  contact: Contact,
  callId: string,
  dynamic: readonly string[] = [],
): RingRequest | null => {
  const deviceTokens = mergedDeviceTokens(config, contact.userId, dynamic);
  if (deviceTokens.length === 0) return null;
  return {
    callee: { deviceTokens },
    caller: { name: config.callerName.slice(0, RING_MAX_CALLER_NAME_LENGTH) },
    roomId: contact.roomId,
    callId,
  };
};

const mayPass = (status: number): boolean => status >= SERVER_FAULT_STATUS || status === TOO_MANY_STATUS;

export type RingOutcome =
  | { readonly t: "answered"; readonly response: RingResponse }
  | { readonly t: "refused"; readonly why: string }
  | { readonly t: "failed"; readonly why: string };

const loggable = (value: unknown): string[] =>
  typeof value === "string" && LOGGABLE_WORD.test(value) ? [value] : [];

const refusalOf = async (response: Response): Promise<string> => {
  const body = (await response.json().catch(() => null)) as { error?: unknown; field?: unknown } | null;
  return [String(response.status), ...loggable(body?.error), ...loggable(body?.field)].join(" ");
};

export const postRing = async (
  config: RingConfig,
  request: RingRequest,
  send: typeof fetch = fetch,
): Promise<RingOutcome> => {
  try {
    const response = await send(ringUrl(config.url), {
      method: "POST",
      headers: { authorization: `Bearer ${config.token}`, "content-type": "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(RING_TIMEOUT_MS),
    });
    if (response.ok) {
      const answer = (await response.json()) as RingResponse | null;
      if (Array.isArray(answer?.results)) return { t: "answered", response: answer };
      return { t: "failed", why: `${response.status} without results` };
    }
    const why = await refusalOf(response);
    return { t: mayPass(response.status) ? "failed" : "refused", why };
  } catch (error) {
    return { t: "failed", why: describeCause(error) };
  }
};

const mayStillRing = (result: RingResult): boolean =>
  !result.stale && (result.status === NO_ANSWER_STATUS || mayPass(result.status));

const tokensWhere = (
  request: RingRequest,
  response: RingResponse,
  keep: (result: RingResult) => boolean,
): string[] => [
  ...new Set(
    response.results.filter(keep).flatMap((result) => {
      const token = request.callee.deviceTokens[result.index];
      return token ? [token] : [];
    }),
  ),
];

export const staleTokensOf = (request: RingRequest, response: RingResponse): string[] =>
  tokensWhere(request, response, (result) => result.stale);

export const tokensLeftToRing = (request: RingRequest, outcome: RingOutcome): string[] => {
  if (outcome.t === "refused") return [];
  if (outcome.t === "failed") return request.callee.deviceTokens;
  if (outcome.response.results.some((result) => result.ok)) return [];
  return tokensWhere(request, outcome.response, mayStillRing);
};

const phoneSummary = (result: RingResult): string =>
  [
    `#${result.index}`,
    String(result.status),
    ...loggable(result.reason),
    ...(result.stale ? ["dead"] : []),
  ].join(" ");

export const ringSummary = (response: RingResponse): string => {
  const delivered = response.results.filter((result) => result.ok).length;
  const phones = response.results.map(phoneSummary).join(", ");
  return `${delivered}/${response.results.length} phones rang for ${response.callId}: ${phones}`;
};

const forgetDeadPhones = (contact: Contact, stale: string[], book: RingDeviceBook) => {
  if (stale.length === 0) return;
  const dynamic = book.tokens(contact.userId);
  const published = stale.filter((token) => dynamic.includes(token));
  const fromEnv = stale.length - published.length;
  if (fromEnv > 0) log(`${fromEnv} dead device tokens come from the env override and stay`);
  if (published.length === 0) return;
  book.forget(contact.userId, published);
  book.reportStale(contact.userId, published);
};

export const ringContact = async (
  config: RingConfig | null,
  contact: Contact,
  callId: string,
  book: RingDeviceBook,
  offScreen: AbortSignal,
  transport: RingTransport = systemRingTransport,
): Promise<void> => {
  if (!config) return;
  let request = ringRequestFor(config, contact, callId, book.tokens(contact.userId));
  if (!request) {
    log(`no device token known for ${contact.displayName}`);
    return;
  }
  const startedAt = transport.now();
  let pause = RING_FIRST_RETRY_MS;
  while (true) {
    const outcome = await postRing(config, request, transport.send);
    if (outcome.t === "answered") {
      log(ringSummary(outcome.response));
      forgetDeadPhones(contact, staleTokensOf(request, outcome.response), book);
    } else log(`gateway ${outcome.t === "refused" ? "refused the ring" : "failed"}: ${outcome.why}`);

    const deviceTokens = tokensLeftToRing(request, outcome);
    if (deviceTokens.length === 0) return;
    if (transport.now() + pause - startedAt > RING_GIVE_UP_MS) {
      log(`gave up on ${callId} after ${Math.round((transport.now() - startedAt) / 1000)}s`);
      return;
    }
    await transport.wait(pause, offScreen);
    if (offScreen.aborted) {
      log(`no more attempts for ${callId}: ${offScreen.reason}`);
      return;
    }
    pause = Math.min(pause * 2, RING_LONGEST_RETRY_MS);
    request = { ...request, callee: { deviceTokens } };
  }
};

type RingBridge = Pick<KioskBridgeApi, "contacts" | "ringDevices" | "setRingDevices" | "send">;

const ringBookOf = (bridge: RingBridge): RingDeviceBook => ({
  tokens: (userId) => bridge.ringDevices()[userId] ?? [],
  forget: (userId, tokens) => bridge.setRingDevices(prunedRingDevices(bridge.ringDevices(), userId, tokens)),
  reportStale: (userId, tokens) => {
    bridge.send({ type: "ring-stale", userId, tokens });
  },
});

export const ringPlacedCall = async (
  config: RingConfig | null,
  bridge: RingBridge,
  roomId: string,
  callId: string,
  offScreen: AbortSignal,
  transport: RingTransport = systemRingTransport,
): Promise<void> => {
  const contact = bridge.contacts().find((candidate) => candidate.roomId === roomId);
  if (!contact) {
    log("a call was placed to a room that is no contact");
    return;
  }
  await ringContact(config, contact, callId, ringBookOf(bridge), offScreen, transport);
};

export interface CallRinger {
  readonly placed: (roomId: string) => void;
  readonly changed: (call: { active: boolean; answered?: boolean }) => void;
  readonly offScreen: () => void;
}

export const createCallRinger = (
  config: RingConfig | null,
  bridge: RingBridge,
  transport: RingTransport = systemRingTransport,
): CallRinger => {
  let current: AbortController | null = null;
  const stop = (why: string) => {
    current?.abort(why);
    current = null;
  };
  const offScreen = () => stop("the call left the screen");
  return {
    placed: (roomId) => {
      offScreen();
      current = new AbortController();
      void ringPlacedCall(config, bridge, roomId, crypto.randomUUID(), current.signal, transport).catch(
        (error) => log(`ringing stopped: ${describeCause(error)}`),
      );
    },
    changed: ({ active, answered }) => {
      if (!active) offScreen();
      else if (answered) stop("the call was answered");
    },
    offScreen,
  };
};
