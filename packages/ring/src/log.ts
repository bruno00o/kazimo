export const LOG_GATE_WINDOW_MS = 60_000;

export const log = (message: string): void =>
  console.log(`[kazimo-ring] ${new Date().toISOString()} ${message}`);

export interface LogGate {
  readonly countToReport: (now: number) => number;
}

export const createLogGate = (windowMs: number = LOG_GATE_WINDOW_MS): LogGate => {
  let openedAt = Number.NEGATIVE_INFINITY;
  let held = 0;
  return {
    countToReport: (now) => {
      held += 1;
      if (now - openedAt < windowMs) return 0;
      const count = held;
      openedAt = now;
      held = 0;
      return count;
    },
  };
};
