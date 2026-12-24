import type { ClientLike, SyncServiceLike, SyncServiceState } from "@unomed/react-native-matrix-sdk";

const IDLE: SyncServiceState = 0;
const RUNNING: SyncServiceState = 1;
const OFFLINE: SyncServiceState = 4;

const SETTLE_MS = 1000;
const OFFLINE_NOTICE_MS = 2000;
const FIRST_RETRY_MS = 5000;
const LONGEST_RETRY_MS = 60_000;

export type After = (ms: number, run: () => void) => () => void;

export type SyncLink = {
  start: () => Promise<void>;
  wake: () => void;
  watchOffline: (listener: (offline: boolean) => void) => () => void;
  stop: () => Promise<void>;
};

type LinkedClient = Pick<ClientLike, "enableAllSendQueues" | "subscribeToSendQueueStatus">;
type LinkedSync = Pick<SyncServiceLike, "start" | "stop" | "state">;
type Task = "queues" | "sync" | "notice";

const realAfter: After = (ms, run) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

export const createSyncLink = (
  client: LinkedClient,
  sync: LinkedSync,
  after: After = realAfter,
): SyncLink => {
  const listeners = new Set<(offline: boolean) => void>();
  const planned = new Map<Task, () => void>();
  let state: SyncServiceState = IDLE;
  let offline = false;
  let retryMs = FIRST_RETRY_MS;
  let stopping: Promise<void> | null = null;

  const cancel = (task: Task) => {
    planned.get(task)?.();
    planned.delete(task);
  };

  const plan = (task: Task, ms: number, run: () => void) => {
    cancel(task);
    planned.set(
      task,
      after(ms, () => {
        planned.delete(task);
        run();
      }),
    );
  };

  const nextRetry = (): number => {
    const ms = retryMs;
    retryMs = Math.min(retryMs * 2, LONGEST_RETRY_MS);
    return ms;
  };

  const tell = (next: boolean) => {
    if (offline === next) return;
    offline = next;
    for (const listener of listeners) listener(next);
  };

  const openQueues = () => {
    if (stopping || state !== RUNNING) return;
    void client.enableAllSendQueues(true).catch(() => undefined);
  };

  const start = async (): Promise<void> => {
    if (stopping || state === RUNNING) return;
    await sync.start();
  };

  const observe = (next: SyncServiceState) => {
    if (stopping) return;
    state = next;
    if (next === IDLE) return;
    if (next === RUNNING) {
      cancel("notice");
      cancel("sync");
      tell(false);
      plan("queues", SETTLE_MS, openQueues);
      return;
    }
    if (!offline && !planned.has("notice")) plan("notice", OFFLINE_NOTICE_MS, () => tell(true));
    if (next !== OFFLINE) plan("sync", nextRetry(), () => void start().catch(() => undefined));
  };

  const stateWatch = sync.state({ onUpdate: observe });
  const queueWatch = client.subscribeToSendQueueStatus({
    onError: () => {
      if (stopping || state !== RUNNING || planned.has("queues")) return;
      plan("queues", nextRetry(), openQueues);
    },
  });

  return {
    start,
    wake: () => {
      if (stopping) return;
      retryMs = FIRST_RETRY_MS;
      void start()
        .then(openQueues)
        .catch(() => undefined);
    },
    watchOffline: (listener) => {
      listeners.add(listener);
      listener(offline);
      return () => {
        listeners.delete(listener);
      };
    },
    stop: () => {
      stopping ??= (async () => {
        for (const task of [...planned.keys()]) cancel(task);
        listeners.clear();
        stateWatch.cancel();
        queueWatch.cancel();
        await sync.stop().catch(() => undefined);
      })();
      return stopping;
    },
  };
};
