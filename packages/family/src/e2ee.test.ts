import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { ClientLike } from "@unomed/react-native-matrix-sdk";
import type { ApprovalBrowser } from "./e2ee";

const keychain = new Map<string, string>();
let refusedWrites: (value: string) => boolean = () => false;
let deletesFail = false;

mock.module("expo-secure-store", () => ({
  AFTER_FIRST_UNLOCK: 0,
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
  getItemAsync: async (key: string) => keychain.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    if (refusedWrites(value)) throw new Error("keychain locked");
    keychain.set(key, value);
  },
  deleteItemAsync: async (key: string) => {
    if (deletesFail) throw new Error("keychain locked");
    keychain.delete(key);
  },
}));

const {
  approvalUrlOf,
  assessSecurity,
  backupExistsOnServerRaw,
  clearRecoveryDraft,
  firstGateScreen,
  gateScreenAfterReset,
  recoveryKeyRows,
  resetEncryption,
  submitRecoveryKey,
} = await import("./e2ee");

beforeEach(() => {
  keychain.clear();
  refusedWrites = () => false;
  deletesFail = false;
});

const HOMESERVER = "https://matrix.example.org";
const TOKEN = "syt_token";

const realFetch = globalThis.fetch;

type Call = { url: string; authorization: string | undefined };

const stubFetch = (status: number, calls: Call[]) => {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({ url: String(input), authorization: headers.get("Authorization") ?? undefined });
    return new Response(null, { status });
  }) as typeof fetch;
};

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("backupExistsOnServerRaw", () => {
  test("reads the backup version endpoint with the bearer token", async () => {
    const calls: Call[] = [];
    stubFetch(200, calls);
    expect(await backupExistsOnServerRaw(HOMESERVER, TOKEN)).toBe(true);
    expect(calls).toEqual([
      {
        url: `${HOMESERVER}/_matrix/client/v3/room_keys/version`,
        authorization: `Bearer ${TOKEN}`,
      },
    ]);
  });

  test("treats a missing version as no backup", async () => {
    stubFetch(404, []);
    expect(await backupExistsOnServerRaw(HOMESERVER, TOKEN)).toBe(false);
  });

  test("keeps the existing backup when the server answers anything else", async () => {
    stubFetch(500, []);
    expect(await backupExistsOnServerRaw(HOMESERVER, TOKEN)).toBe(true);
  });

  test("tolerates a trailing slash on the homeserver", async () => {
    const calls: Call[] = [];
    stubFetch(200, calls);
    await backupExistsOnServerRaw(`${HOMESERVER}/`, TOKEN);
    expect(calls[0]?.url).toBe(`${HOMESERVER}/_matrix/client/v3/room_keys/version`);
  });
});

describe("recoveryKeyRows", () => {
  test("splits twelve groups into rows of four", () => {
    const key = "aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll";
    expect(recoveryKeyRows(key)).toEqual([
      "aaaa bbbb cccc dddd",
      "eeee ffff gggg hhhh",
      "iiii jjjj kkkk llll",
    ]);
  });

  test("keeps a partial last row", () => {
    expect(recoveryKeyRows("aaaa bbbb cccc dddd eeee")).toEqual(["aaaa bbbb cccc dddd", "eeee"]);
  });

  test("ignores surrounding and repeated whitespace", () => {
    expect(recoveryKeyRows("  aaaa   bbbb  ")).toEqual(["aaaa bbbb"]);
  });

  test("returns nothing for an empty key", () => {
    expect(recoveryKeyRows("")).toEqual([]);
  });
});

const ME = "@ana:example.org";
const RUI = "@rui:example.org";
const RECOVERY_UNKNOWN = 0;
const RECOVERY_ENABLED = 1;
const RECOVERY_DISABLED = 2;
const RECOVERY_INCOMPLETE = 3;
const BACKUP_UNKNOWN = 0;
const BACKUP_ENABLED = 4;
const NEW_KEY = "EsTc abcd efgh";
const REPLACED_KEY = "EsTc ijkl mnop";

type Phone = {
  recovery: number;
  backup: number;
  onServer: boolean;
  lastDevice?: boolean;
  userId?: string;
  killedWhileCreating?: boolean;
  uploadFails?: boolean;
  opensWith?: string;
  offline?: boolean;
};

const secretStorageError = (errorMessage: string) => ({ tag: "SecretStorage", inner: { errorMessage } });
const WRONG_KEY = secretStorageError("The MAC check for the secret storage key failed");
const NETWORK_CUT = secretStorageError("error sending request for url (https://matrix.example.org/)");

