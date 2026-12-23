import { afterEach, beforeEach, describe, expect, jest, spyOn, test } from "bun:test";
import {
  type Announcement,
  CONTACT_EVENT_TYPE,
  CONTROL_EVENT_TYPE,
  type Contact,
  contactStateKeyOf,
  type FrameBootstrap,
  type KioskState,
} from "@kazimo/shared";
import {
  createClient,
  EventType,
  type MatrixClient,
  MatrixEvent,
  Room,
  RoomEvent,
  RoomStateEvent,
  SyncState,
} from "matrix-js-sdk";
import { type KioskCallbacks, type KioskHandle, startKiosk } from "./controller";

const FRAME = "@kazimo:example.org";
const ADMIN = "@admin:example.org";
const MARIA = "@maria:example.org";
const STRANGER = "@stranger:example.org";
const CONTROL = "!control:example.org";
const MARIA_ROOM = "!maria:example.org";
const STRANGER_ROOM = "!stranger:example.org";
const RTC_MEMBER = "org.matrix.msc3401.call.member";
const AUTO_ANSWER_MS = 5000;
const PAIRING_CODE = "ABCD2345";

class SilentParam {
  value = 0;
  setValueAtTime() {}
  linearRampToValueAtTime() {}
  exponentialRampToValueAtTime() {}
}

class SilentNode {
  type = "sine";
  frequency = new SilentParam();
  gain = new SilentParam();
  connect<T>(target: T): T {
    return target;
  }
  disconnect() {}
  start() {}
  stop() {}
}

class SilentAudioContext {
  state = "running";
  currentTime = 0;
  destination = new SilentNode();
  createGain = () => new SilentNode();
  createOscillator = () => new SilentNode();
}

const fakeIframe = () => ({
  allow: "",
  style: { cssText: "" },
  url: "",
  get src() {
    return this.url;
  },
  set src(value: string) {
    this.url = new URL(value, "http://localhost:8080").href;
  },
  contentWindow: { postMessage: () => {} },
  addEventListener: () => {},
  remove: () => {},
});

let eventCount = 0;

interface StateSpec {
  type: string;
  sender: string;
  stateKey?: string;
  content?: object;
}

const stateEvent = (
  roomId: string,
  { type, sender, stateKey = "", content = {} }: StateSpec,
): MatrixEvent => {
  eventCount += 1;
  return new MatrixEvent({
    type,
    sender,
    content,
    state_key: stateKey,
    room_id: roomId,
    event_id: `$event-${eventCount}`,
    origin_server_ts: Date.now(),
  });
};

const member = (userId: string, membership = "join", sender = userId): StateSpec => ({
  type: EventType.RoomMember,
  sender,
  stateKey: userId,
  content: { membership, displayname: userId },
});

const contact = (userId: string, content: object): StateSpec => ({
  type: CONTACT_EVENT_TYPE,
  sender: ADMIN,
  stateKey: contactStateKeyOf(userId),
  content,
});

const membershipOf = (userId: string, content: object): StateSpec => ({
  type: RTC_MEMBER,
  sender: userId,
  stateKey: `_${userId}_PHONE_m.call`,
  content,
});

const joinedCall = { application: "m.call", call_id: "", device_id: "PHONE" };

const created = (creator: string, content: object = {}): StateSpec => ({
  type: EventType.RoomCreate,
  sender: creator,
  content,
});

const controlRoomState: StateSpec[] = [
  created(FRAME, { additional_creators: [ADMIN] }),
  { type: CONTROL_EVENT_TYPE, sender: FRAME },
  member(FRAME),
  member(ADMIN),
];

const directRoomState = (peer: string, creator = FRAME): StateSpec[] => [
  created(creator),
  member(FRAME),
  member(peer),
];

interface Setup {
  contacts?: string[] | null;
  bootstrap?: FrameBootstrap | null;
  pairing?: { code: string; qr: string } | null;
  rooms?: Record<string, StateSpec[]>;
  photosLoaded?: Promise<void>;
}

const macrotask = () =>
  new Promise<void>((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(null);
  });

const settle = async () => {
  for (let turn = 0; turn < 5; turn += 1) await macrotask();
};

let handle: KioskHandle | null = null;

