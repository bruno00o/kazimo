import type { ActivitySummary } from "@kazimo/shared";

const DIRECT_MEMBER_COUNT = 2;

export interface FaceRoom {
  roomId: string;
  isControl: boolean;
  memberIds: readonly string[];
  lastActive: number;
}

export interface FaceEntry {
  userId: string;
  roomId: string;
  lastActive: number;
}

export const faceEntries = (
  rooms: readonly FaceRoom[],
  selfId: string,
  mayReach: (userId: string) => boolean,
): FaceEntry[] => {
  const byPeer = new Map<string, FaceEntry>();
  for (const room of rooms) {
    if (room.isControl || room.memberIds.length !== DIRECT_MEMBER_COUNT) continue;
    const peer = room.memberIds.find((memberId) => memberId !== selfId);
    if (!peer || !mayReach(peer)) continue;
    const known = byPeer.get(peer);
    if (known && known.lastActive >= room.lastActive) continue;
    byPeer.set(peer, { userId: peer, roomId: room.roomId, lastActive: room.lastActive });
  }
  return [...byPeer.values()].sort((a, b) => b.lastActive - a.lastActive);
};

export const focusAfter = (focused: number, step: number, count: number): number =>
  Math.min(Math.max(focused + step, 0), Math.max(count - 1, 0));

export interface FaceMarkers {
  missed: boolean;
  unread: boolean;
}

export const faceMarkers = (activity: ActivitySummary | undefined, userId: string): FaceMarkers => ({
  missed: activity?.missed.some((call) => call.userId === userId) ?? false,
  unread: activity?.unread.some((item) => item.userId === userId) ?? false,
});

export type FaceMarker = "missed" | "unread";

export const faceMarker = (activity: ActivitySummary | undefined, userId: string): FaceMarker | null => {
  const markers = faceMarkers(activity, userId);
  if (markers.missed) return "missed";
  return markers.unread ? "unread" : null;
};

export const faceName = (chosenName: string | undefined, matrixName: string): string =>
  chosenName ?? (matrixName.trim().split(/\s+/)[0] || matrixName);
