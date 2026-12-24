import { describe, expect, mock, test } from "bun:test";
import type { Strings } from "./i18n";

let lastResponse: unknown = null;
let onResponse: ((response: unknown) => void) | null = null;

mock.module("expo-notifications", () => ({
  addNotificationResponseReceivedListener: (listener: (response: unknown) => void) => {
    onResponse = listener;
    return { remove: () => undefined };
  },
  getLastNotificationResponseAsync: async () => lastResponse,
  clearLastNotificationResponseAsync: async () => {
    lastResponse = null;
  },
}));

const { missedCallContent, roomIdOfNotificationResponse, watchNotificationTaps } = await import(
  "./notifications"
);

const ROOM = "!room:kazimo.dev";
const strings = { missedCall: "Chamada perdida" } as Strings;

const response = (data: unknown) => ({ notification: { request: { content: { data } } } });

describe("missedCallContent", () => {
  test("carries the caller as the body and the room as the payload", () => {
    expect(missedCallContent(strings, "Vovo", ROOM)).toEqual({
      title: "Chamada perdida",
      body: "Vovo",
      data: { roomId: ROOM },
    });
  });
});

describe("roomIdOfNotificationResponse", () => {
  test("digs the room out of a real response", () => {
    expect(roomIdOfNotificationResponse(response({ roomId: ROOM }))).toBe(ROOM);
  });

  test("stays null when the payload carries no room", () => {
    expect(roomIdOfNotificationResponse(response({}))).toBeNull();
    expect(roomIdOfNotificationResponse(response({ roomId: "" }))).toBeNull();
    expect(roomIdOfNotificationResponse({ notification: {} })).toBeNull();
  });

  test("survives garbage without throwing", () => {
    expect(roomIdOfNotificationResponse(null)).toBeNull();
    expect(roomIdOfNotificationResponse(undefined)).toBeNull();
    expect(roomIdOfNotificationResponse(7)).toBeNull();
    expect(roomIdOfNotificationResponse("nope")).toBeNull();
    expect(roomIdOfNotificationResponse(response({ roomId: 42 }))).toBeNull();
    expect(roomIdOfNotificationResponse({ notification: { request: "gone" } })).toBeNull();
  });
});

describe("watchNotificationTaps", () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

  test("a tap that opened the app is handled once, not at every later start of the session", async () => {
    lastResponse = response({ roomId: ROOM });
    const rooms: string[] = [];
    const stop = watchNotificationTaps((roomId) => rooms.push(roomId));
    await settle();
    expect(rooms).toEqual([ROOM]);
    stop();
    watchNotificationTaps((roomId) => rooms.push(roomId))();
    const stopAgain = watchNotificationTaps((roomId) => rooms.push(roomId));
    await settle();
    expect(rooms).toEqual([ROOM]);
    stopAgain();
  });

  test("a tap received while the app runs is forgotten as well", async () => {
    const rooms: string[] = [];
    const stop = watchNotificationTaps((roomId) => rooms.push(roomId));
    await settle();
    lastResponse = response({ roomId: ROOM });
    onResponse?.(lastResponse);
    await settle();
    expect(rooms).toEqual([ROOM]);
    expect(lastResponse).toBeNull();
    stop();
  });
});