const boot = async (setup: Setup = {}) => {
  const matrix = createClient({ baseUrl: "https://example.org", userId: FRAME, deviceId: "FRAME" });
  const rooms = new Map<string, Room>();
  const states: KioskState[] = [];
  const announced: Announcement[] = [];
  const contacts: Contact[][] = [];
  const paired: boolean[] = [];
  const faults: string[] = [];

  const setState = (roomId: string, ...specs: StateSpec[]) => {
    rooms.get(roomId)?.currentState.setStateEvents(specs.map((spec) => stateEvent(roomId, spec)));
  };

  const addRoom = (roomId: string, specs: StateSpec[], membership = "join") => {
    const room = new Room(roomId, matrix, FRAME);
    rooms.set(roomId, room);
    setState(roomId, ...specs);
    room.updateMyMembership(membership);
    room.currentState.on(RoomStateEvent.Events, (...args) => matrix.emit(RoomStateEvent.Events, ...args));
    room.currentState.on(RoomStateEvent.Members, (...args) => matrix.emit(RoomStateEvent.Members, ...args));
    return room;
  };

  const initial = setup.rooms ?? { [CONTROL]: controlRoomState };
  for (const [roomId, specs] of Object.entries(initial)) addRoom(roomId, specs);

  const joinRoom = jest.fn(async (roomId: string) => {
    rooms.get(roomId)?.updateMyMembership("join");
    return rooms.get(roomId) as Room;
  });
  const sendReadReceipt = jest.fn(async () => ({}));
  const sendTextMessage = jest.fn(async () => ({ event_id: "$sent" }));
  const createRoom = jest.fn(async () => ({
    room_id: `!created-${createRoom.mock.calls.length}:example.org`,
  }));
  const scrollback = jest.fn(async (room: Room) => {
    await setup.photosLoaded;
    return room;
  });
  Object.assign(matrix, {
    initRustCrypto: async () => {},
    startClient: async () => {},
    stopClient: () => {},
    getCrypto: () => undefined,
    getSyncState: () => SyncState.Syncing,
    getRooms: () => [...rooms.values()],
    getRoom: (roomId: string) => rooms.get(roomId) ?? null,
    getProfileInfo: async () => ({}),
    decryptEventIfNeeded: async () => {},
    sendStateEvent: async () => ({ event_id: "$sent" }),
    setPowerLevel: async () => ({ event_id: "$sent" }),
    invite: async () => ({}),
    _unstable_getDelayedEvents: async () => ({ scheduled: [] }),
    joinRoom,
    sendReadReceipt,
    sendTextMessage,
    createRoom,
    scrollback,
  } satisfies Partial<Record<keyof MatrixClient, unknown>>);

  spyOn(globalThis, "fetch").mockImplementation((async (input: unknown) => {
    if (String(input).includes("/media/")) return new Response("photo");
    if (input !== "/api/config") throw new Error("offline");
    return Response.json({
      homeserverUrl: "https://example.org",
      userId: FRAME,
      deviceId: "FRAME",
      accessToken: "none",
      recoveryPassphrase: null,
      roomId: null,
      contacts: setup.contacts ?? null,
      mic: null,
      lang: "en",
      idleReturnSeconds: 30,
      autoAnswerDelayMs: AUTO_ANSWER_MS,
      nightStartHour: 0,
      nightEndHour: 0,
      pairing: setup.pairing ?? null,
      enrollment: null,
      bootstrap: setup.bootstrap ?? null,
    });
  }) as unknown as typeof fetch);

  const callbacks: KioskCallbacks = {
    setState: (state) => states.push(state),
    setLang: () => {},
    setNight: () => {},
    reportActivity: () => {},
    reportContacts: (next) => contacts.push(next),
    reportRingDevices: () => {},
    reportCallPlaced: () => {},
    reportPaired: (next) => paired.push(next),
    reportDialLabels: () => {},
    reportDialScreen: () => {},
    announce: (announcement) => announced.push(announcement),
    stopVoice: () => {},
    reportFault: (reason) => faults.push(reason),
    reportSettings: () => {},
    finishBootstrap: () => {},
  };
  handle = startKiosk(callbacks, () => matrix);
  while (states.length === 0 && !(setup.photosLoaded && scrollback.mock.calls.length)) await macrotask();
  await settle();

  const receiveContent = async (roomId: string, sender: string, content: object) => {
    eventCount += 1;
    const event = new MatrixEvent({
      type: EventType.RoomMessage,
      sender,
      content,
      room_id: roomId,
      event_id: `$event-${eventCount}`,
      origin_server_ts: Date.now(),
    });
    matrix.emit(RoomEvent.Timeline, event, rooms.get(roomId), false, false, {
      liveEvent: true,
    } as never);
    await settle();
  };

  const receive = (roomId: string, sender: string, body: string) =>
    receiveContent(roomId, sender, { msgtype: "m.text", body });

  const receivePhoto = (roomId: string, sender: string) =>
    receiveContent(roomId, sender, { msgtype: "m.image", body: "a.jpg", url: `mxc://example.org/photo` });

  const change = async (roomId: string, ...specs: StateSpec[]) => {
    setState(roomId, ...specs);
    await settle();
  };

  const inviteFrom = async (roomId: string, inviter: string) => {
    const room = addRoom(
      roomId,
      [created(inviter), member(inviter), member(FRAME, "invite", inviter)],
      "invite",
    );
    matrix.emit(RoomEvent.MyMembership, room, "invite");
    await settle();
  };

  const wait = async (ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 1000) {
      jest.advanceTimersByTime(1000);
      await settle();
    }
  };

  return {
    rooms,
    announced,
    contacts,
    paired,
    faults,
    joinRoom,
    sendReadReceipt,
    sendTextMessage,
    createRoom,
    receive,
    receivePhoto,
    change,
    inviteFrom,
    wait,
    addRoom,
    shown: () => states.at(-1)?.kind,
    photoOnFrame: () => {
      const state = states.at(-1);
      return state?.kind === "idle" ? (state.photo?.sender ?? null) : undefined;
    },
    sawState: (kind: KioskState["kind"]) => states.some((state) => state.kind === kind),
  };
};

