/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { isRoomId, ROOM_ID_MAX_LENGTH } from "./room-id";

describe("isRoomId", () => {
  test("accepts a room id that names its server", () => {
    expect(isRoomId("!room:kazimo.dev")).toBe(true);
    expect(isRoomId("!room:kazimo.dev:8448")).toBe(true);
  });

  test("accepts a version 12 room id, which has no server", () => {
    expect(isRoomId(`!${"aB3_-".repeat(9).slice(0, 43)}`)).toBe(true);
  });

  test("refuses anything else", () => {
    const hash = "a".repeat(43);
    for (const value of [
      hash,
      `#${hash}`,
      `!${hash.slice(1)}`,
      `!${hash}a`,
      `!${hash.slice(1)}+`,
      "!nocolon",
      "!:kazimo.dev",
      "!room:",
      "!ro om:kazimo.dev",
      "room:kazimo.dev",
      `!${"r".repeat(ROOM_ID_MAX_LENGTH)}:kazimo.dev`,
      "",
      7,
      null,
      undefined,
    ]) {
      expect(isRoomId(value)).toBe(false);
    }
  });
});
