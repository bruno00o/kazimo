export type CallEnding = "unanswered" | "unprotected" | "over" | "failed";

export type BlockedDevices = { microphone: boolean; camera: boolean };

const NO_ANSWER_AFTER_MS = 60_000;
const NOBODY_THERE_AFTER_MS = 30_000;
const CALLER_CHECK_EVERY_MS = 2000;
const FRAME_JOINS_WITHIN_MS = 45_000;
const CALLER_CHECKS = 1 + Math.ceil(FRAME_JOINS_WITHIN_MS / CALLER_CHECK_EVERY_MS);
const AUDIO_ONLY = "0";
const PERMISSION_ERRORS = new Set(["SecurityError", "NotAllowedError", "PermissionDeniedError"]);

export const aloneLimitOf = (outgoing: boolean): { afterMs: number; ending: CallEnding } =>
  outgoing
    ? { afterMs: NO_ANSWER_AFTER_MS, ending: "unanswered" }
    : { afterMs: NOBODY_THERE_AFTER_MS, ending: "over" };

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export const callerIsThere = async (
  look: () => Promise<boolean>,
  everyMs: number = CALLER_CHECK_EVERY_MS,
): Promise<boolean> => {
  for (let check = 1; check <= CALLER_CHECKS; check += 1) {
    if (await look().catch(() => true)) return true;
    if (check < CALLER_CHECKS) await pause(everyMs);
  }
  return false;
};

export const startsWithVideo = (video: string | undefined, withFrame: boolean): boolean =>
  video === undefined ? withFrame : video !== AUDIO_ONLY;

export const permissionDenied = async (change: Promise<unknown>): Promise<boolean> => {
  try {
    await change;
    return false;
  } catch (error) {
    const name = (error as { name?: unknown } | null)?.name;
    console.log("[call] device change failed", String(name));
    return typeof name === "string" && PERMISSION_ERRORS.has(name);
  }
};