const withMaria = (content: object): Record<string, StateSpec[]> => ({
  [CONTROL]: [...controlRoomState, contact(MARIA, content)],
  [MARIA_ROOM]: directRoomState(MARIA),
});

const declared = withMaria({ name: "Maria" });
const removed = withMaria({});

beforeEach(() => {
  globalThis.AudioContext = SilentAudioContext as unknown as typeof AudioContext;
  globalThis.window = { location: { origin: "http://localhost:8080" } } as unknown as Window &
    typeof globalThis;
  globalThis.document = {
    createElement: fakeIframe,
    getElementById: () => ({ appendChild: () => {} }),
  } as unknown as Document;
  for (const level of ["log", "warn", "error", "info", "debug"] as const) {
    spyOn(console, level).mockImplementation(() => {});
  }
  jest.useFakeTimers();
});

afterEach(async () => {
  handle?.stop();
  handle = null;
  jest.advanceTimersByTime(5000);
  await settle();
  jest.useRealTimers();
  jest.restoreAllMocks();
  Reflect.deleteProperty(globalThis, "AudioContext");
  Reflect.deleteProperty(globalThis, "window");
  Reflect.deleteProperty(globalThis, "document");
});

describe("who reaches the frame", () => {
  test("an invite from a stranger is ignored, one from an admin or a contact is joined", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.inviteFrom(STRANGER_ROOM, STRANGER);
    expect(kiosk.joinRoom).not.toHaveBeenCalled();
    await kiosk.inviteFrom("!family:example.org", ADMIN);
    await kiosk.inviteFrom("!second:example.org", MARIA);
    expect(kiosk.joinRoom.mock.calls.map(([roomId]) => roomId)).toEqual([
      "!family:example.org",
      "!second:example.org",
    ]);
  });

  test("a stranger in a joined room neither rings nor gets a word on screen", async () => {
    const kiosk = await boot({ rooms: { ...declared, [STRANGER_ROOM]: directRoomState(STRANGER) } });
    await kiosk.change(STRANGER_ROOM, membershipOf(STRANGER, joinedCall));
    await kiosk.receive(STRANGER_ROOM, STRANGER, "hello");
    await kiosk.wait(AUTO_ANSWER_MS);
    expect(kiosk.shown()).toBe("idle");
    expect(kiosk.sawState("incoming-call")).toBe(false);
    expect(kiosk.announced).toEqual([]);
    expect(kiosk.sendReadReceipt).not.toHaveBeenCalled();
    expect(kiosk.contacts.at(-1)?.map(({ userId }) => userId)).toEqual([MARIA]);
  });

  test("a removed contact neither rings nor gets a text read aloud", async () => {
    const kiosk = await boot({ rooms: removed });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.receive(MARIA_ROOM, MARIA, "hello");
    await kiosk.wait(AUTO_ANSWER_MS);
    expect(kiosk.sawState("incoming-call")).toBe(false);
    expect(kiosk.sawState("message")).toBe(false);
    expect(kiosk.announced).toEqual([]);
    expect(kiosk.sendReadReceipt).not.toHaveBeenCalled();
  });

  test("a declared contact is read aloud, then rings and is answered", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.receive(MARIA_ROOM, MARIA, "hello");
    expect(kiosk.announced).toEqual([{ from: "Maria", kind: "text", body: "hello" }]);
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    expect(kiosk.shown()).toBe("incoming-call");
    await kiosk.wait(AUTO_ANSWER_MS);
    expect(kiosk.shown()).toBe("in-call");
  });

  test("a call already running at startup rings for a contact, not for a stranger nor a dead phone", async () => {
    const running = (userId: string, content: object) => [
      ...directRoomState(userId),
      membershipOf(userId, content),
    ];
    const stranger = await boot({
      rooms: { ...declared, [STRANGER_ROOM]: running(STRANGER, joinedCall) },
    });
    expect(stranger.sawState("incoming-call")).toBe(false);
    handle?.stop();
    const dead = await boot({
      rooms: { ...declared, [MARIA_ROOM]: running(MARIA, { ...joinedCall, created_ts: 1 }) },
    });
    expect(dead.sawState("incoming-call")).toBe(false);
    handle?.stop();
    const alive = await boot({ rooms: { ...declared, [MARIA_ROOM]: running(MARIA, joinedCall) } });
    expect(alive.shown()).toBe("incoming-call");
  });

  test("in a group room each sender is judged alone", async () => {
    const group = "!group:example.org";
    const kiosk = await boot({
      rooms: { ...declared, [group]: [...directRoomState(MARIA), member(STRANGER)] },
    });
    await kiosk.receive(group, STRANGER, "from a stranger");
    await kiosk.receive(group, MARIA, "from Maria");
    expect(kiosk.announced.map(({ body }) => body)).toEqual(["from Maria"]);
  });

  test("a contact removed while it rings stops ringing at once and is never answered", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    expect(kiosk.shown()).toBe("incoming-call");
    await kiosk.change(CONTROL, contact(MARIA, {}));
    expect(kiosk.shown()).toBe("idle");
    expect(kiosk.contacts.at(-1)).toEqual([]);
    await kiosk.wait(AUTO_ANSWER_MS);
    expect(kiosk.sawState("in-call")).toBe(false);
  });

  test("photos of a removed contact leave the rotation, a stranger's never enter it", async () => {
    const kiosk = await boot({ rooms: { ...declared, [STRANGER_ROOM]: directRoomState(STRANGER) } });
    await kiosk.receivePhoto(MARIA_ROOM, MARIA);
    await kiosk.receivePhoto(STRANGER_ROOM, STRANGER);
    await kiosk.wait(31_000);
    expect(kiosk.photoOnFrame()).toBe(MARIA);
    await kiosk.change(CONTROL, contact(MARIA, {}));
    expect(kiosk.photoOnFrame()).toBeNull();
  });

  test("a declared contact who writes while the photos still load is heard", async () => {
    let finishLoading = () => {};
    const photosLoaded = new Promise<void>((done) => {
      finishLoading = done;
    });
    const kiosk = await boot({ rooms: declared, photosLoaded });
    await kiosk.receive(MARIA_ROOM, MARIA, "hello");
    expect(kiosk.announced.map(({ body }) => body)).toEqual(["hello"]);
    finishLoading();
    await kiosk.wait(1000);
    expect(kiosk.shown()).toBe("message");
  });

  test("a control marker forged in a direct room changes nothing", async () => {
    const forged = { type: CONTROL_EVENT_TYPE, sender: MARIA };
    const kiosk = await boot({
      rooms: {
        [MARIA_ROOM]: [
          ...directRoomState(MARIA),
          forged,
          { ...contact(STRANGER, { name: "Stranger" }), sender: MARIA },
        ],
        [CONTROL]: [...controlRoomState, contact(MARIA, { name: "Maria" })],
        [STRANGER_ROOM]: directRoomState(STRANGER),
      },
    });
    await kiosk.receive(STRANGER_ROOM, STRANGER, "hello");
    expect(kiosk.announced).toEqual([]);
    expect(kiosk.contacts.at(-1)?.map(({ userId }) => userId)).toEqual([MARIA]);
  });

  test("a forged marker alone does not make the frame paired", async () => {
    const kiosk = await boot({
      rooms: { [MARIA_ROOM]: [...directRoomState(MARIA), { type: CONTROL_EVENT_TYPE, sender: MARIA }] },
    });
    expect(kiosk.paired).toEqual([false]);
  });

  test("without a control room, configured contacts only", async () => {
    const rooms = { [MARIA_ROOM]: directRoomState(MARIA), [STRANGER_ROOM]: directRoomState(STRANGER) };
    const kiosk = await boot({ contacts: [MARIA], rooms });
    await kiosk.receive(STRANGER_ROOM, STRANGER, "from a stranger");
    await kiosk.receive(MARIA_ROOM, MARIA, "from Maria");
    expect(kiosk.announced.map(({ body }) => body)).toEqual(["from Maria"]);
  });
});

