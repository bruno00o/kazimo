import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ClientLike } from "@unomed/react-native-matrix-sdk";
import {
  adminSignalOf,
  adminsOf,
  canDemote,
  contactsOf,
  controlLinkFrom,
  directRoomBesidesControl,
  frameLinkFromState,
  frameLinkOf,
  frameMarkerOf,
  frameSendersOf,
  powerLevelOf,
  promoteAdmin,
  renamedContactContent,
  setFrameContact,
  setFrameLanguage,
  settingsOf,
  stateEventsOf,
  stepDownAdmin,
  withAdminPower,
  withoutAdminPower,
} from "./frame";

const FRAME = "@frame:matrix.example.org";
const ME = "@ana:matrix.example.org";
const CONTROL_ROOM = "!control:matrix.example.org";
const SERVERLESS_CONTROL_ROOM = `!${"c".repeat(43)}`;

const stateEvent = (type: string, stateKey: string, content: unknown, sender = FRAME) => ({
  type,
  state_key: stateKey,
  sender,
  content,
  event_id: `$${type}${stateKey}`,
  room_id: CONTROL_ROOM,
  origin_server_ts: 1,
});

const created = () => stateEvent("m.room.create", "", { room_version: "11" });
const marker = () => stateEvent("dev.kazimo.control", "", {});
const contact = (userId: string, name: string) => stateEvent("dev.kazimo.contact", userId.slice(1), { name });

describe("frameLinkOf", () => {
  test("reads a frame whose control room id has no server", () => {
    const link = { frameUserId: FRAME, controlRoomId: SERVERLESS_CONTROL_ROOM };
    expect(frameLinkOf(JSON.stringify(link))).toEqual(link);
  });

  test("reads a stored link", () => {
    expect(frameLinkOf(JSON.stringify({ frameUserId: FRAME, controlRoomId: CONTROL_ROOM }))).toEqual({
      frameUserId: FRAME,
      controlRoomId: CONTROL_ROOM,
    });
  });

  test("ignores extra fields", () => {
    expect(
      frameLinkOf(JSON.stringify({ frameUserId: FRAME, controlRoomId: CONTROL_ROOM, paired: 12 })),
    ).toEqual({ frameUserId: FRAME, controlRoomId: CONTROL_ROOM });
  });

  test("rejects an absent or unreadable value", () => {
    expect(frameLinkOf(undefined)).toBeNull();
    expect(frameLinkOf("")).toBeNull();
    expect(frameLinkOf("not json")).toBeNull();
    expect(frameLinkOf("null")).toBeNull();
    expect(frameLinkOf("[]")).toBeNull();
  });

  test("rejects identifiers that are not a user and a room", () => {
    expect(frameLinkOf(JSON.stringify({ frameUserId: FRAME }))).toBeNull();
    expect(frameLinkOf(JSON.stringify({ controlRoomId: CONTROL_ROOM }))).toBeNull();
    expect(frameLinkOf(JSON.stringify({ frameUserId: "frame", controlRoomId: CONTROL_ROOM }))).toBeNull();
    expect(frameLinkOf(JSON.stringify({ frameUserId: FRAME, controlRoomId: "control" }))).toBeNull();
    expect(
      frameLinkOf(JSON.stringify({ frameUserId: FRAME, controlRoomId: CONTROL_ROOM.slice(1) })),
    ).toBeNull();
    expect(frameLinkOf(JSON.stringify({ frameUserId: 1, controlRoomId: 2 }))).toBeNull();
  });
});

describe("stateEventsOf", () => {
  test("keeps the fields the frame protocol relies on", () => {
    expect(stateEventsOf([marker()])).toEqual([
      { type: "dev.kazimo.control", stateKey: "", sender: FRAME, content: {} },
    ]);
  });

  test("drops entries without a type or a state key", () => {
    expect(stateEventsOf([{ type: "m.room.message", content: {} }, { state_key: "" }, null, 3])).toEqual([]);
  });

  test("tolerates a payload that is not a list", () => {
    expect(stateEventsOf(undefined)).toEqual([]);
    expect(stateEventsOf({ rooms: [] })).toEqual([]);
  });
});