const clientWith = (phone: Phone) => {
  const log: string[] = [];
  const encryption = {
    waitForE2eeInitializationTasks: async () => undefined,
    recoveryState: () => phone.recovery,
    backupState: () => phone.backup,
    backupExistsOnServer: async () => phone.onServer,
    isLastDevice: async () => phone.lastDevice ?? true,
    enableRecovery: async () => {
      log.push("enableRecovery");
      phone.recovery = RECOVERY_ENABLED;
      phone.backup = BACKUP_ENABLED;
      phone.onServer = true;
      if (phone.killedWhileCreating) throw new Error("killed");
      phone.opensWith = NEW_KEY;
      return NEW_KEY;
    },
    resetRecoveryKey: async () => {
      log.push("resetRecoveryKey");
      phone.opensWith = REPLACED_KEY;
      return REPLACED_KEY;
    },
    recover: async (key: string) => {
      if (phone.offline) throw NETWORK_CUT;
      if (key !== phone.opensWith) throw WRONG_KEY;
      phone.recovery = RECOVERY_ENABLED;
    },
    waitForBackupUploadSteadyState: async () => {
      if (phone.uploadFails) throw new Error("offline");
    },
  };
  const client = {
    userId: () => phone.userId ?? ME,
    encryption: () => encryption,
  } as unknown as ClientLike;
  return { client, log };
};

const firstPhone = (more: Partial<Phone> = {}): Phone => ({
  recovery: RECOVERY_DISABLED,
  backup: BACKUP_ENABLED,
  onServer: true,
  ...more,
});

describe("assessSecurity", () => {
  test("is ready when recovery is already enabled", async () => {
    const { client, log } = clientWith({
      recovery: RECOVERY_ENABLED,
      backup: BACKUP_ENABLED,
      onServer: true,
    });
    expect(await assessSecurity(client)).toEqual({ state: "ready" });
    expect(log).toEqual([]);
  });

  test("asks for the key when another device made the backup", async () => {
    const { client, log } = clientWith({
      recovery: RECOVERY_INCOMPLETE,
      backup: BACKUP_UNKNOWN,
      onServer: true,
    });
    expect(await assessSecurity(client)).toEqual({ state: "enterKey" });
    expect(log).toEqual([]);
  });

  test("shows a new key when this fresh device made the backup itself", async () => {
    const { client, log } = clientWith(firstPhone());
    expect(await assessSecurity(client)).toEqual({ state: "showKey", recoveryKey: NEW_KEY });
    expect(log).toEqual(["enableRecovery"]);
  });

  test("shows a new key when no backup exists yet", async () => {
    const { client } = clientWith(firstPhone({ backup: BACKUP_UNKNOWN, onServer: false }));
    expect(await assessSecurity(client)).toEqual({ state: "showKey", recoveryKey: NEW_KEY });
  });

  test("never makes a key when the server could not be read, a stored one would stop working", async () => {
    const { client, log } = clientWith({
      recovery: RECOVERY_UNKNOWN,
      backup: BACKUP_ENABLED,
      onServer: true,
    });
    expect(await assessSecurity(client)).toEqual({ state: "ready" });
    expect(log).toEqual([]);
  });

  test("never replaces the key of an account whose secrets are missing here", async () => {
    const { client, log } = clientWith({
      recovery: RECOVERY_INCOMPLETE,
      backup: BACKUP_ENABLED,
      onServer: true,
    });
    expect(await assessSecurity(client)).toEqual({ state: "enterKey" });
    expect(log).toEqual([]);
  });
});

