import {
  RING_PATH,
  type RingErrorCode,
  type RingErrorResponse,
  type RingRequestField,
  type RingResponse,
  readRingRequest,
} from "@kazimo/shared";
import {
  apnsTopic,
  createPusher,
  deliverySummary,
  type Outcome,
  type Pusher,
  transportFor,
  UNREACHABLE_STATUS,
} from "./apns";
import { type Authenticator, createAuthenticator } from "./auth";
import type { GatewayConfig } from "./config";
import { createJwtProvider, importSigningKey } from "./jwt";
import { createRateLimiter, type RateLimiter } from "./limit";
import { createLogGate, type LogGate, log } from "./log";
import { createMessagePusher } from "./message";
import { handleNotify, MAX_NOTIFY_BODY_BYTES, NOTIFY_PATH, type NotifyHandlerDeps } from "./notify";

const MAX_BODY_BYTES = 4096;

export interface RingHandlerDeps {
  auth: Authenticator;
  limiter: RateLimiter;
  refusals: LogGate;
  pusher: Pusher;
  lifetimeSeconds: number;
  now?: () => number;
  onLog?: (message: string) => void;
}

const fail = (status: number, error: RingErrorCode, field?: RingRequestField): Response =>
  Response.json({ error, field } satisfies RingErrorResponse, { status });

const tooLarge = (request: Request): boolean => {
  const declared = Number(request.headers.get("content-length") ?? "0");
  return Number.isFinite(declared) && declared > MAX_BODY_BYTES;
};

const appleWasDown = ({ status }: Outcome): boolean => status === UNREACHABLE_STATUS || status >= 500;

export const handleRing = async (request: Request, deps: RingHandlerDeps): Promise<Response> => {
  const now = deps.now ?? Date.now;
  const write = deps.onLog ?? log;
  const deploymentId = await deps.auth.deploymentOf(request.headers.get("authorization"));
  if (!deploymentId) {
    const refused = deps.refusals.countToReport(now());
    if (refused > 0) write(`rings refused without a known deployment token: ${refused}`);
    return fail(401, "unauthorized");
  }
  const refuse = (field: RingRequestField): Response => {
    write(`rejected a malformed ring from ${deploymentId}: ${field}`);
    return fail(400, "invalid_request", field);
  };
  if (tooLarge(request)) return refuse("body");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return refuse("body");
  }
  const { request: ring, refused } = readRingRequest(body);
  if (!ring) return refuse(refused);
  const at = now();
  if (!deps.limiter.allow(deploymentId, at)) {
    write(`rate limited ${deploymentId}`);
    return fail(429, "rate_limited");
  }

  let results: RingResponse["results"];
  try {
    results = await deps.pusher.push(ring, Math.floor(at / 1000) + deps.lifetimeSeconds);
  } catch (error) {
    write(`push unavailable for ${deploymentId}: ${error instanceof Error ? error.message : "unknown"}`);
    deps.limiter.release(deploymentId, at);
    return fail(503, "push_unavailable");
  }

  write(`ring ${ring.callId} from ${deploymentId}: ${deliverySummary(results)}`);
  if (results.every(appleWasDown)) deps.limiter.release(deploymentId, at);
  return Response.json({ callId: ring.callId, results } satisfies RingResponse);
};

export const createRingServer = async (config: GatewayConfig) => {
  const key = await importSigningKey(config.privateKeyPem);
  const jwt = createJwtProvider(key, config.keyId, config.teamId);
  const transport = transportFor(config.apnsHost);
  const ringDeps: RingHandlerDeps = {
    auth: await createAuthenticator(config.deployments),
    limiter: createRateLimiter(config.ringsPerMinute),
    refusals: createLogGate(),
    pusher: createPusher({
      host: config.apnsHost,
      topic: apnsTopic(config.bundleId),
      jwt,
      transport,
    }),
    lifetimeSeconds: config.lifetimeSeconds,
  };
  const notifyDeps: NotifyHandlerDeps = {
    appId: config.bundleId,
    pusher: createMessagePusher({
      host: config.apnsHost,
      topic: config.bundleId,
      jwt,
      transport,
    }),
    limiter: createRateLimiter(config.notifiesPerMinute),
    refusals: createLogGate(),
    lifetimeSeconds: config.messageLifetimeSeconds,
  };

  return Bun.serve({
    port: config.port,
    maxRequestBodySize: MAX_NOTIFY_BODY_BYTES,
    routes: {
      "/health": new Response("ok"),
      [RING_PATH]: {
        POST: (request: Request) => handleRing(request, ringDeps),
      },
      [NOTIFY_PATH]: {
        POST: (request: Request) => handleNotify(request, notifyDeps),
      },
    },
    fetch: () => new Response("not found", { status: 404 }),
  });
};
