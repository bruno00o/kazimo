import type { IncomingCall } from "./calls";

export type CallScreen = {
  isCurrent: () => boolean;
  unregister: () => void;
};

export type CallScreens = {
  setRoutable: (routable: boolean) => void;
  answer: (call: IncomingCall, fromFrame: boolean) => void;
  close: (roomId: string) => void;
  register: (roomId: string, dismiss: () => void) => CallScreen;
};

type Answered = { roomId: string; fromFrame: boolean };

export const createCallScreens = (open: (answered: Answered) => void): CallScreens => {
  const dismissers = new Map<string, () => void>();
  let routable = false;
  let waiting: Answered | null = null;
  let opening: { roomId: string; closed: boolean } | null = null;

  const flush = () => {
    if (!routable || !waiting) return;
    const answered = waiting;
    waiting = null;
    opening = { roomId: answered.roomId, closed: false };
    open(answered);
  };

  return {
    setRoutable(next) {
      routable = next;
      flush();
    },
    answer({ roomId }, fromFrame) {
      waiting = { roomId, fromFrame };
      flush();
    },
    close(roomId) {
      if (waiting?.roomId === roomId) waiting = null;
      if (opening?.roomId === roomId) opening.closed = true;
      dismissers.get(roomId)?.();
    },
    register(roomId, dismiss) {
      const closed = opening?.roomId === roomId && opening.closed;
      opening = null;
      dismissers.set(roomId, dismiss);
      if (closed) dismiss();
      const isCurrent = () => dismissers.get(roomId) === dismiss;
      return {
        isCurrent,
        unregister() {
          if (isCurrent()) dismissers.delete(roomId);
        },
      };
    },
  };
};
