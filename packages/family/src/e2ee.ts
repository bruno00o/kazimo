import type {
  BackupState,
  ClientLike,
  CrossSigningResetAuthType,
  IdentityResetHandleLike,
  RecoveryState,
} from "@unomed/react-native-matrix-sdk";
import { asRecord, innerOf, stringOrNull, tagOf } from "./profile";

export type SecurityState = "ready" | "showKey" | "enterKey";

export type Security = { state: "ready" } | { state: "showKey"; recoveryKey: string } | { state: "enterKey" };

export type SecurityPrompt = Exclude<Security, { state: "ready" }>;

export const SECURITY_READY: Security = { state: "ready" };

const RECOVERY_UNKNOWN: RecoveryState = 0;
const RECOVERY_ENABLED: RecoveryState = 1;
const RECOVERY_DISABLED: RecoveryState = 2;
const BACKUP_ENABLED: BackupState = 4;

const RECOVERY_DRAFT_KEY = "kazimo.recoveryDraft";
const BACKUP_VERSION_PATH = "/_matrix/client/v3/room_keys/version";
const NOT_FOUND = 404;
const GROUPS_PER_ROW = 4;
const APPROVAL_GRACE_MS = 4000;

const SECRET_STORAGE_ERROR = "SecretStorage";
const WRONG_KEY_SIGNS = [
  "provided string contained",
  "The decoded secret storage key has an invalid prefix",
  "The parity byte of the secret storage key",
  "The Base58 decoded key has an invalid length",
  "The MAC check for the secret storage key failed",
  "The info about the secret key could not have been found",
  "The backup decryption key does not match",
] as const;

const silentProgress = { onUpdate: () => undefined };

type SecureStoreModule = typeof import("expo-secure-store");

let pendingSecureStore: Promise<SecureStoreModule> | null = null;

const secureStore = (): Promise<SecureStoreModule> => {
  pendingSecureStore ??= import("expo-secure-store");
  return pendingSecureStore;
};

const keychainOptionsOf = (store: SecureStoreModule) => ({
  keychainAccessible: store.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
});

const NEVER_SHOWN = null;

type RecoveryDraft = string | typeof NEVER_SHOWN;

const recoveryDraftsOf = (raw: string | null): Map<string, RecoveryDraft> => {
  if (raw === null) return new Map();
  try {
    const drafts = Object.entries(asRecord(JSON.parse(raw)) ?? {});
    return new Map(drafts.map(([owner, recoveryKey]) => [owner, stringOrNull(recoveryKey)]));
  } catch {
    return new Map();
  }
};

const readRecoveryDrafts = async (): Promise<Map<string, RecoveryDraft>> => {
  const store = await secureStore();
  return recoveryDraftsOf(await store.getItemAsync(RECOVERY_DRAFT_KEY, keychainOptionsOf(store)));
};

const saveRecoveryDrafts = async (drafts: Map<string, RecoveryDraft>): Promise<void> => {
  const store = await secureStore();
  const options = keychainOptionsOf(store);
  if (drafts.size === 0) await store.deleteItemAsync(RECOVERY_DRAFT_KEY, options);
  else await store.setItemAsync(RECOVERY_DRAFT_KEY, JSON.stringify(Object.fromEntries(drafts)), options);
};

const writeRecoveryDraft = async (owner: string, draft: RecoveryDraft): Promise<void> =>
  saveRecoveryDrafts((await readRecoveryDrafts()).set(owner, draft));

export const clearRecoveryDraft = async (owner: string): Promise<void> => {
  const drafts = await readRecoveryDrafts();
  if (drafts.delete(owner)) await saveRecoveryDrafts(drafts);
};

const keepUntilConfirmed = (owner: string, recoveryKey: string): Promise<void> =>
  writeRecoveryDraft(owner, recoveryKey).catch(() => clearRecoveryDraft(owner));

export const backupExistsOnServerRaw = async (homeserver: string, accessToken: string): Promise<boolean> => {
  const base = homeserver.replace(/\/+$/, "");
  const response = await fetch(`${base}${BACKUP_VERSION_PATH}`, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
  });
  return response.status !== NOT_FOUND;
};

