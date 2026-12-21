import {
  confirmMatches,
  ENROLL_HELLO_PATH,
  ENROLL_PATH,
  ENROLL_VERSION,
  type EnrollEnvelope,
  type EnrollHello,
  type EnrollQr,
  type EnrollResponse,
  enrollHelloOf,
  enrollResponseOf,
  type FrameLanguage,
  sealEnrollment,
} from "@kazimo/shared";
import type { FrameLink } from "./frame";
import {
  AdminAuthorizationCancelled,
  AdminAuthorizationRefused,
  type FrameSession,
  frameUsername,
  type MasAdmin,
  MasAdminError,
  type MasUser,
  masAdmin,
  offersAdminApi,
  versionSupportsFrames,
} from "./mas-admin";

export type EnrollStage = "finding" | "authorizing" | "creating" | "sending" | "connecting";

export type EnrollFailure =
  | "lan-unreachable"
  | "already-enrolled"
  | "no-admin-api"
  | "server-too-old"
  | "not-allowed"
  | "cancelled"
  | "frame-offline"
  | "failed";

export type EnrollOutcome =
  | { ok: true; frameUserId: string; link: FrameLink | null }
  | { ok: false; failure: EnrollFailure };

export type EnrollChoice = { name: string; lang: FrameLanguage | null };

export type AdminGrantLike = { issuer: string; accessToken: string; revoke: () => Promise<void> };

export type EnrollDeps = {
  fetcher: typeof fetch;
  issuer: string;
  homeserver: string;
  serverName: string;
  adminUserId: string;
  authorize: () => Promise<AdminGrantLike>;
  randomBytes: (length: number) => Uint8Array;
  waitForInvite: (frameUserId: string, timeoutMs: number) => Promise<FrameLink | null>;
  sleep?: (ms: number) => Promise<void>;
  admin?: (grant: AdminGrantLike) => MasAdmin;
};

const HELLO_TIMEOUT_MS = 4000;
const HELLO_ATTEMPTS = 3;
const HELLO_RETRY_MS = 1500;
const ENROLL_TIMEOUT_MS = 20_000;
const UNCERTAIN_INVITE_WAIT_MS = 60_000;
const INVITE_WAIT_MS = 90_000;
const USERNAME_ATTEMPTS = 3;
const USERNAME_ENTROPY_BYTES = 16;
const SESSION_NAME_PREFIX = "Kazimo frame";

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

const failed = (failure: EnrollFailure): EnrollOutcome => ({ ok: false, failure });

