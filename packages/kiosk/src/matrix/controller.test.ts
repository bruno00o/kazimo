import { afterEach, beforeEach, describe, expect, jest, spyOn, test } from "bun:test";
import {
  type ActivitySummary,
  type Announcement,
  CONTACT_EVENT_TYPE,
  CONTROL_EVENT_TYPE,
  type Contact,
  contactStateKeyOf,
  type FrameBootstrap,
  type KioskState,
} from "@kazimo/shared";
import {
  ClientEvent,
  createClient,
  EventType,
  type MatrixClient,
  MatrixEvent,
  MatrixEventEvent,
  Room,
  RoomEvent,
  RoomStateEvent,
  SyncState,
} from "matrix-js-sdk";
import { MAX_UNREAD } from "../activity";
import { type KioskCallbacks, type KioskHandle, startKiosk } from "./controller";

const FRAME = "@kazimo:example.org";
const ADMIN = "@admin:example.org";
const MARIA = "@maria:example.org";
const PEDRO = "@pedro:example.org";
const STRANGER = "@stranger:example.org";
const CONTROL = "!control:example.org";
const MARIA_ROOM = "!maria:example.org";
const PEDRO_ROOM = "!pedro:example.org";
const STRANGER_ROOM = "!stranger:example.org";
const RTC_MEMBER = "org.matrix.msc3401.call.member";
const AUTO_ANSWER_MS = 5000;
const PAIRING_CODE = "ABCD2345";
const MINUTE = 60_000;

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

let notesPlayed = 0;

class SilentAudioContext {
  state = "running";
  currentTime = 0;
  destination = new SilentNode();
  createGain = () => new SilentNode();
  createOscillator = () => {
    notesPlayed += 1;
    return new SilentNode();
  };
}

const callFrames: { className: string; removed: boolean }[] = [];
const openCalls = () => callFrames.filter((frame) => !frame.removed);

const fakeIframe = () => ({
  allow: "",
  style: { cssText: "" },
  className: "",
  removed: false,
  url: "",
  get src() {
    return this.url;
  },
  set src(value: string) {
    this.url = new URL(value, "http://localhost:8080").href;
  },
  contentWindow: { postMessage: () => {} },
  addEventListener: () => {},
  remove() {
    this.removed = true;
  },
});

const photoServed = async () => new Response("photo");
const networkCut = () => Promise.reject(new TypeError("Failed to fetch"));
const neverAnswers = () => new Promise<Response>(() => {});
let media: () => Promise<Response> = photoServed;

let eventCount = 0;

interface StateSpec {
  type: string;
  sender: string;
  stateKey?: string;
  content?: object;
  age?: number;
}

