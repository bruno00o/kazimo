import { DEVICE_ID_ENTROPY_BYTES, deviceIdFrom } from "@kazimo/shared";
import type { ClientSessionDelegate, Session as SdkSession } from "@unomed/react-native-matrix-sdk";
import {
  AuthRequest,
  CodeChallengeMethod,
  type DiscoveryDocument,
  exchangeCodeAsync,
  makeRedirectUri,
  ResponseType,
  refreshAsync,
  revokeAsync,
  TokenError,
  type TokenResponse,
  TokenTypeHint,
} from "expo-auth-session";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { readOidcClientId } from "./env";
import { AdminAuthorizationCancelled, AdminAuthorizationRefused } from "./mas-admin";
import { whoami } from "./session";

export type AuthMetadata = {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  revocation_endpoint: string;
  registration_endpoint: string;
};

export class TokenRefreshLogoutError extends Error {
  constructor(cause?: Error) {
    super(cause?.message ?? "");
    this.name = "TokenRefreshLogoutError";
  }
}

export type StoredSession = {
  homeserver: string;
  issuer: string;
  tokenEndpoint: string;
  revocationEndpoint: string;
  clientId: string;
  deviceId: string;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number | null;
};

export type SecretStore = {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<void>;
  remove: (key: string) => Promise<void>;
};

export type SessionStore = {
  load: () => Promise<StoredSession | null>;
  save: (session: StoredSession) => Promise<void>;
  clear: () => Promise<void>;
};

export class SignInCancelledError extends Error {
  constructor() {
    super("sign in cancelled");
  }
}

export const CLIENT_URI = "https://bruno00o.github.io/kazimo";
export const OAUTH_SCHEME = "io.github.bruno00o.kazimo";
const REDIRECT_PATH = "oidc/callback";
const NATIVE_REDIRECT_URI = `${OAUTH_SCHEME}:/${REDIRECT_PATH}`;
export const REDIRECT_URI = makeRedirectUri({
  native: NATIVE_REDIRECT_URI,
  scheme: OAUTH_SCHEME,
  path: REDIRECT_PATH,
});

const CLIENT_METADATA = {
  client_name: "Kazimo",
  client_uri: CLIENT_URI,
  application_type: "native",
  redirect_uris: [REDIRECT_URI],
  response_types: ["code"],
  grant_types: ["authorization_code", "refresh_token"],
  token_endpoint_auth_method: "none",
};
const MATRIX_API_SCOPE = "urn:matrix:client:api:*";
const MATRIX_DEVICE_SCOPE_PREFIX = "urn:matrix:client:device:";
const SESSION_KEY = "kazimo.session";
const LEGACY_DEVICE_ID_KEY = "kazimo.device";
export const MAS_ADMIN_SCOPE = "urn:mas:admin";
const ADMIN_REFUSAL_CODES = new Set(["access_denied", "admin-scope-not-allowed", "invalid_scope"]);
const SECONDS_TO_MS = 1000;
export const EXPIRY_MARGIN_MS = 60 * SECONDS_TO_MS;
const AUTH_METADATA_PATHS = [
  "/_matrix/client/v1/auth_metadata",
  "/_matrix/client/unstable/org.matrix.msc2965/auth_metadata",
];
const AUTH_ISSUER_PATH = "/_matrix/client/unstable/org.matrix.msc2965/auth_issuer";
const OPENID_CONFIGURATION_PATH = "/.well-known/openid-configuration";

