import type {
  BackupState,
  ClientLike,
  CrossSigningResetAuthType,
  EncryptionLike,
  IdentityResetHandleLike,
  RecoveryState,
} from "@unomed/react-native-matrix-sdk";

export type SecurityState = "ready" | "showKey" | "enterKey";

export type Security = { state: "ready" } | { state: "showKey"; recoveryKey: string } | { state: "enterKey" };

export type SecurityPrompt = Exclude<Security, { state: "ready" }>;

export const SECURITY_READY: Security = { state: "ready" };

const RECOVERY_ENABLED: RecoveryState = 1;
const BACKUP_ENABLED: BackupState = 4;

const SECURITY_DONE_KEY = "kazimo.securityDone";
const SECURITY_DONE_VALUE = "1";
const BACKUP_VERSION_PATH = "/_matrix/client/v3/room_keys/version";
const NOT_FOUND = 404;
const GROUPS_PER_ROW = 4;
const APPROVAL_GRACE_MS = 4000;

const silentProgress = { onUpdate: () => undefined };

type SecureStoreModule = typeof import("expo-secure-store");

let pendingSecureStore: Promise<SecureStoreModule> | null = null;

const secureStore = (): Promise<SecureStoreModule> => {
  pendingSecureStore ??= import("expo-secure-store");
  return pendingSecureStore;
};

const keychainOptionsOf = (store: SecureStoreModule) => ({
  keychainAccessible: store.AFTER_FIRST_UNLOCK,
});

export const backupExistsOnServerRaw = async (homeserver: string, accessToken: string): Promise<boolean> => {
  const base = homeserver.replace(/\/+$/, "");
  const response = await fetch(`${base}${BACKUP_VERSION_PATH}`, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
  });
  return response.status !== NOT_FOUND;
};

export const assessSecurity = async (client: ClientLike): Promise<Security> => {
  const encryption = client.encryption();
  await encryption.waitForE2eeInitializationTasks();
  if (encryption.recoveryState() === RECOVERY_ENABLED) return SECURITY_READY;
  const holdsBackupKey = encryption.backupState() === BACKUP_ENABLED;
  if (!holdsBackupKey && (await encryption.backupExistsOnServer())) return { state: "enterKey" };
  return { state: "showKey", recoveryKey: await createRecoveryKey(encryption) };
};

const createRecoveryKey = async (encryption: EncryptionLike): Promise<string> => {
  const recoveryKey = await encryption.enableRecovery(true, undefined, silentProgress);
  await encryption.waitForBackupUploadSteadyState(silentProgress);
  return recoveryKey;
};

export type ResetOutcome =
  | { kind: "reset"; recoveryKey: string }
  | { kind: "cancelled" }
  | { kind: "failed" };

export type ApprovalBrowser = {
  open: (url: string) => Promise<void>;
  close: () => void;
  wait: (ms: number) => Promise<void>;
};

export type GateScreen =
  | { kind: "enterKey" }
  | { kind: "resetting" }
  | { kind: "resetStopped"; reason: "cancelled" | "failed" }
  | { kind: "showKey"; recoveryKey: string };

export const firstGateScreen = (prompt: SecurityPrompt): GateScreen =>
  prompt.state === "showKey" ? { kind: "showKey", recoveryKey: prompt.recoveryKey } : { kind: "enterKey" };

export const gateScreenAfterReset = (outcome: ResetOutcome): GateScreen =>
  outcome.kind === "reset"
    ? { kind: "showKey", recoveryKey: outcome.recoveryKey }
    : { kind: "resetStopped", reason: outcome.kind };

export const approvalUrlOf = (authType: CrossSigningResetAuthType): string | null =>
  "inner" in authType ? authType.inner.info.approvalUrl : null;

type Approval = "approved" | "cancelled" | "failed";

const settle = (promise: Promise<void>): Promise<boolean> =>
  promise.then(
    () => true,
    () => false,
  );

const approveReset = async (
  handle: IdentityResetHandleLike,
  url: string,
  browser: ApprovalBrowser,
): Promise<Approval> => {
  const resetting = settle(handle.reset(undefined));
  const browserClosed = settle(browser.open(url)).then(() => "closed" as const);
  const first = await Promise.race([resetting, browserClosed]);
  if (first !== "closed") {
    browser.close();
    return first ? "approved" : "failed";
  }
  const late = await Promise.race([resetting, browser.wait(APPROVAL_GRACE_MS).then(() => "late" as const)]);
  if (late !== "late") return late ? "approved" : "failed";
  await handle.cancel().catch(() => undefined);
  await resetting;
  return "cancelled";
};

export const resetEncryption = async (
  client: ClientLike,
  browser: ApprovalBrowser,
): Promise<ResetOutcome> => {
  try {
    const encryption = client.encryption();
    const handle = await encryption.resetIdentity();
    if (handle) {
      const url = approvalUrlOf(handle.authType());
      if (!url) {
        await handle.cancel().catch(() => undefined);
        return { kind: "failed" };
      }
      const approval = await approveReset(handle, url, browser);
      if (approval !== "approved") return { kind: approval };
    }
    return { kind: "reset", recoveryKey: await createRecoveryKey(encryption) };
  } catch {
    return { kind: "failed" };
  }
};

export const isRecoveryEnabled = async (client: ClientLike): Promise<boolean> => {
  const encryption = client.encryption();
  await encryption.waitForE2eeInitializationTasks();
  return encryption.recoveryState() === RECOVERY_ENABLED;
};

export const submitRecoveryKey = async (client: ClientLike, key: string): Promise<boolean> => {
  try {
    await client.encryption().recover(key.trim());
    return true;
  } catch {
    return false;
  }
};

export const recoveryKeyRows = (recoveryKey: string): string[] => {
  const groups = recoveryKey.trim().split(/\s+/).filter(Boolean);
  const rows: string[] = [];
  for (let start = 0; start < groups.length; start += GROUPS_PER_ROW) {
    rows.push(groups.slice(start, start + GROUPS_PER_ROW).join(" "));
  }
  return rows;
};

export const isSecurityDone = async (): Promise<boolean> => {
  const store = await secureStore();
  const flag = await store.getItemAsync(SECURITY_DONE_KEY, keychainOptionsOf(store));
  return flag === SECURITY_DONE_VALUE;
};

export const markSecurityDone = async (): Promise<void> => {
  const store = await secureStore();
  await store.setItemAsync(SECURITY_DONE_KEY, SECURITY_DONE_VALUE, keychainOptionsOf(store));
};

export const clearSecurityDone = async (): Promise<void> => {
  const store = await secureStore();
  await store.deleteItemAsync(SECURITY_DONE_KEY, keychainOptionsOf(store));
};