const stateEvent = (
  roomId: string,
  { type, sender, stateKey = "", content = {}, age }: StateSpec,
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
    unsigned: age === undefined ? {} : { age },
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
  photosIn?: string;
  controlRoomCreated?: Promise<void>;
  night?: boolean;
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
  const activities: ActivitySummary[] = [];
  const placed: string[] = [];
  let answered = 0;
  let voiceStops = 0;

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

  const timelineEvent = (roomId: string, sender: string, type: string, content: object, age?: number) => {
    eventCount += 1;
    return new MatrixEvent({
      type,
      sender,
      content,
      room_id: roomId,
      event_id: `$event-${eventCount}`,
      origin_server_ts: Date.now() - (age ?? 0),
    });
  };

  const alreadyInTimeline = (roomId: string, sender: string, type: string, content: object, age?: number) => {
    const event = timelineEvent(roomId, sender, type, content, age);
    rooms.get(roomId)?.getLiveTimeline().addEvent(event, { toStartOfTimeline: false, addToState: false });
    return event.getId() ?? "";
  };

  const photoContent = () => {
    eventCount += 1;
    return { msgtype: "m.image", body: "a.jpg", url: `mxc://example.org/photo${eventCount}` };
  };

  if (setup.photosIn) alreadyInTimeline(setup.photosIn, MARIA, EventType.RoomMessage, photoContent());

  const joinRoom = jest.fn(async (roomId: string) => {
    rooms.get(roomId)?.updateMyMembership("join");
    return rooms.get(roomId) as Room;
  });
  const sendReadReceipt = jest.fn(async (_event: MatrixEvent) => ({}));
  const sendTextMessage = jest.fn(async () => ({ event_id: "$sent" }));
  const createRoom = jest.fn(async () => {
    await setup.controlRoomCreated;
    return { room_id: `!created-${createRoom.mock.calls.length}:example.org` };
  });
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
    if (String(input).includes("/media/")) return media();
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
      nightEndHour: setup.night ? 24 : 0,
      pairing: setup.pairing ?? null,
      enrollment: null,
      bootstrap: setup.bootstrap ?? null,
    });
  }) as unknown as typeof fetch);

  const callbacks: KioskCallbacks = {
    setState: (state) => states.push(state),
    setLang: () => {},
    setNight: () => {},
    reportActivity: (next) => activities.push(next),
    reportContacts: (next) => contacts.push(next),
    reportRingDevices: () => {},
    reportCallPlaced: (roomId) => placed.push(roomId),
    reportCallAnswered: () => {
      answered += 1;
    },
    reportPaired: (next) => paired.push(next),
    reportDialLabels: () => {},
    reportDialScreen: () => {},
    announce: (announcement) => announced.push(announcement),
    stopVoice: () => {
      voiceStops += 1;
    },
    reportFault: (reason) => faults.push(reason),
    reportSettings: () => {},
    finishBootstrap: () => {},
  };
  handle = startKiosk(callbacks, () => matrix);
  while (states.length === 0 && !(setup.photosLoaded && scrollback.mock.calls.length)) await macrotask();
  await settle();

  const received: MatrixEvent[] = [];
  const receiveEvent = async (roomId: string, event: MatrixEvent) => {
    received.push(event);
    matrix.emit(RoomEvent.Timeline, event, rooms.get(roomId), false, false, {
      liveEvent: true,
    } as never);
    await settle();
  };

  const receiveContent = (roomId: string, sender: string, content: object) =>
    receiveEvent(roomId, timelineEvent(roomId, sender, EventType.RoomMessage, content));

  const receive = (roomId: string, sender: string, body: string) =>
    receiveContent(roomId, sender, { msgtype: "m.text", body });

  const receivePhoto = (roomId: string, sender: string) => receiveContent(roomId, sender, photoContent());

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

  const press = async (b: "green" | "magenta") => {
    handle?.dialEvent({ t: "button", b, k: "press" });
    await settle();
  };

  const wheel = async () => {
    handle?.dialEvent({ t: "wheel", d: 1 });
    await settle();
  };

  const placeCall = async (roomId: string) => {
    handle?.placeCall(roomId);
    await settle();
  };

  return {
    matrix,
    rooms,
    states,
    received,
    placed,
    answered: () => answered,
    voiceStops: () => voiceStops,
    unread: () => activities.at(-1)?.unread ?? [],
    missed: () => activities.at(-1)?.missed.map(({ userId }) => userId) ?? [],
    readUpTo: () => sendReadReceipt.mock.calls.map(([event]) => event.getContent().body),
    lastState: () => states.at(-1),
    text: () => {
      const state = states.at(-1);
      return state?.kind === "message" ? state.text : undefined;
    },
    timelineEvent,
    alreadyInTimeline,
    receiveEvent,
    receiveContent,
    press,
    wheel,
    placeCall,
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
const twoContacts: Record<string, StateSpec[]> = {
  [CONTROL]: [...controlRoomState, contact(MARIA, { name: "Maria" }), contact(PEDRO, { name: "Pedro" })],
  [MARIA_ROOM]: directRoomState(MARIA),
  [PEDRO_ROOM]: directRoomState(PEDRO),
};

const picturedMaria = (): Record<string, StateSpec[]> => {
  eventCount += 1;
  const avatar = `mxc://example.org/avatar${eventCount}`;
  return {
    [CONTROL]: [...controlRoomState, contact(MARIA, { name: "Maria" })],
    [MARIA_ROOM]: [
      created(FRAME),
      member(FRAME),
      { ...member(MARIA), content: { membership: "join", displayname: "Maria", avatar_url: avatar } },
    ],
  };
};

beforeEach(() => {
  media = photoServed;
  callFrames.length = 0;
  notesPlayed = 0;
  globalThis.AudioContext = SilentAudioContext as unknown as typeof AudioContext;
  globalThis.window = { location: { origin: "http://localhost:8080" } } as unknown as Window &
    typeof globalThis;
  globalThis.document = {
    createElement: () => {
      const frame = fakeIframe();
      callFrames.push(frame);
      return frame;
    },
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

describe("whatever fails, camera and microphone close", () => {
  test("a photo that cannot be downloaded keeps neither the frame from starting nor a call from ending", async () => {
    media = networkCut;
    const running = [...directRoomState(MARIA), membershipOf(MARIA, joinedCall)];
    const kiosk = await boot({ rooms: { ...declared, [MARIA_ROOM]: running }, photosIn: MARIA_ROOM });
    await kiosk.wait(AUTO_ANSWER_MS);
    expect(kiosk.faults).toEqual([]);
    expect(kiosk.shown()).toBe("in-call");
    await kiosk.press("magenta");
    await kiosk.wait(4000);
    expect(kiosk.shown()).toBe("idle");
    expect(openCalls()).toEqual([]);
  });

  test("photos missing at startup join the rotation once the network is back", async () => {
    media = networkCut;
    const kiosk = await boot({ rooms: declared, photosIn: MARIA_ROOM });
    expect(kiosk.photoOnFrame()).toBeNull();
    media = photoServed;
    await kiosk.wait(6000);
    expect(kiosk.photoOnFrame()).toBe(MARIA);
  });

  test("a call that cannot be mounted leaves nothing open and the frame usable", async () => {
    globalThis.document = {
      ...globalThis.document,
      getElementById: () => ({
        appendChild: () => {
          throw new Error("no room for the call");
        },
      }),
    } as unknown as Document;
    const kiosk = await boot({ rooms: declared });
    await kiosk.placeCall(MARIA_ROOM);
    expect(kiosk.shown()).toBe("idle");
    expect(openCalls()).toEqual([]);
    expect(kiosk.placed).toEqual([]);
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(AUTO_ANSWER_MS);
    expect(kiosk.shown()).toBe("idle");
    expect(kiosk.missed()).toEqual([MARIA]);
    expect(openCalls()).toEqual([]);
  });

  test("a start that fails during a call closes the call, then the frame starts again and rings", async () => {
    let createControlRoom = () => {};
    const kiosk = await boot({
      rooms: { [MARIA_ROOM]: directRoomState(MARIA) },
      bootstrap: { adminUserId: MARIA, lang: null },
      controlRoomCreated: new Promise((done) => {
        createControlRoom = done;
      }),
    });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(AUTO_ANSWER_MS);
    expect(openCalls()).toHaveLength(1);
    const { getRooms } = kiosk.matrix;
    kiosk.matrix.getRooms = () => {
      throw new Error("store lost");
    };
    createControlRoom();
    await kiosk.wait(4000);
    expect(kiosk.faults).toEqual(["Error: store lost"]);
    expect(openCalls()).toEqual([]);
    expect(kiosk.shown()).toBe("degraded");
    kiosk.matrix.getRooms = getRooms;
    await kiosk.wait(6000);
    expect(kiosk.shown()).toBe("incoming-call");
  });
});

describe("a face whose picture cannot be downloaded", () => {
  for (const [failure, download] of [
    ["fails", networkCut],
    ["hangs", neverAnswers],
  ] as const) {
    test(`still rings, writes and is called when the download ${failure}`, async () => {
      media = download;
      const kiosk = await boot({ rooms: picturedMaria() });
      await kiosk.receive(MARIA_ROOM, MARIA, "hello");
      expect(kiosk.text()).toBe("hello");
      await kiosk.press("magenta");
      await kiosk.placeCall(MARIA_ROOM);
      expect(kiosk.placed).toEqual([MARIA_ROOM]);
      await kiosk.press("magenta");
      await kiosk.wait(4000);
      await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
      expect(kiosk.shown()).toBe("incoming-call");
      await kiosk.wait(AUTO_ANSWER_MS);
      expect(kiosk.shown()).toBe("in-call");
      expect(kiosk.faults).toEqual([]);
    });
  }

  test("shows the initial first, then the picture as soon as it is there", async () => {
    let serve = () => {};
    media = () =>
      new Promise((answer) => {
        serve = () => answer(new Response("picture"));
      });
    const kiosk = await boot({ rooms: picturedMaria() });
    await kiosk.receive(MARIA_ROOM, MARIA, "hello");
    const pictureOf = () => {
      const state = kiosk.lastState();
      return state?.kind === "message" ? state.from.avatarUrl : undefined;
    };
    expect(pictureOf()).toBeNull();
    serve();
    await settle();
    expect(pictureOf()).toStartWith("blob:");
    expect(kiosk.announced).toHaveLength(1);
  });

  test("a picture that arrives late does not hide the call of someone else", async () => {
    let serve = () => {};
    media = () =>
      new Promise((answer) => {
        serve = () => answer(new Response("picture"));
      });
    const maria = picturedMaria();
    const kiosk = await boot({
      rooms: { ...twoContacts, [MARIA_ROOM]: maria[MARIA_ROOM] ?? [] },
    });
    await kiosk.receive(MARIA_ROOM, MARIA, "hello");
    await kiosk.change(PEDRO_ROOM, membershipOf(PEDRO, joinedCall));
    serve();
    await settle();
    expect(kiosk.shown()).toBe("incoming-call");
    await kiosk.wait(AUTO_ANSWER_MS);
    expect(kiosk.shown()).toBe("in-call");
  });
});

describe("an outgoing call", () => {
  test("waits for an answer behind the name of the person, with a tone, then gives way to the video", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.placeCall(MARIA_ROOM);
    await kiosk.change(MARIA_ROOM, membershipOf(FRAME, joinedCall));
    await kiosk.wait(35_000);
    expect(kiosk.shown()).toBe("in-call");
    expect(openCalls().map(({ className }) => className)).toEqual(["call-waiting"]);
    const heardWhileWaiting = notesPlayed;
    await kiosk.wait(8000);
    expect(notesPlayed).toBeGreaterThan(heardWhileWaiting);
    expect(kiosk.answered()).toBe(0);
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    expect(kiosk.answered()).toBe(1);
    const heardOnceAnswered = notesPlayed;
    expect(openCalls().map(({ className }) => className)).toEqual([""]);
    await kiosk.wait(10 * MINUTE);
    expect(kiosk.answered()).toBe(1);
    expect(notesPlayed).toBe(heardOnceAnswered);
    expect(kiosk.shown()).toBe("in-call");
  });

  test("nobody answers: it ends after 95 s and the tone stops", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.placeCall(MARIA_ROOM);
    await kiosk.change(MARIA_ROOM, membershipOf(FRAME, joinedCall));
    await kiosk.wait(94_000);
    expect(kiosk.shown()).toBe("in-call");
    await kiosk.wait(5000);
    expect(kiosk.shown()).toBe("idle");
    expect(openCalls()).toEqual([]);
    const heard = notesPlayed;
    await kiosk.wait(10_000);
    expect(notesPlayed).toBe(heard);
  });

  test("a presence left by a phone that died does not count as an answer", async () => {
    const dead = membershipOf(MARIA, joinedCall);
    const kiosk = await boot({ rooms: { ...declared, [MARIA_ROOM]: [...directRoomState(MARIA), dead] } });
    await kiosk.wait(1000);
    await kiosk.press("magenta");
    await kiosk.placeCall(MARIA_ROOM);
    await kiosk.change(MARIA_ROOM, membershipOf(FRAME, joinedCall));
    await kiosk.wait(94_000);
    expect(kiosk.shown()).toBe("in-call");
    expect(openCalls().map(({ className }) => className)).toEqual(["call-waiting"]);
    await kiosk.wait(5000);
    expect(kiosk.shown()).toBe("idle");
  });

  test("a dead presence cleared while the phone rings neither ends the call nor passes for an answer", async () => {
    const dead = membershipOf(MARIA, joinedCall);
    const kiosk = await boot({ rooms: { ...declared, [MARIA_ROOM]: [...directRoomState(MARIA), dead] } });
    await kiosk.wait(1000);
    await kiosk.press("magenta");
    await kiosk.placeCall(MARIA_ROOM);
    await kiosk.change(MARIA_ROOM, membershipOf(FRAME, joinedCall));
    await kiosk.wait(20_000);
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, {}));
    await kiosk.wait(40_000);
    expect(kiosk.shown()).toBe("in-call");
    expect(openCalls().map(({ className }) => className)).toEqual(["call-waiting"]);
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    expect(openCalls().map(({ className }) => className)).toEqual([""]);
    await kiosk.wait(5 * MINUTE);
    expect(kiosk.shown()).toBe("in-call");
  });

  test("the callee hangs up: camera and microphone close within a few seconds", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.placeCall(MARIA_ROOM);
    await kiosk.change(MARIA_ROOM, membershipOf(FRAME, joinedCall));
    await kiosk.wait(10_000);
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, {}));
    await kiosk.wait(1000);
    expect(kiosk.shown()).toBe("in-call");
    await kiosk.wait(5000);
    expect(kiosk.shown()).toBe("idle");
    expect(openCalls()).toEqual([]);
  });

  test("someone already in the call who sends the keys of the call is really there", async () => {
    const waiting = membershipOf(MARIA, joinedCall);
    const kiosk = await boot({ rooms: { ...declared, [MARIA_ROOM]: [...directRoomState(MARIA), waiting] } });
    await kiosk.wait(1000);
    await kiosk.press("magenta");
    await kiosk.placeCall(MARIA_ROOM);
    await kiosk.change(MARIA_ROOM, membershipOf(FRAME, joinedCall));
    const keys = new MatrixEvent({ type: "io.element.call.encryption_keys", sender: MARIA, content: {} });
    kiosk.matrix.emit(ClientEvent.ToDeviceEvent, keys);
    await kiosk.wait(2000);
    expect(openCalls().map(({ className }) => className)).toEqual([""]);
    await kiosk.wait(5 * MINUTE);
    expect(kiosk.shown()).toBe("in-call");
  });

  test("a refusal of this very call ends it, a refusal of an older one does not", async () => {
    const kiosk = await boot({ rooms: declared });
    const older = kiosk.alreadyInTimeline(MARIA_ROOM, FRAME, EventType.RTCNotification, {});
    await kiosk.placeCall(MARIA_ROOM);
    const current = kiosk.alreadyInTimeline(MARIA_ROOM, FRAME, EventType.RTCNotification, {});
    const refuse = (eventId: string) =>
      kiosk.receiveEvent(
        MARIA_ROOM,
        kiosk.timelineEvent(MARIA_ROOM, MARIA, EventType.RTCDecline, {
          "m.relates_to": { rel_type: "m.reference", event_id: eventId },
        }),
      );
    await refuse(older);
    await kiosk.wait(4000);
    expect(kiosk.shown()).toBe("in-call");
    await refuse(current);
    await kiosk.wait(4000);
    expect(kiosk.shown()).toBe("idle");
    expect(openCalls()).toEqual([]);
  });

  test("green pressed twice places one call and still forgets the missed call once answered", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, {}));
    expect(kiosk.missed()).toEqual([MARIA]);
    await kiosk.wheel();
    handle?.dialEvent({ t: "button", b: "green", k: "press" });
    await kiosk.press("green");
    expect(kiosk.placed).toEqual([MARIA_ROOM]);
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    expect(kiosk.missed()).toEqual([]);
  });
});

