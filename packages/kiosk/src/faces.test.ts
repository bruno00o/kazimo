import { describe, expect, test } from "bun:test";
import type { KioskState, Person } from "@kazimo/shared";
import { emptyActivity, withMissed, withUnread } from "./activity";
import {
  type FaceRoom,
  faceEntries,
  faceMarker,
  faceMarkers,
  faceName,
  focusAfter,
  withAvatar,
} from "./faces";

const SELF = "@kazimo:home";
const everyone = () => true;

const direct = (roomId: string, peer: string, lastActive: number): FaceRoom => ({
  roomId,
  isControl: false,
  memberIds: [SELF, peer],
  lastActive,
});

describe("faces", () => {
  test("one face per direct room, most recent exchange first", () => {
    const entries = faceEntries(
      [direct("!rui", "@rui", 10), direct("!maria", "@maria", 30), direct("!ines", "@ines", 20)],
      SELF,
      everyone,
    );
    expect(entries.map((entry) => entry.userId)).toEqual(["@maria", "@ines", "@rui"]);
  });

  test("the group room, the control room and people who may not reach the frame are not faces", () => {
    const entries = faceEntries(
      [
        direct("!rui", "@rui", 10),
        { roomId: "!group", isControl: false, memberIds: [SELF, "@rui", "@maria"], lastActive: 50 },
        { roomId: "!control", isControl: true, memberIds: [SELF, "@admin"], lastActive: 40 },
        direct("!gone", "@gone", 60),
      ],
      SELF,
      (userId) => userId !== "@gone",
    );
    expect(entries.map((entry) => entry.roomId)).toEqual(["!rui"]);
  });

  test("one face per person, through their liveliest room", () => {
    const entries = faceEntries([direct("!old", "@rui", 5), direct("!new", "@rui", 9)], SELF, everyone);
    expect(entries).toEqual([{ userId: "@rui", roomId: "!new", lastActive: 9 }]);
  });

  test("one detent moves one face and stops at both ends", () => {
    expect(focusAfter(0, 1, 3)).toBe(1);
    expect(focusAfter(1, 1, 3)).toBe(2);
    expect(focusAfter(2, 1, 3)).toBe(2);
    expect(focusAfter(2, -1, 3)).toBe(1);
    expect(focusAfter(0, -1, 3)).toBe(0);
    expect(focusAfter(0, 1, 1)).toBe(0);
  });

  test("markers show a pending missed call or unread message for that person only", () => {
    let activity = withMissed(emptyActivity(), { userId: "@maria", from: "Maria", timestamp: 1 });
    activity = withUnread(activity, { userId: "@rui", from: "Rui", kind: "text", body: "Olá", timestamp: 2 });
    expect(faceMarkers(activity, "@maria")).toEqual({ missed: true, unread: false });
    expect(faceMarkers(activity, "@rui")).toEqual({ missed: false, unread: true });
    expect(faceMarkers(activity, "@ines")).toEqual({ missed: false, unread: false });
    expect(faceMarkers(undefined, "@rui")).toEqual({ missed: false, unread: false });
  });

  test("a face carries one marker at most, the missed call first", () => {
    const unread = withUnread(emptyActivity(), {
      userId: "@rui",
      from: "Rui",
      kind: "text",
      body: "Olá",
      timestamp: 2,
    });
    expect(faceMarker(unread, "@rui")).toBe("unread");
    expect(faceMarker(withMissed(unread, { userId: "@rui", from: "Rui", timestamp: 3 }), "@rui")).toBe(
      "missed",
    );
    expect(faceMarker(emptyActivity(), "@rui")).toBeNull();
  });

  test("a name chosen by the family wins, otherwise the first name", () => {
    expect(faceName("Tia Rosa", "Rosa Maria Silva")).toBe("Tia Rosa");
    expect(faceName(undefined, "Rui Silva")).toBe("Rui");
    expect(faceName(undefined, "@rui:home")).toBe("@rui:home");
  });
});

describe("a picture that arrives after its person", () => {
  const person = (userId: string): Person => ({
    userId,
    displayName: userId,
    avatarUrl: null,
    tint: "ambar",
  });
  const maria = person("@maria");
  const pictured = { ...maria, avatarUrl: "blob:maria" };

  test("reaches every screen that shows that person", () => {
    const shows: [KioskState, KioskState][] = [
      [
        { kind: "incoming-call", caller: maria },
        { kind: "incoming-call", caller: pictured },
      ],
      [
        { kind: "in-call", caller: maria },
        { kind: "in-call", caller: pictured },
      ],
      [
        { kind: "message", from: maria, text: "hello" },
        { kind: "message", from: pictured, text: "hello" },
      ],
      [
        { kind: "faces", people: [person("@rui"), maria], focused: 1 },
        { kind: "faces", people: [person("@rui"), pictured], focused: 1 },
      ],
    ];
    for (const [before, after] of shows) expect(withAvatar(before, "@maria", "blob:maria")).toEqual(after);
  });

  test("leaves the other screens as they are", () => {
    const others: KioskState[] = [
      { kind: "idle", photo: null },
      { kind: "degraded" },
      { kind: "in-call", caller: person("@rui") },
      { kind: "message", from: pictured },
      { kind: "faces", people: [person("@rui")], focused: 0 },
    ];
    for (const state of others) expect(withAvatar(state, "@maria", "blob:maria")).toBe(state);
  });
});
