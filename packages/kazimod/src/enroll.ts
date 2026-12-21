import { networkInterfaces } from "node:os";
import {
  DEVICE_ID_ENTROPY_BYTES,
  deviceIdFrom,
  ENROLL_BODY_MAX_BYTES,
  ENROLL_HELLO_PATH,
  ENROLL_MAX_FAILURES,
  ENROLL_PATH,
  ENROLL_QR_LIFETIME_MS,
  ENROLL_SECRET_BYTES,
  ENROLL_VERSION,
  type EnrollHello,
  type EnrollmentPayload,
  type EnrollResponse,
  type EnrollStatus,
  enrollConfirm,
  enrollEnvelopeOf,
  enrollQrPayload,
  generateKeyPair,
  type HpkeContext,
  type HpkeKeyPair,
  isPrivateIpv4,
  openEnrollment,
  toBase64Url,
} from "@kazimo/shared";
import { Context, Effect, Layer, Schema } from "effect";
import { daemonConfig } from "./config";
import { FrameIdentity, type StoredIdentity } from "./identity";

const RECOVERY_PASSPHRASE_BYTES = 32;
const WHOAMI_TIMEOUT_MS = 10_000;
const ROTATION_CHECK_MS = 15_000;
const GRACE_AFTER_ENROLLED_MS = 60_000;
const ADDRESS_FAMILY = "IPv4";

export type WhoamiVerdict = "ok" | "unreachable" | "mismatch";

export interface EnrollDeskDeps {
  readonly addresses: () => string[];
  readonly now: () => number;
  readonly randomBytes: (length: number) => Uint8Array;
  readonly keyPair: () => HpkeKeyPair;
  readonly verify: (payload: EnrollmentPayload) => Promise<WhoamiVerdict>;
  readonly adopt: (identity: StoredIdentity) => Promise<void>;
  readonly log: (message: string) => void;
}

interface EnrollSession {
  readonly keyPair: HpkeKeyPair;
  readonly secret: Uint8Array;
  readonly deviceId: string;
  readonly createdAt: number;
  failures: number;
}

export interface EnrollDesk {
  readonly qr: () => string;
  readonly hello: () => EnrollHello;
  readonly enroll: (body: unknown) => Promise<EnrollResponse>;
  readonly tick: () => void;
  readonly enrolled: () => boolean;
  readonly onChange: (listener: () => void) => void;
}

export const storedIdentityOf = (payload: EnrollmentPayload, recoveryPassphrase: string): StoredIdentity => ({
  v: 1,
  homeserverUrl: payload.homeserver,
  userId: payload.userId,
  deviceId: payload.deviceId,
  accessToken: payload.accessToken,
  recoveryPassphrase,
  bootstrap: { adminUserId: payload.adminUserId, lang: payload.lang },
});

export const createEnrollDesk = (deps: EnrollDeskDeps): EnrollDesk => {
  const listeners = new Set<() => void>();
  const freshSession = (): EnrollSession => ({
    keyPair: deps.keyPair(),
    secret: deps.randomBytes(ENROLL_SECRET_BYTES),
    deviceId: deviceIdFrom(deps.randomBytes(DEVICE_ID_ENTROPY_BYTES)),
    createdAt: deps.now(),
    failures: 0,
  });
  let session = freshSession();
  let addresses = deps.addresses();
  let enrolledUserId: string | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const notify = () => {
    for (const listener of listeners) listener();
  };

  const rotate = (reason: string) => {
    session = freshSession();
    deps.log(`enrollment code renewed: ${reason}`);
    notify();
  };

  const respond = (context: HpkeContext | null, status: EnrollStatus, userId: string): EnrollResponse => ({
    status,
    confirm: context ? enrollConfirm(context, status, userId) : null,
  });

  const reject = (): EnrollResponse => {
    session.failures += 1;
    if (session.failures >= ENROLL_MAX_FAILURES) rotate(`${ENROLL_MAX_FAILURES} failed attempts`);
    return { status: "rejected", confirm: null };
  };

  const handle = async (body: unknown): Promise<EnrollResponse> => {
    const envelope = enrollEnvelopeOf(body);
    if (!envelope) return reject();
    const opened = openEnrollment(session.keyPair, session.secret, session.deviceId, envelope);
    if (!opened.ok) return enrolledUserId ? { status: "already-enrolled", confirm: null } : reject();
    const { payload, context } = opened;
    if (enrolledUserId) return respond(context, "already-enrolled", payload.userId);
    const verdict = await deps.verify(payload).catch((): WhoamiVerdict => "unreachable");
    if (verdict === "mismatch") {
      deps.log(`enrollment refused: the token does not belong to ${payload.userId}`);
      return reject();
    }
    if (verdict === "unreachable") {
      deps.log(`enrollment held: ${payload.homeserver} did not accept the token`);
      return respond(context, "unreachable", payload.userId);
    }
    await deps.adopt(storedIdentityOf(payload, toBase64Url(deps.randomBytes(RECOVERY_PASSPHRASE_BYTES))));
    enrolledUserId = payload.userId;
    deps.log(`enrolled as ${payload.userId}`);
    notify();
    return respond(context, "enrolled", payload.userId);
  };

  return {
    qr: () =>
      enrollQrPayload({
        deviceId: session.deviceId,
        publicKey: session.keyPair.publicKey,
        secret: session.secret,
        addresses,
      }),
    hello: () => ({ v: ENROLL_VERSION, d: session.deviceId, enrolled: enrolledUserId !== null }),
    enroll: (body) => {
      const next = queue.then(() => handle(body));
      queue = next.catch(() => undefined);
      return next;
    },
    tick: () => {
      if (enrolledUserId) return;
      const seen = deps.addresses();
      if (seen.join() !== addresses.join()) {
        addresses = seen;
        notify();
      }
      if (deps.now() - session.createdAt >= ENROLL_QR_LIFETIME_MS) rotate("code expired");
    },
    enrolled: () => enrolledUserId !== null,
    onChange: (listener) => {
      listeners.add(listener);
    },
  };
};