describe("two people call at once", () => {
  const mariaTalks = async () => {
    const kiosk = await boot({ rooms: twoContacts });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(AUTO_ANSWER_MS);
    await kiosk.change(MARIA_ROOM, membershipOf(FRAME, joinedCall));
    return kiosk;
  };

  test("the second one rings as soon as the first call is over", async () => {
    const kiosk = await mariaTalks();
    await kiosk.change(PEDRO_ROOM, membershipOf(PEDRO, joinedCall));
    await kiosk.wait(10_000);
    expect(kiosk.shown()).toBe("in-call");
    expect(kiosk.missed()).toEqual([]);
    await kiosk.press("magenta");
    await kiosk.wait(4000);
    const state = kiosk.lastState();
    expect(state?.kind === "incoming-call" && state.caller.userId).toBe(PEDRO);
  });

  test("the second one gives up during the call and is remembered as missed, once", async () => {
    const kiosk = await mariaTalks();
    await kiosk.change(PEDRO_ROOM, membershipOf(PEDRO, joinedCall));
    await kiosk.change(PEDRO_ROOM, membershipOf(PEDRO, joinedCall));
    await kiosk.wait(30_000);
    await kiosk.change(PEDRO_ROOM, membershipOf(PEDRO, {}));
    expect(kiosk.missed()).toEqual([PEDRO]);
    expect(kiosk.shown()).toBe("in-call");
    await kiosk.press("magenta");
    await kiosk.wait(4000);
    expect(kiosk.shown()).toBe("idle");
    expect(kiosk.missed()).toEqual([PEDRO]);
  });

  test("a phone that died while waiting is missed, never rung nor answered", async () => {
    const kiosk = await mariaTalks();
    await kiosk.change(PEDRO_ROOM, membershipOf(PEDRO, joinedCall));
    await kiosk.wait(5 * MINUTE);
    await kiosk.press("magenta");
    await kiosk.wait(4000);
    expect(kiosk.shown()).toBe("idle");
    expect(kiosk.missed()).toEqual([PEDRO]);
  });

  test("while the first one rings, the second one waits and rings next", async () => {
    const kiosk = await boot({ rooms: twoContacts, night: true });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.change(PEDRO_ROOM, membershipOf(PEDRO, joinedCall));
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, {}));
    const state = kiosk.lastState();
    expect(state?.kind === "incoming-call" && state.caller.userId).toBe(PEDRO);
    await kiosk.change(PEDRO_ROOM, membershipOf(PEDRO, {}));
    expect(kiosk.missed()).toEqual([MARIA, PEDRO]);
    expect(kiosk.shown()).toBe("idle");
  });

  test("refusing the first one lets the second one ring", async () => {
    const kiosk = await boot({ rooms: twoContacts, night: true });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.change(PEDRO_ROOM, membershipOf(PEDRO, joinedCall));
    await kiosk.wait(1000);
    await kiosk.press("magenta");
    const state = kiosk.lastState();
    expect(state?.kind === "incoming-call" && state.caller.userId).toBe(PEDRO);
  });
});