describe("contactsOf", () => {
  test("maps the contact state events, sorted by name", () => {
    expect(
      contactsOf([created(), marker(), contact("@zeca:s.org", "Zeca"), contact("@ana:s.org", "Ana")]),
    ).toEqual([
      { userId: "@ana:s.org", name: "Ana" },
      { userId: "@zeca:s.org", name: "Zeca" },
    ]);
  });

  test("treats an emptied content as removed", () => {
    expect(
      contactsOf([contact("@ana:s.org", "Ana"), stateEvent("dev.kazimo.contact", "zeca:s.org", {})]),
    ).toEqual([{ userId: "@ana:s.org", name: "Ana" }]);
  });

  test("trims the name and drops a blank one", () => {
    expect(contactsOf([contact("@ana:s.org", "  Ana  "), contact("@zeca:s.org", "   ")])).toEqual([
      { userId: "@ana:s.org", name: "Ana" },
    ]);
  });

  test("ignores a state key that is not a user id", () => {
    expect(
      contactsOf([
        stateEvent("dev.kazimo.contact", "ana", { name: "Ana" }),
        stateEvent("dev.kazimo.contact", "@ana:s.org", { name: "Ana" }),
      ]),
    ).toEqual([]);
  });

  test("ignores every other state event", () => {
    expect(contactsOf([created(), marker(), stateEvent("m.room.name", "", { name: "Kazimo" })])).toEqual([]);
  });
});

describe("frameLinkFromState", () => {
  test("recognises a control room whose id has no server", () => {
    expect(frameLinkFromState(SERVERLESS_CONTROL_ROOM, [created(), marker()], ME)).toEqual({
      frameUserId: FRAME,
      controlRoomId: SERVERLESS_CONTROL_ROOM,
    });
  });

  test("reads the frame from the room creator of a marked room", () => {
    expect(frameLinkFromState(CONTROL_ROOM, [created(), marker()], ME)).toEqual({
      frameUserId: FRAME,
      controlRoomId: CONTROL_ROOM,
    });
  });

  test("ignores a room without the control marker", () => {
    expect(frameLinkFromState(CONTROL_ROOM, [created()], ME)).toBeNull();
    expect(
      frameLinkFromState(CONTROL_ROOM, [created(), stateEvent("dev.kazimo.control", "extra", {})], ME),
    ).toBeNull();
  });

  test("ignores a marked room this account created itself", () => {
    expect(
      frameLinkFromState(CONTROL_ROOM, [stateEvent("m.room.create", "", {}, ME), marker()], ME),
    ).toBeNull();
  });

  test("ignores a marked room with no readable creator", () => {
    expect(frameLinkFromState(CONTROL_ROOM, [marker()], ME)).toBeNull();
    expect(
      frameLinkFromState(CONTROL_ROOM, [stateEvent("m.room.create", "", {}, "frame"), marker()], ME),
    ).toBeNull();
  });

  test("ignores an identifier that is not a room", () => {
    expect(frameLinkFromState("control", [created(), marker()], ME)).toBeNull();
  });
});

describe("adminSignalOf", () => {
  test("true only for a root frame status event marking an admin", () => {
    expect(adminSignalOf([stateEvent("dev.kazimo.frame", "", { hasAdmin: true })])).toBe(true);
    expect(adminSignalOf([stateEvent("dev.kazimo.frame", "", { hasAdmin: false })])).toBe(false);
    expect(adminSignalOf([stateEvent("dev.kazimo.frame", "", {})])).toBe(false);
    expect(adminSignalOf([stateEvent("dev.kazimo.frame", "extra", { hasAdmin: true })])).toBe(false);
    expect(adminSignalOf([created(), marker()])).toBe(false);
    expect(adminSignalOf(undefined)).toBe(false);
  });
});

describe("frameMarkerOf", () => {
  test("true for any root frame status event, admin or not", () => {
    expect(frameMarkerOf([stateEvent("dev.kazimo.frame", "", { hasAdmin: false })])).toBe(true);
    expect(frameMarkerOf([stateEvent("dev.kazimo.frame", "", {})])).toBe(true);
    expect(frameMarkerOf([stateEvent("dev.kazimo.frame", "extra", { hasAdmin: true })])).toBe(false);
    expect(frameMarkerOf([created(), marker()])).toBe(false);
    expect(frameMarkerOf(undefined)).toBe(false);
  });
});