describe("a security key nobody has confirmed yet", () => {
  const signedInAgain = async (more: Partial<Phone>): Promise<Phone> => {
    const phone = firstPhone();
    await assessSecurity(clientWith(phone).client);
    return { ...phone, recovery: RECOVERY_INCOMPLETE, backup: BACKUP_UNKNOWN, ...more };
  };

  test("is shown again, the same one, when the app was closed on it", async () => {
    const phone = firstPhone();
    await assessSecurity(clientWith(phone).client);
    const { client, log } = clientWith(phone);
    expect(await assessSecurity(client)).toEqual({ state: "showKey", recoveryKey: NEW_KEY });
    expect(log).toEqual([]);
  });

  test("is shown again without a network", async () => {
    const phone = firstPhone();
    await assessSecurity(clientWith(phone).client);
    const { client, log } = clientWith({ ...phone, recovery: RECOVERY_UNKNOWN });
    expect(await assessSecurity(client)).toEqual({ state: "showKey", recoveryKey: NEW_KEY });
    expect(log).toEqual([]);
  });

  test("leaves the phone once confirmed, and is never replaced", async () => {
    const phone = firstPhone();
    await assessSecurity(clientWith(phone).client);
    await clearRecoveryDraft(ME);
    expect([...keychain.values()]).toEqual([]);
    const { client, log } = clientWith(phone);
    expect(await assessSecurity(client)).toEqual({ state: "ready" });
    expect(log).toEqual([]);
  });

  test("is replaced when the app closed before it ever reached the screen", async () => {
    const phone = firstPhone({ killedWhileCreating: true });
    await expect(assessSecurity(clientWith(phone).client)).rejects.toThrow("killed");
    const { client, log } = clientWith(phone);
    expect(await assessSecurity(client)).toEqual({ state: "showKey", recoveryKey: REPLACED_KEY });
    expect(log).toEqual(["resetRecoveryKey"]);
    expect(await assessSecurity(clientWith(phone).client)).toEqual({
      state: "showKey",
      recoveryKey: REPLACED_KEY,
    });
  });

  test("is not replaced when another device may hold it", async () => {
    const phone = firstPhone({ killedWhileCreating: true });
    await expect(assessSecurity(clientWith(phone).client)).rejects.toThrow("killed");
    const { client, log } = clientWith({ ...phone, lastDevice: false });
    expect(await assessSecurity(client)).toEqual({ state: "ready" });
    expect(log).toEqual([]);
  });

  test("is shown even when the first upload fails", async () => {
    const { client } = clientWith(firstPhone({ uploadFails: true }));
    expect(await assessSecurity(client)).toEqual({ state: "showKey", recoveryKey: NEW_KEY });
  });

  test("once seen, is never replaced even if the phone could not keep a copy", async () => {
    refusedWrites = (value) => value.includes(NEW_KEY);
    const phone = firstPhone();
    expect(await assessSecurity(clientWith(phone).client)).toEqual({
      state: "showKey",
      recoveryKey: NEW_KEY,
    });
    const { client, log } = clientWith(phone);
    expect(await assessSecurity(client)).toEqual({ state: "ready" });
    expect(log).toEqual([]);
  });

  test("is not shown at all when the phone cannot tell it was seen", async () => {
    refusedWrites = (value) => value.includes(NEW_KEY);
    deletesFail = true;
    await expect(assessSecurity(clientWith(firstPhone()).client)).rejects.toThrow("keychain locked");
  });

  test("belongs to one account, and another account on the phone does not lose it", async () => {
    const phone = firstPhone();
    await assessSecurity(clientWith(phone).client);
    const { client, log } = clientWith({ ...phone, userId: RUI });
    expect(await assessSecurity(client)).toEqual({ state: "ready" });
    expect(log).toEqual([]);
    await assessSecurity(clientWith(firstPhone({ userId: RUI })).client);
    await clearRecoveryDraft(RUI);
    expect(await assessSecurity(clientWith(phone).client)).toEqual({
      state: "showKey",
      recoveryKey: NEW_KEY,
    });
  });

  test("opens the account by itself when the person signs in again, and is shown at last", async () => {
    const { client, log } = clientWith(await signedInAgain({}));
    expect(await assessSecurity(client)).toEqual({ state: "showKey", recoveryKey: NEW_KEY });
    expect(log).toEqual([]);
  });

  test("is asked for when it no longer opens the account, and is forgotten", async () => {
    const { client } = clientWith(await signedInAgain({ opensWith: REPLACED_KEY }));
    expect(await assessSecurity(client)).toEqual({ state: "enterKey" });
    expect([...keychain.values()]).toEqual([]);
  });

  test("is kept when the network cuts before it could be tried", async () => {
    const phone = await signedInAgain({ offline: true });
    expect(await assessSecurity(clientWith(phone).client)).toEqual({ state: "enterKey" });
    phone.offline = false;
    expect(await assessSecurity(clientWith(phone).client)).toEqual({
      state: "showKey",
      recoveryKey: NEW_KEY,
    });
  });

  test("is not shown as valid once another device has changed it", async () => {
    const phone = firstPhone();
    await assessSecurity(clientWith(phone).client);
    phone.opensWith = REPLACED_KEY;
    const { client, log } = clientWith(phone);
    expect(await assessSecurity(client)).toEqual({ state: "ready" });
    expect(log).toEqual([]);
    expect([...keychain.values()]).toEqual([]);
  });

  test("survives a wrong key typed by hand, and leaves once the right one is", async () => {
    const phone = await signedInAgain({ offline: true });
    const { client } = clientWith(phone);
    await assessSecurity(client);
    phone.offline = false;
    expect(await submitRecoveryKey(client, REPLACED_KEY)).toBe("mismatch");
    expect(keychain.size).toBe(1);
    expect(await submitRecoveryKey(client, NEW_KEY)).toBe("unlocked");
    expect(keychain.size).toBe(0);
  });

  test("a key typed by hand is never replaced by the one that was never shown", async () => {
    const phone = firstPhone({ killedWhileCreating: true });
    await expect(assessSecurity(clientWith(phone).client)).rejects.toThrow("killed");
    phone.opensWith = REPLACED_KEY;
    const { client, log } = clientWith(phone);
    let leftWhileOpening = -1;
    const encryption = client.encryption();
    const recover = encryption.recover;
    encryption.recover = async (key: string) => {
      leftWhileOpening = keychain.size;
      await recover(key);
    };
    expect(await submitRecoveryKey(client, REPLACED_KEY)).toBe("unlocked");
    expect(leftWhileOpening).toBe(0);
    expect(await assessSecurity(client)).toEqual({ state: "ready" });
    expect(log).toEqual([]);
  });
});

