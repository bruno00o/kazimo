import { describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { RING_PATH, type RingErrorResponse, type RingResponse, type RingResult } from "@kazimo/shared";
import { outcomeOf } from "./apns";
import { createAuthenticator } from "./auth";
import { createRateLimiter } from "./limit";
import { createLogGate } from "./log";
import { MAX_NOTIFY_BODY_BYTES, NOTIFY_PATH } from "./notify";
import { createRingServer, handleRing, type RingHandlerDeps } from "./server";

const deviceToken = "c".repeat(64);
const deploymentToken = "a-deployment-secret";

const body = {
  callee: { deviceTokens: [deviceToken] },
  caller: { name: "Vovo" },
  roomId: "!room:kazimo.dev",
  callId: "11111111-2222-3333-4444-555555555555",
};

const delivered: RingResult[] = [{ index: 0, ok: true, status: 200, reason: null, stale: false }];

const makeDeps = async (over: Partial<RingHandlerDeps> = {}): Promise<RingHandlerDeps> => ({
  auth: await createAuthenticator([{ deploymentId: "lisboa", token: deploymentToken }]),
  limiter: createRateLimiter(2),
  refusals: createLogGate(),
  pusher: { push: async () => delivered },
  lifetimeSeconds: 60,
  now: () => 1_700_000_000_000,
  onLog: () => {},
  ...over,
});

const ringRequest = (payload: unknown, token: string | null = deploymentToken) =>
  new Request(`http://gateway${RING_PATH}`, {
    method: "POST",
    headers: token ? { authorization: `Bearer ${token}`, "content-type": "application/json" } : {},
    body: JSON.stringify(payload),
  });

describe("handleRing", () => {
  test("pushes an authorised ring and reports every device", async () => {
    const response = await handleRing(ringRequest(body), await makeDeps());
    expect(response.status).toBe(200);
    const result = (await response.json()) as RingResponse;
    expect(result.callId).toBe(body.callId);
    expect(result.results).toEqual(delivered);
  });

  test("hands the expiry computed from the lifetime to the pusher", async () => {
    let seen = 0;
    await handleRing(
      ringRequest(body),
      await makeDeps({
        pusher: {
          push: async (_request, expiresAt) => {
            seen = expiresAt;
            return delivered;
          },
        },
      }),
    );
    expect(seen).toBe(1_700_000_060);
  });

  test("refuses an unknown or missing deployment token", async () => {
    const deps = await makeDeps();
    expect((await handleRing(ringRequest(body, "wrong"), deps)).status).toBe(401);
    expect((await handleRing(ringRequest(body, null), deps)).status).toBe(401);
  });

  test("journals refused tokens without the token, and once however many come", async () => {
    const lines: string[] = [];
    const deps = await makeDeps({ onLog: (line) => lines.push(line) });
    for (let attempt = 0; attempt < 50; attempt += 1) {
      await handleRing(ringRequest(body, "a-wrong-secret"), deps);
    }
    expect(lines).toEqual(["rings refused without a known deployment token: 1"]);
  });

  test("names the field it refused, in the answer and in the journal", async () => {
    const lines: string[] = [];
    const deps = await makeDeps({ onLog: (line) => lines.push(line) });
    for (const [payload, field] of [
      ["ring", "body"],
      [{ ...body, callee: { deviceTokens: ["short"] } }, "callee.deviceTokens"],
      [{ ...body, caller: { name: " " } }, "caller.name"],
      [{ ...body, roomId: "not-a-room" }, "roomId"],
      [{ ...body, callId: "short" }, "callId"],
    ] as const) {
      const response = await handleRing(ringRequest(payload), deps);
      expect(await response.json()).toEqual({ error: "invalid_request", field });
      expect(lines.at(-1)).toBe(`rejected a malformed ring from lisboa: ${field}`);
    }
  });

  test("spends no rate on a ring apple could not take, so the frame can try again", async () => {
    for (const status of [0, 503]) {
      const results = [{ index: 0, ok: false, status, reason: null, stale: false }];
      const deps = await makeDeps({
        limiter: createRateLimiter(1),
        pusher: { push: async () => results },
      });
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const response = await handleRing(ringRequest(body), deps);
        expect(response.status).toBe(200);
        expect(((await response.json()) as RingResponse).results).toEqual(results);
      }
    }
  });

  test("spends the rate on a ring apple refused, or a frame could try tokens at will", async () => {
    const deps = await makeDeps({
      limiter: createRateLimiter(1),
      pusher: { push: async () => [{ index: 0, ...outcomeOf(400, '{"reason":"BadDeviceToken"}') }] },
    });
    expect((await handleRing(ringRequest(body), deps)).status).toBe(200);
    expect((await handleRing(ringRequest(body), deps)).status).toBe(429);
  });

  test("keeps every phone when the gateway is set up wrong, and says so in the journal", async () => {
    const lines: string[] = [];
    const refused = { index: 0, ...outcomeOf(400, '{"reason":"BadDeviceToken"}') };
    const deps = await makeDeps({
      pusher: { push: async () => [refused] },
      onLog: (line) => lines.push(line),
    });
    const response = await handleRing(ringRequest(body), deps);
    expect(response.status).toBe(200);
    expect(((await response.json()) as RingResponse).results[0]?.stale).toBe(false);
    expect(lines.join()).toContain("apple answered 400 BadDeviceToken, check the gateway settings");
  });

  test("never reaches apns without a valid body", async () => {
    let pushed = false;
    const deps = await makeDeps({
      pusher: {
        push: async () => {
          pushed = true;
          return delivered;
        },
      },
    });
    const bad = await handleRing(ringRequest({ ...body, roomId: "not-a-room" }), deps);
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as RingErrorResponse).error).toBe("invalid_request");
    expect(
      (await handleRing(ringRequest({ ...body, callee: { deviceTokens: ["short"] } }), deps)).status,
    ).toBe(400);
    expect(pushed).toBe(false);
  });

  test("stops a compromised frame at the rate limit", async () => {
    const deps = await makeDeps({ limiter: createRateLimiter(1) });
    expect((await handleRing(ringRequest(body), deps)).status).toBe(200);
    const limited = await handleRing(ringRequest(body), deps);
    expect(limited.status).toBe(429);
    expect(((await limited.json()) as RingErrorResponse).error).toBe("rate_limited");
  });

  test("counts the rate limit after authentication, never before", async () => {
    const deps = await makeDeps({ limiter: createRateLimiter(1) });
    expect((await handleRing(ringRequest(body, "wrong"), deps)).status).toBe(401);
    expect((await handleRing(ringRequest(body), deps)).status).toBe(200);
  });

  test("answers push_unavailable when the signing key cannot be used", async () => {
    const deps = await makeDeps({
      pusher: {
        push: async () => {
          throw new Error("key unusable");
        },
      },
    });
    const response = await handleRing(ringRequest(body), deps);
    expect(response.status).toBe(503);
    expect(((await response.json()) as RingErrorResponse).error).toBe("push_unavailable");
  });

  test("refuses a body too large to be a ring", async () => {
    const request = new Request(`http://gateway${RING_PATH}`, {
      method: "POST",
      headers: { authorization: `Bearer ${deploymentToken}`, "content-length": "99999" },
      body: JSON.stringify(body),
    });
    expect((await handleRing(request, await makeDeps())).status).toBe(400);
  });
});

