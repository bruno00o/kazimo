import {
  type ClientLike,
  Membership,
  type RoomInfo,
  type RoomLike,
  type TaskHandleLike,
} from "@unomed/react-native-matrix-sdk";
import {
  type CallEvents,
  callUuid,
  dismiss,
  dismissAll,
  dismissUnanswered,
  markActive,
  ringIncoming,
  setupCallKeep,
  callEvents as sharedCallEvents,
} from "./callkeep";
import type { Strings } from "./i18n";
import type { PendingRingCall, PendingRingCalls } from "./pending-calls";

const INCOMING_DEFAULT_HAS_VIDEO = true;
const ROOM_SCAN_INTERVAL_MS = 5000;
const UNSEEN_CALL_LASTS_MS = 120_000;
const FRAME_PICKS_UP_WITHIN_MS = 45_000;

export type IncomingCall = { roomId: string; title: string };

export type CallCenter = {
  hangup: (roomId: string, withFrame: boolean) => void;
  stop: () => void;
};

export const startCallCenter = async (
  client: ClientLike,
  handlers: {
    onAnswer: (call: IncomingCall, fromFrame: boolean) => void;
    onRemoteEnd: (roomId: string) => void;
    onMissed: (call: IncomingCall) => void;
    onOwnPresence: (roomId: string) => void;
  },
  strings: Strings,
  pending: PendingRingCalls | null = null,
  events: CallEvents = sharedCallEvents,
): Promise<CallCenter> => {
  const me = client.userId();
  const byRoom = new Map<string, string>();
  const byUuid = new Map<string, IncomingCall>();
  const watchers = new Map<string, TaskHandleLike>();
  const seenRemote = new Set<string>();
  const silenced = new Set<string>();
  const visible = new Set<string>();
  const unseenUntil = new Map<string, number>();
  const finished = new Set<string>();
  const fromFrame = new Set<string>();
  let answeredRoomId: string | null = null;

  await setupCallKeep(strings);

  const clear = (roomId: string) => {
    const uuid = byRoom.get(roomId);
    if (uuid) {
      finished.add(uuid);
      byUuid.delete(uuid);
      fromFrame.delete(uuid);
    }
    byRoom.delete(roomId);
    seenRemote.delete(roomId);
    pending?.forget(roomId);
    if (answeredRoomId === roomId) answeredRoomId = null;
  };

  const silence = (roomId: string, unseenForMs: number) => {
    silenced.add(roomId);
    if (!visible.has(roomId) && unseenForMs > 0) unseenUntil.set(roomId, Date.now() + unseenForMs);
  };

  const ringsAgain = (roomId: string, others: boolean): boolean => {
    const until = unseenUntil.get(roomId);
    if (until === undefined) return !others;
    const expired = until <= Date.now();
    if (others || expired) unseenUntil.delete(roomId);
    return expired;
  };

  const othersInCall = (info: RoomInfo): boolean =>
    info.hasRoomCall && info.activeRoomCallParticipants.some((participant) => participant !== me);

  const remoteInCall = (info: RoomInfo): boolean =>
    othersInCall(info) && !info.activeRoomCallParticipants.includes(me);

  const callerOf = (info: RoomInfo): { handle: string; name: string } => {
    const other = info.heroes.find((hero) => hero.userId !== me);
    return {
      handle: other?.userId ?? info.id,
      name: other?.displayName ?? info.displayName ?? info.id,
    };
  };

  const register = (roomId: string, uuid: string, title: string): IncomingCall => {
    const call = { roomId, title };
    byRoom.set(roomId, uuid);
    byUuid.set(uuid, call);
    pending?.forget(roomId);
    return call;
  };

  const adopt = (info: RoomInfo, pushed: PendingRingCall) => {
    const { name } = callerOf(info);
    fromFrame.add(pushed.uuid);
    register(info.id, pushed.uuid, name === info.id ? pushed.callerName : name);
  };

  const sync = (info: RoomInfo) => {
    if (info.membership !== Membership.Joined) return;
    const others = othersInCall(info);
    if (others) visible.add(info.id);
    else visible.delete(info.id);
    if (ringsAgain(info.id, others)) silenced.delete(info.id);
    if (info.hasRoomCall && info.activeRoomCallParticipants.includes(me)) {
      if (others) silenced.add(info.id);
      handlers.onOwnPresence(info.id);
    }
    const remote = remoteInCall(info);
    const uuid = byRoom.get(info.id);
    if (others && uuid) seenRemote.add(info.id);
    if (remote && !uuid) {
      const pushed = pending?.forRoom(info.id) ?? null;
      if (pushed) {
        silenced.delete(info.id);
        adopt(info, pushed);
        seenRemote.add(info.id);
        return;
      }
      if (silenced.has(info.id)) return;
      const fresh = callUuid();
      const { handle, name } = callerOf(info);
      register(info.id, fresh, name);
      seenRemote.add(info.id);
      ringIncoming(fresh, handle, name, INCOMING_DEFAULT_HAS_VIDEO);
      return;
    }
    if (!others && uuid && seenRemote.has(info.id)) {
      if (answeredRoomId === info.id) {
        dismiss(uuid);
        clear(info.id);
        handlers.onRemoteEnd(info.id);
        return;
      }
      const missed = byUuid.get(uuid) ?? { roomId: info.id, title: callerOf(info).name };
      dismissUnanswered(uuid);
      clear(info.id);
      handlers.onMissed(missed);
    }
  };

  const watch = (room: RoomLike) => {
    if (watchers.has(room.id())) return;
    watchers.set(room.id(), room.subscribeToRoomInfoUpdates({ call: sync }));
    void room
      .roomInfo()
      .then(sync)
      .catch(() => {});
  };

  const scan = () => {
    for (const room of client.rooms()) watch(room);
    for (const stale of pending?.expire() ?? []) {
      if (byRoom.get(stale.roomId) === stale.uuid) continue;
      dismissUnanswered(stale.uuid);
      if (silenced.has(stale.roomId)) continue;
      handlers.onMissed({ roomId: stale.roomId, title: stale.callerName });
    }
  };

  const dropDuplicate = (pushed: PendingRingCall) => {
    const known = byRoom.get(pushed.roomId);
    if (known) fromFrame.add(known);
    if (!finished.has(pushed.uuid) && (!known || known === pushed.uuid)) return;
    pending?.forget(pushed.roomId);
    dismiss(pushed.uuid);
  };

  const fromPush = (uuid: string): IncomingCall | null => {
    const pushed = pending?.forUuid(uuid);
    if (!pushed) return null;
    fromFrame.add(uuid);
    return register(pushed.roomId, uuid, pushed.callerName);
  };

  const answered = (uuid: string) => {
    const call = byUuid.get(uuid) ?? fromPush(uuid);
    if (!call) {
      dismiss(uuid);
      return;
    }
    if (answeredRoomId === call.roomId) return;
    answeredRoomId = call.roomId;
    markActive(uuid);
    handlers.onAnswer(call, fromFrame.has(uuid));
  };

  const ended = (uuid: string) => {
    const call = byUuid.get(uuid);
    if (!call) {
      const pushed = pending?.forUuid(uuid);
      if (!pushed) return;
      finished.add(uuid);
      silence(pushed.roomId, UNSEEN_CALL_LASTS_MS);
      pending?.forget(pushed.roomId);
      return;
    }
    const wasAnswered = answeredRoomId === call.roomId;
    silence(call.roomId, UNSEEN_CALL_LASTS_MS);
    clear(call.roomId);
    if (wasAnswered) handlers.onRemoteEnd(call.roomId);
  };

  const offPush = pending?.watch(dropDuplicate) ?? (() => {});

  const offEvents = events.take(({ event, uuid }) => (event === "answerCall" ? answered : ended)(uuid));
  scan();
  const scanner = setInterval(scan, ROOM_SCAN_INTERVAL_MS);

  return {
    hangup(roomId, withFrame) {
      const uuid = byRoom.get(roomId);
      if (uuid) {
        dismiss(uuid);
        silence(roomId, UNSEEN_CALL_LASTS_MS);
      } else silence(roomId, withFrame ? FRAME_PICKS_UP_WITHIN_MS : 0);
      clear(roomId);
    },
    stop() {
      clearInterval(scanner);
      for (const watcher of watchers.values()) watcher.cancel();
      watchers.clear();
      offEvents();
      offPush();
      dismissAll();
      byRoom.clear();
      byUuid.clear();
      seenRemote.clear();
      silenced.clear();
      visible.clear();
      unseenUntil.clear();
      finished.clear();
      fromFrame.clear();
      answeredRoomId = null;
    },
  };
};