describe("submitRecoveryKey", () => {
  const recovering = (error?: unknown) => {
    const keys: string[] = [];
    const encryption = {
      recover: async (key: string) => {
        keys.push(key);
        if (error !== undefined) throw error;
      },
    };
    return { client: { userId: () => ME, encryption: () => encryption } as unknown as ClientLike, keys };
  };

  test("unlocks with the trimmed key", async () => {
    const { client, keys } = recovering();
    expect(await submitRecoveryKey(client, `  ${NEW_KEY}\n`)).toBe("unlocked");
    expect(keys).toEqual([NEW_KEY]);
  });

  test("a key that does not open the storage does not match", async () => {
    for (const message of [
      "The MAC check for the secret storage key failed",
      "The parity byte of the secret storage key doesn't match: expected 1, got 2",
      "The decoded secret storage key has an invalid prefix: expected [139, 1], got [0, 1]",
      "The Base58 decoded key has an invalid length, expected 35, got 12",
      "provided string contained invalid character 'l' at byte 3",
      "provided string contained non-ascii character starting at byte 0",
    ])
      expect(await submitRecoveryKey(recovering(secretStorageError(message)).client, NEW_KEY)).toBe(
        "mismatch",
      );
  });

  test("a network cut says so, although the sdk reports it as a storage error", async () => {
    expect(await submitRecoveryKey(recovering(NETWORK_CUT).client, NEW_KEY)).toBe("unreachable");
  });

  test("any other failure never accuses the key", async () => {
    const client = { tag: "Client", inner: { source: {} } };
    expect(await submitRecoveryKey(recovering(client).client, NEW_KEY)).toBe("unreachable");
    expect(await submitRecoveryKey(recovering(new Error("boom")).client, NEW_KEY)).toBe("unreachable");
  });
});

const APPROVAL_URL = "https://auth.example.org/account/?action=org.matrix.cross_signing_reset";
const oauth = { tag: "OAuth", inner: { info: { approvalUrl: APPROVAL_URL } } };
const uiaa = { tag: "Uiaa" };

type Deferred = { promise: Promise<void>; resolve: () => void; reject: (error: Error) => void };

const deferred = (): Deferred => {
  let resolve: () => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};

const resetClientWith = (options: {
  authType?: object;
  needsApproval?: boolean;
  resetIdentityFails?: boolean;
  enableRecoveryFails?: boolean;
}) => {
  const log: string[] = [];
  const approval = deferred();
  const handle = {
    authType: () => options.authType ?? oauth,
    reset: (auth: unknown) => {
      log.push(`reset:${auth === undefined ? "poll" : "auth"}`);
      return approval.promise;
    },
    cancel: async () => {
      log.push("cancel");
      approval.resolve();
    },
  };
  const encryption = {
    resetIdentity: async () => {
      log.push("resetIdentity");
      if (options.resetIdentityFails) throw new Error("offline");
      return options.needsApproval === false ? undefined : handle;
    },
    enableRecovery: async () => {
      log.push("enableRecovery");
      if (options.enableRecoveryFails) throw new Error("offline");
      return NEW_KEY;
    },
    waitForBackupUploadSteadyState: async () => undefined,
  };
  const client = { userId: () => ME, encryption: () => encryption } as unknown as ClientLike;
  return { client, log, approval };
};

const browserWith = (options: { closedByUser?: Deferred; grace?: Deferred } = {}) => {
  const log: string[] = [];
  const browser: ApprovalBrowser = {
    open: (url) => {
      log.push(`open:${url}`);
      return options.closedByUser?.promise ?? new Promise<void>(() => undefined);
    },
    close: () => {
      log.push("close");
    },
    wait: () => options.grace?.promise ?? Promise.resolve(),
  };
  return { browser, log };
};

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("approvalUrlOf", () => {
  test("reads the approval page of an OAuth reset", () => {
    expect(approvalUrlOf(oauth as never)).toBe(APPROVAL_URL);
  });

  test("has no page for a password reset", () => {
    expect(approvalUrlOf(uiaa as never)).toBeNull();
  });
});