describe("withAdminPower", () => {
  test("grants the admin level and keeps the rest of the content", () => {
    expect(withAdminPower({ users: { [FRAME]: 100 }, events: { "dev.kazimo.contact": 100 } }, ME)).toEqual({
      users: { [FRAME]: 100, [ME]: 100 },
      events: { "dev.kazimo.contact": 100 },
    });
  });

  test("builds the users map when the content is empty or unreadable", () => {
    expect(withAdminPower({}, ME)).toEqual({ users: { [ME]: 100 } });
    expect(withAdminPower(undefined, ME)).toEqual({ users: { [ME]: 100 } });
    expect(withAdminPower({ users: "broken" }, ME)).toEqual({ users: { [ME]: 100 } });
  });
});

describe("withoutAdminPower", () => {
  test("drops one entry and keeps the rest of the content", () => {
    expect(
      withoutAdminPower({ users: { [FRAME]: 100, [ME]: 100 }, events: { "dev.kazimo.contact": 100 } }, ME),
    ).toEqual({ users: { [FRAME]: 100 }, events: { "dev.kazimo.contact": 100 } });
  });

  test("is a no-op when the user holds no explicit level", () => {
    expect(withoutAdminPower({ users: { [FRAME]: 100 } }, ME)).toEqual({ users: { [FRAME]: 100 } });
    expect(withoutAdminPower(undefined, ME)).toEqual({ users: {} });
  });
});

describe("powerLevelOf", () => {
  test("reads the explicit level", () => {
    expect(powerLevelOf({ users: { [ME]: 100 } }, ME)).toBe(100);
  });

  test("falls back to the room default, then to zero", () => {
    expect(powerLevelOf({ users: {}, users_default: 50 }, ME)).toBe(50);
    expect(powerLevelOf({}, ME)).toBe(0);
    expect(powerLevelOf({ users: { [ME]: "high" } }, ME)).toBe(0);
  });
});

describe("adminsOf", () => {
  const OTHER = "@rui:matrix.example.org";
  const BEA = "@bea:matrix.example.org";

  const member = (userId: string, membership = "join") =>
    stateEvent("m.room.member", userId, { membership }, userId);
  const levels = (users: Record<string, unknown>) => stateEvent("m.room.power_levels", "", { users });
  const createdWith = (additionalCreators: string[]) =>
    stateEvent("m.room.create", "", { room_version: "12", additional_creators: additionalCreators });

  test("keeps the users at the admin level, self first, without the frame itself", () => {
    const state = [
      created(),
      levels({ [FRAME]: 100, [OTHER]: 100, [ME]: 100, [BEA]: 50 }),
      ...[FRAME, OTHER, ME, BEA].map((userId) => member(userId)),
    ];
    expect(adminsOf(state, FRAME, ME)).toEqual({
      admins: [
        { userId: ME, level: 100, isSelf: true },
        { userId: OTHER, level: 100, isSelf: false },
      ],
      myLevel: 100,
    });
  });

  test("lists the installer, whom a version 12 room keeps out of the power levels", () => {
    const state = [createdWith([ME]), levels({ [OTHER]: 100 }), member(FRAME), member(OTHER), member(ME)];
    expect(adminsOf(state, FRAME, ME)).toEqual({
      admins: [
        { userId: ME, level: Number.POSITIVE_INFINITY, isSelf: true },
        { userId: OTHER, level: 100, isSelf: false },
      ],
      myLevel: Number.POSITIVE_INFINITY,
    });
  });

  test("the installer can remove an admin, never the other way round", () => {
    const state = [createdWith([ME]), levels({ [OTHER]: 100 }), member(OTHER), member(ME)];
    const seenBy = (me: string) => {
      const { admins, myLevel } = adminsOf(state, FRAME, me);
      return admins.filter((admin) => !admin.isSelf).map((admin) => canDemote(admin, myLevel));
    };
    expect(seenBy(ME)).toEqual([true]);
    expect(seenBy(OTHER)).toEqual([false]);
  });

  test("keeps an invited admin and drops one who left", () => {
    const state = [
      created(),
      levels({ [OTHER]: 100, [BEA]: 100 }),
      member(OTHER, "invite"),
      member(BEA, "leave"),
    ];
    expect(adminsOf(state, FRAME, ME).admins.map((admin) => admin.userId)).toEqual([OTHER]);
  });

  test("ignores malformed entries and empty state", () => {
    const nobody = { admins: [], myLevel: 0 };
    expect(adminsOf([created(), levels({ broken: 100, [ME]: "100" }), member(ME)], FRAME, ME)).toEqual(
      nobody,
    );
    expect(adminsOf(undefined, FRAME, ME)).toEqual(nobody);
  });
});