describe("createRingServer", () => {
  test("stops reading a body too large to be a notification, even when no length is announced", async () => {
    let pushed = 0;
    const apns = Bun.serve({
      port: 0,
      fetch: () => {
        pushed += 1;
        return new Response("");
      },
    });
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const server = await createRingServer({
      port: 0,
      keyId: "KEYID12345",
      teamId: "TEAMID6789",
      bundleId: "dev.kazimo.family",
      apnsHost: `http://localhost:${apns.port}`,
      privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }) as string,
      deployments: [{ deploymentId: "lisboa", token: deploymentToken }],
      ringsPerMinute: 6,
      lifetimeSeconds: 60,
      notifiesPerMinute: 60,
      messageLifetimeSeconds: 60,
    });
    const notification = JSON.stringify({
      notification: {
        event_id: "$anEvent",
        room_id: "!room:kazimo.dev",
        content: { body: "x".repeat(MAX_NOTIFY_BODY_BYTES) },
        devices: [{ app_id: "dev.kazimo.family", pushkey: deviceToken }],
      },
    });
    const chunked = new ReadableStream({
      start: (controller) => {
        controller.enqueue(new TextEncoder().encode(notification));
        controller.close();
      },
    });
    const response = await fetch(`http://localhost:${server.port}${NOTIFY_PATH}`, {
      method: "POST",
      body: chunked,
    });
    expect(response.status).toBe(413);
    expect(pushed).toBe(0);
    await server.stop(true);
    await apns.stop(true);
  });
});