describe("resetEncryption", () => {
  test("opens the approval page, then shows a new key once the reset is approved", async () => {
    const { client, log, approval } = resetClientWith({});
    const { browser, log: browserLog } = browserWith();
    const outcome = resetEncryption(client, browser);
    await flush();
    expect(browserLog).toEqual([`open:${APPROVAL_URL}`]);
    approval.resolve();
    expect(await outcome).toEqual({ kind: "reset", recoveryKey: NEW_KEY });
    expect(browserLog).toEqual([`open:${APPROVAL_URL}`, "close"]);
    expect(log).toEqual(["resetIdentity", "reset:poll", "enableRecovery"]);
  });

  test("still finishes when the browser is closed just after approving", async () => {
    const closedByUser = deferred();
    const grace = deferred();
    const { client, log, approval } = resetClientWith({});
    const { browser } = browserWith({ closedByUser, grace });
    const outcome = resetEncryption(client, browser);
    await flush();
    closedByUser.resolve();
    await flush();
    approval.resolve();
    expect(await outcome).toEqual({ kind: "reset", recoveryKey: NEW_KEY });
    expect(log).not.toContain("cancel");
  });

  test("cancels the reset when the browser is closed without approving", async () => {
    const closedByUser = deferred();
    const { client, log } = resetClientWith({});
    const { browser } = browserWith({ closedByUser });
    const outcome = resetEncryption(client, browser);
    await flush();
    closedByUser.resolve();
    expect(await outcome).toEqual({ kind: "cancelled" });
    expect(log).toEqual(["resetIdentity", "reset:poll", "cancel"]);
  });

  test("fails and closes the browser when the reset errors", async () => {
    const { client, log, approval } = resetClientWith({});
    const { browser, log: browserLog } = browserWith();
    const outcome = resetEncryption(client, browser);
    await flush();
    approval.reject(new Error("timeout"));
    expect(await outcome).toEqual({ kind: "failed" });
    expect(browserLog).toContain("close");
    expect(log).not.toContain("enableRecovery");
  });

  test("makes the new key at once when the server needs no approval", async () => {
    const { client, log } = resetClientWith({ needsApproval: false });
    const { browser, log: browserLog } = browserWith();
    expect(await resetEncryption(client, browser)).toEqual({ kind: "reset", recoveryKey: NEW_KEY });
    expect(browserLog).toEqual([]);
    expect(log).toEqual(["resetIdentity", "enableRecovery"]);
  });

  test("gives up on a password reset, which this app cannot ask for", async () => {
    const { client, log } = resetClientWith({ authType: uiaa });
    const { browser, log: browserLog } = browserWith();
    expect(await resetEncryption(client, browser)).toEqual({ kind: "failed" });
    expect(browserLog).toEqual([]);
    expect(log).toEqual(["resetIdentity", "cancel"]);
  });

  test("fails when the reset cannot start", async () => {
    const { client } = resetClientWith({ resetIdentityFails: true });
    expect(await resetEncryption(client, browserWith().browser)).toEqual({ kind: "failed" });
  });

  test("fails when the new key cannot be made", async () => {
    const { client } = resetClientWith({ needsApproval: false, enableRecoveryFails: true });
    expect(await resetEncryption(client, browserWith().browser)).toEqual({ kind: "failed" });
  });
});

describe("security gate screens", () => {
  test("starts on the key to show or the key to enter", () => {
    expect(firstGateScreen({ state: "showKey", recoveryKey: NEW_KEY })).toEqual({
      kind: "showKey",
      recoveryKey: NEW_KEY,
    });
    expect(firstGateScreen({ state: "enterKey" })).toEqual({ kind: "enterKey" });
  });

  test("shows the new key after a reset", () => {
    expect(gateScreenAfterReset({ kind: "reset", recoveryKey: NEW_KEY })).toEqual({
      kind: "showKey",
      recoveryKey: NEW_KEY,
    });
  });

  test("offers to try again after a cancelled or failed reset", () => {
    expect(gateScreenAfterReset({ kind: "cancelled" })).toEqual({
      kind: "resetStopped",
      reason: "cancelled",
    });
    expect(gateScreenAfterReset({ kind: "failed" })).toEqual({ kind: "resetStopped", reason: "failed" });
  });
});
