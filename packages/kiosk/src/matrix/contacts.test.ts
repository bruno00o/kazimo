import { describe, expect, test } from "bun:test";
import {
  CONTACT_EVENT_TYPE,
  CONTROL_ADMIN_POWER_LEVEL,
  contactStateKeyOf,
  SETTINGS_EVENT_TYPE,
} from "@kazimo/shared";
import {
  adminContactContent,
  adminContactSeed,
  adminPresent,
  contactSnapshot,
  contactsToProvision,
  contactTints,
  controlAdminsOf,
  desiredContacts,
  directRoomsByPeer,
  displayNameOf,
  removedContacts,
  repairedPowerLevels,
  statusNeedsUpdate,
  tintWrites,
} from "./contacts";

const FRAME = "@kazimo:example.org";
const BOTH_ADMIN_ONLY = {
  [CONTACT_EVENT_TYPE]: CONTROL_ADMIN_POWER_LEVEL,
  [SETTINGS_EVENT_TYPE]: CONTROL_ADMIN_POWER_LEVEL,
};
const MARIA = "@maria:example.org";
const JOAO = "@joao:example.org";

describe("desiredContacts", () => {
  test("keeps named contacts and drops emptied or invalid ones", () => {
    const desired = desiredContacts([
      { stateKey: contactStateKeyOf(MARIA), content: { name: "Maria" } },
      { stateKey: contactStateKeyOf(JOAO), content: {} },
      { stateKey: "not-a-user", content: { name: "Nobody" } },
      { stateKey: "ana:example.org", content: { name: "   " } },
      { stateKey: "@rita:example.org", content: { name: "Rita" } },
    ]);
    expect([...desired.keys()]).toEqual([MARIA]);
    expect(desired.get(MARIA)).toEqual({ userId: MARIA, name: "Maria" });
  });

  test("last event for a user id wins", () => {
    const desired = desiredContacts([
      { stateKey: contactStateKeyOf(MARIA), content: { name: "Maria" } },
      { stateKey: contactStateKeyOf(MARIA), content: { name: "Mae" } },
    ]);
    expect(desired.get(MARIA)?.name).toBe("Mae");
  });
});

describe("removedContacts", () => {
  test("emptied contact events are removals, named ones are not", () => {
    const removed = removedContacts([
      { stateKey: contactStateKeyOf(MARIA), content: { name: "Maria" } },
      { stateKey: contactStateKeyOf(JOAO), content: {} },
      { stateKey: "", content: {} },
    ]);
    expect([...removed]).toEqual([JOAO]);
  });
});

describe("directRoomsByPeer", () => {
  test("maps two member rooms to their peer, ignoring control and group rooms", () => {
    const rooms = directRoomsByPeer(
      [
        { roomId: "!dm-maria", isControl: false, memberIds: [FRAME, MARIA] },
        { roomId: "!control", isControl: true, memberIds: [FRAME, JOAO] },
        { roomId: "!group", isControl: false, memberIds: [FRAME, MARIA, JOAO] },
      ],
      FRAME,
    );
    expect(rooms.get(MARIA)).toBe("!dm-maria");
    expect(rooms.has(JOAO)).toBe(false);
  });

  test("first room wins when a peer has several direct rooms", () => {
    const rooms = directRoomsByPeer(
      [
        { roomId: "!first", isControl: false, memberIds: [FRAME, MARIA] },
        { roomId: "!second", isControl: false, memberIds: [MARIA, FRAME] },
      ],
      FRAME,
    );
    expect(rooms.get(MARIA)).toBe("!first");
  });
});

describe("contactsToProvision", () => {
  test("only contacts without a direct room", () => {
    const desired = desiredContacts([
      { stateKey: contactStateKeyOf(MARIA), content: { name: "Maria" } },
      { stateKey: contactStateKeyOf(JOAO), content: { name: "Joao" } },
    ]);
    const existing = directRoomsByPeer(
      [{ roomId: "!dm", isControl: false, memberIds: [FRAME, MARIA] }],
      FRAME,
    );
    expect(contactsToProvision(desired, existing)).toEqual([{ userId: JOAO, name: "Joao" }]);
  });

  test("nothing to do when every contact has a room", () => {
    const desired = desiredContacts([{ stateKey: contactStateKeyOf(MARIA), content: { name: "Maria" } }]);
    const existing = directRoomsByPeer(
      [{ roomId: "!dm", isControl: false, memberIds: [FRAME, MARIA] }],
      FRAME,
    );
    expect(contactsToProvision(desired, existing)).toEqual([]);
  });
});

