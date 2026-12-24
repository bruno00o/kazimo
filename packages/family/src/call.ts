import type { ClientLike } from "@unomed/react-native-matrix-sdk";
import type { PresencePort } from "./call-presence";
import { authorizedFetch, type BearerRequest } from "./http";

export type SfuToken = {
  url: string;
  jwt: string;
};

export type SfuClaims = {
  room: string;
  identity: string;
};

const RTC_MEMBER_EVENT_TYPE = "org.matrix.msc3401.call.member";
const RTC_APPLICATION = "m.call";
const RTC_ROOM_CALL_ID = "";
const RTC_ROOM_SCOPE = "m.room";
const LIVEKIT_FOCUS_TYPE = "livekit";
const OLDEST_MEMBERSHIP_SELECTION = "oldest_membership";
const MEMBERSHIP_EXPIRY_MS = 4 * 60 * 60 * 1000;
const CLEARED_MEMBERSHIP = {};
const JOINED_AT_FIELD = "dev.kazimo.joined_at";

const DELAY_PARAMETER = "org.matrix.msc4140.delay";
const DELAYED_EVENTS_PATH = "/_matrix/client/unstable/org.matrix.msc4140/delayed_events";
const REFUSED = [400, 403, 404];
const NOT_FOUND = "M_NOT_FOUND";
const UNRECOGNIZED = "M_UNRECOGNIZED";

const csApiBase = (client: ClientLike): string => client.session().homeserverUrl.replace(/\/+$/, "");

export const rtcFocusUrl = async (homeserver: string): Promise<string> => {
  const res = await fetch(`${homeserver}/.well-known/matrix/client`);
  if (!res.ok) throw new Error(`well-known ${res.status}`);
  const body = (await res.json()) as {
    "org.matrix.msc4143.rtc_foci"?: Array<{ type: string; livekit_service_url?: string }>;
  };
  const focus = body["org.matrix.msc4143.rtc_foci"]?.find(
    (entry) => entry.type === "livekit" && typeof entry.livekit_service_url === "string",
  );
  if (!focus?.livekit_service_url) throw new Error("no livekit focus advertised");
  return focus.livekit_service_url;
};