describe("canDemote", () => {
  const OTHER = "@rui:matrix.example.org";

  test("allows stepping down from one's own rights", () => {
    expect(canDemote({ userId: ME, level: 100, isSelf: true }, 100)).toBe(true);
  });

  test("refuses a peer holding the same level", () => {
    expect(canDemote({ userId: OTHER, level: 100, isSelf: false }, 100)).toBe(false);
  });

  test("allows demoting someone below oneself", () => {
    expect(canDemote({ userId: OTHER, level: 50, isSelf: false }, 100)).toBe(true);
  });
});

describe("frameSendersOf", () => {
  test("collects the senders of a root frame status event", () => {
    expect(frameSendersOf([stateEvent("dev.kazimo.frame", "", { hasAdmin: false })])).toEqual([FRAME]);
    expect(frameSendersOf([stateEvent("dev.kazimo.frame", "extra", {})])).toEqual([]);
    expect(frameSendersOf([stateEvent("dev.kazimo.frame", "", {}, "broken")])).toEqual([]);
    expect(frameSendersOf([created(), marker()])).toEqual([]);
  });
});

describe("renamedContactContent", () => {
  test("keeps the colour the frame gave the person", () => {
    expect(renamedContactContent({ name: "Avó", tint: "cortica" }, "  Avó Lena ")).toEqual({
      name: "Avó Lena",
      tint: "cortica",
    });
  });

  test("starts from the name alone for a new or removed contact", () => {
    expect(renamedContactContent(null, "Rui")).toEqual({ name: "Rui" });
    expect(renamedContactContent({}, "Rui")).toEqual({ name: "Rui" });
  });
});

describe("setFrameContact", () => {
  const realFetch = globalThis.fetch;
  const client = {
    session: () => ({ homeserverUrl: "https://matrix.example.org/", accessToken: "token" }),
  } as unknown as ClientLike;

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const stubState = (current: Response) => {
    const writes: unknown[] = [];
    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      if (init?.method !== "PUT") return current;
      writes.push(JSON.parse(String(init.body)));
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    return writes;
  };

  test("a rename keeps the existing tint", async () => {
    const writes = stubState(Response.json({ name: "Rui", tint: "ambar" }));
    await setFrameContact(client, CONTROL_ROOM, "@rui:matrix.example.org", "Rui Pedro");
    expect(writes).toEqual([{ name: "Rui Pedro", tint: "ambar" }]);
  });

  test("a first name writes the name alone", async () => {
    const writes = stubState(new Response("{}", { status: 404 }));
    await setFrameContact(client, CONTROL_ROOM, "@rui:matrix.example.org", "Rui");
    expect(writes).toEqual([{ name: "Rui" }]);
  });

  test("an unreadable contact is not overwritten", async () => {
    const writes = stubState(new Response("{}", { status: 500 }));
    await expect(setFrameContact(client, CONTROL_ROOM, "@rui:matrix.example.org", "Rui")).rejects.toThrow();
    expect(writes).toEqual([]);
  });
});

