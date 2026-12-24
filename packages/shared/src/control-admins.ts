import { CONTROL_ADMIN_POWER_LEVEL } from "./control";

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

export const roomCreatorsOf = (authority: RoomAuthority): Set<string> => {
  const creators = new Set(stringsIn(recordOf(authority.createContent).additional_creators));
  if (authority.creatorId) creators.add(authority.creatorId);
  return creators;
};

export const controlAdminsOf = (
  authority: RoomAuthority,
  memberIds: readonly string[],
  selfId: string,
): string[] => {
  const creators = roomCreatorsOf(authority);
  const users = recordOf(recordOf(authority.powerLevels).users);
  return memberIds.filter((memberId) => {
    if (memberId === selfId) return false;
    if (creators.has(memberId)) return true;
    const level = users[memberId];
    return typeof level === "number" && level >= CONTROL_ADMIN_POWER_LEVEL;
  });
};
