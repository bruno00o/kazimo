import { FRAME_USERNAME_PREFIX, frameSessionScope } from "@kazimo/shared";

export type MasAdminFailure = "missing" | "forbidden" | "conflict" | "invalid" | "failed";

export class MasAdminError extends Error {
  constructor(
    readonly failure: MasAdminFailure,
    readonly status: number,
  ) {
    super(`mas admin ${failure} (${status})`);
    this.name = "MasAdminError";
  }
}

export class AdminAuthorizationCancelled extends Error {
  constructor() {
    super("admin authorization cancelled");
    this.name = "AdminAuthorizationCancelled";
  }
}

export class AdminAuthorizationRefused extends Error {
  constructor() {
    super("admin scope refused");
    this.name = "AdminAuthorizationRefused";
  }
}

export type MasUser = { id: string; username: string };

export type FrameSession = { sessionId: string; accessToken: string };

export type MasAdmin = {
  version: () => Promise<string | null>;
  createUser: (username: string, displayName: string) => Promise<MasUser>;
  issueFrameSession: (actorId: string, deviceId: string, humanName: string) => Promise<FrameSession>;
  activeSessions: (actorId: string) => Promise<string[]>;
  revokeSession: (sessionId: string) => Promise<void>;
  deactivateUser: (actorId: string) => Promise<void>;
};

type Fetcher = typeof fetch;

const SPEC_PATH = "api/spec.json";
const ADMIN_PATH = "api/admin/v1/";
const FRAME_USERNAME_SUFFIX_LENGTH = 6;
const USERNAME_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const CONFLICT = 409;
const MIN_FRAME_ENROLLMENT_VERSION = [1, 18, 0] as const;

export const adminBaseOf = (issuer: string): string => `${issuer.replace(/\/+$/, "")}/`;

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const failureOf = (status: number): MasAdminFailure => {
  if (status === UNAUTHORIZED || status === FORBIDDEN) return "forbidden";
  if (status === NOT_FOUND) return "missing";
  if (status === CONFLICT) return "conflict";
  if (status === BAD_REQUEST) return "invalid";
  return "failed";
};

export const frameUsername = (randomBytes: Uint8Array): string => {
  const largestUnbiasedByte = 256 - (256 % USERNAME_ALPHABET.length);
  let suffix = "";
  for (const byte of randomBytes) {
    if (suffix.length === FRAME_USERNAME_SUFFIX_LENGTH) break;
    if (byte < largestUnbiasedByte) suffix += USERNAME_ALPHABET[byte % USERNAME_ALPHABET.length];
  }
  if (suffix.length < FRAME_USERNAME_SUFFIX_LENGTH) throw new Error("not enough entropy for a username");
  return `${FRAME_USERNAME_PREFIX}${suffix}`;
};

export const offersAdminApi = async (issuer: string, fetcher: Fetcher = fetch): Promise<boolean> => {
  const response = await fetcher(`${adminBaseOf(issuer)}${SPEC_PATH}`, {
    headers: { Accept: "application/json" },
  }).catch(() => null);
  if (response?.status !== OK) return false;
  const spec = asRecord(await response.json().catch(() => null));
  const paths = asRecord(spec?.paths);
  return paths !== null && "/api/admin/v1/personal-sessions" in paths;
};

export const versionSupportsFrames = (version: string | null): boolean => {
  if (!version) return true;
  const parts = version.replace(/^v/i, "").split(/[.-]/).slice(0, 3).map(Number);
  for (let index = 0; index < MIN_FRAME_ENROLLMENT_VERSION.length; index += 1) {
    const part = parts[index] ?? 0;
    const minimum = MIN_FRAME_ENROLLMENT_VERSION[index] ?? 0;
    if (Number.isNaN(part)) return true;
    if (part !== minimum) return part > minimum;
  }
  return true;
};

const resourceOf = (body: unknown): { id: string; attributes: Record<string, unknown> } | null => {
  const data = asRecord(asRecord(body)?.data);
  const attributes = asRecord(data?.attributes);
  return data && typeof data.id === "string" && attributes ? { id: data.id, attributes } : null;
};

export const masAdmin = (issuer: string, accessToken: string, fetcher: Fetcher = fetch): MasAdmin => {
  const base = `${adminBaseOf(issuer)}${ADMIN_PATH}`;

  const call = async (path: string, init: { method: string; body?: unknown }, expected: number[]) => {
    const response = await fetcher(`${base}${path}`, {
      method: init.method,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
        ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    if (!expected.includes(response.status))
      throw new MasAdminError(failureOf(response.status), response.status);
    return response.status === NO_CONTENT ? null : response.json().catch(() => null);
  };

  return {
    version: async () => {
      const body = asRecord(await call("version", { method: "GET" }, [OK]));
      return typeof body?.version === "string" ? body.version : null;
    },
    createUser: async (username, displayName) => {
      const body = await call("users", { method: "POST", body: { username, displayname: displayName } }, [
        CREATED,
        OK,
      ]);
      const resource = resourceOf(body);
      if (!resource) throw new MasAdminError("failed", CREATED);
      const created = resource.attributes.username;
      return { id: resource.id, username: typeof created === "string" ? created : username };
    },
    issueFrameSession: async (actorId, deviceId, humanName) => {
      const body = await call(
        "personal-sessions",
        {
          method: "POST",
          body: { actor_user_id: actorId, human_name: humanName, scope: frameSessionScope(deviceId) },
        },
        [CREATED, OK],
      );
      const resource = resourceOf(body);
      const token = resource?.attributes.access_token;
      if (!resource || typeof token !== "string" || token.length === 0) {
        throw new MasAdminError("failed", CREATED);
      }
      return { sessionId: resource.id, accessToken: token };
    },
    activeSessions: async (actorId) => {
      const query = `filter[actor_user]=${encodeURIComponent(actorId)}&filter[status]=active`;
      const body = asRecord(await call(`personal-sessions?${query}`, { method: "GET" }, [OK]));
      const data = Array.isArray(body?.data) ? body.data : [];
      return data.flatMap((entry) => {
        const id = asRecord(entry)?.id;
        return typeof id === "string" ? [id] : [];
      });
    },
    revokeSession: async (sessionId) => {
      await call(`personal-sessions/${encodeURIComponent(sessionId)}/revoke`, { method: "POST" }, [
        OK,
        NO_CONTENT,
      ]);
    },
    deactivateUser: async (actorId) => {
      await call(
        `users/${encodeURIComponent(actorId)}/deactivate`,
        { method: "POST", body: { skip_erase: false } },
        [OK, NO_CONTENT],
      );
    },
  };
};