export const normalizeHomeserver = (input: string): string => {
  const trimmed = input.trim().replace(/\/+$/, "");
  if (!trimmed) throw new Error("homeserver missing");
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const hasString = (record: Record<string, unknown>, key: string): boolean => typeof record[key] === "string";

const listIncludes = (record: Record<string, unknown>, key: string, value: string): boolean => {
  const list = record[key];
  return Array.isArray(list) && list.includes(value);
};

const REQUIRED_METADATA_STRINGS = [
  "issuer",
  "authorization_endpoint",
  "token_endpoint",
  "revocation_endpoint",
  "registration_endpoint",
];

export const validateAuthMetadata = (value: unknown): value is AuthMetadata =>
  isRecord(value) &&
  REQUIRED_METADATA_STRINGS.every((key) => hasString(value, key)) &&
  listIncludes(value, "response_types_supported", "code") &&
  listIncludes(value, "code_challenge_methods_supported", "S256");

export const authMetadataOf = (json: unknown): AuthMetadata => {
  if (!validateAuthMetadata(json)) throw new Error("auth metadata invalid");
  return json;
};

export const discoveryDocumentOf = (metadata: AuthMetadata): DiscoveryDocument => ({
  authorizationEndpoint: metadata.authorization_endpoint,
  tokenEndpoint: metadata.token_endpoint,
  revocationEndpoint: metadata.revocation_endpoint,
  registrationEndpoint: metadata.registration_endpoint,
});

export const generateScope = (deviceId: string): string =>
  `${MATRIX_API_SCOPE} ${MATRIX_DEVICE_SCOPE_PREFIX}${deviceId}`;

export const scopesFor = (deviceId: string): string[] => generateScope(deviceId).split(" ");

export { deviceIdFrom };

export type TokenGrant = Pick<TokenResponse, "accessToken" | "refreshToken" | "expiresIn"> & {
  issuedAt?: number;
};

export const expiresAtOf = (
  tokens: Pick<TokenGrant, "expiresIn" | "issuedAt">,
  receivedAtMs: number,
): number | null => {
  if (tokens.expiresIn === undefined) return null;
  const issuedAtMs = tokens.issuedAt ? tokens.issuedAt * SECONDS_TO_MS : receivedAtMs;
  return issuedAtMs + tokens.expiresIn * SECONDS_TO_MS;
};

export const withTokens = (
  session: StoredSession,
  tokens: TokenGrant,
  receivedAtMs: number,
): StoredSession => ({
  ...session,
  accessToken: tokens.accessToken,
  refreshToken: tokens.refreshToken ?? session.refreshToken,
  expiresAt: expiresAtOf(tokens, receivedAtMs),
});

export const isExpiringSoon = (session: Pick<StoredSession, "expiresAt">, nowMs: number): boolean =>
  session.expiresAt !== null && session.expiresAt - nowMs < EXPIRY_MARGIN_MS;

export const oauthSessionDataOf = (clientId: string): string => JSON.stringify({ client_id: clientId });

export type RotatedTokens = { accessToken: string; refreshToken: string | null };

export const sessionDelegateOf = (
  initial: SdkSession,
  onRotation: (tokens: RotatedTokens) => void,
): ClientSessionDelegate => {
  let current = initial;
  return {
    retrieveSessionFromKeychain: () => current,
    saveSessionInKeychain: (session) => {
      current = session;
      onRotation({ accessToken: session.accessToken, refreshToken: session.refreshToken ?? null });
    },
  };
};

export const singleFlight = <A, T>(run: (argument: A) => Promise<T>): ((argument: A) => Promise<T>) => {
  let pending: Promise<T> | null = null;
  return (argument) => {
    if (pending) return pending;
    const started = run(argument).finally(() => {
      if (pending === started) pending = null;
    });
    pending = started;
    return started;
  };
};

export const sequential = (): ((task: () => Promise<void>) => Promise<void>) => {
  let tail: Promise<void> = Promise.resolve();
  return (task) => {
    const next = tail.then(task, task);
    tail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };
};

const isStoredSession = (value: unknown): value is StoredSession => {
  if (!isRecord(value)) return false;
  const strings = [
    "homeserver",
    "issuer",
    "tokenEndpoint",
    "revocationEndpoint",
    "clientId",
    "deviceId",
    "accessToken",
  ];
  return (
    strings.every((key) => hasString(value, key)) &&
    (value.refreshToken === null || typeof value.refreshToken === "string") &&
    (value.expiresAt === null || typeof value.expiresAt === "number")
  );
};

export const sessionStoreOf = (store: SecretStore): SessionStore => ({
  load: async () => {
    const raw = await store.get(SESSION_KEY);
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return isStoredSession(parsed) ? parsed : null;
    } catch {
      return null;
    }
  },
  save: (session) => store.set(SESSION_KEY, JSON.stringify(session)),
  clear: () => store.remove(SESSION_KEY),
});

const keychainOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

const secureStore: SecretStore = {
  get: (key) => SecureStore.getItemAsync(key, keychainOptions),
  set: (key, value) => SecureStore.setItemAsync(key, value, keychainOptions),
  remove: (key) => SecureStore.deleteItemAsync(key, keychainOptions),
};

const sessions = sessionStoreOf(secureStore);
const writes = sequential();

export const loadSession = (): Promise<StoredSession | null> => sessions.load();
export const saveSession = (session: StoredSession): Promise<void> => writes(() => sessions.save(session));
export const clearSession = (): Promise<void> => writes(() => sessions.clear());

export const persistRotatedTokens = (tokens: RotatedTokens): Promise<void> =>
  writes(async () => {
    const stored = await sessions.load();
    if (!stored) return;
    const grant = { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken ?? undefined };
    await sessions.save(withTokens(stored, grant, Date.now()));
  });

const fetchJson = async (url: string): Promise<unknown | null> => {
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) return null;
  return res.json();
};

const issuerOf = (body: unknown): string | null => {
  if (!isRecord(body)) return null;
  return typeof body.issuer === "string" ? body.issuer : null;
};

export const discoverAuth = async (homeserver: string): Promise<AuthMetadata> => {
  for (const path of AUTH_METADATA_PATHS) {
    const metadata = await fetchJson(`${homeserver}${path}`);
    if (metadata) return authMetadataOf(metadata);
  }
  const issuer = issuerOf(await fetchJson(`${homeserver}${AUTH_ISSUER_PATH}`));
  if (!issuer) throw new Error("homeserver does not offer OAuth 2.0 sign in");
  const configuration = await fetchJson(`${issuer.replace(/\/+$/, "")}${OPENID_CONFIGURATION_PATH}`);
  if (!configuration) throw new Error("issuer configuration unreachable");
  return authMetadataOf(configuration);
};

export const registerClient = async (metadata: AuthMetadata): Promise<string> => {
  const response = await fetch(metadata.registration_endpoint, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(CLIENT_METADATA),
  });
  if (!response.ok) throw new Error("client registration failed");
  const body: unknown = await response.json();
  if (!isRecord(body) || typeof body.client_id !== "string") {
    throw new Error("client registration invalid");
  }
  return body.client_id;
};

const clientIdFor = (metadata: AuthMetadata): Promise<string> => {
  const configured = readOidcClientId();
  return configured ? Promise.resolve(configured) : registerClient(metadata);
};

export const freshDeviceId = (): string =>
  deviceIdFrom(Crypto.getRandomValues(new Uint8Array(DEVICE_ID_ENTROPY_BYTES)));

export const signIn = async (homeserverInput: string): Promise<StoredSession> => {
  const homeserver = normalizeHomeserver(homeserverInput);
  const metadata = await discoverAuth(homeserver);
  const discovery = discoveryDocumentOf(metadata);
  const clientId = await clientIdFor(metadata);
  const deviceId = freshDeviceId();
  await secureStore.remove(LEGACY_DEVICE_ID_KEY).catch(() => undefined);
  const request = new AuthRequest({
    clientId,
    redirectUri: REDIRECT_URI,
    scopes: scopesFor(deviceId),
    responseType: ResponseType.Code,
    codeChallengeMethod: CodeChallengeMethod.S256,
    usePKCE: true,
  });
  const result = await request.promptAsync(discovery, { preferEphemeralSession: true });
  if (result.type === "error") throw result.error ?? new Error(result.errorCode ?? "authorization failed");
  if (result.type !== "success") throw new SignInCancelledError();
  const code = result.params.code;
  if (!code) throw new Error("authorization code missing");
  if (!request.codeVerifier) throw new Error("PKCE verifier missing");
  const tokens = await exchangeCodeAsync(
    { clientId, code, redirectUri: REDIRECT_URI, extraParams: { code_verifier: request.codeVerifier } },
    discovery,
  );
  const session = withTokens(
    {
      homeserver,
      issuer: metadata.issuer,
      tokenEndpoint: metadata.token_endpoint,
      revocationEndpoint: metadata.revocation_endpoint,
      clientId,
      deviceId,
      accessToken: "",
      refreshToken: null,
      expiresAt: null,
    },
    tokens,
    Date.now(),
  );
  const identity = await whoami(homeserver, session.accessToken);
  const confirmed = { ...session, deviceId: identity.deviceId || deviceId };
  await saveSession(confirmed);
  return confirmed;
};

