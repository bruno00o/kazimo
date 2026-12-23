import {
  assignTints,
  CONTACT_EVENT_TYPE,
  CONTROL_ADMIN_POWER_LEVEL,
  type Contact,
  type ContactContent,
  contactContentWithTint,
  contactOf,
  contactUserIdOf,
  type FrameContact,
  frameStatusOf,
  type PersonTint,
  SETTINGS_EVENT_TYPE,
  type TintClaim,
  tintOfContent,
} from "@kazimo/shared";
import { type FaceEntry, type FaceRoom, faceEntries } from "../faces";

export interface ContactStateEntry {
  stateKey: string;
  content: unknown;
  timestamp?: number;
  previousContent?: unknown;
}

export interface RoomView {
  roomId: string;
  isControl: boolean;
  memberIds: readonly string[];
}

export type PowerLevelsContent = Record<string, unknown>;

const DIRECT_MEMBER_COUNT = 2;

export const desiredContacts = (entries: readonly ContactStateEntry[]): Map<string, FrameContact> => {
  const desired = new Map<string, FrameContact>();
  for (const entry of entries) {
    const contact = contactOf(entry.stateKey, entry.content);
    if (contact) desired.set(contact.userId, contact);
  }
  return desired;
};

export const removedContacts = (entries: readonly ContactStateEntry[]): Set<string> => {
  const removed = new Set<string>();
  for (const entry of entries) {
    const userId = contactUserIdOf(entry.stateKey);
    if (!userId) continue;
    if (contactOf(entry.stateKey, entry.content)) continue;
    removed.add(userId);
  }
  return removed;
};

export const directRoomsByPeer = (rooms: readonly RoomView[], selfId: string): Map<string, string> => {
  const byPeer = new Map<string, string>();
  for (const room of rooms) {
    if (room.isControl || room.memberIds.length !== DIRECT_MEMBER_COUNT) continue;
    const peer = room.memberIds.find((memberId) => memberId !== selfId);
    if (!peer || byPeer.has(peer)) continue;
    byPeer.set(peer, room.roomId);
  }
  return byPeer;
};

export const contactsToProvision = (
  desired: ReadonlyMap<string, FrameContact>,
  existing: ReadonlyMap<string, string>,
): FrameContact[] => [...desired.values()].filter((contact) => !existing.has(contact.userId));

export const ADMIN_ONLY_EVENTS = [CONTACT_EVENT_TYPE, SETTINGS_EVENT_TYPE] as const;

export const repairedPowerLevels = (content: unknown): PowerLevelsContent | null => {
  const current: PowerLevelsContent =
    typeof content === "object" && content !== null ? (content as PowerLevelsContent) : {};
  const currentEvents = current.events;
  const events: Record<string, unknown> =
    typeof currentEvents === "object" && currentEvents !== null
      ? (currentEvents as Record<string, unknown>)
      : {};
  const missing = ADMIN_ONLY_EVENTS.filter((type) => typeof events[type] !== "number");
  if (missing.length === 0) return null;
  return {
    ...current,
    events: { ...events, ...Object.fromEntries(missing.map((type) => [type, CONTROL_ADMIN_POWER_LEVEL])) },
  };
};

export const adminPresent = (memberIds: readonly string[], selfId: string): boolean =>
  memberIds.some((memberId) => memberId !== selfId);

export const statusNeedsUpdate = (content: unknown, hasAdmin: boolean): boolean =>
  frameStatusOf(content) !== hasAdmin;

export const displayNameOf = (
  desired: ReadonlyMap<string, FrameContact>,
  userId: string,
  fallback: string,
): string => desired.get(userId)?.name ?? fallback;

const byArrival = (a: ContactStateEntry, b: ContactStateEntry): number =>
  (a.timestamp ?? 0) - (b.timestamp ?? 0) || a.stateKey.localeCompare(b.stateKey);

const tintClaims = (entries: readonly ContactStateEntry[]): TintClaim[] =>
  [...entries].sort(byArrival).flatMap((entry) => {
    const contact = contactOf(entry.stateKey, entry.content);
    if (!contact) return [];
    return [
      { userId: contact.userId, tint: contact.tint ?? null, previous: tintOfContent(entry.previousContent) },
    ];
  });

export const contactTints = (entries: readonly ContactStateEntry[]): Map<string, PersonTint> =>
  assignTints(tintClaims(entries));

export interface TintWrite {
  stateKey: string;
  content: ContactContent;
}

export const tintWrites = (entries: readonly ContactStateEntry[]): TintWrite[] => {
  const tints = contactTints(entries);
  return entries.flatMap((entry) => {
    const contact = contactOf(entry.stateKey, entry.content);
    const tint = contact ? tints.get(contact.userId) : undefined;
    if (!contact || contact.tint || !tint) return [];
    return [{ stateKey: entry.stateKey, content: contactContentWithTint(entry.content, tint) }];
  });
};

export const contactSnapshot = (
  rooms: readonly FaceRoom[],
  selfId: string,
  mayReach: (userId: string) => boolean,
  nameOf: (entry: FaceEntry) => string,
): Contact[] =>
  faceEntries(rooms, selfId, mayReach).map((entry) => ({
    userId: entry.userId,
    displayName: nameOf(entry),
    roomId: entry.roomId,
  }));

export interface RoomAuthority {
  creatorId: string | null;
  createContent: unknown;
  powerLevels: unknown;
}

const stringsIn = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

const recordOf = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const creatorsOf = (authority: RoomAuthority): Set<string> => {
  const creators = new Set(stringsIn(recordOf(authority.createContent).additional_creators));
  if (authority.creatorId) creators.add(authority.creatorId);
  return creators;
};

export const controlAdminsOf = (
  authority: RoomAuthority,
  memberIds: readonly string[],
  selfId: string,
): string[] => {
  const creators = creatorsOf(authority);
  const users = recordOf(recordOf(authority.powerLevels).users);
  return memberIds.filter((memberId) => {
    if (memberId === selfId) return false;
    if (creators.has(memberId)) return true;
    const level = users[memberId];
    return typeof level === "number" && level >= CONTROL_ADMIN_POWER_LEVEL;
  });
};

export const adminContactSeed = (
  entries: readonly ContactStateEntry[],
  adminIds: readonly string[],
): string | null => {
  if (entries.length > 0 || adminIds.length !== 1) return null;
  return adminIds[0] ?? null;
};

const localpartOf = (userId: string): string => {
  const separator = userId.indexOf(":");
  return userId.slice(userId.startsWith("@") ? 1 : 0, separator === -1 ? undefined : separator);
};

export const adminContactContent = (displayName: unknown, userId: string): ContactContent => {
  const name = typeof displayName === "string" ? displayName.trim() : "";
  return { name: name.length > 0 ? name : localpartOf(userId) };
};
