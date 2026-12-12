import { describe, expect, test } from "bun:test";
import { fallbackTint } from "@kazimo/shared";
import {
  cleared,
  emptyActivity,
  messageChipOf,
  withMissed,
  withoutMissedFrom,
  withoutUnreadFrom,
  withoutUnreadItem,
  withRinging,
  withUnread,
} from "./activity";

const textFrom = (userId: string, from: string) =>
  ({ userId, from, kind: "text", body: "hello", timestamp: 1 }) as const;

describe("activity", () => {
  test("accumulates and caps unread", () => {
    let activity = emptyActivity();
    for (let i = 0; i < 25; i++) activity = withUnread(activity, textFrom("@rui", "Rui"));
    expect(activity.unread.length).toBe(20);
  });

  test("clearing one side keeps the other", () => {
    let activity = withUnread(emptyActivity(), textFrom("@rui", "Rui"));
    activity = withMissed(activity, { userId: "@maria", from: "Maria", timestamp: 2 });
    const afterUnread = cleared(activity, "unread");
    expect(afterUnread.unread.length).toBe(0);
    expect(afterUnread.missed.length).toBe(1);
  });

  test("connecting clears missed calls from that person only", () => {
    let activity = withMissed(emptyActivity(), { userId: "@maria", from: "Maria", timestamp: 1 });
    activity = withMissed(activity, { userId: "@rui", from: "Rui", timestamp: 2 });
    const after = withoutMissedFrom(activity, "@maria");
    expect(after.missed.map((c) => c.from)).toEqual(["Rui"]);
  });

  test("reading one person's messages clears their unread only", () => {
    let activity = withUnread(emptyActivity(), textFrom("@rui", "Rui"));
    activity = withUnread(activity, textFrom("@maria", "Maria"));
    const after = withoutUnreadFrom(activity, "@rui");
    expect(after.unread.map((item) => item.from)).toEqual(["Maria"]);
  });

  test("the chip names the latest sender in their colour", () => {
    let activity = withUnread(emptyActivity(), { ...textFrom("@rui", "Rui"), timestamp: 1, tint: "ambar" });
    activity = withUnread(activity, { ...textFrom("@ana", "Ana"), timestamp: 5, tint: "violeta" });
    activity = withUnread(activity, { ...textFrom("@rui", "Rui"), timestamp: 2, tint: "ambar" });
    expect(messageChipOf(activity)).toEqual({ userId: "@ana", name: "Ana", tint: "violeta" });
  });

  test("missed calls alone raise no chip", () => {
    const activity = withMissed(emptyActivity(), { userId: "@maria", from: "Maria", timestamp: 3 });
    expect(messageChipOf(activity)).toBeNull();
  });

  test("a sender without a stored colour still gets a stable one", () => {
    const activity = withUnread(emptyActivity(), textFrom("@rui", "Rui"));
    expect(messageChipOf(activity)?.tint).toBe(fallbackTint("@rui"));
  });

  test("walking the unread shows them oldest first, each one leaving once shown", () => {
    let activity = withUnread(emptyActivity(), { ...textFrom("@rui", "Rui"), body: "um" });
    activity = withUnread(activity, { ...textFrom("@ana", "Ana"), body: "dois" });
    activity = withUnread(activity, { ...textFrom("@rui", "Rui"), body: "um" });
    const shown: (string | null)[] = [];
    for (let item = activity.unread[0]; item; item = activity.unread[0]) {
      shown.push(`${item.from} ${item.body}`);
      activity = withoutUnreadItem(activity, item);
    }
    expect(shown).toEqual(["Rui um", "Ana dois", "Rui um"]);
    expect(messageChipOf(activity)).toBeNull();
  });

  test("no badge when nothing pending", () => {
    expect(messageChipOf(emptyActivity())).toBeNull();
    expect(messageChipOf(withRinging(emptyActivity(), "Maria"))).toBeNull();
  });
});