const withTimeout = async (fetcher: typeof fetch, url: string, init: RequestInit, ms: number) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetcher(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

export const lanHello = async (
  fetcher: typeof fetch,
  address: string,
  timeoutMs = HELLO_TIMEOUT_MS,
): Promise<EnrollHello | null> => {
  const response = await withTimeout(fetcher, `http://${address}${ENROLL_HELLO_PATH}`, {}, timeoutMs).catch(
    () => null,
  );
  if (!response?.ok) return null;
  return enrollHelloOf(await response.json().catch(() => null));
};

export const lanEnroll = async (
  fetcher: typeof fetch,
  address: string,
  envelope: EnrollEnvelope,
): Promise<EnrollResponse | null> => {
  const response = await withTimeout(
    fetcher,
    `http://${address}${ENROLL_PATH}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(envelope) },
    ENROLL_TIMEOUT_MS,
  ).catch(() => null);
  if (!response?.ok) return null;
  return enrollResponseOf(await response.json().catch(() => null));
};

export const findFrame = async (
  qr: EnrollQr,
  fetcher: typeof fetch,
  sleep: (ms: number) => Promise<void> = defaultSleep,
): Promise<{ address: string; hello: EnrollHello } | null> => {
  for (let attempt = 0; attempt < HELLO_ATTEMPTS; attempt += 1) {
    for (const address of qr.addresses) {
      const hello = await lanHello(fetcher, address);
      if (hello && hello.v === ENROLL_VERSION && hello.d === qr.deviceId) return { address, hello };
    }
    if (attempt < HELLO_ATTEMPTS - 1) await sleep(HELLO_RETRY_MS);
  }
  return null;
};

const createFrameUser = async (admin: MasAdmin, name: string, randomBytes: EnrollDeps["randomBytes"]) => {
  for (let attempt = 0; attempt < USERNAME_ATTEMPTS; attempt += 1) {
    try {
      return await admin.createUser(frameUsername(randomBytes(USERNAME_ENTROPY_BYTES)), name);
    } catch (error) {
      if (!(error instanceof MasAdminError && error.failure === "conflict")) throw error;
    }
  }
  throw new MasAdminError("conflict", 409);
};

const compensate = async (admin: MasAdmin, user: MasUser, session: FrameSession | null) => {
  if (session) await admin.revokeSession(session.sessionId).catch(() => undefined);
  await admin.deactivateUser(user.id).catch(() => undefined);
};

type Delivery = "enrolled" | "frame-offline" | "already-enrolled" | "rejected" | "uncertain";

const deliveryOf = (verified: boolean, response: EnrollResponse | null): Delivery => {
  if (!response) return "uncertain";
  if (response.status === "rejected") return "rejected";
  if (!verified) return "uncertain";
  if (response.status === "enrolled") return "enrolled";
  if (response.status === "unreachable") return "frame-offline";
  return "already-enrolled";
};

export const runEnrollment = async (
  qr: EnrollQr,
  choice: EnrollChoice,
  deps: EnrollDeps,
  onStage: (stage: EnrollStage) => void = () => {},
): Promise<EnrollOutcome> => {
  const sleep = deps.sleep ?? defaultSleep;
  onStage("finding");
  const found = await findFrame(qr, deps.fetcher, sleep);
  if (!found) return failed("lan-unreachable");
  if (found.hello.enrolled) return failed("already-enrolled");
  if (!(await offersAdminApi(deps.issuer, deps.fetcher))) return failed("no-admin-api");

  onStage("authorizing");
  let grant: AdminGrantLike;
  try {
    grant = await deps.authorize();
  } catch (error) {
    if (error instanceof AdminAuthorizationCancelled) return failed("cancelled");
    if (error instanceof AdminAuthorizationRefused) return failed("not-allowed");
    return failed("failed");
  }

  let frameUserId: string | null = null;
  let link: FrameLink | null = null;
  try {
    const admin = (deps.admin ?? ((given) => masAdmin(given.issuer, given.accessToken, deps.fetcher)))(grant);
    onStage("creating");
    const version = await admin.version().catch((error: unknown) => {
      if (error instanceof MasAdminError && error.failure === "forbidden") throw error;
      return null;
    });
    if (!versionSupportsFrames(version)) return failed("server-too-old");
    const user = await createFrameUser(admin, choice.name, deps.randomBytes);
    const userId = `@${user.username}:${deps.serverName}`;
    let session: FrameSession | null = null;
    try {
      session = await admin.issueFrameSession(user.id, qr.deviceId, `${SESSION_NAME_PREFIX} ${qr.deviceId}`);
    } catch (error) {
      await compensate(admin, user, null);
      throw error;
    }

    onStage("sending");
    const { envelope, context } = sealEnrollment(qr, {
      v: ENROLL_VERSION,
      homeserver: deps.homeserver,
      userId,
      deviceId: qr.deviceId,
      accessToken: session.accessToken,
      adminUserId: deps.adminUserId,
      lang: choice.lang,
    });
    const response = await lanEnroll(deps.fetcher, found.address, envelope);
    const delivery = deliveryOf(response !== null && confirmMatches(context, response, userId), response);

    if (delivery === "uncertain") {
      onStage("connecting");
      link = await deps.waitForInvite(userId, UNCERTAIN_INVITE_WAIT_MS);
      if (!link) {
        await compensate(admin, user, session);
        return failed("failed");
      }
    } else if (delivery !== "enrolled") {
      await compensate(admin, user, session);
      if (delivery === "frame-offline") return failed("frame-offline");
      if (delivery === "already-enrolled") return failed("already-enrolled");
      return failed("failed");
    }
    frameUserId = userId;
  } catch (error) {
    if (error instanceof MasAdminError && error.failure === "forbidden") return failed("not-allowed");
    if (error instanceof MasAdminError && error.failure === "missing") return failed("no-admin-api");
    return failed("failed");
  } finally {
    await grant.revoke().catch(() => undefined);
  }

  if (!frameUserId) return failed("failed");
  if (!link) {
    onStage("connecting");
    link = await deps.waitForInvite(frameUserId, INVITE_WAIT_MS).catch(() => null);
  }
  return { ok: true, frameUserId, link };
};
