import { ClientEvent, SyncState } from "matrix-js-sdk";

export interface SyncSource {
  getSyncState(): SyncState | null;
  on(event: ClientEvent.Sync, listener: (state: SyncState) => void): unknown;
  off(event: ClientEvent.Sync, listener: (state: SyncState) => void): unknown;
}

const SYNCED: ReadonlySet<SyncState | null> = new Set([SyncState.Prepared, SyncState.Syncing]);

export function untilSynced(source: SyncSource, onError: () => void): Promise<boolean> {
  if (SYNCED.has(source.getSyncState())) return Promise.resolve(true);
  return new Promise((resolve) => {
    const listener = (state: SyncState) => {
      if (state === SyncState.Error) onError();
      if (!SYNCED.has(state) && state !== SyncState.Stopped) return;
      source.off(ClientEvent.Sync, listener);
      resolve(state !== SyncState.Stopped);
    };
    source.on(ClientEvent.Sync, listener);
  });
}
