export const ROOM_ID_MAX_LENGTH = 255;

const ROOM_ID_PATTERN = /^!(?:[A-Za-z0-9_-]{43}|[!-9;-~]+:[!-~]+)$/;

export const isRoomId = (value: unknown): value is string =>
  typeof value === "string" && value.length <= ROOM_ID_MAX_LENGTH && ROOM_ID_PATTERN.test(value);
