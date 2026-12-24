import { describe, expect, test } from "bun:test";
import { RING_PAYLOAD_VERSION, type RingRequest } from "@kazimo/shared";
import {
  apnsHeaders,
  apnsTopic,
  apnsUrl,
  createPusher,
  deliver,
  deliverySummary,
  outcomeOf,
  payloadOf,
  reasonOf,
  type Transport,
  UNREACHABLE_REASON,
  UNREACHABLE_STATUS,
} from "./apns";

const deviceToken = "a".repeat(64);
const otherToken = "b".repeat(64);

const ringRequest: RingRequest = {
  callee: { deviceTokens: [deviceToken] },
  caller: { name: "Vovo" },
  roomId: "!room:kazimo.dev",
  callId: "11111111-2222-3333-4444-555555555555",
};

const jwt = { token: async () => "signed.jwt.value" };

describe("apns request shape", () => {
  test("targets the voip topic and the device path", () => {
    expect(apnsTopic("dev.kazimo.family")).toBe("dev.kazimo.family.voip");
    expect(apnsUrl("https://api.push.apple.com", deviceToken)).toBe(
      `https://api.push.apple.com/3/device/${deviceToken}`,
    );
  });

  test("carries the headers a late ring must never survive", () => {
    const headers = apnsHeaders("jwt", "dev.kazimo.family.voip");
    expect(headers["apns-push-type"]).toBe("voip");
    expect(headers["apns-priority"]).toBe("10");
    expect(headers["apns-expiration"]).toBe("0");
    expect(headers.authorization).toBe("bearer jwt");
  });

  test("payload carries what callkit needs and nothing else", () => {
    expect(payloadOf(ringRequest, 1700000060)).toEqual({
      v: RING_PAYLOAD_VERSION,
      roomId: "!room:kazimo.dev",
      callId: "11111111-2222-3333-4444-555555555555",
      callerName: "Vovo",
      expiresAt: 1700000060,
    });
  });
});

describe("outcomeOf", () => {
  test("reads a delivery as a success", () => {
    expect(outcomeOf(200, "")).toEqual({ ok: true, status: 200, reason: null, stale: false });
  });

  test("flags a dead token so the daemon can purge it later", () => {
    expect(outcomeOf(410, '{"reason":"Unregistered"}')).toEqual({
      ok: false,
      status: 410,
      reason: "Unregistered",
      stale: true,
    });
    expect(outcomeOf(410, '{"reason":"ExpiredToken"}').stale).toBe(true);
  });

  test("keeps a phone when the gateway itself may be set up wrong", () => {
    expect(outcomeOf(400, '{"reason":"BadDeviceToken"}').stale).toBe(false);
    expect(outcomeOf(400, '{"reason":"DeviceTokenNotForTopic"}').stale).toBe(false);
  });

  test("keeps a transient failure out of the purge list", () => {
    expect(outcomeOf(429, '{"reason":"TooManyRequests"}').stale).toBe(false);
    expect(outcomeOf(500, "").reason).toBeNull();
  });

  test("survives a body apns did not write", () => {
    expect(reasonOf("<html>gateway</html>")).toBeNull();
  });
});

describe("deliverySummary", () => {
  test("says what apple answered, once per kind of failure", () => {
    const summary = deliverySummary([
      outcomeOf(200, ""),
      outcomeOf(410, '{"reason":"Unregistered"}'),
      outcomeOf(503, '{"reason":"Shutdown"}'),
      outcomeOf(503, '{"reason":"Shutdown"}'),
    ]);
    expect(summary).toBe("1/4 delivered, apple answered 410 Unregistered, apple answered 503 Shutdown");
  });

  test("points at the gateway settings when they are what apple refused", () => {
    for (const reason of ["BadDeviceToken", "DeviceTokenNotForTopic"]) {
      expect(deliverySummary([outcomeOf(400, JSON.stringify({ reason }))])).toBe(
        `0/1 delivered, apple answered 400 ${reason}, check the gateway settings`,
      );
    }
    expect(deliverySummary([outcomeOf(403, "")])).toContain("check the gateway settings");
  });
});

