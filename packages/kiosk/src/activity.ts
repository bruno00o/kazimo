import {
  type ActivitySummary,
  fallbackTint,
  type MissedCall,
  type PersonTint,
  type UnreadItem,
} from "@kazimo/shared";

const MAX_UNREAD = 20;
const MAX_MISSED = 10;

export const emptyActivity = (): ActivitySummary => ({ unread: [], missed: [], ringing: null });

export const withUnread = (activity: ActivitySummary, item: UnreadItem): ActivitySummary => ({
  ...activity,
  unread: [...activity.unread, item].slice(-MAX_UNREAD),
});

export const withMissed = (activity: ActivitySummary, call: MissedCall): ActivitySummary => ({
  ...activity,
  missed: [...activity.missed, call].slice(-MAX_MISSED),
});

export const withRinging = (activity: ActivitySummary, from: string | null): ActivitySummary => ({
  ...activity,
  ringing: from ? { from } : null,
});

export const withoutMissedFrom = (activity: ActivitySummary, userId: string): ActivitySummary => ({
  ...activity,
  missed: activity.missed.filter((call) => call.userId !== userId),
});

export const withoutUnreadFrom = (activity: ActivitySummary, userId: string): ActivitySummary => ({
  ...activity,
  unread: activity.unread.filter((item) => item.userId !== userId),
});

export const withoutUnreadItem = (activity: ActivitySummary, item: UnreadItem): ActivitySummary => ({
  ...activity,
  unread: activity.unread.filter((candidate) => candidate !== item),
});

export const withOnlyFrom = (
  activity: ActivitySummary,
  mayReach: (userId: string) => boolean,
): ActivitySummary => {
  const unread = activity.unread.filter((item) => mayReach(item.userId));
  const missed = activity.missed.filter((call) => mayReach(call.userId));
  const unchanged = unread.length === activity.unread.length && missed.length === activity.missed.length;
  return unchanged ? activity : { ...activity, unread, missed };
};

export const cleared = (activity: ActivitySummary, what: "unread" | "missed"): ActivitySummary => ({
  ...activity,
  [what]: [],
});

export interface MessageChip {
  userId: string;
  name: string;
  tint: PersonTint;
}

export const messageChipOf = (activity: ActivitySummary | undefined): MessageChip | null => {
  const latest = activity?.unread.reduce<UnreadItem | null>(
    (newest, item) => (newest && newest.timestamp > item.timestamp ? newest : item),
    null,
  );
  if (!latest) return null;
  return { userId: latest.userId, name: latest.from, tint: latest.tint ?? fallbackTint(latest.userId) };
};
