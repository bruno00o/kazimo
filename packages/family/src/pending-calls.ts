import { parseRingPushPayload, ringPushIsLive } from "@kazimo/shared";

export type PendingRingCall = {
  uuid: string;
  roomId: string;
  callerName: string;
  expiresAt: number;
};

export type PendingRingCalls = {
  remember: (payload: unknown, now?: number) => PendingRingCall | null;
  recall: (payload: unknown) => PendingRingCall | null;
  forRoom: (roomId: string) => PendingRingCall | null;
  forUuid: (uuid: string) => PendingRingCall | null;
  expire: (now?: number) => PendingRingCall[];
  forget: (roomId: string) => void;
  watch: (handler: (call: PendingRingCall) => void) => () => void;
  clear: () => void;
};

export const pendingRingCallOf = (payload: unknown): PendingRingCall | null => {
  const parsed = parseRingPushPayload(payload);
  if (!parsed) return null;
  return {
    uuid: parsed.callId.toUpperCase(),
    roomId: parsed.roomId,
    callerName: parsed.callerName,
    expiresAt: parsed.expiresAt,
  };
};

export const createPendingRingCalls = (): PendingRingCalls => {
  const byRoom = new Map<string, PendingRingCall>();
  const watchers = new Set<(call: PendingRingCall) => void>();

  const live = (call: PendingRingCall, now: number) => ringPushIsLive(call, now);

  const expire = (now = Date.now()): PendingRingCall[] => {
    const dead: PendingRingCall[] = [];
    for (const [roomId, call] of byRoom) {
      if (live(call, now)) continue;
      dead.push(call);
      byRoom.delete(roomId);
    }
    return dead;
  };

  const keep = (call: PendingRingCall): PendingRingCall => {
    byRoom.set(call.roomId, call);
    for (const watcher of watchers) watcher(call);
    return call;
  };

  return {
    remember(payload, now = Date.now()) {
      const call = pendingRingCallOf(payload);
      return call && live(call, now) ? keep(call) : null;
    },
    recall(payload) {
      const call = pendingRingCallOf(payload);
      return call ? keep(call) : null;
    },
    forRoom: (roomId) => byRoom.get(roomId) ?? null,
    forUuid: (uuid) => [...byRoom.values()].find((call) => call.uuid === uuid) ?? null,
    expire,
    forget(roomId) {
      byRoom.delete(roomId);
    },
    watch(handler) {
      watchers.add(handler);
      return () => {
        watchers.delete(handler);
      };
    },
    clear() {
      byRoom.clear();
    },
  };
};

export const pendingRingCalls = createPendingRingCalls();