describe("deliver", () => {
  const init = { method: "POST", body: "{}" };
  const attemptsOf = (answers: (() => Promise<Response>)[]) => {
    const seen: unknown[] = [];
    const transport: Transport = async (_url, sent) => {
      seen.push(sent.body);
      return (answers[seen.length - 1] as () => Promise<Response>)();
    };
    return { seen, transport };
  };
  const cut = async (): Promise<Response> => {
    throw new Error("socket closed");
  };
  const answering = (status: number) => async () => new Response("", { status });

  test("tries again once when the connection breaks before an answer", async () => {
    const { seen, transport } = attemptsOf([cut, answering(200)]);
    expect((await deliver(transport, "https://apns.test", init, 1000)).ok).toBe(true);
    expect(seen).toEqual(["{}", "{}"]);
  });

  test("tries again once when apple stays silent, with a fresh delay", async () => {
    let attempts = 0;
    const transport: Transport = (_url, sent) => {
      attempts += 1;
      if (attempts === 2) return Promise.resolve(new Response("", { status: 200 }));
      return new Promise((_, reject) => {
        sent.signal?.addEventListener("abort", () => reject(sent.signal?.reason));
      });
    };
    expect((await deliver(transport, "https://apns.test", init, 20)).ok).toBe(true);
    expect(attempts).toBe(2);
  });

  test("gives up after the second silence", async () => {
    const { seen, transport } = attemptsOf([cut, cut, answering(200)]);
    expect(await deliver(transport, "https://apns.test", init, 1000)).toEqual({
      ok: false,
      status: UNREACHABLE_STATUS,
      reason: UNREACHABLE_REASON,
      stale: false,
    });
    expect(seen.length).toBe(2);
  });

  test("never repeats a push apple has answered, whatever the answer", async () => {
    for (const status of [400, 403, 410, 429, 500, 503]) {
      const { seen, transport } = attemptsOf([answering(status), answering(200)]);
      expect((await deliver(transport, "https://apns.test", init, 1000)).status).toBe(status);
      expect(seen.length).toBe(1);
    }
  });
});

describe("createPusher", () => {
  test("pushes to every device and reports each one by index", async () => {
    const seen: string[] = [];
    const pusher = createPusher({
      host: "https://apns.test",
      topic: "dev.kazimo.family.voip",
      jwt,
      transport: async (url) => {
        seen.push(url);
        return url.endsWith(otherToken)
          ? new Response('{"reason":"Unregistered"}', { status: 410 })
          : new Response("", { status: 200 });
      },
    });
    const results = await pusher.push(
      { ...ringRequest, callee: { deviceTokens: [deviceToken, otherToken] } },
      1700000060,
    );
    expect(seen.length).toBe(2);
    expect(results.map((result) => result.ok)).toEqual([true, false]);
    expect(results[1]?.stale).toBe(true);
  });

  test("reports an unreachable apns instead of throwing", async () => {
    const pusher = createPusher({
      host: "https://apns.test",
      topic: "dev.kazimo.family.voip",
      jwt,
      transport: async () => {
        throw new Error("socket closed");
      },
    });
    const results = await pusher.push(ringRequest, 1700000060);
    expect(results[0]?.status).toBe(UNREACHABLE_STATUS);
    expect(results[0]?.ok).toBe(false);
  });

  test("repeats a ring under the same call id, which callkit shows only once", async () => {
    const callIds: string[] = [];
    const pusher = createPusher({
      host: "https://apns.test",
      topic: "dev.kazimo.family.voip",
      jwt,
      transport: async (_url, init) => {
        callIds.push(JSON.parse(String(init.body)).callId);
        if (callIds.length === 1) throw new Error("socket closed");
        return new Response("", { status: 200 });
      },
    });
    expect((await pusher.push(ringRequest, 1700000060))[0]?.ok).toBe(true);
    expect(callIds).toEqual([ringRequest.callId, ringRequest.callId]);
  });

  test("sends the payload once per device with the signed jwt", async () => {
    const bodies: string[] = [];
    const authorizations: string[] = [];
    const pusher = createPusher({
      host: "https://apns.test",
      topic: "dev.kazimo.family.voip",
      jwt,
      transport: async (_url, init) => {
        bodies.push(String(init.body));
        authorizations.push((init.headers as Record<string, string>).authorization as string);
        return new Response("", { status: 200 });
      },
    });
    await pusher.push(ringRequest, 1700000060);
    expect(JSON.parse(bodies[0] as string).callerName).toBe("Vovo");
    expect(authorizations[0]).toBe("bearer signed.jwt.value");
  });
});
