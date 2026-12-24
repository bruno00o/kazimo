import {
  CONTACT_EVENT_TYPE,
  CONTROL_ADMIN_POWER_LEVEL,
  CONTROL_EVENT_TYPE,
  contactOf,
  contactStateKeyOf,
  controlAdminsOf,
  FRAME_EVENT_TYPE,
  type FrameContact,
  type FrameLanguage,
  type FrameSettings,
  frameSettingsOf,
  frameSettingsWith,
  frameStatusOf,
  isRoomId,
  type RoomAuthority,
  roomCreatorsOf,
  SETTINGS_EVENT_TYPE,
  SETTINGS_STATE_KEY,
} from "@kazimo/shared";
import type { ClientLike } from "@unomed/react-native-matrix-sdk";
import { authorizedFetch } from "./http";
import { existingDirectRoom, type FrameScope } from "./rooms";

type Sdk = typeof import("@unomed/react-native-matrix-sdk");

export type FrameLink = { frameUserId: string; controlRoomId: string };

export type StateEvent = { type: string; stateKey: string; sender: string; content: unknown };

export type FrameAdmin = { userId: string; level: number; isSelf: boolean };

export type FrameAdmins = { admins: FrameAdmin[]; myLevel: number };

const CREATE_EVENT_TYPE = "m.room.create";
const POWER_LEVELS_EVENT_TYPE = "m.room.power_levels";
const MEMBER_EVENT_TYPE = "m.room.member";
const PRESENT_MEMBERSHIPS: readonly unknown[] = ["join", "invite"];
const CREATOR_POWER_LEVEL = Number.POSITIVE_INFINITY;
const DEFAULT_POWER_LEVEL = 0;
const CONTROL_MARKER_STATE_KEY = "";
const REMOVED_CONTACT_CONTENT = {};
const NOT_FOUND = 404;
const FORGOTTEN_FRAME = "{}";
const DIRECT_MEMBER_LIMIT = 2n;

const USER_ID = /^@[^\s:]+:[^\s:]+(?::[0-9]{1,5})?$/;

let pendingSdk: Promise<Sdk> | null = null;

const sdk = (): Promise<Sdk> => {
  pendingSdk ??= import("@unomed/react-native-matrix-sdk");
  return pendingSdk;
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

export const frameLinkOf = (raw: string | undefined): FrameLink | null => {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const record = asRecord(parsed);
  if (!record) return null;
  const { frameUserId, controlRoomId } = record;
  if (typeof frameUserId !== "string" || typeof controlRoomId !== "string") return null;
  if (!USER_ID.test(frameUserId) || !isRoomId(controlRoomId)) return null;
  return { frameUserId, controlRoomId };
};

export const stateEventsOf = (payload: unknown): StateEvent[] => {
  if (!Array.isArray(payload)) return [];
  return payload.flatMap((entry) => {
    const record = asRecord(entry);
    if (!record) return [];
    const type = record.type;
    const stateKey = record.state_key;
    const sender = record.sender;
    if (typeof type !== "string" || typeof stateKey !== "string") return [];
    return [{ type, stateKey, sender: typeof sender === "string" ? sender : "", content: record.content }];
  });
};

export const contactsOf = (payload: unknown): FrameContact[] =>
  stateEventsOf(payload)
    .filter((event) => event.type === CONTACT_EVENT_TYPE)
    .flatMap((event) => {
      const contact = contactOf(event.stateKey, event.content);
      return contact ? [contact] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));

export const frameLinkFromState = (roomId: string, payload: unknown, me: string): FrameLink | null => {
  if (!isRoomId(roomId)) return null;
  const events = stateEventsOf(payload);
  const marked = events.some(
    (event) => event.type === CONTROL_EVENT_TYPE && event.stateKey === CONTROL_MARKER_STATE_KEY,
  );
  if (!marked) return null;
  const creator = events.find((event) => event.type === CREATE_EVENT_TYPE)?.sender;
  if (!creator || creator === me || !USER_ID.test(creator)) return null;
  return { frameUserId: creator, controlRoomId: roomId };
};

const csApiBase = (client: ClientLike): string => client.session().homeserverUrl.replace(/\/+$/, "");

const roomState = async (client: ClientLike, roomId: string): Promise<unknown> => {
  const res = await authorizedFetch(
    client,
    `${csApiBase(client)}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state`,
  );
  if (!res.ok) throw new Error(`room state ${res.status}`);
  return res.json();
};

const stateEventUrl = (client: ClientLike, roomId: string, eventType: string, stateKey: string): string =>
  `${csApiBase(client)}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${encodeURIComponent(eventType)}/${encodeURIComponent(stateKey)}`;

export const existingRoomStateContent = async (
  client: ClientLike,
  roomId: string,
  eventType: string,
  stateKey: string,
): Promise<unknown> => {
  const res = await authorizedFetch(client, stateEventUrl(client, roomId, eventType, stateKey));
  if (res.status === NOT_FOUND) return null;
  if (!res.ok) throw new Error(`room state read ${res.status}`);
  return res.json();
};

export const putRoomState = async (
  client: ClientLike,
  roomId: string,
  eventType: string,
  stateKey: string,
  content: unknown,
): Promise<void> => {
  const res = await authorizedFetch(client, stateEventUrl(client, roomId, eventType, stateKey), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(content),
  });
  if (!res.ok) throw new Error(`room state write ${res.status}`);
};