const showKey = (recoveryKey: string): Security => ({ state: "showKey", recoveryKey });

const stillOpens = async (client: ClientLike, recoveryKey: string): Promise<UnlockOutcome> => {
  const outcome = await recoverWith(client, recoveryKey);
  if (outcome === "mismatch") await clearRecoveryDraft(client.userId());
  return outcome;
};

export const assessSecurity = async (client: ClientLike): Promise<Security> => {
  const encryption = client.encryption();
  await encryption.waitForE2eeInitializationTasks();
  const recovery = encryption.recoveryState();
  const draft = (await readRecoveryDrafts()).get(client.userId());
  if (recovery === RECOVERY_UNKNOWN) return draft ? showKey(draft) : SECURITY_READY;

  const neverShown = draft === NEVER_SHOWN && (await encryption.isLastDevice());
  if (recovery === RECOVERY_ENABLED) {
    if (draft) return (await stillOpens(client, draft)) === "mismatch" ? SECURITY_READY : showKey(draft);
    return neverShown ? showKey(await replaceUnseenKey(client)) : SECURITY_READY;
  }

  const ownsBackup =
    encryption.backupState() === BACKUP_ENABLED && (recovery === RECOVERY_DISABLED || neverShown);
  if (ownsBackup || !(await encryption.backupExistsOnServer()))
    return showKey(await createRecoveryKey(client));
  if (draft && (await stillOpens(client, draft)) === "unlocked") return showKey(draft);
  return { state: "enterKey" };
};

const createRecoveryKey = async (client: ClientLike): Promise<string> => {
  const encryption = client.encryption();
  const owner = client.userId();
  await writeRecoveryDraft(owner, NEVER_SHOWN);
  const recoveryKey = await encryption.enableRecovery(true, undefined, silentProgress);
  await keepUntilConfirmed(owner, recoveryKey);
  await encryption.waitForBackupUploadSteadyState(silentProgress).catch(() => undefined);
  return recoveryKey;
};

const replaceUnseenKey = async (client: ClientLike): Promise<string> => {
  const recoveryKey = await client.encryption().resetRecoveryKey();
  await keepUntilConfirmed(client.userId(), recoveryKey);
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
    return { kind: "reset", recoveryKey: await createRecoveryKey(client) };
  } catch {
    return { kind: "failed" };
  }
};

export type UnlockFailure = "mismatch" | "unreachable";

export type UnlockOutcome = "unlocked" | UnlockFailure;

const unlockFailureOf = (error: unknown): UnlockFailure => {
  const message = stringOrNull(innerOf(error)?.errorMessage) ?? "";
  const wrongKey =
    tagOf(error) === SECRET_STORAGE_ERROR && WRONG_KEY_SIGNS.some((sign) => message.includes(sign));
  return wrongKey ? "mismatch" : "unreachable";
};

const recoverWith = async (client: ClientLike, recoveryKey: string): Promise<UnlockOutcome> => {
  try {
    await client.encryption().recover(recoveryKey);
    return "unlocked";
  } catch (error) {
    return unlockFailureOf(error);
  }
};

const forgetUnseenKey = async (owner: string): Promise<void> => {
  if ((await readRecoveryDrafts()).get(owner) === NEVER_SHOWN) await clearRecoveryDraft(owner);
};

export const submitRecoveryKey = async (client: ClientLike, key: string): Promise<UnlockOutcome> => {
  const owner = client.userId();
  try {
    await forgetUnseenKey(owner);
  } catch {
    return "unreachable";
  }
  const outcome = await recoverWith(client, key.trim());
  if (outcome === "unlocked") await clearRecoveryDraft(owner).catch(() => undefined);
  return outcome;
};

export const recoveryKeyRows = (recoveryKey: string): string[] => {
  const groups = recoveryKey.trim().split(/\s+/).filter(Boolean);
  const rows: string[] = [];
  for (let start = 0; start < groups.length; start += GROUPS_PER_ROW) {
    rows.push(groups.slice(start, start + GROUPS_PER_ROW).join(" "));
  }
  return rows;
};
