import { describe, expect, test } from "bun:test";
import { SyncState } from "matrix-js-sdk";
import { type SyncSource, untilSynced } from "./sync";

function fakeSource(initial: SyncState | null = null) {
  let listener: ((state: SyncState) => void) | null = null;
  const source: SyncSource = {
    getSyncState: () => initial,
    on: (_event, next) => {
      listener = next;
    },
    off: () => {
      listener = null;
    },
  };
  return { source, emit: (state: SyncState) => listener?.(state), listening: () => listener !== null };
}

describe("untilSynced", () => {
  test("a failed first sync is reported and does not count as synced", async () => {
    const { source, emit, listening } = fakeSource();
    let errors = 0;
    const outcome: { settled: boolean | null } = { settled: null };
    void untilSynced(source, () => errors++).then((value) => {
      outcome.settled = value;
    });
    emit(SyncState.Error);
    emit(SyncState.Error);
    await Promise.resolve();
    expect(errors).toBe(2);
    expect(outcome.settled).toBeNull();
    expect(listening()).toBe(true);
    emit(SyncState.Prepared);
    await Promise.resolve();
    expect(outcome.settled).toBe(true);
    expect(listening()).toBe(false);
  });

  test("reconnecting is not synced, syncing is", async () => {
    const { source, emit } = fakeSource();
    const done = untilSynced(source, () => {});
    emit(SyncState.Reconnecting);
    emit(SyncState.Syncing);
    expect(await done).toBe(true);
  });

  test("an already synced client resolves at once", async () => {
    const { source, listening } = fakeSource(SyncState.Syncing);
    expect(await untilSynced(source, () => {})).toBe(true);
    expect(listening()).toBe(false);
  });

  test("stopping the client resolves as not synced", async () => {
    const { source, emit } = fakeSource();
    const done = untilSynced(source, () => {});
    emit(SyncState.Stopped);
    expect(await done).toBe(false);
  });
});