const rememberFrame = (client: ClientLike, link: FrameLink): Promise<void> =>
  client.setAccountData(FRAME_EVENT_TYPE, JSON.stringify(link));

const discoverFrame = async (client: ClientLike): Promise<FrameLink | null> => {
  const { Membership } = await sdk();
  const me = client.userId();
  for (const room of client.rooms()) {
    if (room.membership() !== Membership.Joined) continue;
    const info = await room.roomInfo().catch(() => null);
    if (!info || info.isDirect) continue;
    const state = await roomState(client, room.id()).catch(() => null);
    if (state === null) continue;
    const link = frameLinkFromState(room.id(), state, me);
    if (link) return link;
  }
  return null;
};

export const linkFrame = async (client: ClientLike, link: FrameLink): Promise<void> => {
  await rememberFrame(client, link).catch(() => undefined);
};

export const frameLink = async (client: ClientLike): Promise<FrameLink | null> => {
  const stored = frameLinkOf(await client.accountData(FRAME_EVENT_TYPE).catch(() => undefined));
  if (stored) return stored;
  const discovered = await discoverFrame(client);
  if (discovered) await rememberFrame(client, discovered).catch(() => undefined);
  return discovered;
};

export const frameContacts = async (client: ClientLike, controlRoomId: string): Promise<FrameContact[]> =>
  contactsOf(await roomState(client, controlRoomId));

export const renamedContactContent = (previous: unknown, name: string): Record<string, unknown> => ({
  ...asRecord(previous),
  name: name.trim(),
});

export const setFrameContact = async (
  client: ClientLike,
  controlRoomId: string,
  userId: string,
  name: string,
): Promise<void> => {
  const stateKey = contactStateKeyOf(userId);
  const previous = await existingRoomStateContent(client, controlRoomId, CONTACT_EVENT_TYPE, stateKey);
  await putRoomState(
    client,
    controlRoomId,
    CONTACT_EVENT_TYPE,
    stateKey,
    renamedContactContent(previous, name),
  );
};

export const removeFrameContact = (
  client: ClientLike,
  controlRoomId: string,
  userId: string,
): Promise<void> =>
  putRoomState(client, controlRoomId, CONTACT_EVENT_TYPE, contactStateKeyOf(userId), REMOVED_CONTACT_CONTENT);

export const withAdminPower = (content: unknown, userId: string): Record<string, unknown> => {
  const current = asRecord(content) ?? {};
  const users = asRecord(current.users) ?? {};
  return { ...current, users: { ...users, [userId]: CONTROL_ADMIN_POWER_LEVEL } };
};

export const withoutAdminPower = (content: unknown, userId: string): Record<string, unknown> => {
  const current = asRecord(content) ?? {};
  const users = asRecord(current.users) ?? {};
  const remaining = Object.entries(users).filter(([id]) => id !== userId);
  return { ...current, users: Object.fromEntries(remaining) };
};

export const powerLevelOf = (content: unknown, userId: string): number => {
  const current = asRecord(content) ?? {};
  const level = asRecord(current.users)?.[userId];
  if (typeof level === "number") return level;
  return typeof current.users_default === "number" ? current.users_default : DEFAULT_POWER_LEVEL;
};

const authorityOf = (events: readonly StateEvent[]): RoomAuthority => {
  const stateOf = (type: string) => events.find((event) => event.type === type && event.stateKey === "");
  const create = stateOf(CREATE_EVENT_TYPE);
  return {
    creatorId: create?.sender || null,
    createContent: create?.content,
    powerLevels: stateOf(POWER_LEVELS_EVENT_TYPE)?.content,
  };
};

const presentMembersOf = (events: readonly StateEvent[]): string[] =>
  events
    .filter(
      (event) =>
        event.type === MEMBER_EVENT_TYPE &&
        PRESENT_MEMBERSHIPS.includes(asRecord(event.content)?.membership) &&
        USER_ID.test(event.stateKey),
    )
    .map((event) => event.stateKey);

