import type { ClientLike, SyncServiceLike } from "@unomed/react-native-matrix-sdk";
import { useRouter } from "expo-router";
import { createContext, type ReactNode, use, useCallback, useEffect, useRef, useState } from "react";
import {
  clearSession,
  isExpiringSoon,
  loadSession,
  persistRotatedTokens,
  refreshSession,
  signOut as revokeAndForget,
  type StoredSession,
} from "./auth";
import { type CallCenter, startCallCenter } from "./calls";
import {
  assessSecurity,
  backupExistsOnServerRaw,
  clearSecurityDone,
  isRecoveryEnabled,
  isSecurityDone,
  markSecurityDone,
  SECURITY_READY,
  type Security,
} from "./e2ee";
import { readEnv } from "./env";
import { UnauthorizedError } from "./http";
import { appStrings } from "./i18n";
import { type MatrixHandle, purgeMatrixStores, startMatrix } from "./matrix";
import {
  notificationPermissionUndecided,
  notifyMissedCall,
  requestNotificationPermission,
  setupNotifications,
  watchNotificationTaps,
} from "./notifications";
import { clearNseCredentials, nseCredentialsOf, publishNseCredentials, refreshNseAccessToken } from "./nse";
import { pendingRingCalls } from "./pending-calls";
import { forgetMessagePusher, registerMessagePusher } from "./pusher";
import { publishVoipToken, startVoipRings } from "./pushkit";
import { SecurityGate } from "./SecurityGate";
import { SignIn } from "./SignIn";
import { ConnectionErrorView, LaunchView } from "./screens/launch";
import { NotificationsPrimerView } from "./screens/notifications-primer";
import { endSession, type Identity, setDeviceName, whoami } from "./session";

const t = appStrings();

setupNotifications();

const LOGOUT_ERROR_NAME = "TokenRefreshLogoutError";