const openIdToken = async (client: ClientLike): Promise<unknown> => {
  const userId = client.session().userId;
  const base = csApiBase(client);
  const res = await authorizedFetch(
    client,
    `${base}/_matrix/client/v3/user/${encodeURIComponent(userId)}/openid/request_token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    },
  );
  if (!res.ok) throw new Error(`openid ${res.status} ${await res.text()}`);
  return res.json();
};

export const sfuToken = async (
  serviceUrl: string,
  client: ClientLike,
  roomName: string,
): Promise<SfuToken> => {
  const res = await fetch(`${serviceUrl}/sfu/get`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      room: roomName,
      openid_token: await openIdToken(client),
      device_id: client.deviceId(),
    }),
  });
  if (!res.ok) throw new Error(`sfu ${res.status} ${await res.text()}`);
  const body = (await res.json()) as SfuToken;
  return { url: body.url, jwt: body.jwt };
};

const membershipStateKey = (userId: string, deviceId: string): string =>
  `_${userId}_${deviceId}_${RTC_APPLICATION}`;

const membershipPath = (client: ClientLike, roomId: string): string => {
  const { userId, deviceId } = client.session();
  const stateKey = membershipStateKey(userId, deviceId);
  return `${csApiBase(client)}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${RTC_MEMBER_EVENT_TYPE}/${encodeURIComponent(stateKey)}`;
};

const jsonRequest = (method: string, body: unknown): BearerRequest => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const putMembership = async (client: ClientLike, roomId: string, content: unknown): Promise<void> => {
  const res = await authorizedFetch(client, membershipPath(client, roomId), jsonRequest("PUT", content));
  if (!res.ok) throw new Error(`rtc membership ${res.status} ${await res.text()}`);
};

const membershipContent = (client: ClientLike, roomId: string, serviceUrl: string, now: number) => {
  const { userId, deviceId } = client.session();
  return {
    application: RTC_APPLICATION,
    call_id: RTC_ROOM_CALL_ID,
    scope: RTC_ROOM_SCOPE,
    device_id: deviceId,
    membershipID: `${userId}:${deviceId}`,
    expires: MEMBERSHIP_EXPIRY_MS,
    focus_active: { type: LIVEKIT_FOCUS_TYPE, focus_selection: OLDEST_MEMBERSHIP_SELECTION },
    foci_preferred: [{ type: LIVEKIT_FOCUS_TYPE, livekit_service_url: serviceUrl, livekit_alias: roomId }],
    [JOINED_AT_FIELD]: now,
  };
};

type StateEvent = {
  type?: unknown;
  state_key?: unknown;
  origin_server_ts?: unknown;
  content?: { created_ts?: unknown; expires?: unknown };
};

const isOngoing = ({ origin_server_ts: sentAt, content }: StateEvent, now: number): boolean => {
  if (!content || Object.keys(content).length === 0) return false;
  const since = typeof content.created_ts === "number" ? content.created_ts : Number(sentAt);
  const lasts = typeof content.expires === "number" ? content.expires : MEMBERSHIP_EXPIRY_MS;
  return since + lasts > now;
};

export const someoneElseInCall = async (client: ClientLike, roomId: string): Promise<boolean> => {
  const res = await authorizedFetch(
    client,
    `${csApiBase(client)}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state`,
  );
  if (!res.ok) throw new Error(`room state ${res.status}`);
  const { userId, deviceId } = client.session();
  const ownKey = membershipStateKey(userId, deviceId);
  return ((await res.json()) as StateEvent[]).some(
    (event) =>
      event.type === RTC_MEMBER_EVENT_TYPE && event.state_key !== ownKey && isOngoing(event, Date.now()),
  );
};

const errorCodeOf = async (res: Response): Promise<string | null> => {
  const body = (await res.json().catch(() => null)) as { errcode?: unknown } | null;
  return typeof body?.errcode === "string" ? body.errcode : null;
};

const updateDelayedLeave = async (
  client: ClientLike,
  delayId: string,
  action: "send" | "restart" | "cancel",
): Promise<boolean> => {
  const url = `${csApiBase(client)}${DELAYED_EVENTS_PATH}/${encodeURIComponent(delayId)}`;
  const res = await authorizedFetch(client, `${url}/${action}`, { method: "POST" });
  if (res.ok) return true;
  const code = await errorCodeOf(res);
  if (code === NOT_FOUND) return false;
  if (code !== UNRECOGNIZED) throw new Error(`delayed leave ${action} ${res.status}`);
  const legacy = await authorizedFetch(client, url, jsonRequest("POST", { action }));
  if (legacy.ok) return true;
  if ((await errorCodeOf(legacy)) === NOT_FOUND) return false;
  throw new Error(`delayed leave ${action} ${legacy.status}`);
};

type DelayedEvent = { delay_id?: unknown; room_id?: unknown; type?: unknown; state_key?: unknown };

export const presencePort = (client: ClientLike, roomId: string): PresencePort => ({
  async scheduleLeave(delayMs) {
    const url = `${membershipPath(client, roomId)}?${DELAY_PARAMETER}=${delayMs}`;
    const res = await authorizedFetch(client, url, jsonRequest("PUT", CLEARED_MEMBERSHIP));
    if (REFUSED.includes(res.status)) return null;
    if (!res.ok) throw new Error(`delayed leave ${res.status}`);
    const { delay_id: delayId } = (await res.json()) as { delay_id?: unknown };
    return typeof delayId === "string" ? delayId : null;
  },
  async scheduledLeaves() {
    const res = await authorizedFetch(client, `${csApiBase(client)}${DELAYED_EVENTS_PATH}`);
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`delayed leaves ${res.status}`);
    const body = (await res.json()) as { scheduled?: DelayedEvent[]; delayed_events?: DelayedEvent[] };
    const { userId, deviceId } = client.session();
    const stateKey = membershipStateKey(userId, deviceId);
    return [...(body.scheduled ?? []), ...(body.delayed_events ?? [])].flatMap((event) =>
      event.room_id === roomId &&
      event.type === RTC_MEMBER_EVENT_TYPE &&
      event.state_key === stateKey &&
      typeof event.delay_id === "string"
        ? [event.delay_id]
        : [],
    );
  },
  postponeLeave: (delayId) => updateDelayedLeave(client, delayId, "restart"),
  sendLeave: (delayId) => updateDelayedLeave(client, delayId, "send"),
  cancelLeave: (delayId) => updateDelayedLeave(client, delayId, "cancel"),
  async announce(serviceUrl) {
    await putMembership(client, roomId, membershipContent(client, roomId, serviceUrl, Date.now()));
  },
  async announced() {
    const res = await authorizedFetch(client, membershipPath(client, roomId));
    if (res.status === 404) return false;
    if (!res.ok) throw new Error(`rtc membership ${res.status}`);
    return Object.keys((await res.json()) as object).length > 0;
  },
  async clear() {
    await putMembership(client, roomId, CLEARED_MEMBERSHIP);
  },
});

export const sfuClaims = (jwt: string): SfuClaims | null => {
  try {
    const [, payload] = jwt.split(".");
    const decoded = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as {
      video?: { room?: string };
      sub?: string;
    };
    return { room: decoded.video?.room ?? "", identity: decoded.sub ?? "" };
  } catch {
    return null;
  }
};