export const adminsOf = (payload: unknown, frameUserId: string, me: string): FrameAdmins => {
  const events = stateEventsOf(payload);
  const authority = authorityOf(events);
  const creators = roomCreatorsOf(authority);
  const levelOf = (userId: string) =>
    creators.has(userId) ? CREATOR_POWER_LEVEL : powerLevelOf(authority.powerLevels, userId);
  const admins = controlAdminsOf(authority, presentMembersOf(events), frameUserId)
    .map((userId) => ({ userId, level: levelOf(userId), isSelf: userId === me }))
    .sort((a, b) => Number(b.isSelf) - Number(a.isSelf) || a.userId.localeCompare(b.userId));
  return { admins, myLevel: levelOf(me) };
};

export const canDemote = (admin: FrameAdmin, myLevel: number): boolean =>
  admin.isSelf || myLevel > admin.level;

const inviteUser = async (client: ClientLike, roomId: string, userId: string): Promise<void> => {
  const res = await authorizedFetch(
    client,
    `${csApiBase(client)}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/invite`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: userId }),
    },
  );
  if (!res.ok) throw new Error(`invite ${res.status}`);
};

export const roomStateContent = async (
  client: ClientLike,
  roomId: string,
  eventType: string,
  stateKey: string,
): Promise<unknown> => {
  const res = await authorizedFetch(client, stateEventUrl(client, roomId, eventType, stateKey));
  if (!res.ok) throw new Error(`room state read ${res.status}`);
  return res.json();
};

export const promoteAdmin = async (
  client: ClientLike,
  controlRoomId: string,
  userId: string,
): Promise<void> => {
  await inviteUser(client, controlRoomId, userId).catch((error) =>
    console.error("control invite failed", error),
  );
  const authority = authorityOf(stateEventsOf(await roomState(client, controlRoomId)));
  if (roomCreatorsOf(authority).has(userId)) return;
  const levels = await roomStateContent(client, controlRoomId, POWER_LEVELS_EVENT_TYPE, "");
  await putRoomState(client, controlRoomId, POWER_LEVELS_EVENT_TYPE, "", withAdminPower(levels, userId));
};

export const frameAdmins = async (
  client: ClientLike,
  controlRoomId: string,
  frameUserId: string,
): Promise<FrameAdmins> => adminsOf(await roomState(client, controlRoomId), frameUserId, client.userId());

export const demoteAdmin = async (
  client: ClientLike,
  controlRoomId: string,
  userId: string,
): Promise<void> => {
  const levels = await roomStateContent(client, controlRoomId, POWER_LEVELS_EVENT_TYPE, "");
  if (asRecord(asRecord(levels)?.users)?.[userId] === undefined) return;
  await putRoomState(client, controlRoomId, POWER_LEVELS_EVENT_TYPE, "", withoutAdminPower(levels, userId));
};

export const stepDownAdmin = async (client: ClientLike, link: FrameLink): Promise<void> => {
  await demoteAdmin(client, link.controlRoomId, client.userId());
  await client.setAccountData(FRAME_EVENT_TYPE, FORGOTTEN_FRAME).catch(() => undefined);
  await client
    .getRoom(link.controlRoomId)
    ?.leave()
    .catch(() => undefined);
};

export const adminSignalOf = (payload: unknown): boolean =>
  stateEventsOf(payload).some(
    (event) => event.type === FRAME_EVENT_TYPE && event.stateKey === "" && frameStatusOf(event.content),
  );

export const frameSendersOf = (payload: unknown): string[] =>
  stateEventsOf(payload)
    .filter((event) => event.type === FRAME_EVENT_TYPE && event.stateKey === "" && USER_ID.test(event.sender))
    .map((event) => event.sender);

type DirectScan = { frameUserIds: string[]; adminElsewhere: boolean };

const EMPTY_SCAN: DirectScan = { frameUserIds: [], adminElsewhere: false };

const scanFrameDirects = async (client: ClientLike): Promise<DirectScan> => {
  const { Membership } = await sdk();
  const frameUserIds = new Set<string>();
  let adminElsewhere = false;
  for (const room of client.rooms()) {
    if (room.membership() !== Membership.Joined) continue;
    const info = await room.roomInfo().catch(() => null);
    if (!info?.isDirect) continue;
    const state = await roomState(client, room.id()).catch(() => null);
    if (state === null) continue;
    for (const sender of frameSendersOf(state)) frameUserIds.add(sender);
    if (adminSignalOf(state)) adminElsewhere = true;
  }
  return { frameUserIds: [...frameUserIds], adminElsewhere };
};

export const frameMarkerOf = (payload: unknown): boolean =>
  stateEventsOf(payload).some((event) => event.type === FRAME_EVENT_TYPE && event.stateKey === "");

