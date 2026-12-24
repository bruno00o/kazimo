import type { MatrixEvent, Room } from "matrix-js-sdk";
import { DEFAULT_EXPIRE_DURATION } from "matrix-js-sdk/lib/matrixrtc/CallMembership";
import type { Schedule } from "../idle";
import { type CallIntent, RTC_MEMBER_TYPES } from "./call";

export const RING_TIMEOUT_MS = 90_000;
export const ANSWER_MARGIN_MS = 5000;
export const REMOTE_GONE_MS = 20_000;
export const CALLEE_GONE_MS = 2000;
export const OWN_JOIN_MS = 45_000;
export const OWN_GONE_MS = 30_000;
export const CALL_WATCH_TICK_MS = 1000;

const STICKY_MEMBER_TYPE = "org.matrix.msc4143.rtc.member";
const STICKY_KEY_FIELD = "msc4354_sticky_key";

export interface RtcMembership {
  eventId: string;
  sender: string;
  joined: boolean;
  expiresAt: number;
  ageMs: number;
}

const numberOr = (value: unknown, fallback: number): number => (typeof value === "number" ? value : fallback);

export const isJoinContent = (content: object): boolean =>
  Object.keys(content).some((key) => key !== STICKY_KEY_FIELD);

export const membershipExpiry = (content: Record<string, unknown>, sentAt: number): number =>
  numberOr(content.created_ts, sentAt) + numberOr(content.expires, DEFAULT_EXPIRE_DURATION);

const membershipOf = (event: MatrixEvent, expiresAt: number): RtcMembership => ({
  eventId: event.getId() ?? "",
  sender: event.getSender() ?? "",
  joined: isJoinContent(event.getContent()),
  expiresAt,
  ageMs: event.getLocalAge(),
});

export const rtcMembershipsOf = (
  room: Pick<Room, "currentState" | "_unstable_getStickyEvents">,
): RtcMembership[] => [
  ...[...RTC_MEMBER_TYPES]
    .flatMap((type) => room.currentState.getStateEvents(type))
    .map((event) => membershipOf(event, membershipExpiry(event.getContent(), event.getTs()))),
  ...[...room._unstable_getStickyEvents()]
    .filter((event) => event.getType() === STICKY_MEMBER_TYPE)
    .map((event) => membershipOf(event, event.unstableStickyExpiresAt)),
];

export const isActiveMembership = (membership: RtcMembership, wallClock: number): boolean =>
  membership.joined && membership.expiresAt > wallClock;

export const isRinging = (membership: RtcMembership, wallClock: number): boolean =>
  isActiveMembership(membership, wallClock) && membership.ageMs < RING_TIMEOUT_MS;

export interface CallPresence {
  own: boolean;
  remote: boolean;
}

export const callPresence = (
  memberships: readonly RtcMembership[],
  selfId: string,
  staleIds: ReadonlySet<string>,
  wallClock: number,
): CallPresence => {
  const active = memberships.filter(
    (membership) => isActiveMembership(membership, wallClock) && !staleIds.has(membership.eventId),
  );
  return {
    own: active.some(({ sender }) => sender === selfId),
    remote: active.some(({ sender }) => sender !== selfId),
  };
};

export interface CallDeadlines {
  own: number | null;
  remote: number | null;
}

export type MissingSide = keyof CallDeadlines;

export const initialDeadlines = (intent: CallIntent, now: number): CallDeadlines => ({
  own: now + OWN_JOIN_MS,
  remote: now + (intent === "start_call_dm" ? RING_TIMEOUT_MS + ANSWER_MARGIN_MS : REMOTE_GONE_MS),
});

export const nextDeadlines = (
  intent: CallIntent,
  deadlines: CallDeadlines,
  presence: CallPresence,
  now: number,
): CallDeadlines => ({
  own: presence.own ? null : (deadlines.own ?? now + OWN_GONE_MS),
  remote: presence.remote
    ? null
    : (deadlines.remote ?? now + (intent === "start_call_dm" ? CALLEE_GONE_MS : REMOTE_GONE_MS)),
});

export const missingSide = (deadlines: CallDeadlines, now: number): MissingSide | null => {
  if (deadlines.remote !== null && now >= deadlines.remote) return "remote";
  if (deadlines.own !== null && now >= deadlines.own) return "own";
  return null;
};

export interface CallWatch {
  start: (intent: CallIntent, presence: () => CallPresence) => void;
  look: () => void;
  stop: () => void;
}

export const createCallWatch = (
  schedule: Schedule,
  clock: () => number,
  hangUp: (missing: MissingSide) => void,
): CallWatch => {
  let cancel: (() => void) | null = null;
  let look: (() => void) | null = null;
  const stop = () => {
    cancel?.();
    cancel = null;
    look = null;
  };
  return {
    start: (intent, presence) => {
      stop();
      let deadlines = initialDeadlines(intent, clock());
      const tick = () => {
        cancel?.();
        const now = clock();
        deadlines = nextDeadlines(intent, deadlines, presence(), now);
        const missing = missingSide(deadlines, now);
        cancel = missing ? null : schedule(tick, CALL_WATCH_TICK_MS);
        if (missing) hangUp(missing);
      };
      look = tick;
      cancel = schedule(tick, CALL_WATCH_TICK_MS);
    },
    look: () => look?.(),
    stop,
  };
};
