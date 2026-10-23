import type { KioskState } from "@kazimo/shared";

const IDLE_RETURN_MODES = new Set<KioskState["kind"]>(["message", "assistant", "faces"]);

export const returnsToIdle = (mode: KioskState["kind"]): boolean => IDLE_RETURN_MODES.has(mode);

export type Schedule = (run: () => void, delayMs: number) => () => void;

export interface IdleReturn {
  arm: () => void;
  disarm: () => void;
}

export const createIdleReturn = (schedule: Schedule, delayMs: number, expire: () => void): IdleReturn => {
  let cancel: (() => void) | null = null;
  const disarm = () => {
    cancel?.();
    cancel = null;
  };
  return {
    arm: () => {
      disarm();
      cancel = schedule(() => {
        cancel = null;
        expire();
      }, delayMs);
    },
    disarm,
  };
};