const scanFrameDirectRoom = async (client: ClientLike): Promise<string | null> => {
  const { Membership } = await sdk();
  for (const room of client.rooms()) {
    if (room.membership() !== Membership.Joined) continue;
    const info = await room.roomInfo().catch(() => null);
    if (!info) continue;
    if (!info.isDirect && info.activeMembersCount > DIRECT_MEMBER_LIMIT) continue;
    const state = await roomState(client, room.id()).catch(() => null);
    if (state !== null && frameMarkerOf(state)) return room.id();
  }
  return null;
};

export const directRoomBesidesControl = (roomId: string | null, link: FrameLink): string | null =>
  roomId === link.controlRoomId ? null : roomId;

export const frameDirectRoom = async (client: ClientLike): Promise<string | null> => {
  const link = await frameLink(client).catch(() => null);
  if (link) {
    const known = await existingDirectRoom(client, link.frameUserId).catch(() => null);
    const direct = directRoomBesidesControl(known, link);
    if (direct) return direct;
  }
  return scanFrameDirectRoom(client);
};

export type FrameAccess = { link: FrameLink | null; adminElsewhere: boolean; frameUserIds: string[] };

export const frameAccess = async (client: ClientLike): Promise<FrameAccess> => {
  const link = await frameLink(client);
  if (link) return { link, adminElsewhere: false, frameUserIds: [link.frameUserId] };
  const scan = await scanFrameDirects(client).catch(() => EMPTY_SCAN);
  return { link: null, adminElsewhere: scan.adminElsewhere, frameUserIds: scan.frameUserIds };
};

export const frameScopeOf = (access: FrameAccess): FrameScope => ({
  controlRoomId: access.link?.controlRoomId ?? null,
  frameUserIds: access.frameUserIds,
});

export const profileName = async (client: ClientLike, userId: string): Promise<string> => {
  const profile = await client.getProfile(userId).catch(() => null);
  return profile?.displayName ?? "";
};

export const settingsOf = (payload: unknown): FrameSettings =>
  frameSettingsOf(
    stateEventsOf(payload).find(
      (event) => event.type === SETTINGS_EVENT_TYPE && event.stateKey === SETTINGS_STATE_KEY,
    )?.content,
  );

export const frameSettings = async (client: ClientLike, controlRoomId: string): Promise<FrameSettings> =>
  settingsOf(await roomState(client, controlRoomId));

export const setFrameLanguage = async (
  client: ClientLike,
  controlRoomId: string,
  lang: FrameLanguage,
): Promise<void> => {
  const previous = await existingRoomStateContent(
    client,
    controlRoomId,
    SETTINGS_EVENT_TYPE,
    SETTINGS_STATE_KEY,
  );
  await putRoomState(
    client,
    controlRoomId,
    SETTINGS_EVENT_TYPE,
    SETTINGS_STATE_KEY,
    frameSettingsWith(previous, { lang }),
  );
};

export const controlLinkFrom = (
  roomId: string,
  payload: unknown,
  me: string,
  frameUserId: string,
): FrameLink | null => {
  const link = frameLinkFromState(roomId, payload, me);
  return link?.frameUserId === frameUserId ? link : null;
};

const INVITE_POLL_MS = 1500;

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const invitedRoomsFrom = async (client: ClientLike, frameUserId: string): Promise<string[]> => {
  const { Membership } = await sdk();
  const invited = client.rooms().filter((room) => room.membership() === Membership.Invited);
  const ids: string[] = [];
  for (const room of invited) {
    const info = await room.roomInfo().catch(() => null);
    if (info?.inviter?.userId === frameUserId && !info.isDirect) ids.push(room.id());
  }
  return ids;
};

const tryControlInvite = async (
  client: ClientLike,
  roomId: string,
  frameUserId: string,
): Promise<FrameLink | null> => {
  const joined = await client
    .joinRoomById(roomId)
    .then(() => true)
    .catch(() => false);
  if (!joined) return null;
  const state = await roomState(client, roomId).catch(() => null);
  const link = state === null ? null : controlLinkFrom(roomId, state, client.userId(), frameUserId);
  if (!link) {
    await client
      .getRoom(roomId)
      ?.leave()
      .catch(() => undefined);
    return null;
  }
  await linkFrame(client, link);
  return link;
};

export const acceptFrameControlInvite = async (
  client: ClientLike,
  frameUserId: string,
  timeoutMs: number,
  now: () => number = Date.now,
): Promise<FrameLink | null> => {
  const deadline = now() + timeoutMs;
  const tried = new Set<string>();
  while (now() < deadline) {
    for (const roomId of await invitedRoomsFrom(client, frameUserId).catch(() => [])) {
      if (tried.has(roomId)) continue;
      tried.add(roomId);
      const link = await tryControlInvite(client, roomId, frameUserId);
      if (link) return link;
    }
    await pause(INVITE_POLL_MS);
  }
  return null;
};