describe("someone who calls back while the call before closes", () => {
  const widgetCloses = async () => {
    const closing = {
      api: "fromWidget",
      widgetId: "kazimo-call",
      requestId: "close",
      action: "io.element.close",
    };
    globalThis.dispatchEvent(new MessageEvent("message", { data: { ...closing, data: {} } }));
    await settle();
  };

  const mariaTalks = async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(AUTO_ANSWER_MS);
    await kiosk.change(MARIA_ROOM, membershipOf(FRAME, joinedCall));
    return kiosk;
  };

  const mariaCallsBack = async () => {
    const kiosk = await mariaTalks();
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, {}));
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    expect(kiosk.shown()).toBe("in-call");
    return kiosk;
  };

  test("the caller had hung up: it rings once the screen is free", async () => {
    const kiosk = await mariaCallsBack();
    await widgetCloses();
    expect(kiosk.shown()).toBe("incoming-call");
    await kiosk.wait(AUTO_ANSWER_MS);
    expect(kiosk.shown()).toBe("in-call");
    expect(openCalls()).toHaveLength(1);
  });

  test("even when the widget never closes by itself", async () => {
    const kiosk = await mariaCallsBack();
    await kiosk.wait(25_000);
    expect(kiosk.shown()).toBe("incoming-call");
  });

  test("the frame had hung up: it rings once the screen is free", async () => {
    const kiosk = await mariaTalks();
    await kiosk.press("magenta");
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, {}));
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(3000);
    expect(kiosk.shown()).toBe("incoming-call");
  });

  test("and gives up before the screen is free: it is missed, once", async () => {
    const kiosk = await mariaCallsBack();
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, {}));
    await widgetCloses();
    expect(kiosk.shown()).toBe("idle");
    expect(kiosk.missed()).toEqual([MARIA]);
  });

  test("a presence renewed while the frame hangs up does not ring", async () => {
    const kiosk = await mariaTalks();
    await kiosk.press("magenta");
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(4000);
    expect(kiosk.shown()).toBe("idle");
    expect(kiosk.missed()).toEqual([]);
  });

  test("a caller who drops and comes back while the widget loads is in the same call", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(AUTO_ANSWER_MS);
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, {}));
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.change(MARIA_ROOM, membershipOf(FRAME, joinedCall));
    await kiosk.wait(5 * MINUTE);
    expect(kiosk.shown()).toBe("in-call");
    await kiosk.press("magenta");
    await kiosk.wait(4000);
    expect(kiosk.shown()).toBe("idle");
    expect(kiosk.missed()).toEqual([]);
  });

  test("a callee who drops for a second comes back to the same call", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.placeCall(MARIA_ROOM);
    await kiosk.change(MARIA_ROOM, membershipOf(FRAME, joinedCall));
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, {}));
    await kiosk.wait(1000);
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(MINUTE);
    expect(kiosk.shown()).toBe("in-call");
    await kiosk.press("magenta");
    await kiosk.wait(4000);
    expect(kiosk.shown()).toBe("idle");
    expect(kiosk.missed()).toEqual([]);
  });
});