describe("a new admin", () => {
  test("pairs by code from an unknown account and is allowed before the control room syncs", async () => {
    const kiosk = await boot({ rooms: {}, pairing: { code: PAIRING_CODE, qr: "" } });
    await kiosk.inviteFrom(STRANGER_ROOM, ADMIN);
    expect(kiosk.joinRoom).toHaveBeenCalledTimes(1);
    await kiosk.receive(STRANGER_ROOM, ADMIN, "too early");
    expect(kiosk.announced).toEqual([]);
    await kiosk.receive(STRANGER_ROOM, ADMIN, `kazimo-pair ${PAIRING_CODE}`);
    expect(kiosk.paired).toEqual([false, true]);
    await kiosk.receive(STRANGER_ROOM, ADMIN, "hello");
    expect(kiosk.announced.map(({ body }) => body)).toEqual(["hello"]);
  });

  test("enrolled through bootstrap is allowed before the control room syncs", async () => {
    const kiosk = await boot({
      rooms: { [MARIA_ROOM]: directRoomState(ADMIN) },
      bootstrap: { adminUserId: ADMIN, lang: null },
    });
    expect(kiosk.createRoom).toHaveBeenCalled();
    await kiosk.receive(MARIA_ROOM, ADMIN, "hello");
    expect(kiosk.announced.map(({ body }) => body)).toEqual(["hello"]);
  });
});