describe("repairedPowerLevels", () => {
  test("adds the contact entry without touching the rest", () => {
    const repaired = repairedPowerLevels({
      users: { [FRAME]: 100 },
      events: { "m.room.name": 50 },
      state_default: 50,
      notifications: { room: 50 },
    });
    expect(repaired).toEqual({
      users: { [FRAME]: 100 },
      events: {
        "m.room.name": 50,
        [CONTACT_EVENT_TYPE]: CONTROL_ADMIN_POWER_LEVEL,
        [SETTINGS_EVENT_TYPE]: CONTROL_ADMIN_POWER_LEVEL,
      },
      state_default: 50,
      notifications: { room: 50 },
    });
  });

  test("no repair when the entry is already present", () => {
    expect(
      repairedPowerLevels({ events: { [CONTACT_EVENT_TYPE]: 100, [SETTINGS_EVENT_TYPE]: 100 } }),
    ).toBeNull();
    expect(
      repairedPowerLevels({ events: { [CONTACT_EVENT_TYPE]: 50, [SETTINGS_EVENT_TYPE]: 50 } }),
    ).toBeNull();
    expect(repairedPowerLevels({ events: { [CONTACT_EVENT_TYPE]: 100 } })).toEqual({
      events: { [CONTACT_EVENT_TYPE]: 100, [SETTINGS_EVENT_TYPE]: CONTROL_ADMIN_POWER_LEVEL },
    });
  });

  test("repair of a missing or malformed events map", () => {
    expect(repairedPowerLevels({})).toEqual({ events: BOTH_ADMIN_ONLY });
    expect(repairedPowerLevels(null)).toEqual({ events: BOTH_ADMIN_ONLY });
    expect(repairedPowerLevels({ events: "broken" })).toEqual({ events: BOTH_ADMIN_ONLY });
  });

  test("repairing twice is a no operation", () => {
    const first = repairedPowerLevels({ events: { "m.room.name": 50 } });
    expect(repairedPowerLevels(first)).toBeNull();
  });
});

describe("displayNameOf", () => {
  test("the control room name overrides the matrix display name", () => {
    const desired = desiredContacts([{ stateKey: contactStateKeyOf(MARIA), content: { name: "Maria" } }]);
    expect(displayNameOf(desired, MARIA, "maria.silva")).toBe("Maria");
    expect(displayNameOf(desired, JOAO, "Joao Silva")).toBe("Joao Silva");
  });
});

describe("adminPresent", () => {
  test("true when someone besides the frame is in the control room", () => {
    expect(adminPresent([FRAME, MARIA], FRAME)).toBe(true);
    expect(adminPresent([FRAME], FRAME)).toBe(false);
    expect(adminPresent([], FRAME)).toBe(false);
  });
});

describe("statusNeedsUpdate", () => {
  test("publishes when the signal differs from reality", () => {
    expect(statusNeedsUpdate(undefined, true)).toBe(true);
    expect(statusNeedsUpdate({ hasAdmin: false }, true)).toBe(true);
    expect(statusNeedsUpdate({ hasAdmin: true }, false)).toBe(true);
  });

  test("stays silent when the signal already matches", () => {
    expect(statusNeedsUpdate({ hasAdmin: true }, true)).toBe(false);
    expect(statusNeedsUpdate(undefined, false)).toBe(false);
    expect(statusNeedsUpdate({}, false)).toBe(false);
    expect(statusNeedsUpdate("hasAdmin", false)).toBe(false);
  });
});

describe("contact tints", () => {
  const ANA = "@ana:example.org";

  test("a contact without a tint is given the first free one, written back with its name", () => {
    const entries = [
      { stateKey: contactStateKeyOf(MARIA), content: { name: "Maria", tint: "petroleo" }, timestamp: 1 },
      { stateKey: contactStateKeyOf(JOAO), content: { name: "João" }, timestamp: 2 },
    ];
    expect(tintWrites(entries)).toEqual([
      { stateKey: contactStateKeyOf(JOAO), content: { name: "João", tint: "ambar" } },
    ]);
    expect(contactTints(entries).get(JOAO)).toBe("ambar");
  });

  test("removed contacts free their tint and the others keep theirs", () => {
    const entries = [
      { stateKey: contactStateKeyOf(MARIA), content: {}, timestamp: 1 },
      { stateKey: contactStateKeyOf(JOAO), content: { name: "João", tint: "ambar" }, timestamp: 2 },
      { stateKey: contactStateKeyOf(ANA), content: { name: "Ana" }, timestamp: 3 },
    ];
    const tints = contactTints(entries);
    expect(tints.get(JOAO)).toBe("ambar");
    expect(tints.get(ANA)).toBe("petroleo");
    expect(tints.has(MARIA)).toBe(false);
  });

  test("a rename that dropped the tint gets the previous one back", () => {
    const entries = [
      {
        stateKey: contactStateKeyOf(MARIA),
        content: { name: "Mãe" },
        previousContent: { name: "Maria", tint: "violeta" },
        timestamp: 4,
      },
    ];
    expect(tintWrites(entries)).toEqual([
      { stateKey: contactStateKeyOf(MARIA), content: { name: "Mãe", tint: "violeta" } },
    ]);
  });

  test("an unknown tint name counts as missing", () => {
    const entries = [{ stateKey: contactStateKeyOf(MARIA), content: { name: "Maria", tint: "indigo" } }];
    expect(tintWrites(entries)).toEqual([
      { stateKey: contactStateKeyOf(MARIA), content: { name: "Maria", tint: "petroleo" } },
    ]);
  });
});

