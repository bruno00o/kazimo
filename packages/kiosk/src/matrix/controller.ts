import {
  type A2uiNode,
  type ActivitySummary,
  type Announcement,
  CONTACT_EVENT_TYPE,
  CONTROL_ADMIN_POWER_LEVEL,
  CONTROL_EVENT_TYPE,
  type Contact,
  codesMatch,
  contactStateKeyOf,
  type DialEvent,
  type DialLabelSet,
  FRAME_EVENT_TYPE,
  type FrameBootstrap,
  type FrameContact,
  type FrameSettings,
  fallbackTint,
  type HistoryMessage,
  type KioskConfig,
  type KioskState,
  type Person,
  type PersonTint,
  type PhotoRef,
  type PhotosResult,
  type Presence,
  RING_EVENT_TYPE,
  type RingDevices,
  SETTINGS_EVENT_TYPE,
  SETTINGS_STATE_KEY,
  type UnreadItem,
} from "@kazimo/shared";
import { initAsync as initCryptoWasm } from "@matrix-org/matrix-sdk-crypto-wasm";
import {
  ClientEvent,
  createClient,
  EventType,
  type MatrixClient,
  type MatrixEvent,
  MatrixEventEvent,
  Preset,
  type Room,
  RoomEvent,
  RoomStateEvent,
  type StateEvents,
  Visibility,
} from "matrix-js-sdk";
import {
  cleared,
  emptyActivity,
  withMissed,
  withOnlyFrom,
  withoutMissedFrom,
  withoutUnreadItem,
  withRinging,
  withUnread,
} from "../activity";
import { dialIntentFor, dialLabelsFor } from "../dial";
import { type FaceEntry, faceEntries, faceName, focusAfter, withAvatar } from "../faces";
import { type Strings, stringsFor } from "../i18n";
import { createIdleReturn, returnsToIdle, type Schedule } from "../idle";
import { isNightAt } from "../night";
import { mainScreenOn, mayAutoAnswer, mayInterrupt } from "../presence";
import {
  playConnected,
  playEnded,
  playMessage,
  startCalling,
  startRinging,
  stopCalling,
  stopRinging,
} from "../sounds";
import { isControlClaimValid, mayReachFrame } from "./access";
import { controlRoomCreation, settingsChanged } from "./bootstrap";
import { CallHost, type CallIntent, RTC_MEMBER_TYPES } from "./call";
import {
  callPresence,
  createCallWatch,
  isJoinContent,
  isRinging,
  RING_TIMEOUT_MS,
  rtcMembershipsOf,
} from "./call-watch";
import {
  adminContactContent,
  adminContactSeed,
  adminPresent,
  type ContactStateEntry,
  contactSnapshot,
  contactsToProvision,
  contactTints,
  controlAdminsOf,
  desiredContacts,
  directRoomsByPeer,
  displayNameOf,
  type RoomAuthority,
  type RoomView,
  removedContacts,
  repairedPowerLevels,
  statusNeedsUpdate,
  tintWrites,
} from "./contacts";
import { ensureCryptoIdentity, secretStorageCallbacks } from "./crypto";
import { plainMediaUrl } from "./media";
import { captionOf, loadRecentPhotos, photoFromEvent } from "./photos";
import { type RingStateEntry, ringContentWithoutTokens, ringDevicesByUser, ringDevicesDiffer } from "./ring";
import { untilSynced } from "./sync";

const PHOTO_ROTATE_MS = 30_000;
const PHOTO_POOL_SIZE = 20;
const RETRY_BASE_MS = 5000;
const RETRY_MAX_MS = 60_000;
const RELOAD_AFTER_FAILURES = 5;
const NIGHT_CHECK_MS = 30_000;
const PHOTO_RETRY_MS = [5_000, 30_000, 120_000, 600_000, 1_800_000];
const UNREAD_BODY_MAX_CHARS = 200;
const MESSAGE_READING_MS = 15_000;
const UNSHOWABLE_TYPES = new Set(["m.audio", "m.video", "m.file", "m.location"]);
const RTC_MEMBER_POWER_LEVEL = 0;
const RECONCILE_DEBOUNCE_MS = 500;
const ENCRYPTION_ALGORITHM = "m.megolm.v1.aes-sha2";
const PAIRING_PREFIX = "kazimo-pair ";
const PAIRING_DONE_PREFIX = "kazimo-paired ";
const PAIRING_FAILED = "kazimo-pair-failed";
const PAIRING_MAX_ATTEMPTS = 5;
const CALL_CONTAINER_ID = "call-container";

interface RuntimeConfig extends KioskConfig {
  accessToken: string;
  recoveryPassphrase: string | null;
}

export interface KioskCallbacks {
  setState: (state: KioskState) => void;
  setLang: (lang: string) => void;
  setNight: (night: boolean) => void;
  reportActivity: (activity: ActivitySummary) => void;
  reportContacts: (contacts: Contact[]) => void;
  reportRingDevices: (devices: RingDevices) => void;
  reportCallPlaced: (roomId: string) => void;
  reportCallAnswered: () => void;
  reportPaired: (paired: boolean) => void;
  reportDialLabels: (labels: DialLabelSet) => void;
  reportDialScreen: (on: boolean) => void;
  announce: (announcement: Announcement) => void;
  stopVoice: () => void;
  reportFault: (reason: string) => void;
  reportSettings: (settings: FrameSettings) => void;
  finishBootstrap: () => void;
}

export interface KioskHandle {
  stop: () => void;
  showAssistant: (tree: A2uiNode | null) => void;
  answerCall: () => void;
  clearActivity: (what: "unread" | "missed") => void;
  placeCall: (roomId: string) => void;
  sendMessage: (roomId: string, text: string) => void;
  showPhotos: (userId: string | null) => Promise<PhotosResult>;
  history: (roomId: string, limit: number) => Promise<HistoryMessage[]>;
  dropRingTokens: (userId: string, tokens: string[]) => void;
  dialEvent: (event: DialEvent) => void;
  setPresence: (presence: Presence) => void;
  setVoicePlaying: (playing: boolean) => void;
  setLang: (lang: string) => void;
}

const INTERRUPTIBLE_MODES = new Set<KioskState["kind"]>(["idle", "message", "assistant"]);
const USER_DRIVEN_MODES = new Set<KioskState["kind"]>([...INTERRUPTIBLE_MODES, "faces"]);
const COVERING_MODES = new Set<KioskState["kind"]>(["assistant", "incoming-call", "in-call", "degraded"]);

interface IncomingMessage {
  room: Room;
  event: MatrixEvent;
  sender: string;
  kind: "text" | "photo" | "unshowable";
  body: string | null;
  photo: PhotoRef | null;
}

interface Ringing {
  roomId: string;
  sender: string;
  cancelTimers: () => void;
}

const excerpt = (body: string): string =>
  body.length > UNREAD_BODY_MAX_CHARS ? `${body.slice(0, UNREAD_BODY_MAX_CHARS - 1).trimEnd()}…` : body;

