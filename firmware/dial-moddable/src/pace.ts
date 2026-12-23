export interface Timers<Id> {
  repeat(callback: () => void, intervalMs: number): Id;
  schedule(id: Id, delayMs: number, intervalMs: number): void;
}

export const pace = <Id>(timers: Timers<Id>, pass: () => void, intervalMs: number): Id => {
  const id: Id = timers.repeat(() => {
    pass();
    timers.schedule(id, intervalMs, intervalMs);
  }, intervalMs);
  return id;
};
