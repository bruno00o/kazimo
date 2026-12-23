import { describe, expect, test } from "bun:test";
import { type FrameAccess, isControlClaimValid, mayReachFrame } from "./access";

const FRAME = "@kazimo:example.org";
const MARIA = "@maria:example.org";

const access = (people: Partial<Record<keyof FrameAccess, string[]>>): FrameAccess => ({
  removed: new Set(people.removed),
  contacts: new Set(people.contacts),
  admins: new Set(people.admins),
  configured: new Set(people.configured),
});

describe("who may reach the frame", () => {
  test("a declared contact, a control room admin or a configured contact may", () => {
    expect(mayReachFrame(access({ contacts: [MARIA] }), MARIA)).toBe(true);
    expect(mayReachFrame(access({ admins: [MARIA] }), MARIA)).toBe(true);
    expect(mayReachFrame(access({ configured: [MARIA] }), MARIA)).toBe(true);
  });

  test("a removal wins over every other right", () => {
    const everything = { contacts: [MARIA], admins: [MARIA], configured: [MARIA] };
    expect(mayReachFrame(access({ ...everything, removed: [MARIA] }), MARIA)).toBe(false);
  });

  test("without a control room nor configured contacts nobody may", () => {
    expect(mayReachFrame(access({}), MARIA)).toBe(false);
  });
});

describe("control room marker", () => {
  test("counts only in a room the frame created, sent by the frame", () => {
    expect(isControlClaimValid({ creatorId: FRAME, markerSenderId: FRAME }, FRAME)).toBe(true);
  });

  test("a contact posting the marker in a direct room the frame created forges nothing", () => {
    expect(isControlClaimValid({ creatorId: FRAME, markerSenderId: MARIA }, FRAME)).toBe(false);
  });

  test("a room created by someone else or without a marker is not a control room", () => {
    expect(isControlClaimValid({ creatorId: MARIA, markerSenderId: FRAME }, FRAME)).toBe(false);
    expect(isControlClaimValid({ creatorId: FRAME, markerSenderId: null }, FRAME)).toBe(false);
  });
});