describe("admin rights of a version 12 room", () => {
  const realFetch = globalThis.fetch;
  const RUI = "@rui:matrix.example.org";
  const client = {
    session: () => ({ homeserverUrl: "https://matrix.example.org/", accessToken: "token" }),
    userId: () => ME,
    setAccountData: async () => undefined,
    getRoom: () => ({
      leave: async () => {
        left += 1;
      },
    }),
  } as unknown as ClientLike;
  let left = 0;
  let writes: unknown[] = [];

  beforeEach(() => {
    left = 0;
    writes = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "PUT") writes.push(JSON.parse(String(init.body)));
      if (init?.method) return Response.json({});
      if (url.endsWith("/state"))
        return Response.json([
          stateEvent("m.room.create", "", { room_version: "12", additional_creators: [ME] }),
        ]);
      return Response.json({ users: { [RUI]: 100 } });
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  test("the server refuses a creator in the power levels, so none is written", async () => {
    await promoteAdmin(client, CONTROL_ROOM, ME);
    expect(writes).toEqual([]);
  });

  test("anyone else still gets the level", async () => {
    await promoteAdmin(client, CONTROL_ROOM, "@bea:matrix.example.org");
    expect(writes).toEqual([{ users: { [RUI]: 100, "@bea:matrix.example.org": 100 } }]);
  });

  test("the installer steps down by leaving the control room", async () => {
    await stepDownAdmin(client, { frameUserId: FRAME, controlRoomId: CONTROL_ROOM });
    expect(writes).toEqual([]);
    expect(left).toBe(1);
  });
});

describe("frame settings", () => {
  test("reads the language from the control room", () => {
    expect(
      settingsOf([created(), marker(), stateEvent("dev.kazimo.settings", "", { lang: "pt-PT" })]),
    ).toEqual({
      lang: "pt-PT",
    });
  });

  test("no settings event means no language chosen", () => {
    expect(settingsOf([created(), marker()])).toEqual({ lang: null });
  });
});

describe("setFrameLanguage", () => {
  const realFetch = globalThis.fetch;
  const client = {
    session: () => ({ homeserverUrl: "https://matrix.example.org/", accessToken: "token" }),
  } as unknown as ClientLike;

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const stub = (current: Response) => {
    const writes: { url: string; body: unknown }[] = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      if (init?.method !== "PUT") return current;
      writes.push({ url: String(input), body: JSON.parse(String(init.body)) });
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    return writes;
  };

  test("writes the language and keeps the reserved wake word slot", async () => {
    const writes = stub(Response.json({ lang: "en", wakeWord: { pending: true } }));
    await setFrameLanguage(client, CONTROL_ROOM, "fr-FR");
    expect(writes).toEqual([
      {
        url: "https://matrix.example.org/_matrix/client/v3/rooms/!control%3Amatrix.example.org/state/dev.kazimo.settings/",
        body: { lang: "fr-FR", wakeWord: { pending: true } },
      },
    ]);
  });

  test("a first choice writes the language alone", async () => {
    const writes = stub(new Response("{}", { status: 404 }));
    await setFrameLanguage(client, CONTROL_ROOM, "es-ES");
    expect(writes.map((write) => write.body)).toEqual([{ lang: "es-ES" }]);
  });
});

describe("controlLinkFrom", () => {
  test("accepts the control room created by the enrolled frame", () => {
    expect(controlLinkFrom(CONTROL_ROOM, [created(), marker()], ME, FRAME)).toEqual({
      frameUserId: FRAME,
      controlRoomId: CONTROL_ROOM,
    });
  });

  test("refuses a control room created by anyone else", () => {
    expect(controlLinkFrom(CONTROL_ROOM, [created(), marker()], ME, "@other:matrix.example.org")).toBeNull();
    expect(controlLinkFrom(CONTROL_ROOM, [created()], ME, FRAME)).toBeNull();
  });
});

describe("directRoomBesidesControl", () => {
  const link = { frameUserId: FRAME, controlRoomId: CONTROL_ROOM };

  test("the control room is never taken as the direct room with the frame", () => {
    expect(directRoomBesidesControl(CONTROL_ROOM, link)).toBeNull();
  });

  test("keeps a real direct room and an absent one", () => {
    expect(directRoomBesidesControl("!dm:matrix.example.org", link)).toBe("!dm:matrix.example.org");
    expect(directRoomBesidesControl(null, link)).toBeNull();
  });
});
