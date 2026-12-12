const PROFILE_READY = "Ready";
const USER_ID_PREFIX = "@";
const USER_ID_SEPARATOR = ":";

export const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;

export const tagOf = (value: unknown): string | null => {
  const tag = asRecord(value)?.tag;
  return typeof tag === "string" ? tag : null;
};

export const innerOf = (value: unknown): Record<string, unknown> | null => asRecord(asRecord(value)?.inner);

export const stringOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);

export const localpartOf = (userId: string): string => {
  const withoutPrefix = userId.startsWith(USER_ID_PREFIX) ? userId.slice(USER_ID_PREFIX.length) : userId;
  const separator = withoutPrefix.indexOf(USER_ID_SEPARATOR);
  return separator === -1 ? withoutPrefix : withoutPrefix.slice(0, separator);
};

export const senderNameOf = (userId: string, profile: unknown): string => {
  if (tagOf(profile) !== PROFILE_READY) return localpartOf(userId);
  const displayName = stringOrNull(innerOf(profile)?.displayName);
  return displayName === null || displayName.length === 0 ? localpartOf(userId) : displayName;
};