describe("a call that rings again", () => {
  test("someone who calls back gets the whole ring time", async () => {
    const kiosk = await boot({ rooms: declared, night: true });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(60_000);
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, {}));
    await kiosk.wait(10_000);
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(89_000);
    expect(kiosk.shown()).toBe("incoming-call");
    await kiosk.wait(1000);
    expect(kiosk.shown()).toBe("idle");
  });

  test("someone who calls back at once is not answered by the timer of the first call", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(AUTO_ANSWER_MS - 1000);
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, {}));
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(AUTO_ANSWER_MS - 1000);
    expect(kiosk.shown()).toBe("incoming-call");
    await kiosk.wait(1000);
    expect(kiosk.shown()).toBe("in-call");
  });

  test("a presence renewed during the call does not ring once the call is over", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.wait(AUTO_ANSWER_MS);
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.press("magenta");
    await kiosk.wait(4000);
    expect(kiosk.shown()).toBe("idle");
  });

  test("a presence older than any ringing is not called back after a restart", async () => {
    const calling = (age: number) => ({
      ...declared,
      [MARIA_ROOM]: [...directRoomState(MARIA), { ...membershipOf(MARIA, joinedCall), age }],
    });
    const old = await boot({ rooms: calling(2 * MINUTE) });
    await old.wait(AUTO_ANSWER_MS);
    expect(old.sawState("incoming-call")).toBe(false);
    expect(old.missed()).toEqual([]);
    handle?.stop();
    const fresh = await boot({ rooms: calling(MINUTE) });
    expect(fresh.shown()).toBe("incoming-call");
  });

  test("a call that started long ago, learnt after a network cut, is missed instead of answered", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.change(MARIA_ROOM, { ...membershipOf(MARIA, joinedCall), age: 10 * MINUTE });
    await kiosk.wait(AUTO_ANSWER_MS);
    expect(kiosk.sawState("incoming-call")).toBe(false);
    expect(kiosk.missed()).toEqual([MARIA]);
  });
});

