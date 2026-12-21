import { afterEach, describe, expect, test } from "bun:test";
import type { ClientLike } from "@unomed/react-native-matrix-sdk";
import {
  type ApprovalBrowser,
  approvalUrlOf,
  assessSecurity,
  backupExistsOnServerRaw,
  firstGateScreen,
  gateScreenAfterReset,
  recoveryKeyRows,
  resetEncryption,
} from "./e2ee";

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

const RECOVERY_ENABLED = 1;
const RECOVERY_INCOMPLETE = 3;
const BACKUP_UNKNOWN = 0;
const BACKUP_ENABLED = 4;
const NEW_KEY = "EsTc abcd efgh";

const clientWith = (state: { recovery: number; backup: number; onServer: boolean }) => {
  const enabled: string[] = [];
  const encryption = {
    waitForE2eeInitializationTasks: async () => undefined,
    recoveryState: () => state.recovery,
    backupState: () => state.backup,
    backupExistsOnServer: async () => state.onServer,
    enableRecovery: async () => {
      enabled.push("recovery");
      return NEW_KEY;
    },
    waitForBackupUploadSteadyState: async () => undefined,
  };
  return { client: { encryption: () => encryption } as unknown as ClientLike, enabled };
};

describe("assessSecurity", () => {
  test("is ready when recovery is already enabled", async () => {
    const { client } = clientWith({ recovery: RECOVERY_ENABLED, backup: BACKUP_ENABLED, onServer: true });
    expect(await assessSecurity(client)).toEqual({ state: "ready" });
  });

  test("asks for the key when another device made the backup", async () => {
    const { client, enabled } = clientWith({
      recovery: RECOVERY_INCOMPLETE,
      backup: BACKUP_UNKNOWN,
      onServer: true,
    });
    expect(await assessSecurity(client)).toEqual({ state: "enterKey" });
    expect(enabled).toEqual([]);
  });

  test("shows a new key when this fresh device made the backup itself", async () => {
    const { client, enabled } = clientWith({
      recovery: RECOVERY_INCOMPLETE,
      backup: BACKUP_ENABLED,
      onServer: true,
    });
    expect(await assessSecurity(client)).toEqual({ state: "showKey", recoveryKey: NEW_KEY });
    expect(enabled).toEqual(["recovery"]);
  });

  test("shows a new key when no backup exists yet", async () => {
    const { client } = clientWith({ recovery: RECOVERY_INCOMPLETE, backup: BACKUP_UNKNOWN, onServer: false });
    expect(await assessSecurity(client)).toEqual({ state: "showKey", recoveryKey: NEW_KEY });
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
  return { client: { encryption: () => encryption } as unknown as ClientLike, log, approval };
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