export function startKiosk(
  callbacks: KioskCallbacks,
  connectClient: typeof createClient = createClient,
): KioskHandle {
  let stopped = false;
  let client: MatrixClient | null = null;
  let callHost: CallHost | null = null;
  let assistantSink: ((tree: A2uiNode | null) => void) | null = null;
  let answerSink: (() => void) | null = null;
  let clearSink: ((what: "unread" | "missed") => void) | null = null;
  let placeCallSink: ((roomId: string) => void) | null = null;
  let sendMessageSink: ((roomId: string, text: string) => void) | null = null;
  let showPhotosSink: ((userId: string | null) => Promise<PhotosResult>) | null = null;
  let historySink: ((roomId: string, limit: number) => Promise<HistoryMessage[]>) | null = null;
  let ringStaleSink: ((userId: string, tokens: string[]) => void) | null = null;
  let dialSink: ((event: DialEvent) => void) | null = null;
  let voiceSink: (() => void) | null = null;
  let screenSink: (() => void) | null = null;
  let langSink: ((lang: string) => void) | null = null;
  let voicePlaying = false;
  let pairingAttempts = 0;
  let presence: Presence = "unknown";
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const later = (fn: () => void, ms: number) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (!stopped) fn();
    }, ms);
    timers.add(timer);
  };

  const run = async () => {
    const res = await fetch("/api/config");
    if (!res.ok) throw new Error(`config unavailable (${res.status})`);
    const config = (await res.json()) as RuntimeConfig;
    if (stopped) return;
    callbacks.setLang(config.lang);
    if (config.enrollment) return;

    const matrix = connectClient({
      baseUrl: config.homeserverUrl,
      accessToken: config.accessToken,
      userId: config.userId,
      deviceId: config.deviceId,
      useAuthorizationHeader: true,
      cryptoCallbacks: secretStorageCallbacks(config.recoveryPassphrase),
    });
    client = matrix;

    await initCryptoWasm("/matrix_sdk_crypto_wasm_bg.wasm").catch((error) =>
      console.error("crypto wasm load failed", error),
    );
    await matrix
      .initRustCrypto({ cryptoDatabasePrefix: `kazimo-${config.deviceId}` })
      .catch((error) => console.error("rust crypto init failed", error));
    if (stopped) return;
    await matrix.startClient({ initialSyncLimit: 30 });
    if (stopped) {
      matrix.stopClient();
      return;
    }
    let syncFaultReported = false;
    const synced = await untilSynced(matrix, () => {
      callbacks.setState({ kind: "degraded" });
      if (syncFaultReported) return;
      syncFaultReported = true;
      callbacks.reportFault("matrix sync error");
    });
    if (stopped) {
      matrix.stopClient();
      return;
    }
    if (!synced) throw new Error("matrix stopped before its first sync");

    await ensureCryptoIdentity(matrix, config.recoveryPassphrase).catch((error) =>
      console.error("crypto identity setup failed", error),
    );

    if (config.roomId) await matrix.joinRoom(config.roomId).catch(() => {});

    const joinedRooms = () => matrix.getRooms().filter((r) => r.getMyMembership() === "join");

    const reportUnencrypted = (room: Room) => {
      if (!room.hasEncryptionStateEvent()) {
        console.warn(`room without encryption: ${room.roomId} (${room.name})`);
      }
    };

    callHost = new CallHost(matrix, {
      userId: config.userId,
      deviceId: config.deviceId,
      homeserverUrl: config.homeserverUrl,
      lang: config.lang,
    });

    let mode: KioskState["kind"] = "idle";
    let photos: PhotoRef[] = [];
    let photoIndex = 0;
    let activity = emptyActivity();
    const pendingReads = new Map<string, MatrixEvent>();
    const lastSeen = new Map<string, MatrixEvent>();
    const unreadMessages = new WeakMap<UnreadItem, IncomingMessage>();
    const neverShown = new Set<IncomingMessage>();
    let messageOnScreen: IncomingMessage | null = null;
    let comingNext: IncomingMessage[] = [];
    let faceRooms: string[] = [];
    let facePeople: Person[] = [];
    let focusedFace = 0;
    const avatars = new Map<string, string>();
    const avatarsLoading = new Set<string>();
    let outgoingCallee: { roomId: string; userId: string } | null = null;
    let callRoomId: string | null = null;
    let callOver = false;
    const keysHeardFrom = new Set<string>();
    const waitingCallers = new Map<string, string>();
    let night = isNightAt(new Date(), config.nightStartHour, config.nightEndHour);
    let ringing: Ringing | null = null;
    let shownAt = 0;
    let controlRoomId: string | null = null;
    let namedContacts = new Map<string, FrameContact>();
    const grantedAdmins = new Set(config.bootstrap ? [config.bootstrap.adminUserId] : []);
    const configuredContacts = new Set(config.contacts);
    let personTints = new Map<string, PersonTint>();

    const isControl = (room: Room) =>
      isControlClaimValid(
        {
          creatorId: room.currentState.getStateEvents(EventType.RoomCreate, "")?.getSender() ?? null,
          markerSenderId: room.currentState.getStateEvents(CONTROL_EVENT_TYPE, "")?.getSender() ?? null,
        },
        config.userId,
      );

    const findControlRoom = () => joinedRooms().find(isControl)?.roomId ?? null;

    let frameSettings: FrameSettings | null = null;
    const reportFrameSettings = () => {
      const room = controlRoomId ? matrix.getRoom(controlRoomId) : null;
      if (!room) return;
      const content = room.currentState.getStateEvents(SETTINGS_EVENT_TYPE, SETTINGS_STATE_KEY)?.getContent();
      const changed = settingsChanged(frameSettings, content);
      if (!changed) return;
      frameSettings = changed;
      callbacks.reportSettings(changed);
    };

    const setControlRoom = (roomId: string | null) => {
      if (roomId === controlRoomId) return;
      controlRoomId = roomId;
      callbacks.reportPaired(controlRoomId !== null);
      reportFrameSettings();
    };

    const contactStateEntries = (): ContactStateEntry[] => {
      const room = controlRoomId ? matrix.getRoom(controlRoomId) : null;
      if (!room) return [];
      return room.currentState.getStateEvents(CONTACT_EVENT_TYPE).map((event) => ({
        stateKey: event.getStateKey() ?? "",
        content: event.getContent(),
        timestamp: event.getTs(),
        previousContent: event.getPrevContent(),
      }));
    };

    const refreshNamedContacts = () => {
      const entries = contactStateEntries();
      namedContacts = desiredContacts(entries);
      personTints = contactTints(entries);
    };

    const nameOf = (userId: string, fallback: string) => displayNameOf(namedContacts, userId, fallback);

    const tintOf = (userId: string): PersonTint => personTints.get(userId) ?? fallbackTint(userId);

    const writeMissingTints = async () => {
      const room = controlRoomId ? matrix.getRoom(controlRoomId) : null;
      if (!room?.currentState.maySendStateEvent(CONTACT_EVENT_TYPE, config.userId)) return;
      for (const write of tintWrites(contactStateEntries())) {
        if (stopped) return;
        await matrix
          .sendStateEvent(
            room.roomId,
            CONTACT_EVENT_TYPE as keyof StateEvents,
            write.content as unknown as StateEvents[keyof StateEvents],
            write.stateKey,
          )
          .catch((error) => console.error(`contact tint write failed for ${write.stateKey}`, error));
      }
    };

    const createControlRoom = async (bootstrap: FrameBootstrap | null = null) => {
      const created = await matrix.createRoom(controlRoomCreation(bootstrap));
      return created.room_id;
    };

    const controlMemberIds = (): string[] => {
      const room = controlRoomId ? matrix.getRoom(controlRoomId) : null;
      if (!room) return [];
      return room
        .getMembers()
        .filter((member) => member.membership === "join" || member.membership === "invite")
        .map((member) => member.userId);
    };

    const controlAuthority = (): RoomAuthority | null => {
      const room = controlRoomId ? matrix.getRoom(controlRoomId) : null;
      if (!room) return null;
      const create = room.currentState.getStateEvents(EventType.RoomCreate, "");
      const levels = room.currentState.getStateEvents(EventType.RoomPowerLevels, "");
      return {
        creatorId: create?.getSender() ?? null,
        createContent: create?.getContent(),
        powerLevels: levels?.getContent(),
      };
    };

    const controlAdminIds = (memberIds: readonly string[] = controlMemberIds()): string[] => {
      const authority = controlAuthority();
      return authority ? controlAdminsOf(authority, memberIds, config.userId) : [];
    };

    const mayReach = (userId: string): boolean => {
      const entries = contactStateEntries();
      return mayReachFrame(
        {
          removed: removedContacts(entries),
          contacts: new Set(desiredContacts(entries).keys()),
          admins: new Set([...controlAdminIds(), ...grantedAdmins]),
          configured: configuredContacts,
        },
        userId,
      );
    };

    let adminContactSeeded = false;
    const seedAdminContact = async (candidates: readonly string[]) => {
      const roomId = controlRoomId;
      if (adminContactSeeded || !roomId) return;
      const adminId = adminContactSeed(contactStateEntries(), candidates);
      if (!adminId) return;
      adminContactSeeded = true;
      const profile = await matrix.getProfileInfo(adminId).catch(() => null);
      await matrix
        .sendStateEvent(
          roomId,
          CONTACT_EVENT_TYPE as keyof StateEvents,
          adminContactContent(profile?.displayname, adminId) as unknown as StateEvents[keyof StateEvents],
          contactStateKeyOf(adminId),
        )
        .catch((error) => {
          adminContactSeeded = false;
          console.error(`admin contact write failed for ${adminId}`, error);
        });
    };

    const welcomeAdmin = async (bootstrap: FrameBootstrap) => {
      const existing = controlRoomId;
      const roomId = existing ?? (await createControlRoom(bootstrap));
      setControlRoom(roomId);
      if (existing) {
        await matrix
          .invite(roomId, bootstrap.adminUserId)
          .catch((error) => console.warn("bootstrap admin invite skipped", error));
        if (controlAdminIds([bootstrap.adminUserId]).length === 0) {
          await matrix
            .setPowerLevel(roomId, bootstrap.adminUserId, CONTROL_ADMIN_POWER_LEVEL)
            .catch((error) => console.warn("bootstrap admin power level skipped", error));
        }
      }
      await seedAdminContact([bootstrap.adminUserId]);
      callbacks.finishBootstrap();
      scheduleReconcile();
    };

    const pair = async (room: Room, sender: string, attempt: string) => {
      const reply = (text: string) =>
        matrix
          .sendTextMessage(room.roomId, text)
          .catch((error) => console.error("pairing reply failed", error));
      const code = config.pairing?.code;
      const allowed = pairingAttempts < PAIRING_MAX_ATTEMPTS;
      pairingAttempts += 1;
      if (!allowed || !code || !codesMatch(attempt, code)) {
        await reply(PAIRING_FAILED);
        return;
      }
      grantedAdmins.add(sender);
      const roomId = controlRoomId ?? (await createControlRoom());
      setControlRoom(roomId);
      await matrix.invite(roomId, sender).catch((error) => console.error("control invite failed", error));
      await matrix
        .setPowerLevel(roomId, sender, CONTROL_ADMIN_POWER_LEVEL)
        .catch((error) => console.error("control power level failed", error));
      await reply(`${PAIRING_DONE_PREFIX}${roomId}`);
      scheduleReconcile();
    };

    const isNightNow = () => isNightAt(new Date(), config.nightStartHour, config.nightEndHour);

    const addPhotos = (incoming: PhotoRef[]) => {
      photos = [...new Map([...photos, ...incoming].map((photo) => [photo.url, photo])).values()]
        .filter((photo) => photo.sender !== null && mayReach(photo.sender))
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, PHOTO_POOL_SIZE);
    };

    const callOnScreen = () => mode === "incoming-call" || mode === "in-call";

    let strings: Strings = stringsFor(config.lang);
    let lastDialLabels = "";
    let shown: KioskState = { kind: "idle", photo: null };
    const reportDialLabels = () => {
      const labels = dialLabelsFor({ state: shown, unread: activity.unread.length, voicePlaying }, strings);
      const encoded = JSON.stringify(labels);
      if (encoded === lastDialLabels) return;
      lastDialLabels = encoded;
      callbacks.reportDialLabels(labels);
    };

    voiceSink = reportDialLabels;

    let lastDialScreen: boolean | null = null;
    const reportDialScreen = () => {
      const on = mainScreenOn(shown, night, presence);
      if (on === lastDialScreen) return;
      lastDialScreen = on;
      callbacks.reportDialScreen(on);
    };

    screenSink = reportDialScreen;

    langSink = (lang) => {
      strings = stringsFor(lang);
      callHost?.setLang(lang);
      reportDialLabels();
    };

    const keepCoveredMessage = () => {
      const message = messageOnScreen;
      messageOnScreen = null;
      if (!message || performance.now() - shownAt >= MESSAGE_READING_MS) return;
      setActivity({ ...activity, unread: [unreadItemOf(message), ...activity.unread] });
    };

    const show = (state: KioskState) => {
      if (COVERING_MODES.has(state.kind)) keepCoveredMessage();
      if (state.kind !== "incoming-call") stopRinging();
      if (state.kind !== "in-call") {
        stopCalling();
        if (callHost?.active) hangUp();
      }
      if (state.kind !== "message") {
        messageOnScreen = null;
        comingNext = [];
      }
      mode = state.kind;
      shown = state;
      reportDialLabels();
      reportDialScreen();
      callbacks.setState(state);
    };

    const showIdle = () => {
      show({
        kind: "idle",
        photo: photos.length ? (photos[photoIndex % photos.length] ?? null) : null,
        activity,
      });
    };

    const showFaces = () => {
      show({ kind: "faces", people: facePeople, focused: focusedFace, activity });
    };

    const setActivity = (next: ActivitySummary) => {
      activity = next;
      callbacks.reportActivity(activity);
      if (mode === "idle") showIdle();
      else if (mode === "faces") showFaces();
      else reportDialLabels();
    };

    callbacks.setNight(night);
    callbacks.reportActivity(activity);
    const nightTimer = setInterval(() => {
      if (stopped) return;
      const now = isNightNow();
      if (now !== night) {
        night = now;
        callbacks.setNight(night);
        reportDialScreen();
      }
    }, NIGHT_CHECK_MS);
    timers.add(nightTimer);

    const revealAvatar = (userId: string, url: string) => {
      const pictured = withAvatar(shown, userId, url);
      if (pictured === shown) return;
      if (pictured.kind === "faces") facePeople = pictured.people;
      show(pictured);
    };

    const loadAvatar = async (userId: string, mxc: string) => {
      if (avatarsLoading.has(mxc)) return;
      avatarsLoading.add(mxc);
      const url = await plainMediaUrl(matrix, mxc).catch(() => null);
      avatarsLoading.delete(mxc);
      if (stopped || !url) return;
      avatars.set(mxc, url);
      revealAvatar(userId, url);
    };

    const avatarOf = (userId: string, mxc: string | undefined): string | null => {
      if (!mxc) return null;
      const known = avatars.get(mxc);
      if (!known) void loadAvatar(userId, mxc);
      return known ?? null;
    };

    const personFor = (room: Room, userId: string): Person => {
      const member = room.getMember(userId);
      return {
        userId,
        displayName: nameOf(userId, member?.name ?? userId),
        avatarUrl: avatarOf(userId, member?.getMxcAvatarUrl()),
        tint: tintOf(userId),
      };
    };

    const schedule: Schedule = (fn, ms) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        fn();
      }, ms);
      timers.add(timer);
      return () => {
        clearTimeout(timer);
        timers.delete(timer);
      };
    };

    const idleReturn = createIdleReturn(schedule, config.idleReturnSeconds * 1000, () => {
      if (stopped || !returnsToIdle(mode)) return;
      const next = mayInterrupt(night, presence) ? comingNext.find(isUnread) : undefined;
      if (next) showUnread(next);
      else showIdle();
    });
    const scheduleIdleReturn = idleReturn.arm;

    assistantSink = (tree) => {
      if (stopped) return;
      if (!tree) {
        if (mode === "assistant") showIdle();
        return;
      }
      if (!USER_DRIVEN_MODES.has(mode)) return;
      show({ kind: "assistant", tree });
      scheduleIdleReturn();
    };

    const callWatch = createCallWatch(
      schedule,
      () => performance.now(),
      (missing) => {
        if (stopped) return;
        callbacks.reportFault(`call hung up, ${missing} side missing`);
        hangUp();
      },
    );

    const calleeArrived = () => {
      if (!outgoingCallee) return;
      const { userId } = outgoingCallee;
      outgoingCallee = null;
      stopCalling();
      callHost?.reveal();
      callbacks.reportCallAnswered();
      setActivity(withoutMissedFrom(activity, userId));
    };

    const watchCall = (roomId: string, intent: CallIntent) => {
      const memberships = () => {
        const room = matrix.getRoom(roomId);
        return room ? rtcMembershipsOf(room) : [];
      };
      const before = memberships();
      keysHeardFrom.clear();
      const isStale = (sender: string) =>
        sender === config.userId || (intent === "start_call_dm" && !keysHeardFrom.has(sender));
      const leavesWithOther = intent === "join_existing_dm";
      let together = false;
      callWatch.start(intent, () => {
        const staleIds = before.filter(({ sender }) => isStale(sender)).map(({ eventId }) => eventId);
        const present = callPresence(memberships(), config.userId, new Set(staleIds), Date.now());
        if (present.remote) calleeArrived();
        if (leavesWithOther && together && !present.remote) callOver = true;
        together ||= present.own && present.remote;
        return { ...present, remote: present.remote && !callOver };
      });
    };

    const recordMissed = (roomId: string, userId: string) => {
      if (!mayReach(userId)) return;
      const from = nameOf(userId, matrix.getRoom(roomId)?.getMember(userId)?.name ?? userId);
      setActivity(withMissed(activity, { userId, from, timestamp: Date.now() }));
    };

    const ringNextWaiting = () => {
      for (const [roomId, sender] of waitingCallers) {
        if (callOnScreen()) return;
        waitingCallers.delete(roomId);
        const room = matrix.getRoom(roomId);
        const stillRinging =
          room !== null &&
          rtcMembershipsOf(room).some(
            (membership) => membership.sender === sender && isRinging(membership, Date.now()),
          );
        if (stillRinging && mayReach(sender)) ring(room, sender);
        else recordMissed(roomId, sender);
      }
    };

    const endCall = () => {
      callWatch.stop();
      outgoingCallee = null;
      callRoomId = null;
      callOver = false;
      if (stopped || mode !== "in-call") return;
      showIdle();
      playEnded();
      ringNextWaiting();
    };

    const hangUp = () => {
      callOver = true;
      callWatch.stop();
      if (callHost?.active) void callHost.hangup().then(endCall, endCall);
      else endCall();
    };

    const mountCall = (room: Room, person: Person, intent: CallIntent) => {
      const container = document.getElementById(CALL_CONTAINER_ID);
      if (stopped || !callHost || !container) return false;
      show({ kind: "in-call", caller: person });
      callRoomId = room.roomId;
      try {
        callHost.mount(room.roomId, container, endCall, intent);
        watchCall(room.roomId, intent);
        return true;
      } catch (error) {
        console.error("call mount failed", error);
        callbacks.reportFault(`call mount failed: ${error}`);
        hangUp();
        return false;
      }
    };

    const endRing = () => {
      ringing?.cancelTimers();
      ringing = null;
      stopRinging();
      setActivity(withRinging(activity, null));
    };

    const connect = (room: Room, callerId: string) => {
      if (stopped || !callHost || mode === "in-call") return;
      endRing();
      if (!mountCall(room, personFor(room, callerId), "join_existing_dm")) {
        recordMissed(room.roomId, callerId);
        if (mode === "incoming-call") showIdle();
        return;
      }
      setActivity(withoutMissedFrom(activity, callerId));
      playConnected();
    };

    const placeCall = (roomId: string) => {
      if (stopped || !callHost || !USER_DRIVEN_MODES.has(mode) || roomId === controlRoomId) return;
      const room = matrix.getRoom(roomId);
      if (room?.getMyMembership() !== "join") return;
      const calleeId = room
        .getJoinedMembers()
        .map((member) => member.userId)
        .find((id) => id !== config.userId);
      if (!calleeId) return;
      if (!mountCall(room, personFor(room, calleeId), "start_call_dm")) return;
      outgoingCallee = { roomId, userId: calleeId };
      callbacks.reportCallPlaced(roomId);
      startCalling();
    };

    placeCallSink = placeCall;

    sendMessageSink = (roomId, text) => {
      if (roomId === controlRoomId) return;
      void matrix.sendTextMessage(roomId, text).catch((error) => console.error("send message failed", error));
    };

    const miss = () => {
      if (!ringing) return;
      const { roomId, sender } = ringing;
      endRing();
      recordMissed(roomId, sender);
      if (mode === "incoming-call") showIdle();
      ringNextWaiting();
    };

    const answer = () => {
      if (stopped || !ringing || mode !== "incoming-call") return;
      const room = matrix.getRoom(ringing.roomId);
      if (room) connect(room, ringing.sender);
    };

    const ring = (room: Room, callerId: string) => {
      const caller = personFor(room, callerId);
      const cancelAutoAnswer = schedule(() => {
        if (mayReach(callerId) && mayAutoAnswer(isNightNow(), presence)) answer();
      }, config.autoAnswerDelayMs);
      const cancelTimeout = schedule(miss, RING_TIMEOUT_MS);
      ringing = {
        roomId: room.roomId,
        sender: callerId,
        cancelTimers: () => {
          cancelAutoAnswer();
          cancelTimeout();
        },
      };
      show({ kind: "incoming-call", caller });
      shownAt = performance.now();
      setActivity(withRinging(activity, caller.displayName));
      startRinging();
    };

    const receiveCall = (room: Room, callerId: string, renewed = false) => {
      const callsBack = callOver && !renewed;
      if (!callOnScreen()) ring(room, callerId);
      else if (room.roomId !== (ringing?.roomId ?? callRoomId) || callsBack)
        waitingCallers.set(room.roomId, callerId);
    };

    const decline = () => {
      if (stopped || !ringing) return;
      endRing();
      showIdle();
      ringNextWaiting();
    };

    answerSink = answer;

    const faceRoomViews = () =>
      joinedRooms().map((room) => ({
        roomId: room.roomId,
        isControl: isControl(room),
        memberIds: room.getJoinedMembers().map((member) => member.userId),
        lastActive: room.getLastActiveTimestamp(),
      }));

    const currentFaces = () => faceEntries(faceRoomViews(), config.userId, mayReach);

    const facePersonOf = (entry: FaceEntry): Person => {
      const member = matrix.getRoom(entry.roomId)?.getMember(entry.userId);
      return {
        userId: entry.userId,
        displayName: faceName(namedContacts.get(entry.userId)?.name, member?.name ?? entry.userId),
        avatarUrl: avatarOf(entry.userId, member?.getMxcAvatarUrl()),
        tint: tintOf(entry.userId),
      };
    };

    const enterFaces = () => {
      refreshNamedContacts();
      const entries = currentFaces();
      if (entries.length === 0) return;
      faceRooms = entries.map((entry) => entry.roomId);
      facePeople = entries.map(facePersonOf);
      focusedFace = 0;
      showFaces();
      scheduleIdleReturn();
    };

    const moveFace = (step: number) => {
      scheduleIdleReturn();
      const next = focusAfter(focusedFace, step, facePeople.length);
      if (next === focusedFace) return;
      focusedFace = next;
      showFaces();
    };

    const callFace = () => {
      const roomId = faceRooms[focusedFace];
      if (roomId) placeCall(roomId);
    };

    const showNextUnread = () => {
      const isReady = (item: UnreadItem) => {
        const message = unreadMessages.get(item);
        return message?.kind !== "photo" || message.photo !== null;
      };
      const item = activity.unread.find(isReady) ?? activity.unread[0];
      const message = item && unreadMessages.get(item);
      if (message) showUnread(message);
    };

    dialSink = (event) => {
      if (stopped) return;
      const intent = dialIntentFor(event, {
        mode,
        unread: activity.unread.length,
        hasFaces: event.t === "wheel" && mode !== "faces" && currentFaces().length > 0,
        voicePlaying,
        shownForMs: performance.now() - shownAt,
      });
      switch (intent.kind) {
        case "answer":
          return answer();
        case "decline":
          return decline();
        case "hang-up":
          return hangUp();
        case "enter-faces":
          return enterFaces();
        case "move-face":
          return moveFace(intent.step);
        case "call-face":
          return callFace();
        case "show-unread":
          return showNextUnread();
        case "back-to-idle":
          return showIdle();
        case "stop-voice":
          comingNext = [];
          return callbacks.stopVoice();
        case "none":
          return;
      }
    };

    clearSink = (what) => {
      if (stopped) return;
      setActivity(cleared(activity, what));
      if (what === "unread") for (const [roomId, event] of [...pendingReads]) markSeen(roomId, event);
    };

    showPhotosSink = async (userId) => {
      const nothing: PhotosResult = { shown: 0, from: null, timestamp: null };
      if (stopped || !USER_DRIVEN_MODES.has(mode)) return nothing;
      const pool = userId ? photos.filter((photo) => photo.sender === userId) : photos;
      const photo = pool.find((candidate) => candidate.sender !== null);
      const sender = photo?.sender;
      if (!photo || !sender) return nothing;
      const room = joinedRooms().find((candidate) => candidate.getMember(sender));
      const from = room
        ? personFor(room, sender)
        : { userId: sender, displayName: sender, avatarUrl: null, tint: tintOf(sender) };
      keepCoveredMessage();
      show({ kind: "message", from, photo });
      scheduleIdleReturn();
      return { shown: 1, from: from.displayName, timestamp: photo.timestamp };
    };

    historySink = async (roomId, limit) => {
      const room = matrix.getRoom(roomId);
      if (room?.getMyMembership() !== "join") return [];
      const events = room.getLiveTimeline().getEvents();
      const messages: HistoryMessage[] = [];
      let latestRead: MatrixEvent | null = null;
      const readIds = new Set<string | undefined>();
      for (const event of [...events].reverse()) {
        if (messages.length >= limit) break;
        const sender = event.getSender();
        if (!sender || sender === config.userId || !mayReach(sender)) continue;
        await matrix.decryptEventIfNeeded(event);
        if (event.getType() !== "m.room.message") continue;
        const content = event.getContent();
        const from = nameOf(sender, room.getMember(sender)?.name ?? sender);
        if (content.msgtype === "m.text") {
          messages.push({
            from,
            kind: "text",
            body: excerpt(String(content.body ?? "")),
            timestamp: event.getTs(),
          });
        } else if (content.msgtype === "m.image") {
          messages.push({
            from,
            kind: "photo",
            body: captionOf(content.body as string | undefined),
            timestamp: event.getTs(),
          });
        } else {
          continue;
        }
        latestRead ??= event;
        readIds.add(event.getId());
      }
      const unread = activity.unread.filter((item) => !readIds.has(unreadMessages.get(item)?.event.getId()));
      if (unread.length < activity.unread.length) setActivity({ ...activity, unread });
      if (latestRead) markSeen(roomId, latestRead);
      return messages.reverse();
    };

    const isUnread = (message: IncomingMessage) =>
      activity.unread.some((item) => unreadMessages.get(item) === message);

    const forgetUnread = (message: IncomingMessage) => {
      const item = activity.unread.find((candidate) => unreadMessages.get(candidate) === message);
      if (!item) return;
      activity = withoutUnreadItem(activity, item);
      callbacks.reportActivity(activity);
    };

    const unreadItemOf = (message: IncomingMessage): UnreadItem => {
      const { room, sender, kind, body } = message;
      const item: UnreadItem = {
        userId: sender,
        from: nameOf(sender, room.getMember(sender)?.name ?? sender),
        tint: tintOf(sender),
        kind: kind === "photo" ? "photo" : "text",
        body: kind === "unshowable" ? strings.unshowable : body && excerpt(body),
        timestamp: Date.now(),
      };
      unreadMessages.set(item, message);
      return item;
    };

    const recordUnread = (message: IncomingMessage) => {
      pendingReads.set(message.room.roomId, message.event);
      const [oldest] = activity.unread;
      const next = withUnread(activity, unreadItemOf(message));
      const dropped = oldest && !next.unread.includes(oldest) && unreadMessages.get(oldest);
      if (dropped) neverShown.add(dropped);
      setActivity(next);
    };

    const markSeen = (roomId: string, event: MatrixEvent) => {
      const previous = lastSeen.get(roomId);
      const latest = previous && previous.getTs() > event.getTs() ? previous : event;
      lastSeen.set(roomId, latest);
      if (pendingReads.get(roomId) === event) pendingReads.delete(roomId);
      const unseen = [...neverShown, ...activity.unread.map((item) => unreadMessages.get(item))];
      const unseenBefore = (seen: MatrixEvent) =>
        unseen.some((message) => message?.room.roomId === roomId && message.event.getTs() < seen.getTs());
      const readUpTo = [latest, event].find((candidate) => !unseenBefore(candidate));
      if (readUpTo) void matrix.sendReadReceipt(readUpTo).catch(() => {});
    };

    const present = (message: IncomingMessage) => {
      const { room, sender, kind, body, photo } = message;
      const from = personFor(room, sender);
      const visible = kind === "text" || photo !== null;
      messageOnScreen = message;
      shownAt = performance.now();
      show(
        photo
          ? { kind: "message", from, photo }
          : { kind: "message", from, text: visible ? (body ?? "") : strings.unshowable },
      );
      scheduleIdleReturn();
      if (visible) markSeen(room.roomId, message.event);
      callbacks.announce({ from: from.displayName, kind: visible ? kind : "unshowable", body });
      playMessage();
    };

    const mayPresent = () =>
      mayInterrupt(night, presence) && INTERRUPTIBLE_MODES.has(mode) && messageOnScreen === null;

    const showUnread = (message: IncomingMessage) => {
      forgetUnread(message);
      present(message);
    };

    const deliver = (message: IncomingMessage) => {
      if (mayPresent() || messageOnScreen === message) return showUnread(message);
      if (messageOnScreen && mayInterrupt(night, presence)) comingNext.push(message);
      if (!isUnread(message)) recordUnread(message);
    };

    const pause = (ms: number) => new Promise<void>((resume) => schedule(resume, ms));

    const receivePhoto = async (message: IncomingMessage) => {
      neverShown.add(message);
      for (const [attempt, retryMs] of [...PHOTO_RETRY_MS, null].entries()) {
        const photo = await photoFromEvent(matrix, message.event).catch(() => null);
        if (stopped || !mayReach(message.sender)) return;
        if (photo) {
          message.photo = photo;
          addPhotos([photo]);
          photoIndex = 0;
          neverShown.delete(message);
          return deliver(message);
        }
        if (attempt === 0) recordUnread(message);
        if (retryMs !== null) await pause(retryMs);
      }
      neverShown.delete(message);
      callbacks.reportFault("a photo could not be downloaded");
    };

    const handleMessage = async (room: Room, event: MatrixEvent) => {
      await matrix.decryptEventIfNeeded(event);
      if (stopped) return;
      if (event.isDecryptionFailure()) {
        event.once(MatrixEventEvent.Decrypted, () => receiveEvent(room, event));
        return;
      }
      const sender = event.getSender();
      if (!sender) return;
      if (event.getType() === EventType.RTCDecline) {
        calleeDeclined(room, event);
        return;
      }
      if (event.getType() !== "m.room.message") return;
      const content = event.getContent();

      const text = content.msgtype === "m.text" ? String(content.body ?? "") : "";
      if (text.startsWith(PAIRING_PREFIX)) {
        await pair(room, sender, text.slice(PAIRING_PREFIX.length));
        return;
      }
      if (!mayReach(sender)) return;

      const incoming = { room, event, sender, photo: null };
      if (content.msgtype === "m.image") {
        const body = captionOf(content.body as string | undefined);
        await receivePhoto({ ...incoming, kind: "photo", body });
      } else if (content.msgtype === "m.text") deliver({ ...incoming, kind: "text", body: text });
      else if (UNSHOWABLE_TYPES.has(content.msgtype ?? ""))
        deliver({ ...incoming, kind: "unshowable", body: null });
    };

    const receiveEvent = (room: Room, event: MatrixEvent) => {
      if (stopped) return;
      void handleMessage(room, event).catch((error) => {
        console.error("message handling failed", error);
        callbacks.reportFault(`message handling failed: ${error}`);
      });
    };

    const calleeDeclined = (room: Room, event: MatrixEvent) => {
      if (outgoingCallee?.roomId !== room.roomId || outgoingCallee.userId !== event.getSender()) return;
      const ownRing = [...room.getLiveTimeline().getEvents()]
        .reverse()
        .find(
          (candidate) =>
            candidate.getSender() === config.userId && candidate.getType() === EventType.RTCNotification,
        );
      if (ownRing && event.getRelation()?.event_id === ownRing.getId()) hangUp();
    };

    const loadPhotos = async (room: Room) => {
      for (const retryMs of [...PHOTO_RETRY_MS, null]) {
        const { photos: loaded, failed } = await loadRecentPhotos(matrix, room, mayReach);
        if (stopped) return;
        addPhotos(loaded);
        if (loaded.length > 0 && mode === "idle") showIdle();
        if (failed === 0 || retryMs === null) return;
        await pause(retryMs);
      }
    };

    const startLoadingPhotos = (room: Room) =>
      void loadPhotos(room).catch((error) => console.error(`photos failed to load in ${room.roomId}`, error));

    let lastContacts = "";
    const reportContacts = () => {
      refreshNamedContacts();
      const snapshot: Contact[] = contactSnapshot(faceRoomViews(), config.userId, mayReach, (entry) =>
        nameOf(entry.userId, matrix.getRoom(entry.roomId)?.getMember(entry.userId)?.name ?? entry.userId),
      );
      const encoded = JSON.stringify(snapshot);
      if (encoded === lastContacts) return;
      lastContacts = encoded;
      callbacks.reportContacts(snapshot);
    };

    const applyAccess = () => {
      for (const adminId of controlAdminIds()) grantedAdmins.delete(adminId);
      refreshNamedContacts();
      if (ringing && !mayReach(ringing.sender)) decline();
      for (const [roomId, event] of pendingReads) {
        if (!mayReach(event.getSender() ?? "")) pendingReads.delete(roomId);
      }
      for (const message of neverShown) {
        if (!mayReach(message.sender)) neverShown.delete(message);
      }
      const allowed = withOnlyFrom(activity, mayReach);
      if (allowed !== activity) setActivity(allowed);
      const poolSize = photos.length;
      addPhotos([]);
      if (photos.length !== poolSize && mode === "idle") showIdle();
      if (mode === "faces" && facePeople.some((person) => !mayReach(person.userId))) showIdle();
      reportContacts();
    };

    const roomViews = (): RoomView[] =>
      joinedRooms().map((room) => ({
        roomId: room.roomId,
        isControl: isControl(room),
        memberIds: room
          .getMembers()
          .filter((member) => member.membership === "join" || member.membership === "invite")
          .map((member) => member.userId),
      }));

    const ringStateEntries = (): RingStateEntry[] => {
      const entries: RingStateEntry[] = [];
      for (const [peerUserId, roomId] of directRoomsByPeer(roomViews(), config.userId)) {
        const room = matrix.getRoom(roomId);
        if (!room) continue;
        for (const event of room.currentState.getStateEvents(RING_EVENT_TYPE)) {
          entries.push({ peerUserId, stateKey: event.getStateKey() ?? "", content: event.getContent() });
        }
      }
      return entries;
    };

    let ringDevices: RingDevices = {};
    const reportRingDevices = () => {
      const next = ringDevicesByUser(ringStateEntries());
      if (!ringDevicesDiffer(ringDevices, next)) return;
      ringDevices = next;
      callbacks.reportRingDevices(next);
    };

    ringStaleSink = (userId, tokens) => {
      const roomId = directRoomsByPeer(roomViews(), config.userId).get(userId);
      const room = roomId ? matrix.getRoom(roomId) : null;
      if (!room || !roomId) return;
      const stateKey = contactStateKeyOf(userId);
      const current = room.currentState.getStateEvents(RING_EVENT_TYPE, stateKey)?.getContent();
      const next = ringContentWithoutTokens(current, tokens);
      if (!next) return;
      void matrix
        .sendStateEvent(
          roomId,
          RING_EVENT_TYPE as keyof StateEvents,
          next as unknown as StateEvents[keyof StateEvents],
          stateKey,
        )
        .then(() => reportRingDevices())
        .catch((error) => console.error(`ring device pruning failed for ${userId}`, error));
    };

    const repairControlPowerLevels = async () => {
      const room = controlRoomId ? matrix.getRoom(controlRoomId) : null;
      const current = room?.currentState.getStateEvents(EventType.RoomPowerLevels, "");
      if (!room || !current) return;
      const repaired = repairedPowerLevels(current.getContent());
      if (!repaired) return;
      await matrix
        .sendStateEvent(
          room.roomId,
          EventType.RoomPowerLevels,
          repaired as StateEvents[EventType.RoomPowerLevels],
        )
        .catch((error) => console.error("control power levels repair failed", error));
    };

    const createContactRoom = (contact: FrameContact) =>
      matrix.createRoom({
        preset: Preset.TrustedPrivateChat,
        visibility: Visibility.Private,
        is_direct: true,
        invite: [contact.userId],
        initial_state: [
          { type: EventType.RoomEncryption, state_key: "", content: { algorithm: ENCRYPTION_ALGORITHM } },
          { type: FRAME_EVENT_TYPE, state_key: "", content: { hasAdmin: true } },
        ],
        power_level_content_override: {
          events: Object.fromEntries([...RTC_MEMBER_TYPES].map((type) => [type, RTC_MEMBER_POWER_LEVEL])),
        },
      });

    const publishFrameStatus = async () => {
      const hasAdmin = adminPresent(controlMemberIds(), config.userId);
      for (const roomId of directRoomsByPeer(roomViews(), config.userId).values()) {
        const room = matrix.getRoom(roomId);
        if (!room) continue;
        const current = room.currentState.getStateEvents(FRAME_EVENT_TYPE, "")?.getContent();
        if (!statusNeedsUpdate(current, hasAdmin)) continue;
        await matrix
          .sendStateEvent(
            roomId,
            FRAME_EVENT_TYPE as keyof StateEvents,
            { hasAdmin } as unknown as StateEvents[keyof StateEvents],
          )
          .catch((error) => console.error(`frame status publish failed for ${roomId}`, error));
      }
    };

    const provisionedRooms = new Map<string, string>();
    let reconciling = false;
    let reconcileRequested = false;

    const provision = async (contact: FrameContact) => {
      try {
        await matrix.getProfileInfo(contact.userId);
        const created = await createContactRoom(contact);
        provisionedRooms.set(contact.userId, created.room_id);
      } catch (error) {
        console.error(`contact provisioning failed for ${contact.userId}`, error);
      }
    };

    const reconcileContacts = async () => {
      if (reconciling) {
        reconcileRequested = true;
        return;
      }
      reconciling = true;
      try {
        do {
          reconcileRequested = false;
          refreshNamedContacts();
          await repairControlPowerLevels();
          await seedAdminContact(controlAdminIds());
          await writeMissingTints();
          const existing = directRoomsByPeer(roomViews(), config.userId);
          for (const [userId, roomId] of provisionedRooms) {
            if (!existing.has(userId)) existing.set(userId, roomId);
          }
          for (const contact of contactsToProvision(namedContacts, existing)) {
            if (stopped) return;
            await provision(contact);
          }
          await publishFrameStatus();
          reportContacts();
          reportRingDevices();
        } while (reconcileRequested && !stopped);
      } finally {
        reconciling = false;
      }
    };

    let reconcileScheduled = false;
    const scheduleReconcile = () => {
      if (reconcileScheduled) return;
      reconcileScheduled = true;
      later(() => {
        reconcileScheduled = false;
        void reconcileContacts();
      }, RECONCILE_DEBOUNCE_MS);
    };

    controlRoomId = findControlRoom();
    callbacks.reportPaired(controlRoomId !== null);
    reportFrameSettings();
    refreshNamedContacts();

    matrix.on(RoomStateEvent.Members, (event: MatrixEvent) => {
      if (stopped) return;
      if (event.getRoomId() === controlRoomId) {
        scheduleReconcile();
        applyAccess();
      }
      reportContacts();
      reportRingDevices();
    });

    matrix.on(ClientEvent.Sync, (syncState) => {
      if (stopped) return;
      if (String(syncState) === "ERROR" && USER_DRIVEN_MODES.has(mode)) {
        callbacks.reportFault("matrix sync error");
        show({ kind: "degraded" });
      }
      if (String(syncState) === "SYNCING" && mode === "degraded") showIdle();
    });

    matrix.on(RoomStateEvent.Events, (event: MatrixEvent, _state, previous) => {
      if (stopped) return;
      if (event.getType() === CONTACT_EVENT_TYPE) {
        if (event.getRoomId() === controlRoomId) {
          scheduleReconcile();
          applyAccess();
        }
        return;
      }
      if (event.getType() === EventType.RoomPowerLevels) {
        if (event.getRoomId() === controlRoomId) applyAccess();
        return;
      }
      if (event.getType() === SETTINGS_EVENT_TYPE) {
        if (event.getRoomId() === controlRoomId) reportFrameSettings();
        return;
      }
      if (event.getType() === RING_EVENT_TYPE) {
        reportRingDevices();
        return;
      }
      if (!RTC_MEMBER_TYPES.has(event.getType())) return;
      const active = isJoinContent(event.getContent());
      const sender = event.getSender();
      const roomId = event.getRoomId();
      if (!sender || !roomId || roomId === controlRoomId) return;
      if (roomId === callRoomId) callWatch.look();
      if (sender === config.userId) return;
      if (!active) {
        if (ringing?.sender === sender && ringing.roomId === roomId) miss();
        else if (waitingCallers.get(roomId) === sender) {
          waitingCallers.delete(roomId);
          recordMissed(roomId, sender);
        }
        return;
      }
      const room = matrix.getRoom(roomId);
      if (room?.getMyMembership() !== "join" || !mayReach(sender)) return;
      const renewed = previous !== null && isJoinContent(previous.getContent());
      if ((event.getAge() ?? 0) < RING_TIMEOUT_MS) receiveCall(room, sender, renewed);
      else if (!callOnScreen()) recordMissed(roomId, sender);
    });

    matrix.on(ClientEvent.ToDeviceEvent, (event: MatrixEvent) => {
      const sender = event.getSender();
      if (sender && event.getType() === EventType.CallEncryptionKeysPrefix) keysHeardFrom.add(sender);
    });

    matrix.on(
      RoomEvent.Timeline,
      (event: MatrixEvent, eventRoom: Room | undefined, toStartOfTimeline, _removed, data) => {
        if (stopped || !eventRoom || eventRoom.getMyMembership() !== "join") return;
        if (toStartOfTimeline || !data.liveEvent) return;
        if (event.getSender() === config.userId) return;
        receiveEvent(eventRoom, event);
      },
    );

    matrix.on(RoomEvent.MyMembership, (room: Room, membership: string) => {
      if (stopped || membership !== "invite") return;
      const inviter = room.getMember(config.userId)?.events.member?.getSender();
      const pairingOpen = config.pairing !== null && controlRoomId === null;
      if (!pairingOpen && !(inviter && mayReach(inviter))) {
        console.warn(`invite ignored from ${inviter ?? "unknown"}: ${room.roomId}`);
        return;
      }
      void matrix
        .joinRoom(room.roomId)
        .then((joined) => {
          if (stopped) return;
          reportUnencrypted(joined);
          const found = findControlRoom();
          if (found) {
            setControlRoom(found);
            scheduleReconcile();
          }
          reportContacts();
          reportRingDevices();
          startLoadingPhotos(joined);
        })
        .catch((error) => console.error(`auto-join failed for ${room.roomId}`, error));
    });

    const ringingRooms = () =>
      joinedRooms().flatMap((room) => {
        if (room.roomId === controlRoomId) return [];
        const caller = rtcMembershipsOf(room).find(
          (membership) =>
            membership.sender !== config.userId &&
            isRinging(membership, Date.now()) &&
            mayReach(membership.sender),
        );
        return caller ? [{ room, sender: caller.sender }] : [];
      });

    reportContacts();
    reportRingDevices();
    if (mode === "idle") showIdle();
    if (config.bootstrap) {
      await welcomeAdmin(config.bootstrap).catch((error) =>
        console.error("control room bootstrap failed", error),
      );
      if (stopped) return;
    } else if (controlRoomId) void reconcileContacts();

    for (const { room, sender } of ringingRooms()) receiveCall(room, sender);

    for (const room of joinedRooms()) {
      reportUnencrypted(room);
      startLoadingPhotos(room);
    }

    const rotate = setInterval(() => {
      if (stopped || mode !== "idle" || photos.length < 2) return;
      photoIndex += 1;
      showIdle();
    }, PHOTO_ROTATE_MS);
    timers.add(rotate);
  };

  const release = () => {
    assistantSink = null;
    answerSink = null;
    clearSink = null;
    placeCallSink = null;
    sendMessageSink = null;
    showPhotosSink = null;
    historySink = null;
    ringStaleSink = null;
    dialSink = null;
    voiceSink = null;
    screenSink = null;
    langSink = null;
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    stopRinging();
    stopCalling();
    void callHost?.hangup();
    callHost = null;
    client?.removeAllListeners();
    client?.stopClient();
    client = null;
  };

  let failures = 0;
  const start = () => {
    void run()
      .then(() => {
        failures = 0;
      })
      .catch((error) => {
        if (stopped) return;
        console.error("kiosk startup failed", error);
        callbacks.reportFault(String(error));
        callbacks.setState({ kind: "degraded" });
        release();
        failures += 1;
        if (failures >= RELOAD_AFTER_FAILURES) {
          location.reload();
          return;
        }
        later(start, Math.min(RETRY_BASE_MS * 2 ** (failures - 1), RETRY_MAX_MS));
      });
  };
  start();

  return {
    stop() {
      stopped = true;
      release();
    },
    showAssistant(tree) {
      assistantSink?.(tree);
    },
    answerCall() {
      answerSink?.();
    },
    clearActivity(what) {
      clearSink?.(what);
    },
    placeCall(roomId) {
      placeCallSink?.(roomId);
    },
    sendMessage(roomId, text) {
      sendMessageSink?.(roomId, text);
    },
    showPhotos(userId) {
      return showPhotosSink
        ? showPhotosSink(userId)
        : Promise.resolve({ shown: 0, from: null, timestamp: null });
    },
    history(roomId, limit) {
      return historySink ? historySink(roomId, limit) : Promise.resolve([]);
    },
    dropRingTokens(userId, tokens) {
      ringStaleSink?.(userId, tokens);
    },
    dialEvent(event) {
      dialSink?.(event);
    },
    setPresence(next) {
      presence = next;
      screenSink?.();
    },
    setVoicePlaying(playing) {
      voicePlaying = playing;
      voiceSink?.();
    },
    setLang(lang) {
      langSink?.(lang);
    },
  };
}
