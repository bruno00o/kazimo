import { beforeEach, describe, expect, mock, test } from "bun:test";

const RUNNING = 1;
const ERROR = 3;

let log: string[] = [];
let startFails = false;
let emitState: (state: number) => void = () => undefined;
let refuseToken: () => void = () => undefined;

const service = {
  start: async () => {
    log.push("start");
    if (startFails) throw new Error("no sync");
  },
  stop: async () => {
    log.push("stop");
  },
  state: (listener: { onUpdate: (state: number) => void }) => {
    emitState = listener.onUpdate;
    return { cancel: () => undefined };
  },
};

const syncBuilder = {
  withOfflineMode: () => {
    log.push("offline mode");
    return syncBuilder;
  },
  finish: async () => service,
};

const client = {
  restoreSession: async () => undefined,
  syncService: () => syncBuilder,
  enableAllSendQueues: async () => undefined,
  subscribeToSendQueueStatus: () => ({ cancel: () => undefined }),
  setDelegate: (delegate: { didReceiveAuthError: (soft: boolean) => void }) => {
    refuseToken = () => delegate.didReceiveAuthError(false);
    return { cancel: () => undefined };
  },
};

class FakeClientBuilder {
  homeserverUrl = () => this;
  sessionPaths = () => this;
  crossProcessLockConfig = () => this;
  slidingSyncVersionBuilder = () => this;
  backupDownloadStrategy = () => this;
  setSessionDelegate = () => this;
  build = async () => client;
}

mock.module("@unomed/react-native-matrix-sdk", () => ({
  BackupDownloadStrategy: { OneShot: 0 },
  ClientBuilder: FakeClientBuilder,
  CrossProcessLockConfig: { MultiProcess: class {} },
  Membership: { Joined: "joined" },
  MediaSource: { fromUrl: (url: string) => ({ url }), fromJson: (json: string) => ({ json }) },
  messageEventContentFromMarkdown: (body: string) => ({ body }),
  ReceiptType: { Read: 0, ReadPrivate: 1, FullyRead: 2 },
  Session: { create: (session: object) => session },
  SlidingSyncVersion: { Native: 1 },
  SlidingSyncVersionBuilder: { Native: 1 },
  UploadSource: { File: class {} },
}));

class FakeDirectory {
  exists = false;
  list = () => [];
  move = async () => undefined;
  delete = () => undefined;
}

mock.module("expo-file-system", () => ({
  Directory: FakeDirectory,
  File: class {},
  Paths: {
    cache: { uri: "file:///cache" },
    document: { uri: "file:///document" },
    appleSharedContainers: {},
  },
}));

mock.module("expo-auth-session", () => ({
  AuthRequest: class {},
  CodeChallengeMethod: { S256: "S256", Plain: "plain" },
  ResponseType: { Code: "code", Token: "token" },
  TokenTypeHint: { AccessToken: "access_token", RefreshToken: "refresh_token" },
  TokenError: class extends Error {},
  makeRedirectUri: ({ native }: { native?: string }) => native ?? "",
  exchangeCodeAsync: async () => ({}),
  refreshAsync: async () => ({}),
  revokeAsync: async () => true,
}));

mock.module("expo-crypto", () => ({
  getRandomValues: <T extends Uint8Array>(array: T): T => array.fill(7),
}));

mock.module("expo-secure-store", () => ({
  AFTER_FIRST_UNLOCK: 0,
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
  getItemAsync: async () => null,
  setItemAsync: async () => undefined,
  deleteItemAsync: async () => undefined,
}));

const { startMatrix } = await import("./matrix");

const CREDENTIALS = {
  homeserver: "https://matrix.example.org",
  accessToken: "token",
  userId: "@ana:example.org",
  deviceId: "PHONE",
};

const open = (onAuthError: () => void = () => undefined) =>
  startMatrix(CREDENTIALS, {
    bootstrapIdentity: false,
    watchers: { onRotation: () => undefined, onAuthError },
  });

const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 1));

beforeEach(() => {
  log = [];
  startFails = false;
});

describe("startMatrix", () => {
  test("syncs in offline mode, so that a network cut is not the end of it", async () => {
    const handle = await open();
    expect(log).toEqual(["offline mode", "start"]);
    await handle.stop();
  });

  test("a revoked session stops the sync before anyone is told, and it stays stopped", async () => {
    const handle = await open(() => log.push("signed out"));
    emitState(RUNNING);
    log = [];
    refuseToken();
    await nextTurn();
    emitState(ERROR);
    handle.link.wake();
    await nextTurn();
    expect(log).toEqual(["stop", "signed out"]);
  });

  test("a sync that cannot start leaves nothing running behind", async () => {
    startFails = true;
    await expect(open()).rejects.toThrow("no sync");
    expect(log).toEqual(["offline mode", "start", "stop"]);
  });
});