const rotateTokens = async (session: StoredSession): Promise<StoredSession> => {
  if (!session.refreshToken) throw new TokenRefreshLogoutError(new Error("no refresh token"));
  try {
    const tokens = await refreshAsync(
      { clientId: session.clientId, refreshToken: session.refreshToken },
      { tokenEndpoint: session.tokenEndpoint },
    );
    const refreshed = withTokens(session, tokens, Date.now());
    await saveSession(refreshed);
    return refreshed;
  } catch (error) {
    if (error instanceof TokenError) throw new TokenRefreshLogoutError(error);
    throw error;
  }
};

export const refreshSession = singleFlight(rotateTokens);

export const signOut = async (session: StoredSession): Promise<void> => {
  const token = session.refreshToken ?? session.accessToken;
  const hint = session.refreshToken ? TokenTypeHint.RefreshToken : TokenTypeHint.AccessToken;
  await revokeAsync(
    { clientId: session.clientId, token, tokenTypeHint: hint },
    { revocationEndpoint: session.revocationEndpoint },
  ).catch(() => undefined);
  await clearSession();
};

export type AdminGrant = { issuer: string; accessToken: string; revoke: () => Promise<void> };

export const isAdminRefusal = (code: string | undefined): boolean =>
  code !== undefined && ADMIN_REFUSAL_CODES.has(code);

export const authorizeAdmin = async (homeserver: string): Promise<AdminGrant> => {
  const metadata = await discoverAuth(normalizeHomeserver(homeserver));
  const discovery = discoveryDocumentOf(metadata);
  const stored = await loadSession().catch(() => null);
  const clientId = stored?.issuer === metadata.issuer ? stored.clientId : await clientIdFor(metadata);
  const request = new AuthRequest({
    clientId,
    redirectUri: REDIRECT_URI,
    scopes: [MAS_ADMIN_SCOPE],
    responseType: ResponseType.Code,
    codeChallengeMethod: CodeChallengeMethod.S256,
    usePKCE: true,
  });
  const result = await request.promptAsync(discovery, { preferEphemeralSession: true });
  if (result.type === "error") {
    const code = result.params.error ?? result.errorCode ?? undefined;
    if (isAdminRefusal(code)) throw new AdminAuthorizationRefused();
    throw result.error ?? new Error(code ?? "authorization failed");
  }
  if (result.type !== "success") throw new AdminAuthorizationCancelled();
  const code = result.params.code;
  if (!code) throw new Error("authorization code missing");
  if (!request.codeVerifier) throw new Error("PKCE verifier missing");
  const tokens = await exchangeCodeAsync(
    {
      clientId,
      code,
      redirectUri: REDIRECT_URI,
      extraParams: { code_verifier: request.codeVerifier },
    },
    discovery,
  );
  const revoke = async () => {
    const pending = [{ token: tokens.accessToken, tokenTypeHint: TokenTypeHint.AccessToken }];
    if (tokens.refreshToken)
      pending.push({ token: tokens.refreshToken, tokenTypeHint: TokenTypeHint.RefreshToken });
    await Promise.all(
      pending.map((entry) =>
        revokeAsync({ clientId, ...entry }, { revocationEndpoint: metadata.revocation_endpoint }).catch(
          () => undefined,
        ),
      ),
    );
  };
  return { issuer: metadata.issuer, accessToken: tokens.accessToken, revoke };
};
