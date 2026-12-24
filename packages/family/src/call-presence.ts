export const LEAVE_AFTER_SILENCE_MS = 3 * 60_000;
export const LEAVE_POSTPONE_MS = 30_000;
export const LEAVE_RETRY_DELAYS_MS = [1000, 2000, 5000, 10_000, 20_000, 30_000, 30_000, 30_000, 30_000];

const LOG = "[call]";

export type PresencePort = {
  scheduleLeave: (delayMs: number) => Promise<string | null>;
  scheduledLeaves: () => Promise<string[]>;
  postponeLeave: (delayId: string) => Promise<boolean>;
  sendLeave: (delayId: string) => Promise<boolean>;
  cancelLeave: (delayId: string) => Promise<boolean>;
  announce: (serviceUrl: string) => Promise<void>;
  announced: () => Promise<boolean>;
  clear: () => Promise<void>;
};

export type HeldPresence = {
  join: (serviceUrl: string) => Promise<void>;
  release: () => Promise<void>;
};

export type CallPresences = {
  hold: (roomId: string, port: PresencePort, onDropped: () => void) => HeldPresence;
  forgetStale: (roomId: string, port: PresencePort) => Promise<void>;
};

export type Clock = {
  wait: (ms: number) => Promise<void>;
  every: (ms: number, task: () => void) => () => void;
};

const systemClock: Clock = {
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  every: (ms, task) => {
    const timer = setInterval(task, ms);
    return () => clearInterval(timer);
  },
};

export const createCallPresences = (clock: Clock = systemClock): CallPresences => {
  const holders = new Map<string, symbol>();
  const tails = new Map<string, Promise<unknown>>();
  const checked = new Set<string>();

  const inOrder = <T>(roomId: string, task: () => Promise<T>): Promise<T> => {
    const run = (tails.get(roomId) ?? Promise.resolve()).then(task);
    tails.set(
      roomId,
      run.catch(() => undefined),
    );
    return run;
  };

  const hold = (roomId: string, port: PresencePort, onDropped: () => void): HeldPresence => {
    const token = Symbol(roomId);
    holders.set(roomId, token);
    const holding = () => holders.get(roomId) === token;

    let delayId: string | null = null;
    let schedulable = true;
    let asked = false;
    let doubtful = false;
    let released = false;
    let keeping = false;
    let stopKeeping: (() => void) | null = null;

    const schedule = async () => {
      if (released || !schedulable) return;
      try {
        for (const leftover of await port.scheduledLeaves()) await port.cancelLeave(leftover);
        delayId = await port.scheduleLeave(LEAVE_AFTER_SILENCE_MS);
        schedulable = delayId !== null;
        doubtful = asked && !schedulable;
        console.log(
          `${LOG} leave ${schedulable ? "scheduled by the server" : "not scheduled, the server refuses delayed events"}`,
        );
      } catch (error) {
        console.log(`${LOG} leave not scheduled yet`, String(error));
      }
    };

    const keep = async () => {
      if (keeping || released) return;
      keeping = true;
      try {
        if (delayId !== null && !(await port.postponeLeave(delayId))) {
          delayId = null;
          doubtful = true;
        }
        if (doubtful) {
          const announced = await port.announced();
          if (released) return;
          if (!announced) {
            stopKeeping?.();
            console.log(`${LOG} the server ended our presence`);
            onDropped();
            return;
          }
          doubtful = false;
        }
        if (delayId === null) await inOrder(roomId, schedule);
      } catch (error) {
        console.log(`${LOG} presence not kept`, String(error));
      } finally {
        keeping = false;
      }
    };

    void inOrder(roomId, schedule);

    const leaveOnce = async (): Promise<void> => {
      if (!asked) {
        if (delayId !== null) await port.cancelLeave(delayId);
        if (await port.announced()) await port.clear();
        return;
      }
      if (delayId !== null && (await port.sendLeave(delayId))) return;
      await port.clear();
    };

    return {
      join: (serviceUrl) =>
        inOrder(roomId, async () => {
          if (released) return;
          asked = true;
          await port.announce(serviceUrl);
          if (released) return;
          stopKeeping = clock.every(LEAVE_POSTPONE_MS, () => void keep());
        }),
      release: async () => {
        released = true;
        stopKeeping?.();
        for (const delay of [0, ...LEAVE_RETRY_DELAYS_MS]) {
          if (delay > 0) await clock.wait(delay);
          if (!holding()) return;
          const left = await inOrder(roomId, leaveOnce).then(
            () => true,
            (error) => {
              console.log(`${LOG} leave failed`, String(error));
              return false;
            },
          );
          if (left) break;
        }
        if (holding()) holders.delete(roomId);
      },
    };
  };

  const forgetStale = async (roomId: string, port: PresencePort): Promise<void> => {
    if (holders.has(roomId) || checked.has(roomId)) return;
    checked.add(roomId);
    try {
      await inOrder(roomId, async () => {
        if (holders.has(roomId)) return;
        if (await port.announced()) await port.clear();
      });
    } catch {
      checked.delete(roomId);
    }
  };

  return { hold, forgetStale };
};

export const callPresences = createCallPresences();
