import { mkdir, open, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { FRAME_LANGUAGES, type FrameBootstrap } from "@kazimo/shared";
import { Context, Effect, Layer, Schema } from "effect";
import { daemonConfig, type MatrixIdentity } from "./config";

const IDENTITY_FILE = "identity.json";
const OWNER_ONLY = 0o600;
const OWNER_ONLY_DIR = 0o700;
const NOT_FOUND = "ENOENT";

export const StoredIdentity = Schema.Struct({
  v: Schema.Literal(1),
  homeserverUrl: Schema.String,
  userId: Schema.String,
  deviceId: Schema.String,
  accessToken: Schema.String,
  recoveryPassphrase: Schema.String,
  bootstrap: Schema.NullOr(
    Schema.Struct({
      adminUserId: Schema.String,
      lang: Schema.NullOr(Schema.Literals(FRAME_LANGUAGES)),
    }),
  ),
});

export type StoredIdentity = typeof StoredIdentity.Type;

const decodeStoredIdentity = Schema.decodeUnknownEffect(Schema.fromJsonString(StoredIdentity));

export class IdentityWriteError extends Schema.TaggedError<IdentityWriteError>()("IdentityWriteError", {
  cause: Schema.Defect(),
}) {}

export class IdentityReadError extends Schema.TaggedError<IdentityReadError>()("IdentityReadError", {
  cause: Schema.Defect(),
}) {}

export const identityPathIn = (stateDir: string) => `${stateDir}/${IDENTITY_FILE}`;

const isMissing = (cause: unknown) =>
  typeof cause === "object" && cause !== null && (cause as { code?: unknown }).code === NOT_FOUND;

export const readIdentity = Effect.fn("readIdentity")(function* (path: string) {
  const raw = yield* Effect.tryPromise({
    try: () => Bun.file(path).text(),
    catch: (cause) => new IdentityReadError({ cause }),
  }).pipe(
    Effect.catchTag("IdentityReadError", (error) =>
      isMissing(error.cause) ? Effect.succeed(null) : Effect.fail(error),
    ),
  );
  if (raw === null) return null;
  return yield* decodeStoredIdentity(raw).pipe(
    Effect.catch(() =>
      Effect.gen(function* () {
        const aside = `${path}.invalid-${Date.now()}`;
        yield* Effect.logWarning(`identity file unreadable, moved to ${aside}`);
        yield* Effect.promise(() => rename(path, aside).catch(() => undefined));
        return null;
      }),
    ),
  );
});

const atomicWrite = async (path: string, contents: string) => {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true, mode: OWNER_ONLY_DIR });
  const temporary = `${path}.tmp-${process.pid}`;
  const handle = await open(temporary, "w", OWNER_ONLY);
  try {
    await handle.writeFile(contents, "utf8");
    await handle.chmod(OWNER_ONLY);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(temporary, path);
  const folder = await open(directory, "r");
  try {
    await folder.sync();
  } finally {
    await folder.close();
  }
};

export const writeIdentity = Effect.fn("writeIdentity")(function* (path: string, identity: StoredIdentity) {
  yield* Effect.tryPromise({
    try: () => atomicWrite(path, `${JSON.stringify(identity, null, 2)}\n`),
    catch: (cause) => new IdentityWriteError({ cause }),
  });
});

export const clearIdentity = Effect.fn("clearIdentity")(function* (path: string) {
  yield* Effect.tryPromise({
    try: () => rm(path, { force: true }),
    catch: (cause) => new IdentityWriteError({ cause }),
  });
});

export type IdentitySource = "env" | "file";

export interface ResolvedIdentity extends MatrixIdentity {
  readonly source: IdentitySource;
  readonly bootstrap: FrameBootstrap | null;
}

export const resolveIdentity = (
  fromEnv: MatrixIdentity | null,
  stored: StoredIdentity | null,
): ResolvedIdentity | null => {
  if (fromEnv) return { ...fromEnv, source: "env", bootstrap: null };
  if (!stored) return null;
  return {
    source: "file",
    homeserverUrl: stored.homeserverUrl,
    userId: stored.userId,
    deviceId: stored.deviceId,
    accessToken: stored.accessToken,
    recoveryPassphrase: stored.recoveryPassphrase,
    bootstrap: stored.bootstrap,
  };
};

export interface FrameIdentityApi {
  readonly current: () => ResolvedIdentity | null;
  readonly adopt: (identity: StoredIdentity) => Effect.Effect<void, IdentityWriteError>;
  readonly finishBootstrap: () => Effect.Effect<void, IdentityWriteError>;
  readonly onChange: (listener: (identity: ResolvedIdentity | null) => void) => void;
}

export class FrameIdentity extends Context.Service<FrameIdentity, FrameIdentityApi>()(
  "kazimo/kazimod/FrameIdentity",
) {
  static readonly layer = Layer.effect(
    FrameIdentity,
    Effect.gen(function* () {
      const config = yield* daemonConfig;
      const path = identityPathIn(config.stateDir);
      let stored = config.matrix ? null : yield* readIdentity(path);
      let current = resolveIdentity(config.matrix, stored);
      const listeners = new Set<(identity: ResolvedIdentity | null) => void>();

      const publish = () => {
        current = resolveIdentity(config.matrix, stored);
        for (const listener of listeners) listener(current);
      };

      const adopt = Effect.fn("FrameIdentity.adopt")(function* (identity: StoredIdentity) {
        yield* writeIdentity(path, identity);
        stored = identity;
        publish();
      });

      const finishBootstrap = Effect.fn("FrameIdentity.finishBootstrap")(function* () {
        if (!stored?.bootstrap) return;
        const finished: StoredIdentity = { ...stored, bootstrap: null };
        yield* writeIdentity(path, finished);
        stored = finished;
        publish();
      });

      yield* Effect.log(
        current
          ? `matrix identity from ${current.source}: ${current.userId}`
          : "no matrix identity: waiting for enrollment",
      );

      return FrameIdentity.of({
        current: () => current,
        adopt,
        finishBootstrap,
        onChange: (listener) => {
          listeners.add(listener);
        },
      });
    }),
  );
}