describe("messages one after the other", () => {
  test("only what was on screen is read aloud and marked as read, green shows the rest in order", async () => {
    const kiosk = await boot({ rooms: declared });
    for (const body of ["one", "two", "three"]) {
      await kiosk.receive(MARIA_ROOM, MARIA, body);
      await kiosk.wait(1000);
    }
    expect(kiosk.text()).toBe("one");
    expect(kiosk.unread().map(({ body }) => body)).toEqual(["two", "three"]);
    expect(kiosk.announced.map(({ body }) => body)).toEqual(["one"]);
    expect(kiosk.readUpTo()).toEqual(["one"]);
    await kiosk.press("green");
    await kiosk.wait(1000);
    await kiosk.press("green");
    expect(kiosk.text()).toBe("three");
    expect(kiosk.readUpTo()).toEqual(["one", "two", "three"]);
    expect(kiosk.unread()).toEqual([]);
  });

  const threeInARow = async () => {
    const kiosk = await boot({ rooms: twoContacts });
    await kiosk.receive(MARIA_ROOM, MARIA, "one");
    await kiosk.wait(3000);
    await kiosk.receive(PEDRO_ROOM, PEDRO, "two");
    await kiosk.receivePhoto(MARIA_ROOM, MARIA);
    return kiosk;
  };

  test("the ones that came meanwhile follow by themselves, each with its sound and its voice", async () => {
    const kiosk = await threeInARow();
    expect(kiosk.text()).toBe("one");
    const heard = notesPlayed;
    await kiosk.wait(27_000);
    expect(kiosk.text()).toBe("two");
    expect(notesPlayed).toBeGreaterThan(heard);
    await kiosk.wait(30_000);
    const state = kiosk.lastState();
    expect(state?.kind === "message" && state.photo?.sender).toBe(MARIA);
    await kiosk.wait(30_000);
    expect(kiosk.shown()).toBe("idle");
    expect(kiosk.announced.map(({ from, kind }) => [from, kind])).toEqual([
      ["Maria", "text"],
      ["Pedro", "text"],
      ["Maria", "photo"],
    ]);
    expect(kiosk.unread()).toEqual([]);
  });

  test("one already seen with green is not shown again", async () => {
    const kiosk = await threeInARow();
    await kiosk.press("green");
    expect(kiosk.text()).toBe("two");
    await kiosk.wait(30_000);
    const state = kiosk.lastState();
    expect(state?.kind === "message" && state.photo?.sender).toBe(MARIA);
    await kiosk.wait(30_000);
    expect(kiosk.shown()).toBe("idle");
    expect(kiosk.announced).toHaveLength(3);
  });

  test("magenta stops the rest, which stays unread", async () => {
    const kiosk = await threeInARow();
    await kiosk.press("magenta");
    expect(kiosk.shown()).toBe("idle");
    await kiosk.wait(5 * MINUTE);
    expect(kiosk.announced).toHaveLength(1);
    expect(kiosk.unread()).toHaveLength(2);
    await kiosk.receive(PEDRO_ROOM, PEDRO, "later");
    await kiosk.wait(30_000);
    expect(kiosk.shown()).toBe("idle");
    expect(kiosk.announced.map(({ body }) => body)).toEqual(["one", "later"]);
  });

  test("magenta that silences the voice stops the rest too", async () => {
    const kiosk = await threeInARow();
    handle?.setVoicePlaying(true);
    await kiosk.press("magenta");
    handle?.setVoicePlaying(false);
    expect(kiosk.text()).toBe("one");
    await kiosk.wait(5 * MINUTE);
    expect(kiosk.shown()).toBe("idle");
    expect(kiosk.announced).toHaveLength(1);
    expect(kiosk.unread()).toHaveLength(2);
  });

  test("nobody left in the room: the rest waits as unread", async () => {
    const kiosk = await threeInARow();
    handle?.setPresence("absent");
    await kiosk.wait(5 * MINUTE);
    handle?.setPresence("present");
    await kiosk.wait(5 * MINUTE);
    expect(kiosk.announced).toHaveLength(1);
    expect(kiosk.unread()).toHaveLength(2);
  });

  test("a message that came while nobody was there does not follow another one", async () => {
    const kiosk = await boot({ rooms: declared });
    handle?.setPresence("absent");
    await kiosk.receive(MARIA_ROOM, MARIA, "one");
    await kiosk.press("green");
    await kiosk.receive(MARIA_ROOM, MARIA, "two");
    handle?.setPresence("present");
    await kiosk.wait(5 * MINUTE);
    expect(kiosk.announced.map(({ body }) => body)).toEqual(["one"]);
    expect(kiosk.unread().map(({ body }) => body)).toEqual(["two"]);
  });

  test("green pressed twice in a row does not skip a message", async () => {
    const kiosk = await boot({ rooms: declared, night: true });
    await kiosk.receive(MARIA_ROOM, MARIA, "one");
    await kiosk.receive(MARIA_ROOM, MARIA, "two");
    await kiosk.press("green");
    await kiosk.press("green");
    expect(kiosk.text()).toBe("one");
    expect(kiosk.unread().map(({ body }) => body)).toEqual(["two"]);
  });

  test("a new message on screen does not mark the older ones of the night as read", async () => {
    const kiosk = await boot({ rooms: declared });
    handle?.setPresence("absent");
    await kiosk.receive(MARIA_ROOM, MARIA, "one");
    await kiosk.wait(1000);
    handle?.setPresence("present");
    await kiosk.receive(MARIA_ROOM, MARIA, "two");
    expect(kiosk.text()).toBe("two");
    expect(kiosk.readUpTo()).toEqual([]);
    await kiosk.wait(1000);
    await kiosk.press("green");
    expect(kiosk.text()).toBe("one");
    expect(kiosk.readUpTo()).toEqual(["two"]);
  });

  test("a long night: every message is shown, from the oldest, and marked as read as it goes", async () => {
    const kiosk = await boot({ rooms: declared, night: true });
    const sent = Array.from({ length: 40 }, (_, index) => `m${index}`);
    for (const body of sent) {
      await kiosk.receive(MARIA_ROOM, MARIA, body);
      await kiosk.wait(1000);
    }
    for (const _ of sent) {
      await kiosk.press("green");
      await kiosk.wait(1000);
    }
    expect(kiosk.readUpTo()).toEqual(sent);
  });

  test("a message dropped from a list that is full is never covered by a receipt", async () => {
    const kiosk = await boot({ rooms: twoContacts, night: true });
    for (let index = 0; index <= MAX_UNREAD; index += 1) {
      await kiosk.receive(MARIA_ROOM, MARIA, `m${index}`);
      jest.advanceTimersByTime(1000);
    }
    await kiosk.receive(PEDRO_ROOM, PEDRO, "hello");
    expect(kiosk.unread()).toHaveLength(MAX_UNREAD);
    await kiosk.press("green");
    expect(kiosk.text()).toBe("m2");
    handle?.clearActivity("unread");
    expect(kiosk.unread()).toEqual([]);
    expect(kiosk.readUpTo()).toEqual(["hello"]);
  });

  test("hearing the last messages of someone leaves the older ones unread", async () => {
    const kiosk = await boot({ rooms: declared, night: true });
    const timeline = kiosk.rooms.get(MARIA_ROOM)?.getLiveTimeline();
    for (const body of ["one", "two", "three"]) {
      await kiosk.receive(MARIA_ROOM, MARIA, body);
      const event = kiosk.received.at(-1);
      if (event) timeline?.addEvent(event, { toStartOfTimeline: false, addToState: false });
      await kiosk.wait(1000);
    }
    const heard = await handle?.history(MARIA_ROOM, 2);
    expect(heard?.map(({ body }) => body)).toEqual(["two", "three"]);
    expect(kiosk.unread().map(({ body }) => body)).toEqual(["one"]);
    expect(kiosk.readUpTo()).toEqual([]);
    await kiosk.press("green");
    expect(kiosk.text()).toBe("one");
    expect(kiosk.readUpTo()).toEqual(["three"]);
  });

  test("a new message still replaces a photo shown on request", async () => {
    const kiosk = await boot({ rooms: declared, photosIn: MARIA_ROOM });
    await kiosk.receive(MARIA_ROOM, MARIA, "one");
    await handle?.showPhotos(null);
    await kiosk.receive(MARIA_ROOM, MARIA, "two");
    expect(kiosk.text()).toBe("two");
  });

  test("an unread message is shown whole, its summary says when it is cut", async () => {
    const long = `${"abcdefghi ".repeat(30)}end`;
    const kiosk = await boot({ rooms: declared, night: true });
    await kiosk.receive(MARIA_ROOM, MARIA, long);
    const summary = kiosk.unread()[0]?.body ?? "";
    expect(summary.length).toBeLessThanOrEqual(200);
    expect(summary).toEndWith("…");
    await kiosk.press("green");
    expect(kiosk.text()).toBe(long);
  });
});