type Session = {
  client: ClientLike;
  sync: SyncServiceLike;
  homeserver: string;
  identity: Identity;
  center: CallCenter | null;
  registerCallDismiss: (roomId: string, dismiss: () => void) => () => void;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

export const useSession = (): Session => {
  const value = use(SessionContext);
  if (!value) throw new Error("session not ready");
  return value;
};

type Credentials =
  | { kind: "stored"; session: StoredSession }
  | { kind: "env"; homeserver: string; token: string };

type Connected = {
  handle: MatrixHandle;
  homeserver: string;
  identity: Identity;
};

type Phase =
  | { kind: "loading" }
  | { kind: "signedOut" }
  | { kind: "connecting"; credentials: Credentials }
  | { kind: "ready"; connected: Connected; security: Security }
  | { kind: "error"; credentials: Credentials };

const DEVICE_DISPLAY_NAME = "Kazimo";

const credentialsOf = (stored: StoredSession | null): Credentials | null => {
  if (stored) return { kind: "stored", session: stored };
  const env = readEnv();
  return env ? { kind: "env", homeserver: env.homeserver, token: env.token } : null;
};

const open = async (
  homeserver: string,
  token: string,
  stored: StoredSession | null,
  onAuthError: () => void,
): Promise<Connected> => {
  const identity = await whoami(homeserver, token);
  if (identity.deviceId)
    void setDeviceName(homeserver, token, identity.deviceId, DEVICE_DISPLAY_NAME).catch(() => undefined);
  const backupOnServer = await backupExistsOnServerRaw(homeserver, token).catch(() => true);
  const deviceId = identity.deviceId || (stored?.deviceId ?? "");
  const handle = await startMatrix(
    {
      homeserver,
      accessToken: token,
      refreshToken: stored?.refreshToken ?? undefined,
      oidcClientId: stored?.clientId,
      userId: identity.userId,
      deviceId,
    },
    {
      bootstrapIdentity: !backupOnServer,
      watchers: {
        onRotation: (rotated) => {
          void persistRotatedTokens(rotated).catch(() => undefined);
          void refreshNseAccessToken(rotated.accessToken).catch(() => undefined);
        },
        onAuthError,
      },
    },
  );
  await publishNseCredentials(
    nseCredentialsOf(
      {
        homeserver,
        userId: identity.userId,
        deviceId,
        accessToken: handle.client.session().accessToken,
      },
      handle.paths,
      t,
    ),
  ).catch(() => undefined);
  return { handle, homeserver, identity };
};

const connect = async (credentials: Credentials, onAuthError: () => void): Promise<Connected> => {
  if (credentials.kind === "env") return open(credentials.homeserver, credentials.token, null, onAuthError);
  const stored = credentials.session;
  const fresh = isExpiringSoon(stored, Date.now()) ? await refreshSession(stored) : stored;
  return open(fresh.homeserver, fresh.accessToken, fresh, onAuthError).catch(async (error) => {
    if (!(error instanceof UnauthorizedError) || !fresh.refreshToken) throw error;
    const refreshed = await refreshSession(fresh);
    return open(refreshed.homeserver, refreshed.accessToken, refreshed, onAuthError);
  });
};

type Primer = "checking" | "ask" | "settled";

export function SessionProvider({
  children,
  frameName,
}: {
  children: ReactNode;
  frameName?: (client: ClientLike) => Promise<string | null>;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [center, setCenter] = useState<CallCenter | null>(null);
  const [securityDismissed, setSecurityDismissed] = useState(false);
  const [tappedRoomId, setTappedRoomId] = useState<string | null>(null);
  const [answeredRoomId, setAnsweredRoomId] = useState<string | null>(null);
  const [primer, setPrimer] = useState<Primer>("checking");
  const [primerName, setPrimerName] = useState<string | null>(null);
  const dismissers = useRef(new Map<string, () => void>());
  const activeHandle = useRef<MatrixHandle | null>(null);

  const registerCallDismiss = useCallback((roomId: string, dismiss: () => void) => {
    dismissers.current.set(roomId, dismiss);
    return () => {
      if (dismissers.current.get(roomId) === dismiss) dismissers.current.delete(roomId);
    };
  }, []);

  const abandonSession = useCallback(() => {
    const handle = activeHandle.current;
    activeHandle.current = null;
    void (handle ? endSession(handle) : Promise.resolve())
      .catch(() => undefined)
      .then(() => purgeMatrixStores())
      .catch(() => undefined);
    void clearSession().catch(() => undefined);
    void clearSecurityDone().catch(() => undefined);
    void clearNseCredentials().catch(() => undefined);
    forgetMessagePusher();
    setSecurityDismissed(false);
    setPrimer("checking");
    setPhase({ kind: "signedOut" });
  }, []);

  const finishSecurity = useCallback((completed: boolean) => {
    if (completed) void markSecurityDone().catch(() => undefined);
    setSecurityDismissed(true);
  }, []);

  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    void startVoipRings(pendingRingCalls)
      .then((off) => {
        if (cancelled) off();
        else stop = off;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadSession()
      .catch(() => null)
      .then((stored) => {
        if (cancelled) return;
        const credentials = credentialsOf(stored);
        setPhase(credentials ? { kind: "connecting", credentials } : { kind: "signedOut" });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const credentials = phase.kind === "connecting" ? phase.credentials : null;

  useEffect(() => {
    if (!credentials) return;
    let cancelled = false;
    (async () => {
      try {
        const connected = await connect(credentials, abandonSession);
        if (cancelled) {
          await endSession(connected.handle).catch(() => undefined);
          return;
        }
        const alreadyDone = await isSecurityDone().catch(() => false);
        const recovered = alreadyDone
          ? await isRecoveryEnabled(connected.handle.client).catch(() => true)
          : false;
        const security = recovered
          ? SECURITY_READY
          : await assessSecurity(connected.handle.client).catch(() => SECURITY_READY);
        if (cancelled) {
          await endSession(connected.handle).catch(() => undefined);
          return;
        }
        activeHandle.current = connected.handle;
        setPhase({ kind: "ready", connected, security });
      } catch (error) {
        if (cancelled) return;
        if (error instanceof Error && error.name === LOGOUT_ERROR_NAME) {
          await clearSession().catch(() => undefined);
          setPhase({ kind: "signedOut" });
          return;
        }
        console.log("[session] connection failed", error instanceof Error ? error.message : String(error));
        setPhase({ kind: "error", credentials });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [credentials, abandonSession]);

  const handle = phase.kind === "ready" ? phase.connected.handle : null;
  const client = handle?.client ?? null;
  const deviceId = phase.kind === "ready" ? phase.connected.identity.deviceId : "";
  const homeserver = phase.kind === "ready" ? phase.connected.homeserver : "";
  const routable = phase.kind === "ready" && (phase.security.state === "ready" || securityDismissed);

  const signOut = useCallback(async () => {
    if (handle) await endSession(handle).catch(() => undefined);
    activeHandle.current = null;
    const stored = await loadSession().catch(() => null);
    if (stored) await revokeAndForget(stored).catch(() => undefined);
    await purgeMatrixStores().catch(() => undefined);
    await clearSecurityDone().catch(() => undefined);
    await clearNseCredentials().catch(() => undefined);
    forgetMessagePusher();
    setSecurityDismissed(false);
    setPrimer("checking");
    setPhase({ kind: "signedOut" });
  }, [handle]);

  useEffect(() => {
    if (!client || !deviceId) return;
    void publishVoipToken(client, deviceId).catch((error) =>
      console.error("voip token publish failed", error),
    );
  }, [client, deviceId]);

  useEffect(() => {
    if (!routable || primer !== "checking") return;
    let cancelled = false;
    void notificationPermissionUndecided()
      .catch(() => false)
      .then((undecided) => {
        if (!cancelled) setPrimer(undecided ? "ask" : "settled");
      });
    return () => {
      cancelled = true;
    };
  }, [routable, primer]);

  useEffect(() => {
    if (primer !== "ask" || !client || !frameName) return;
    let cancelled = false;
    void frameName(client)
      .catch(() => null)
      .then((name) => {
        if (!cancelled) setPrimerName(name);
      });
    return () => {
      cancelled = true;
    };
  }, [primer, client, frameName]);

  const answerPrimer = useCallback((allow: boolean) => {
    setPrimer("settled");
    if (allow) void requestNotificationPermission().catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!routable || !client || !homeserver) return;
    void registerMessagePusher(client, homeserver, DEVICE_DISPLAY_NAME, t).catch((error) =>
      console.error("message pusher failed", error),
    );
  }, [routable, client, homeserver]);

  useEffect(() => watchNotificationTaps(setTappedRoomId), []);

  useEffect(() => {
    if (!routable || !tappedRoomId) return;
    setTappedRoomId(null);
    router.push({ pathname: "/chat/[roomId]", params: { roomId: tappedRoomId } });
  }, [routable, tappedRoomId, router]);

  useEffect(() => {
    if (!routable || !answeredRoomId) return;
    setAnsweredRoomId(null);
    router.push({ pathname: "/call/[roomId]", params: { roomId: answeredRoomId } });
  }, [routable, answeredRoomId, router]);

  useEffect(() => {
    if (!client) return;
    let started: CallCenter | null = null;
    let cancelled = false;
    void startCallCenter(
      client,
      {
        onAnswer: (incoming) => setAnsweredRoomId(incoming.roomId),
        onRemoteEnd: (roomId) => dismissers.current.get(roomId)?.(),
        onMissed: (missed) => {
          void notifyMissedCall(t, missed);
        },
      },
      t,
      pendingRingCalls,
    ).then((instance) => {
      if (cancelled) {
        instance.stop();
        return;
      }
      started = instance;
      setCenter(instance);
    });
    return () => {
      cancelled = true;
      started?.stop();
      setCenter(null);
    };
  }, [client]);

  if (phase.kind === "loading" || phase.kind === "connecting") return <LaunchView />;
  if (phase.kind === "signedOut") {
    return (
      <SignIn
        onSignedIn={(session) => setPhase({ kind: "connecting", credentials: { kind: "stored", session } })}
      />
    );
  }
  if (phase.kind === "error") {
    const retry = phase.credentials;
    return (
      <ConnectionErrorView
        onRetry={() => setPhase({ kind: "connecting", credentials: retry })}
        onSignOut={abandonSession}
      />
    );
  }
  if (phase.security.state !== "ready" && !securityDismissed) {
    return (
      <SecurityGate client={phase.connected.handle.client} prompt={phase.security} onDone={finishSecurity} />
    );
  }
  if (primer === "checking") return <LaunchView />;
  if (primer === "ask") {
    return (
      <NotificationsPrimerView
        frameName={primerName}
        onContinue={() => answerPrimer(true)}
        onLater={() => answerPrimer(false)}
      />
    );
  }

  return (
    <SessionContext
      value={{
        client: phase.connected.handle.client,
        sync: phase.connected.handle.sync,
        homeserver: phase.connected.homeserver,
        identity: phase.connected.identity,
        center,
        registerCallDismiss,
        signOut,
      }}
    >
      {children}
    </SessionContext>
  );
}