describe("a call always ends", () => {
  test("the caller hanging up while the widget loads frees the frame after 20 s", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(AUTO_ANSWER_MS);
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, {}));
    await kiosk.wait(18_000);
    expect(kiosk.shown()).toBe("in-call");
    await kiosk.wait(7000);
    expect(kiosk.shown()).toBe("idle");
    expect(kiosk.faults).toEqual(["call hung up, remote side missing"]);
  });

  test("a membership the frame left behind in a crash does not pass for a joined call", async () => {
    const kiosk = await boot({
      rooms: { ...declared, [MARIA_ROOM]: [...directRoomState(MARIA), membershipOf(FRAME, joinedCall)] },
    });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(AUTO_ANSWER_MS + 49_000);
    expect(kiosk.faults).toEqual(["call hung up, own side missing"]);
  });

  test("a frame that never joins frees itself although the caller waits", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(AUTO_ANSWER_MS + 44_000);
    expect(kiosk.shown()).toBe("in-call");
    await kiosk.wait(5000);
    expect(kiosk.shown()).toBe("idle");
    expect(kiosk.faults).toEqual(["call hung up, own side missing"]);
  });

  test("a call both sides are in goes on, and a second call is watched afresh", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(AUTO_ANSWER_MS);
    await kiosk.change(MARIA_ROOM, membershipOf(FRAME, joinedCall));
    await kiosk.wait(120_000);
    expect(kiosk.shown()).toBe("in-call");
    handle?.dialEvent({ t: "button", b: "magenta", k: "press" });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, {}), membershipOf(FRAME, {}));
    await kiosk.wait(4000);
    expect(kiosk.shown()).toBe("idle");
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(AUTO_ANSWER_MS + 40_000);
    expect(kiosk.shown()).toBe("in-call");
    await kiosk.wait(10_000);
    expect(kiosk.shown()).toBe("idle");
  });
});