describe("a message covered before it could be read", () => {
  const answer = { kind: "text", text: "sunny" } as never;

  const covers: [string, (kiosk: Awaited<ReturnType<typeof boot>>) => unknown][] = [
    ["an answer of the assistant", () => handle?.showAssistant(answer)],
    ["a call that rings", (kiosk) => kiosk.change(PEDRO_ROOM, membershipOf(PEDRO, joinedCall))],
    ["a call placed by voice", () => handle?.placeCall(PEDRO_ROOM)],
    ["photos asked for by voice", () => handle?.showPhotos(null)],
    ["a network cut", (kiosk) => kiosk.matrix.emit(ClientEvent.Sync, SyncState.Error, SyncState.Syncing)],
  ];

  for (const [what, cover] of covers) {
    test(`${what} puts it back first among the unread ones`, async () => {
      const kiosk = await boot({ rooms: twoContacts, photosIn: MARIA_ROOM });
      await kiosk.receive(MARIA_ROOM, MARIA, "one");
      await kiosk.receive(MARIA_ROOM, MARIA, "two");
      await kiosk.wait(1000);
      await cover(kiosk);
      await settle();
      expect(kiosk.text()).toBeUndefined();
      expect(kiosk.unread().map(({ body }) => body)).toEqual(["one", "two"]);
    });
  }

  test("green shows it again, and it is not kept twice", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.receive(MARIA_ROOM, MARIA, "one");
    await kiosk.wait(1000);
    handle?.showAssistant(answer);
    await kiosk.wait(30_000);
    expect(kiosk.shown()).toBe("idle");
    await kiosk.press("green");
    expect(kiosk.text()).toBe("one");
    expect(kiosk.unread()).toEqual([]);
  });

  test("one that had time to be read, or that was put away by hand, does not come back", async () => {
    const kiosk = await boot({ rooms: twoContacts });
    await kiosk.receive(MARIA_ROOM, MARIA, "zero");
    await kiosk.wait(15_000);
    await kiosk.change(PEDRO_ROOM, membershipOf(PEDRO, joinedCall));
    expect(kiosk.shown()).toBe("incoming-call");
    await kiosk.change(PEDRO_ROOM, membershipOf(PEDRO, {}));
    await kiosk.receive(MARIA_ROOM, MARIA, "one");
    await kiosk.wait(15_000);
    handle?.showAssistant(answer);
    expect(kiosk.unread()).toEqual([]);
    await kiosk.receive(MARIA_ROOM, MARIA, "two");
    await kiosk.press("magenta");
    await kiosk.receive(MARIA_ROOM, MARIA, "three");
    await kiosk.wheel();
    expect(kiosk.shown()).toBe("faces");
    expect(kiosk.unread()).toEqual([]);
  });
});

