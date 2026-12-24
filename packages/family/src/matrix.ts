import {
  BackupDownloadStrategy,
  ClientBuilder,
  type ClientLike,
  CrossProcessLockConfig,
  Session,
  SlidingSyncVersion,
  SlidingSyncVersionBuilder,
  type SyncServiceLike,
} from "@unomed/react-native-matrix-sdk";
import { Directory, Paths } from "expo-file-system";
import { oauthSessionDataOf, type RotatedTokens, sessionDelegateOf } from "./auth";
import {
  APP_GROUP,
  purgeStores,
  resolveSessionPaths,
  type SessionPaths,
  type StoreDirs,
  storeNamesOf,
} from "./store";
import { createSyncLink, type SyncLink } from "./sync-link";

const MAIN_PROCESS_HOLDER = "main-app";

const containerUri = (): string | null => {
  try {
    return Paths.appleSharedContainers[APP_GROUP]?.uri ?? null;
  } catch {
    return null;
  }
};

const expoDirs = (): StoreDirs => ({
  document: Paths.document.uri,
  cache: Paths.cache.uri,
  container: containerUri(),
  exists: (uri) => new Directory(uri).exists,
  move: async (uri, into) => {
    await new Directory(uri).move(new Directory(into));
  },
  list: (uri) => {
    const root = new Directory(uri);
    return root.exists
      ? root.list().flatMap((entry) => (entry instanceof Directory ? [entry.name] : []))
      : [];
  },
  remove: async (uri) => {
    const directory = new Directory(uri);
    if (directory.exists) directory.delete();
  },
});

export const purgeMatrixStores = (): Promise<string[]> => purgeStores(expoDirs(), null);

export type MatrixHandle = {
  client: ClientLike;
  sync: SyncServiceLike;
  link: SyncLink;
  paths: SessionPaths;
  stop: () => Promise<void>;
};

export type MatrixCredentials = {
  homeserver: string;
  accessToken: string;
  refreshToken?: string;
  oidcClientId?: string;
  userId: string;
  deviceId: string;
};

export type MatrixWatchers = {
  onRotation: (tokens: RotatedTokens) => void;
  onAuthError: () => void;
};

const defer = (run: () => void): void => {
  setTimeout(run, 0);
};

export const sessionOf = (credentials: MatrixCredentials): Session =>
  Session.create({
    accessToken: credentials.accessToken,
    refreshToken: credentials.refreshToken,
    oauthData: credentials.oidcClientId ? oauthSessionDataOf(credentials.oidcClientId) : undefined,
    userId: credentials.userId,
    deviceId: credentials.deviceId,
    homeserverUrl: credentials.homeserver,
    slidingSyncVersion: SlidingSyncVersion.Native,
  });

export const startMatrix = async (
  credentials: MatrixCredentials,
  options: { bootstrapIdentity: boolean; watchers: MatrixWatchers },
): Promise<MatrixHandle> => {
  const dirs = expoDirs();
  const owner = { userId: credentials.userId, deviceId: credentials.deviceId };
  const paths = await resolveSessionPaths(dirs, owner);
  await purgeStores(dirs, storeNamesOf(owner));
  const restored = sessionOf(credentials);
  const delegate = sessionDelegateOf(restored, (tokens) => defer(() => options.watchers.onRotation(tokens)));
  let builder = new ClientBuilder()
    .homeserverUrl(credentials.homeserver)
    .sessionPaths(paths.dataPath, paths.cachePath)
    .crossProcessLockConfig(new CrossProcessLockConfig.MultiProcess({ holderName: MAIN_PROCESS_HOLDER }))
    .slidingSyncVersionBuilder(SlidingSyncVersionBuilder.Native)
    .backupDownloadStrategy(BackupDownloadStrategy.OneShot)
    .setSessionDelegate(delegate);
  if (options.bootstrapIdentity) {
    builder = builder.autoEnableCrossSigning(true).autoEnableBackups(true);
  }
  const client = await builder.build();
  await client.restoreSession(restored);
  const sync = await client.syncService().withOfflineMode().finish();
  const link = createSyncLink(client, sync);
  const authWatch = client.setDelegate({
    didReceiveAuthError: () =>
      defer(() => {
        void link.stop();
        options.watchers.onAuthError();
      }),
    onBackgroundTaskErrorReport: () => {},
  });
  const stop = async () => {
    authWatch?.cancel();
    await link.stop();
  };
  await link.start().catch(async (error) => {
    await stop();
    throw error;
  });
  return { client, sync, link, paths, stop };
};
