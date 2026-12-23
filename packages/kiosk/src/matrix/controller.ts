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
  withoutUnreadFrom,
  withoutUnreadItem,
  withRinging,
  withUnread,
} from "../activity";
import { dialIntentFor, dialLabelsFor } from "../dial";
import { type FaceEntry, faceEntries, faceName, focusAfter } from "../faces";
import { type Strings, stringsFor } from "../i18n";
import { createIdleReturn, returnsToIdle, type Schedule } from "../idle";
import { isNightAt } from "../night";
import { mainScreenOn, mayAutoAnswer, mayInterrupt } from "../presence";
import { playConnected, playEnded, playMessage, startRinging, stopRinging } from "../sounds";
import { isControlClaimValid, mayReachFrame } from "./access";
import { controlRoomCreation, settingsChanged } from "./bootstrap";
import { CallHost, type CallIntent, RTC_MEMBER_TYPES } from "./call";
import {
  callPresence,
  createCallWatch,
  isActiveMembership,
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
const UNREAD_BODY_MAX_CHARS = 200;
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

interface UnreadPayload {
  room: Room;
  event: MatrixEvent;
  sender: string;
  photo: PhotoRef | null;
}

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
    const unreadPayloads = new WeakMap<UnreadItem, UnreadPayload>();
    let faceRooms: string[] = [];
    let facePeople: Person[] = [];
    let focusedFace = 0;
    const faceAvatars = new Map<string, string>();
    let outgoingCallee: { roomId: string; userId: string } | null = null;
    let night = isNightAt(new Date(), config.nightStartHour, config.nightEndHour);
    let ringing: { roomId: string; sender: string; caller: Person } | null = null;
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
      photos = [...incoming, ...photos]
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

    const show = (state: KioskState) => {
      if (state.kind !== "incoming-call") stopRinging();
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

    const personFor = async (room: Room, userId: string): Promise<Person> => {
      const member = room.getMember(userId);
      const mxc = member?.getMxcAvatarUrl();
      return {
        userId,
        displayName: nameOf(userId, member?.name ?? userId),
        avatarUrl: mxc ? await plainMediaUrl(matrix, mxc) : null,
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
      if (!stopped && returnsToIdle(mode)) showIdle();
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

    const watchCall = (roomId: string, intent: CallIntent) => {
      const memberships = () => {
        const room = matrix.getRoom(roomId);
        return room ? rtcMembershipsOf(room) : [];
      };
      const staleIds = new Set(memberships().map((membership) => membership.eventId));
      callWatch.start(intent, () => callPresence(memberships(), config.userId, staleIds, Date.now()));
    };

    const endCall = () => {
      callWatch.stop();
      outgoingCallee = null;
      if (stopped || mode !== "in-call") return;
      playEnded();
      showIdle();
    };

    const hangUp = () => {
      if (!callHost?.active) return;
      callWatch.stop();
      void callHost.hangup().then(endCall, endCall);
    };

    const mountCall = (room: Room, person: Person, intent: CallIntent) => {
      const container = document.getElementById(CALL_CONTAINER_ID);
      if (stopped || !callHost || !container) return false;
      show({ kind: "in-call", caller: person });
      callHost.mount(room.roomId, container, endCall, intent);
      watchCall(room.roomId, intent);
      return true;
    };

    const connect = (room: Room, caller: Person) => {
      if (stopped || !callHost || mode === "in-call") return;
      ringing = null;
      setActivity(withRinging(withoutMissedFrom(activity, caller.userId), null));
      if (mountCall(room, caller, "join_existing_dm")) playConnected();
    };

    const placeCall = async (roomId: string) => {
      if (stopped || !callHost || !USER_DRIVEN_MODES.has(mode) || roomId === controlRoomId) return;
      const room = matrix.getRoom(roomId);
      if (room?.getMyMembership() !== "join") return;
      const calleeId = room
        .getJoinedMembers()
        .map((member) => member.userId)
        .find((id) => id !== config.userId);
      if (!calleeId) return;
      outgoingCallee = { roomId, userId: calleeId };
      const callee = await personFor(room, calleeId);
      if (!USER_DRIVEN_MODES.has(mode) || !mountCall(room, callee, "start_call_dm")) {
        outgoingCallee = null;
        return;
      }
      callbacks.reportCallPlaced(roomId);
    };

    placeCallSink = (roomId) => void placeCall(roomId);

    sendMessageSink = (roomId, text) => {
      if (roomId === controlRoomId) return;
      void matrix.sendTextMessage(roomId, text).catch((error) => console.error("send message failed", error));
    };

    const miss = () => {
      if (!ringing) return;
      const { caller } = ringing;
      ringing = null;
      stopRinging();
      setActivity(
        withRinging(
          withMissed(activity, { userId: caller.userId, from: caller.displayName, timestamp: Date.now() }),
          null,
        ),
      );
      if (mode === "incoming-call") showIdle();
    };

    const ring = async (room: Room, callerId: string) => {
      const caller = await personFor(room, callerId);
      if (stopped || mode === "in-call" || !mayReach(callerId)) return;
      ringing = { roomId: room.roomId, sender: callerId, caller };
      show({ kind: "incoming-call", caller });
      startRinging();
      setActivity(withRinging(activity, caller.displayName));
      later(() => {
        if (ringing?.roomId !== room.roomId || mode !== "incoming-call" || !mayReach(callerId)) return;
        if (mayAutoAnswer(isNightNow(), presence)) connect(room, caller);
      }, config.autoAnswerDelayMs);
      later(() => {
        if (ringing?.roomId === room.roomId && mode === "incoming-call") miss();
      }, RING_TIMEOUT_MS);
    };

    const answer = () => {
      if (stopped || !ringing || mode !== "incoming-call") return;
      const room = matrix.getRoom(ringing.roomId);
      if (room) connect(room, ringing.caller);
    };

    const decline = () => {
      if (stopped || !ringing) return;
      ringing = null;
      setActivity(withRinging(activity, null));
      showIdle();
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

    const avatarMxcOf = (entry: FaceEntry) =>
      matrix.getRoom(entry.roomId)?.getMember(entry.userId)?.getMxcAvatarUrl() ?? null;

    const facePersonOf = (entry: FaceEntry): Person => {
      const member = matrix.getRoom(entry.roomId)?.getMember(entry.userId);
      const mxc = avatarMxcOf(entry);
      return {
        userId: entry.userId,
        displayName: faceName(namedContacts.get(entry.userId)?.name, member?.name ?? entry.userId),
        avatarUrl: mxc ? (faceAvatars.get(mxc) ?? null) : null,
        tint: tintOf(entry.userId),
      };
    };

    const resolveFaceAvatars = async (entries: FaceEntry[]) => {
      let resolved = false;
      for (const entry of entries) {
        const mxc = avatarMxcOf(entry);
        if (!mxc || faceAvatars.has(mxc)) continue;
        const url = await plainMediaUrl(matrix, mxc).catch(() => null);
        if (!url) continue;
        faceAvatars.set(mxc, url);
        resolved = true;
      }
      if (!resolved || stopped || mode !== "faces") return;
      const byUser = new Map(entries.map((entry) => [entry.userId, facePersonOf(entry)]));
      facePeople = facePeople.map((person) => byUser.get(person.userId) ?? person);
      showFaces();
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
      void resolveFaceAvatars(entries);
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
      if (roomId) void placeCall(roomId);
    };

    const showNextUnread = async () => {
      const item = activity.unread[0];
      if (!item) return;
      activity = withoutUnreadItem(activity, item);
      callbacks.reportActivity(activity);
      const payload = unreadPayloads.get(item);
      if (!payload) {
        show({
          kind: "message",
          from: { userId: item.userId, displayName: item.from, avatarUrl: null, tint: tintOf(item.userId) },
          text: item.body ?? "",
        });
        scheduleIdleReturn();
        return;
      }
      await presentMessage(payload.room, payload.event, payload.sender, item.kind, item.body, payload.photo);
    };

    dialSink = (event) => {
      if (stopped) return;
      const intent = dialIntentFor(event, {
        mode,
        unread: activity.unread.length,
        hasFaces: event.t === "wheel" && mode !== "faces" && currentFaces().length > 0,
        voicePlaying,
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
          return void showNextUnread();
        case "back-to-idle":
          return showIdle();
        case "stop-voice":
          return callbacks.stopVoice();
        case "none":
          return;
      }
    };

    clearSink = (what) => {
      if (stopped) return;
      if (what === "unread") {
        for (const event of pendingReads.values()) {
          void matrix.sendReadReceipt(event).catch(() => {});
        }
        pendingReads.clear();
      }
      setActivity(cleared(activity, what));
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
        ? await personFor(room, sender)
        : { userId: sender, displayName: sender, avatarUrl: null, tint: tintOf(sender) };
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
      const senders = new Set<string>();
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
            body: String(content.body ?? "").slice(0, UNREAD_BODY_MAX_CHARS),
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
        senders.add(sender);
      }
      if (latestRead) {
        void matrix.sendReadReceipt(latestRead).catch(() => {});
        pendingReads.delete(roomId);
      }
      let remaining = activity;
      for (const sender of senders) remaining = withoutUnreadFrom(remaining, sender);
      if (remaining !== activity) setActivity(remaining);
      return messages.reverse();
    };

    const presentMessage = async (
      room: Room,
      event: MatrixEvent,
      sender: string,
      kind: "text" | "photo",
      body: string | null,
      photo: PhotoRef | null,
    ) => {
      const from = await personFor(room, sender);
      if (stopped) return;
      show(photo ? { kind: "message", from, photo } : { kind: "message", from, text: body ?? "" });
      playMessage();
      scheduleIdleReturn();
      void matrix.sendReadReceipt(event).catch(() => {});
      if (pendingReads.get(room.roomId) === event) pendingReads.delete(room.roomId);
      callbacks.announce({ from: from.displayName, kind, body });
    };

    const handleMessage = async (room: Room, event: MatrixEvent) => {
      await matrix.decryptEventIfNeeded(event);
      if (event.getType() !== "m.room.message") return;
      const content = event.getContent();
      const sender = event.getSender();
      if (!sender) return;

      const text = content.msgtype === "m.text" ? String(content.body ?? "") : "";
      if (text.startsWith(PAIRING_PREFIX)) {
        await pair(room, sender, text.slice(PAIRING_PREFIX.length));
        return;
      }
      if (!mayReach(sender)) return;

      const recordUnread = (kind: "text" | "photo", body: string | null, photo: PhotoRef | null) => {
        pendingReads.set(room.roomId, event);
        const item: UnreadItem = {
          userId: sender,
          from: nameOf(sender, room.getMember(sender)?.name ?? sender),
          tint: tintOf(sender),
          kind,
          body: body ? body.slice(0, UNREAD_BODY_MAX_CHARS) : null,
          timestamp: Date.now(),
        };
        unreadPayloads.set(item, { room, event, sender, photo });
        setActivity(withUnread(activity, item));
      };

      const display = (kind: "text" | "photo", body: string | null, photo?: PhotoRef) =>
        presentMessage(room, event, sender, kind, body, photo ?? null);

      if (content.msgtype === "m.image") {
        const photo = await photoFromEvent(matrix, event);
        if (!photo || stopped || !mayReach(sender)) return;
        addPhotos([photo]);
        photoIndex = 0;
        if (!mayInterrupt(night, presence) || !INTERRUPTIBLE_MODES.has(mode)) {
          recordUnread("photo", photo.caption, photo);
        } else {
          await display("photo", photo.caption, photo);
        }
        return;
      }

      if (content.msgtype === "m.text") {
        const body = String(content.body ?? "");
        if (!mayInterrupt(night, presence) || !INTERRUPTIBLE_MODES.has(mode)) {
          recordUnread("text", body, null);
        } else {
          await display("text", body);
        }
      }
    };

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

    matrix.on(RoomStateEvent.Events, (event: MatrixEvent) => {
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
      const active = Object.keys(event.getContent()).length > 0;
      const sender = event.getSender();
      if (!sender || sender === config.userId) return;
      if (!active) {
        if (ringing && ringing.sender === sender && ringing.roomId === event.getRoomId()) miss();
        return;
      }
      if (outgoingCallee?.userId === sender && outgoingCallee.roomId === event.getRoomId()) {
        outgoingCallee = null;
        setActivity(withoutMissedFrom(activity, sender));
      }
      if (callOnScreen()) return;
      const roomId = event.getRoomId();
      if (roomId === controlRoomId) return;
      const room = roomId ? matrix.getRoom(roomId) : null;
      if (room?.getMyMembership() !== "join" || !mayReach(sender)) return;
      void ring(room, sender);
    });

    matrix.on(
      RoomEvent.Timeline,
      (event: MatrixEvent, eventRoom: Room | undefined, toStartOfTimeline, _removed, data) => {
        if (stopped || !eventRoom || eventRoom.getMyMembership() !== "join") return;
        if (toStartOfTimeline || !data.liveEvent) return;
        if (event.getSender() === config.userId) return;
        void handleMessage(eventRoom, event).catch(() => {});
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
        .then(async (joined) => {
          reportUnencrypted(joined);
          addPhotos(await loadRecentPhotos(matrix, joined, mayReach));
          if (stopped) return;
          const found = findControlRoom();
          if (found) {
            setControlRoom(found);
            scheduleReconcile();
          }
          reportContacts();
          reportRingDevices();
          if (mode === "idle") showIdle();
        })
        .catch((error) => console.error(`auto-join failed for ${room.roomId}`, error));
    });

    const ongoingCall = () => {
      for (const room of joinedRooms()) {
        if (room.roomId === controlRoomId) continue;
        const caller = rtcMembershipsOf(room).find(
          (membership) =>
            membership.sender !== config.userId &&
            isActiveMembership(membership, Date.now()) &&
            mayReach(membership.sender),
        );
        if (caller) return { room, sender: caller.sender };
      }
      return null;
    };

    for (const room of joinedRooms()) {
      reportUnencrypted(room);
      addPhotos(await loadRecentPhotos(matrix, room, mayReach));
      if (stopped) return;
    }
    reportContacts();
    reportRingDevices();
    if (mode === "idle") showIdle();
    if (config.bootstrap) {
      await welcomeAdmin(config.bootstrap).catch((error) =>
        console.error("control room bootstrap failed", error),
      );
    } else if (controlRoomId) void reconcileContacts();

    const ongoing = ongoingCall();
    if (ongoing && !callOnScreen()) void ring(ongoing.room, ongoing.sender);

    const rotate = setInterval(() => {
      if (stopped || mode !== "idle" || photos.length < 2) return;
      photoIndex += 1;
      showIdle();
    }, PHOTO_ROTATE_MS);
    timers.add(rotate);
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
        client?.stopClient();
        client = null;
        callHost = null;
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
      langSink = null;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      void callHost?.hangup();
      client?.stopClient();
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