describe("a message the frame cannot show at once", () => {
  test("a photo that fails once is kept as unread, then shown and read aloud", async () => {
    const kiosk = await boot({ rooms: declared });
    media = networkCut;
    await kiosk.receivePhoto(MARIA_ROOM, MARIA);
    expect(kiosk.unread().map(({ kind }) => kind)).toEqual(["photo"]);
    expect(kiosk.readUpTo()).toEqual([]);
    media = photoServed;
    await kiosk.wait(6000);
    const state = kiosk.lastState();
    expect(state?.kind === "message" && state.photo?.sender).toBe(MARIA);
    expect(kiosk.unread()).toEqual([]);
    expect(kiosk.announced).toEqual([{ from: "Maria", kind: "photo", body: null }]);
    expect(kiosk.readUpTo()).toHaveLength(1);
  });

  test("a text shown while an older photo downloads does not mark the photo as seen", async () => {
    let arrive = (_: Response) => {};
    const kiosk = await boot({ rooms: declared });
    media = () =>
      new Promise((done) => {
        arrive = done;
      });
    await kiosk.receivePhoto(MARIA_ROOM, MARIA);
    await kiosk.wait(5000);
    await kiosk.receive(MARIA_ROOM, MARIA, "did you see it");
    expect(kiosk.text()).toBe("did you see it");
    expect(kiosk.readUpTo()).toEqual([]);
    arrive(await photoServed());
    await settle();
    expect(kiosk.unread().map(({ kind }) => kind)).toEqual(["photo"]);
    expect(kiosk.readUpTo()).toEqual([]);
    await kiosk.wait(30_000);
    const state = kiosk.lastState();
    expect(state?.kind === "message" && state.photo?.sender).toBe(MARIA);
    expect(kiosk.readUpTo()).toEqual(["did you see it"]);
  });

  test("a photo from someone removed since no longer holds back what others wrote after it", async () => {
    const group = { [MARIA_ROOM]: [...directRoomState(MARIA), member(PEDRO)] };
    const kiosk = await boot({ rooms: { ...twoContacts, ...group } });
    media = neverAnswers;
    await kiosk.receivePhoto(MARIA_ROOM, MARIA);
    await kiosk.wait(1000);
    await kiosk.change(CONTROL, contact(MARIA, {}));
    await kiosk.receive(MARIA_ROOM, PEDRO, "hello");
    expect(kiosk.readUpTo()).toEqual(["hello"]);
  });

  test("a photo given up for good no longer holds back what is read after it", async () => {
    const kiosk = await boot({ rooms: declared });
    media = networkCut;
    await kiosk.receivePhoto(MARIA_ROOM, MARIA);
    await kiosk.press("green");
    await kiosk.wait(1000);
    await kiosk.receive(MARIA_ROOM, MARIA, "one");
    await kiosk.wait(60_000);
    expect(kiosk.readUpTo()).toEqual([]);
    await kiosk.wait(45 * MINUTE);
    await kiosk.receive(MARIA_ROOM, MARIA, "two");
    expect(kiosk.readUpTo()).toEqual(["two"]);
  });

  test("a photo that comes on a second try at night waits as a single unread item", async () => {
    const kiosk = await boot({ rooms: declared, night: true });
    media = networkCut;
    await kiosk.receivePhoto(MARIA_ROOM, MARIA);
    media = photoServed;
    await kiosk.wait(6000);
    expect(kiosk.shown()).toBe("idle");
    expect(kiosk.unread()).toHaveLength(1);
    await kiosk.press("green");
    const state = kiosk.lastState();
    expect(state?.kind === "message" && state.photo?.sender).toBe(MARIA);
  });

  test("a photo that arrives while the older ones load enters the rotation once", async () => {
    let finishLoading = () => {};
    const kiosk = await boot({
      rooms: declared,
      photosLoaded: new Promise((done) => {
        finishLoading = done;
      }),
    });
    await kiosk.receivePhoto(MARIA_ROOM, MARIA);
    const received = kiosk.received.at(-1);
    if (received)
      kiosk.rooms
        .get(MARIA_ROOM)
        ?.getLiveTimeline()
        .addEvent(received, { toStartOfTimeline: false, addToState: false });
    finishLoading();
    await kiosk.wait(31_000);
    const shownOnce = kiosk.states.length;
    expect(kiosk.photoOnFrame()).toBe(MARIA);
    await kiosk.wait(2 * MINUTE);
    expect(kiosk.states).toHaveLength(shownOnce);
  });

  test("a photo asked for before it is there says so, is not marked as read, and comes later", async () => {
    const kiosk = await boot({ rooms: declared });
    media = networkCut;
    await kiosk.receivePhoto(MARIA_ROOM, MARIA);
    await kiosk.press("green");
    expect(kiosk.text()).toBe("sent something I can't show.");
    expect(kiosk.readUpTo()).toEqual([]);
    media = photoServed;
    await kiosk.wait(6000);
    const state = kiosk.lastState();
    expect(state?.kind === "message" && state.photo?.sender).toBe(MARIA);
  });

  test("a photo that never comes does not hide the message behind it", async () => {
    const kiosk = await boot({ rooms: declared, night: true });
    media = networkCut;
    await kiosk.receivePhoto(MARIA_ROOM, MARIA);
    await kiosk.receive(MARIA_ROOM, MARIA, "hello");
    await kiosk.press("green");
    expect(kiosk.text()).toBe("hello");
  });

  for (const msgtype of ["m.audio", "m.video", "m.file", "m.location"]) {
    test(`${msgtype} is announced on screen and aloud, and never marked as read`, async () => {
      const kiosk = await boot({ rooms: declared });
      await kiosk.receiveContent(MARIA_ROOM, MARIA, { msgtype, body: "attachment" });
      expect(kiosk.text()).toBe("sent something I can't show.");
      expect(kiosk.announced).toEqual([{ from: "Maria", kind: "unshowable", body: null }]);
      expect(kiosk.readUpTo()).toEqual([]);
    });
  }

  test("a verification request stays invisible", async () => {
    const kiosk = await boot({ rooms: declared });
    await kiosk.receiveContent(MARIA_ROOM, MARIA, { msgtype: "m.key.verification.request", body: "verify" });
    expect(kiosk.sawState("message")).toBe(false);
    expect(kiosk.unread()).toEqual([]);
  });

  test("a message whose key comes late is shown when it can be read", async () => {
    const kiosk = await boot({ rooms: declared });
    const event = kiosk.timelineEvent(MARIA_ROOM, MARIA, EventType.RoomMessage, {
      msgtype: "m.text",
      body: "hello",
    });
    let unreadable = true;
    event.isDecryptionFailure = () => unreadable;
    await kiosk.receiveEvent(MARIA_ROOM, event);
    expect(kiosk.sawState("message")).toBe(false);
    unreadable = false;
    event.emit(MatrixEventEvent.Decrypted, event);
    await settle();
    expect(kiosk.text()).toBe("hello");
  });
});

describe("magenta pressed at the very moment a call arrives", () => {
  test("stops the voice it was meant for and keeps the call ringing", async () => {
    const kiosk = await boot({ rooms: declared });
    handle?.setVoicePlaying(true);
    await kiosk.change(MARIA_ROOM, membershipOf(MARIA, joinedCall));
    await kiosk.press("magenta");
    expect(kiosk.voiceStops()).toBe(1);
    expect(kiosk.shown()).toBe("incoming-call");
    await kiosk.wait(1000);
    await kiosk.press("magenta");
    expect(kiosk.shown()).toBe("idle");
  });
});