describe("contactSnapshot", () => {
  const room = (roomId: string, isControl: boolean, memberIds: string[], lastActive: number) => ({
    roomId,
    isControl,
    memberIds,
    lastActive,
  });

  test("the control room is never a contact room, even with two members", () => {
    const contacts = contactSnapshot(
      [room("!control", true, [FRAME, MARIA], 90), room("!maria", false, [FRAME, MARIA], 10)],
      FRAME,
      () => true,
      (entry) => `name of ${entry.userId}`,
    );
    expect(contacts).toEqual([{ userId: MARIA, displayName: `name of ${MARIA}`, roomId: "!maria" }]);
  });

  test("an admin known only through the control room is not a contact yet", () => {
    expect(
      contactSnapshot(
        [room("!control", true, [FRAME, MARIA], 90)],
        FRAME,
        () => true,
        () => "x",
      ),
    ).toEqual([]);
  });

  test("people who may not reach the frame and group rooms are left out", () => {
    const contacts = contactSnapshot(
      [room("!maria", false, [FRAME, MARIA], 10), room("!group", false, [FRAME, MARIA, JOAO], 20)],
      FRAME,
      (userId) => userId !== MARIA,
      () => "x",
    );
    expect(contacts).toEqual([]);
  });
});

describe("controlAdminsOf", () => {
  test("additional creators of a v12 room are admins without any power level entry", () => {
    const admins = controlAdminsOf(
      {
        creatorId: FRAME,
        createContent: { room_version: "12", additional_creators: [MARIA] },
        powerLevels: {},
      },
      [FRAME, MARIA],
      FRAME,
    );
    expect(admins).toEqual([MARIA]);
  });

  test("power level 100 makes an admin, a lower level does not", () => {
    const admins = controlAdminsOf(
      { creatorId: FRAME, createContent: {}, powerLevels: { users: { [MARIA]: 100, [JOAO]: 50 } } },
      [FRAME, MARIA, JOAO],
      FRAME,
    );
    expect(admins).toEqual([MARIA]);
  });

  test("the frame itself and people outside the room are never admins", () => {
    const admins = controlAdminsOf(
      {
        creatorId: FRAME,
        createContent: { additional_creators: [JOAO] },
        powerLevels: { users: { [FRAME]: 100 } },
      },
      [FRAME],
      FRAME,
    );
    expect(admins).toEqual([]);
  });

  test("malformed create and power level contents yield no admin", () => {
    expect(
      controlAdminsOf(
        { creatorId: null, createContent: { additional_creators: "broken" }, powerLevels: { users: [] } },
        [FRAME, MARIA],
        FRAME,
      ),
    ).toEqual([]);
  });
});

describe("adminContactSeed", () => {
  test("a control room without any contact event seeds its only admin", () => {
    expect(adminContactSeed([], [MARIA])).toBe(MARIA);
  });

  test("an admin who removed themselves is not added back", () => {
    expect(adminContactSeed([{ stateKey: contactStateKeyOf(MARIA), content: {} }], [MARIA])).toBeNull();
  });

  test("a configured contact list is left alone", () => {
    expect(
      adminContactSeed([{ stateKey: contactStateKeyOf(JOAO), content: { name: "João" } }], [MARIA]),
    ).toBeNull();
  });

  test("no admin or several admins seed nobody", () => {
    expect(adminContactSeed([], [])).toBeNull();
    expect(adminContactSeed([], [MARIA, JOAO])).toBeNull();
  });
});

describe("adminContactContent", () => {
  test("uses the profile display name, trimmed", () => {
    expect(adminContactContent("  Maria Silva ", MARIA)).toEqual({ name: "Maria Silva" });
  });

  test("falls back to the localpart without a usable display name", () => {
    expect(adminContactContent(undefined, MARIA)).toEqual({ name: "maria" });
    expect(adminContactContent("   ", MARIA)).toEqual({ name: "maria" });
    expect(adminContactContent(42, MARIA)).toEqual({ name: "maria" });
  });

  test("the written content is a valid contact for its state key", () => {
    const content = adminContactContent("Maria", MARIA);
    expect(desiredContacts([{ stateKey: contactStateKeyOf(MARIA), content }]).get(MARIA)?.name).toBe("Maria");
  });
});
