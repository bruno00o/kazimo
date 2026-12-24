import { afterEach, beforeEach, describe, expect, setSystemTime, spyOn, test } from "bun:test";
import { presencePort, someoneElseInCall } from "./call";

const ROOM = "!room:kazimo.test";
const ME = "@ana:kazimo.test";
const PHONE = "PHONE";
const STATE_KEY = `_${ME}_${PHONE}_m.call`;
const SFU = "https://sfu.kazimo.test";
const DELAYED = "/_matrix/client/unstable/org.matrix.msc4140/delayed_events";

const client = {
  session: () => ({
    userId: ME,
    deviceId: PHONE,
    accessToken: "token",
    homeserverUrl: "https://kazimo.test",
  }),
  encryption: () => ({ backupExistsOnServer: async () => true }),
};

type Sent = { method: string; path: string; query: string; body: Record<string, unknown> | null };

const sent: Sent[] = [];
let answers: Response[] = [];
let fetching: { mockRestore: () => void } | null = null;

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const port = () => presencePort(client as never, ROOM);

beforeEach(() => {
  sent.length = 0;
  answers = [];
  const fake = async (input: unknown, init?: RequestInit) => {
    const url = new URL(String(input));
    sent.push({
      method: init?.method ?? "GET",
      path: decodeURIComponent(url.pathname),
      query: url.search,
      body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null,
    });
    return answers.shift() ?? reply(200, {});
  };
  fetching = spyOn(globalThis, "fetch").mockImplementation(fake as never);
});

afterEach(() => {
  fetching?.mockRestore();
  setSystemTime();
});

describe("presencePort", () => {
  test("two arrivals never carry the same content, or the server drops the second", async () => {
    setSystemTime(new Date(1_000_000));
    await port().announce(SFU);
    setSystemTime(new Date(2_000_000));
    await port().announce(SFU);
    const [first, second] = sent.map(({ body }) => JSON.stringify(body));
    expect(first).not.toBe(second);
    expect(sent[0]?.path).toBe(
      `/_matrix/client/v3/rooms/${ROOM}/state/org.matrix.msc3401.call.member/${STATE_KEY}`,
    );
    expect(sent[0]?.body).toMatchObject({
      application: "m.call",
      call_id: "",
      scope: "m.room",
      device_id: PHONE,
      foci_preferred: [{ type: "livekit", livekit_service_url: SFU, livekit_alias: ROOM }],
    });
  });

  test("schedules an empty presence the server sends by itself", async () => {
    answers = [reply(200, { delay_id: "abc" })];
    expect(await port().scheduleLeave(180_000)).toBe("abc");
    expect(sent[0]).toMatchObject({
      method: "PUT",
      query: "?org.matrix.msc4140.delay=180000",
      body: {},
    });
  });

  test("says so when the server ignored the delay", async () => {
    answers = [reply(200, { event_id: "$sent" })];
    expect(await port().scheduleLeave(180_000)).toBeNull();
  });

  test.each([400, 403, 404])("says so when the server refuses delayed events with %i", async (status) => {
    answers = [reply(status, { errcode: "M_FORBIDDEN" })];
    expect(await port().scheduleLeave(180_000)).toBeNull();
  });

  test("a server in trouble is asked again rather than taken for one that refuses", async () => {
    answers = [reply(502, {}), reply(429, {}), reply(503, {})];
    await expect(port().scheduleLeave(180_000)).rejects.toThrow("502");
    await expect(port().scheduleLeave(180_000)).rejects.toThrow("429");
    await expect(port().scheduledLeaves()).rejects.toThrow("503");
  });

  test("lists only the departures of this phone in this room", async () => {
    const mine = {
      delay_id: "mine",
      room_id: ROOM,
      type: "org.matrix.msc3401.call.member",
      state_key: STATE_KEY,
    };
    answers = [
      reply(200, {
        delayed_events: [
          mine,
          { ...mine, delay_id: "other room", room_id: "!other:kazimo.test" },
          { ...mine, delay_id: "other phone", state_key: `_${ME}_TABLET_m.call` },
        ],
      }),
    ];
    expect(await port().scheduledLeaves()).toEqual(["mine"]);
  });

  test("postpones, and reports a departure that already left", async () => {
    expect(await port().postponeLeave("abc")).toBe(true);
    expect(sent[0]).toMatchObject({ method: "POST", path: `${DELAYED}/abc/restart` });
    answers = [reply(404, { errcode: "M_NOT_FOUND" })];
    expect(await port().postponeLeave("abc")).toBe(false);
  });

  test("falls back to the older request shape", async () => {
    answers = [reply(404, { errcode: "M_UNRECOGNIZED" }), reply(200, {})];
    expect(await port().sendLeave("abc")).toBe(true);
    expect(sent[1]).toMatchObject({ method: "POST", path: `${DELAYED}/abc`, body: { action: "send" } });
  });

  test("a server in trouble is an error to retry, not a departure that left", async () => {
    answers = [reply(502, {})];
    await expect(port().sendLeave("abc")).rejects.toThrow("502");
  });

  test("knows whether this phone is still announced", async () => {
    answers = [reply(404, { errcode: "M_NOT_FOUND" }), reply(200, {}), reply(200, { application: "m.call" })];
    expect(await port().announced()).toBe(false);
    expect(await port().announced()).toBe(false);
    expect(await port().announced()).toBe(true);
    await port().clear();
    expect(sent[3]).toMatchObject({ method: "PUT", query: "", body: {} });
  });
});

describe("someoneElseInCall", () => {
  const member = (stateKey: string, content: object, sentAt = Date.now()) => ({
    type: "org.matrix.msc3401.call.member",
    state_key: stateKey,
    origin_server_ts: sentAt,
    content,
  });
  const joined = { application: "m.call", expires: 14_400_000 };
  const FRAME_KEY = "_@frame:kazimo.test_FRAME_m.call";
  const look = (...state: object[]) => {
    answers = [reply(200, state)];
    return someoneElseInCall(client as never, ROOM);
  };

  test("sees the frame that is calling", async () => {
    expect(await look({ type: "m.room.name", state_key: "", content: {} }, member(FRAME_KEY, joined))).toBe(
      true,
    );
    expect(sent[0]?.path).toBe(`/_matrix/client/v3/rooms/${ROOM}/state`);
  });

  test("does not count a frame that hung up, an expired presence or this phone", async () => {
    const longAgo = Date.now() - 15_000_000;
    expect(
      await look(
        member(FRAME_KEY, {}),
        member("_@rui:kazimo.test_OLD_m.call", joined, longAgo),
        member(STATE_KEY, joined),
      ),
    ).toBe(false);
  });

  test("trusts the creation date of a renewed presence", async () => {
    const created = { ...joined, created_ts: Date.now() - 15_000_000 };
    expect(await look(member(FRAME_KEY, created))).toBe(false);
  });
});