type InterfaceTable = ReturnType<typeof networkInterfaces>;

export const lanAddresses = (interfaces: InterfaceTable, port: number): string[] =>
  Object.values(interfaces)
    .flatMap((entries) => entries ?? [])
    .filter((entry) => entry.family === ADDRESS_FAMILY && !entry.internal && isPrivateIpv4(entry.address))
    .map((entry) => `${entry.address}:${port}`)
    .sort();

export const verifyWithWhoami = async (
  payload: EnrollmentPayload,
  fetcher: typeof fetch = fetch,
): Promise<WhoamiVerdict> => {
  const response = await fetcher(`${payload.homeserver}/_matrix/client/v3/account/whoami`, {
    headers: { authorization: `Bearer ${payload.accessToken}` },
    signal: AbortSignal.timeout(WHOAMI_TIMEOUT_MS),
  });
  if (!response.ok) return "unreachable";
  const body = (await response.json().catch(() => null)) as { user_id?: unknown; device_id?: unknown } | null;
  return body?.user_id === payload.userId && body.device_id === payload.deviceId ? "ok" : "mismatch";
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export const enrollRequestHandler =
  (desk: EnrollDesk) =>
  async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    if (path === ENROLL_HELLO_PATH && request.method === "GET") return json(desk.hello());
    if (path !== ENROLL_PATH) return json({ error: "not found" }, 404);
    if (request.method !== "POST") return json({ error: "method not allowed" }, 405);
    const body = await request.json().catch(() => null);
    try {
      return json(await desk.enroll(body));
    } catch {
      return json({ error: "enrollment failed" }, 500);
    }
  };

export class EnrollServerError extends Schema.TaggedError<EnrollServerError>()("EnrollServerError", {
  cause: Schema.Defect(),
}) {}

export interface EnrollmentApi {
  readonly qr: () => string | null;
  readonly onChange: (listener: () => void) => void;
}

const log = (message: string) => console.log(`[kazimod] ${new Date().toISOString()} ${message}`);

export class Enrollment extends Context.Service<Enrollment, EnrollmentApi>()("kazimo/kazimod/Enrollment") {
  static readonly layer = Layer.effect(
    Enrollment,
    Effect.gen(function* () {
      const config = yield* daemonConfig;
      const identity = yield* FrameIdentity;
      if (identity.current()) return Enrollment.of({ qr: () => null, onChange: () => {} });

      const desk = createEnrollDesk({
        addresses: () => lanAddresses(networkInterfaces(), config.enrollPort),
        now: Date.now,
        randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
        keyPair: generateKeyPair,
        verify: (payload) => verifyWithWhoami(payload),
        adopt: (stored) => Effect.runPromise(identity.adopt(stored)),
        log,
      });

      const server = yield* Effect.acquireRelease(
        Effect.try({
          try: () =>
            Bun.serve({
              hostname: "0.0.0.0",
              port: config.enrollPort,
              maxRequestBodySize: ENROLL_BODY_MAX_BYTES,
              fetch: enrollRequestHandler(desk),
            }),
          catch: (cause) => new EnrollServerError({ cause }),
        }),
        (running) => Effect.promise(() => running.stop(true)),
      );

      desk.onChange(() => {
        if (!desk.enrolled()) return;
        setTimeout(() => {
          void server.stop(true);
          log("enrollment port closed");
        }, GRACE_AFTER_ENROLLED_MS);
      });

      yield* Effect.forkScoped(
        Effect.sync(() => desk.tick()).pipe(Effect.delay(ROTATION_CHECK_MS), Effect.forever),
      );

      yield* Effect.log(`enrollment open on port ${server.port}`);

      return Enrollment.of({
        qr: () => (desk.enrolled() ? null : desk.qr()),
        onChange: desk.onChange,
      });
    }),
  );
}
