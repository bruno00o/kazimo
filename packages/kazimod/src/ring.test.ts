import { describe, expect, spyOn, test } from "bun:test";
import {
  type Contact,
  type DaemonToKiosk,
  parseRingRequest,
  RING_MAX_DEVICE_TOKENS,
  type RingDevices,
  type RingRequest,
  type RingResponse,
} from "@kazimo/shared";
import type { RingConfig } from "./config";
import {
  createCallRinger,
  mergedDeviceTokens,
  postRing,
  prunedRingDevices,
  RING_GIVE_UP_MS,
  type RingDeviceBook,
  type RingTransport,
  ringContact,
  ringPlacedCall,
  ringRequestFor,
  ringSummary,
  ringUrl,
  staleTokensOf,
  systemRingTransport,
  tokensLeftToRing,
} from "./ring";

const deviceToken = "f".repeat(64);
const callId = "11111111-2222-3333-4444-555555555555";

const contact: Contact = {
  userId: "@ana:kazimo.dev",
  displayName: "Ana",
  roomId: "!dm:kazimo.dev",
};

const config: RingConfig = {
  url: "https://ring.kazimo.dev",
  token: "a-deployment-secret",
  callerName: "Vovo",
  deviceTokens: { "@ana:kazimo.dev": [deviceToken] },
};

const dynamicConfig: RingConfig = { ...config, deviceTokens: {} };
const published = "a".repeat(64);
const secondPublished = "b".repeat(64);

const onScreen = () => new AbortController().signal;

const over = (send: typeof fetch): RingTransport => ({ ...systemRingTransport, send });

type GatewayTurn = Partial<RingResponse["results"][number]>[] | number | "down";

function scriptedGateway(turns: GatewayTurn[]) {
  let clock = 0;
  const rung: RingRequest[] = [];
  const pauses: number[] = [];
  const send = (async (_url: string, init: RequestInit) => {
    const turn = turns[Math.min(rung.length, turns.length - 1)] ?? "down";
    rung.push(JSON.parse(String(init.body)) as RingRequest);
    if (turn === "down") throw new Error("Unable to connect");
    if (typeof turn === "number") return Response.json({ error: "push_unavailable" }, { status: turn });
    const results = turn.map((result, index) => ({
      index,
      ok: result.status === 200,
      status: 200,
      reason: null,
      stale: false,
      ...result,
    }));
    return Response.json({ callId, results } satisfies RingResponse);
  }) as unknown as typeof fetch;
  const transport: RingTransport = {
    send,
    wait: async (ms) => {
      pauses.push(ms);
      clock += ms;
    },
    now: () => clock,
  };
  return { rung, pauses, transport, clock: () => clock };
}

const loggedBy = async (run: () => Promise<unknown>): Promise<string> => {
  const lines: string[] = [];
  const spy = spyOn(console, "log").mockImplementation((line: string) => {
    lines.push(line);
  });
  try {
    await run();
  } finally {
    spy.mockRestore();
  }
  return lines.join("\n");
};

const silentBook = (): RingDeviceBook => ({
  tokens: () => [],
  forget: () => {},
  reportStale: () => {},
});

describe("ringRequestFor", () => {
  test("builds a request the gateway accepts", () => {
    const request = ringRequestFor(config, contact, callId);
    expect(request).not.toBeNull();
    expect(parseRingRequest(request)).toEqual(request as never);
  });

  test("names the frame as the caller, not the person being called", () => {
    expect(ringRequestFor(config, contact, callId)?.caller.name).toBe("Vovo");
  });

  test("stays silent for a contact with no device token", () => {
    expect(ringRequestFor(config, { ...contact, userId: "@joao:kazimo.dev" }, callId)).toBeNull();
    expect(ringRequestFor({ ...config, deviceTokens: {} }, contact, callId)).toBeNull();
  });

  test("rings the devices the family app published even without an env table", () => {
    const request = ringRequestFor(dynamicConfig, contact, callId, [published]);
    expect(request?.callee.deviceTokens).toEqual([published]);
    expect(parseRingRequest(request)).toEqual(request as never);
  });

  test("merges the env override with the published devices, env first, never twice", () => {
    expect(ringRequestFor(config, contact, callId, [published, deviceToken])?.callee.deviceTokens).toEqual([
      deviceToken,
      published,
    ]);
  });
});

describe("mergedDeviceTokens", () => {
  test("caps the merged list at what the gateway accepts", () => {
    const many = Array.from({ length: RING_MAX_DEVICE_TOKENS + 4 }, (_, index) =>
      index.toString(16).padStart(64, "0"),
    );
    expect(mergedDeviceTokens(dynamicConfig, contact.userId, many)).toHaveLength(RING_MAX_DEVICE_TOKENS);
  });

  test("an unknown contact has no device at all", () => {
    expect(mergedDeviceTokens(config, "@joao:kazimo.dev", [])).toEqual([]);
  });
});

describe("staleTokensOf", () => {
  test("maps the dead indexes back to the tokens that were rung", () => {
    const request = ringRequestFor(dynamicConfig, contact, callId, [published, secondPublished]);
    expect(
      staleTokensOf(request as never, {
        callId,
        results: [
          { index: 0, ok: true, status: 200, reason: null, stale: false },
          { index: 1, ok: false, status: 410, reason: "Unregistered", stale: true },
        ],
      }),
    ).toEqual([secondPublished]);
  });

  test("an index the request never had is ignored", () => {
    const request = ringRequestFor(dynamicConfig, contact, callId, [published]);
    expect(
      staleTokensOf(request as never, {
        callId,
        results: [{ index: 4, ok: false, status: 410, reason: "Unregistered", stale: true }],
      }),
    ).toEqual([]);
  });
});

describe("prunedRingDevices", () => {
  test("drops the dead token and keeps the rest", () => {
    expect(
      prunedRingDevices({ [contact.userId]: [published, secondPublished] }, contact.userId, [published]),
    ).toEqual({ [contact.userId]: [secondPublished] });
  });

  test("a contact with no device left disappears from the table", () => {
    expect(prunedRingDevices({ [contact.userId]: [published] }, contact.userId, [published])).toEqual({});
  });

  test("pruning nothing known returns the very same table", () => {
    const devices = { [contact.userId]: [published] };
    expect(prunedRingDevices(devices, contact.userId, [secondPublished])).toBe(devices);
    expect(prunedRingDevices(devices, "@joao:kazimo.dev", [published])).toBe(devices);
  });
});

describe("ringUrl", () => {
  test("appends the ring path once, trailing slash or not", () => {
    expect(ringUrl("https://ring.kazimo.dev")).toBe("https://ring.kazimo.dev/ring");
    expect(ringUrl("https://ring.kazimo.dev/")).toBe("https://ring.kazimo.dev/ring");
  });
});

describe("postRing", () => {
  test("sends the deployment token as a bearer credential", async () => {
    let seen: Request | null = null;
    const request = ringRequestFor(config, contact, callId);
    await postRing(
      config,
      request as never,
      (async (url: string, init: RequestInit) => {
        seen = new Request(url, init);
        return Response.json({ callId, results: [] } satisfies RingResponse);
      }) as unknown as typeof fetch,
    );
    expect((seen as unknown as Request).headers.get("authorization")).toStartWith("Bearer ");
    expect((seen as unknown as Request).url).toBe("https://ring.kazimo.dev/ring");
  });

  const answering = (response: () => Response) =>
    postRing(
      config,
      ringRequestFor(config, contact, callId) as never,
      (async () => response()) as unknown as typeof fetch,
    );

  test("a refusal keeps the status, the code and the field the gateway names", async () => {
    expect(
      await answering(() => Response.json({ error: "invalid_request", field: "roomId" }, { status: 400 })),
    ).toEqual({ t: "refused", why: "400 invalid_request roomId" });
    expect(await answering(() => new Response("no", { status: 401 }))).toEqual({ t: "refused", why: "401" });
  });

  test("a gateway that rang too often this minute has not refused for good", async () => {
    expect(await answering(() => Response.json({ error: "rate_limited" }, { status: 429 }))).toEqual({
      t: "failed",
      why: "429 rate_limited",
    });
  });

  test("a refusal that echoes a token back never repeats it", async () => {
    expect(await answering(() => Response.json({ error: deviceToken }, { status: 400 }))).toEqual({
      t: "refused",
      why: "400",
    });
  });

  test("a server fault, a lost connection and an answer from someone else are failures", async () => {
    expect(await answering(() => new Response("bad gateway", { status: 502 }))).toEqual({
      t: "failed",
      why: "502",
    });
    expect(
      await answering(() => {
        throw new Error("The operation timed out.");
      }),
    ).toEqual({ t: "failed", why: "The operation timed out." });
    expect((await answering(() => new Response("<html>"))).t).toBe("failed");
    expect(await answering(() => Response.json({ welcome: true }))).toEqual({
      t: "failed",
      why: "200 without results",
    });
  });

  test("waits six seconds for the gateway, which itself tries Apple twice", async () => {
    const spy = spyOn(AbortSignal, "timeout");
    try {
      await answering(() => Response.json({ callId, results: [] } satisfies RingResponse));
      expect(spy.mock.calls).toEqual([[6000]]);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("tokensLeftToRing", () => {
  const request = ringRequestFor(dynamicConfig, contact, callId, [published, secondPublished]) as RingRequest;
  const answered = (results: RingResponse["results"]) =>
    tokensLeftToRing(request, { t: "answered", response: { callId, results } });

  test("when no phone rang, those Apple did not answer for are left", () => {
    expect(
      answered([
        { index: 0, ok: false, status: 400, reason: "BadDeviceToken", stale: false },
        { index: 1, ok: false, status: 0, reason: "Unreachable", stale: false },
      ]),
    ).toEqual([secondPublished]);
    expect(answered([{ index: 0, ok: false, status: 503, reason: "Shutdown", stale: false }])).toEqual([
      published,
    ]);
    expect(answered([{ index: 0, ok: false, status: 429, reason: "TooManyRequests", stale: false }])).toEqual(
      [published],
    );
  });

  test("one phone ringing is enough", () => {
    expect(
      answered([
        { index: 0, ok: true, status: 200, reason: null, stale: false },
        { index: 1, ok: false, status: 0, reason: "Unreachable", stale: false },
      ]),
    ).toEqual([]);
  });

  test("a phone Apple refused is not rung again", () => {
    expect(
      answered([
        { index: 0, ok: false, status: 400, reason: "BadDeviceToken", stale: false },
        { index: 1, ok: false, status: 410, reason: "Unregistered", stale: true },
      ]),
    ).toEqual([]);
  });

  test("everyone is left after a failure, nobody after a refusal", () => {
    expect(tokensLeftToRing(request, { t: "failed", why: "502" })).toEqual([published, secondPublished]);
    expect(tokensLeftToRing(request, { t: "refused", why: "401 unauthorized" })).toEqual([]);
  });
});

describe("ringSummary", () => {
  test("gives the status and Apple's reason for each phone", () => {
    expect(
      ringSummary({
        callId,
        results: [
          { index: 0, ok: true, status: 200, reason: null, stale: false },
          { index: 1, ok: false, status: 410, reason: "Unregistered", stale: true },
          { index: 2, ok: false, status: 400, reason: "BadDeviceToken", stale: false },
        ],
      }),
    ).toBe(`1/3 phones rang for ${callId}: #0 200, #1 410 Unregistered dead, #2 400 BadDeviceToken`);
  });

  test("never repeats a device token", () => {
    const summary = ringSummary({
      callId,
      results: [{ index: 0, ok: false, status: 400, reason: deviceToken, stale: true }],
    });
    expect(summary).not.toContain(deviceToken);
  });
});

const gatewayAnswering = (response: RingResponse): typeof fetch =>
  (async () => Response.json(response)) as unknown as typeof fetch;

const bookOver = (devices: RingDevices) => {
  const stale: Array<{ userId: string; tokens: string[] }> = [];
  let table = devices;
  const book: RingDeviceBook = {
    tokens: (userId) => table[userId] ?? [],
    forget: (userId, tokens) => {
      table = prunedRingDevices(table, userId, tokens);
    },
    reportStale: (userId, tokens) => {
      stale.push({ userId, tokens });
    },
  };
  return { book, stale, devices: () => table };
};

describe("ringContact", () => {
  test("does nothing at all when the gateway is not configured", () => {
    expect(() => ringContact(null, contact, callId, silentBook(), onScreen())).not.toThrow();
  });

  test("forgets a dead published token and tells the screen to rewrite the event", async () => {
    const kept = bookOver({ [contact.userId]: [published, secondPublished] });
    await ringContact(
      dynamicConfig,
      contact,
      callId,
      kept.book,
      onScreen(),
      over(
        gatewayAnswering({
          callId,
          results: [
            { index: 0, ok: false, status: 410, reason: "Unregistered", stale: true },
            { index: 1, ok: true, status: 200, reason: null, stale: false },
          ],
        }),
      ),
    );
    expect(kept.devices()).toEqual({ [contact.userId]: [secondPublished] });
    expect(kept.stale).toEqual([{ userId: contact.userId, tokens: [published] }]);
  });

  test("a dead token that only the env override knows is never reported to the screen", async () => {
    const kept = bookOver({});
    await ringContact(
      config,
      contact,
      callId,
      kept.book,
      onScreen(),
      over(
        gatewayAnswering({
          callId,
          results: [{ index: 0, ok: false, status: 410, reason: "Unregistered", stale: true }],
        }),
      ),
    );
    expect(kept.devices()).toEqual({});
    expect(kept.stale).toEqual([]);
  });

  test("nothing is forgotten when every device rang", async () => {
    const kept = bookOver({ [contact.userId]: [published] });
    await ringContact(
      dynamicConfig,
      contact,
      callId,
      kept.book,
      onScreen(),
      over(
        gatewayAnswering({
          callId,
          results: [{ index: 0, ok: true, status: 200, reason: null, stale: false }],
        }),
      ),
    );
    expect(kept.devices()).toEqual({ [contact.userId]: [published] });
    expect(kept.stale).toEqual([]);
  });

  test("a token Apple calls bad stays while the gateway does not call it stale", async () => {
    const kept = bookOver({ [contact.userId]: [published] });
    const gateway = scriptedGateway([[{ status: 400, reason: "BadDeviceToken" }]]);
    await ringContact(dynamicConfig, contact, callId, kept.book, onScreen(), gateway.transport);
    expect(gateway.rung).toHaveLength(1);
    expect(kept.devices()).toEqual({ [contact.userId]: [published] });
    expect(kept.stale).toEqual([]);
  });

  test("a gateway that fails is tried again with the same call id until the phone rings", async () => {
    const kept = bookOver({ [contact.userId]: [published] });
    const gateway = scriptedGateway(["down", 503, [{ status: 200 }]]);
    await ringContact(dynamicConfig, contact, callId, kept.book, onScreen(), gateway.transport);
    expect(gateway.rung.map((request) => request.callId)).toEqual([callId, callId, callId]);
    expect(gateway.pauses).toEqual([2000, 4000]);
  });

  test("Apple staying silent behind a 200 is tried again with the same call id", async () => {
    const kept = bookOver({ [contact.userId]: [published, secondPublished] });
    const gateway = scriptedGateway([
      [
        { status: 0, reason: "Unreachable" },
        { status: 410, reason: "Unregistered", stale: true },
      ],
      [{ status: 200 }],
    ]);
    await ringContact(dynamicConfig, contact, callId, kept.book, onScreen(), gateway.transport);
    expect(gateway.rung.map((request) => request.callId)).toEqual([callId, callId]);
    expect(gateway.rung.map((request) => request.callee.deviceTokens)).toEqual([
      [published, secondPublished],
      [published],
    ]);
  });

  test("a refusal is not tried again", async () => {
    const kept = bookOver({ [contact.userId]: [published] });
    const gateway = scriptedGateway([401]);
    await ringContact(dynamicConfig, contact, callId, kept.book, onScreen(), gateway.transport);
    expect(gateway.rung).toHaveLength(1);
  });

  test("a gateway that stays down is left alone once nobody would still be waiting", async () => {
    const kept = bookOver({ [contact.userId]: [published] });
    const gateway = scriptedGateway([503]);
    await ringContact(dynamicConfig, contact, callId, kept.book, onScreen(), gateway.transport);
    expect(gateway.pauses).toEqual([2000, 4000, 8000, 16_000, 16_000, 16_000, 16_000]);
    expect(gateway.clock()).toBeLessThanOrEqual(RING_GIVE_UP_MS);
  });

  test("the attempts stop with the call", async () => {
    const kept = bookOver({ [contact.userId]: [published] });
    const call = new AbortController();
    const gateway = scriptedGateway(["down"]);
    const transport: RingTransport = {
      ...gateway.transport,
      wait: async (ms, unless) => {
        await gateway.transport.wait(ms, unless);
        if (gateway.rung.length === 2) call.abort();
      },
    };
    await ringContact(dynamicConfig, contact, callId, kept.book, call.signal, transport);
    expect(gateway.rung).toHaveLength(2);
  });

  test("the journal tells why each attempt failed and never shows a token", async () => {
    const kept = bookOver({ [contact.userId]: [published] });
    const gateway = scriptedGateway(["down", 503, [{ status: 400, reason: "BadDeviceToken" }]]);
    const journal = await loggedBy(() =>
      ringContact(dynamicConfig, contact, callId, kept.book, onScreen(), gateway.transport),
    );
    expect(journal).toContain("gateway failed: Unable to connect");
    expect(journal).toContain("gateway failed: 503 push_unavailable");
    expect(journal).toContain("#0 400 BadDeviceToken");
    expect(journal).not.toContain(published);
    expect(journal).not.toContain(config.token);
  });
});

describe("systemRingTransport", () => {
  test("a pause ends as soon as the call leaves the screen", async () => {
    const call = new AbortController();
    const paused = systemRingTransport.wait(60_000, call.signal);
    call.abort();
    expect(await Promise.race([paused.then(() => "ended"), Bun.sleep(500)])).toBe("ended");
  });
});

const screenWith = (contacts: Contact[], devices: RingDevices) => {
  const sent: DaemonToKiosk[] = [];
  let table = devices;
  return {
    sent,
    devices: () => table,
    bridge: {
      contacts: () => contacts,
      ringDevices: () => table,
      setRingDevices: (next: RingDevices) => {
        table = next;
      },
      send: (message: DaemonToKiosk) => {
        sent.push(message);
        return true;
      },
    },
  };
};

describe("ringPlacedCall", () => {
  test("rings the phones of the contact whose room the screen called", async () => {
    const other: Contact = { userId: "@joao:kazimo.dev", displayName: "Joao", roomId: "!other:kazimo.dev" };
    const screen = screenWith([other, contact], {
      [contact.userId]: [published],
      [other.userId]: [secondPublished],
    });
    const { rung, transport } = scriptedGateway([[{ status: 200 }]]);
    await ringPlacedCall(dynamicConfig, screen.bridge, contact.roomId, callId, onScreen(), transport);
    expect(rung).toHaveLength(1);
    expect(rung[0]?.callee.deviceTokens).toEqual([published]);
    expect(rung[0]?.roomId).toBe(contact.roomId);
  });

  test("rings nobody for a room that is no contact", async () => {
    const screen = screenWith([contact], { [contact.userId]: [published] });
    const { rung, transport } = scriptedGateway([[{ status: 200 }]]);
    await ringPlacedCall(
      dynamicConfig,
      screen.bridge,
      "!elsewhere:kazimo.dev",
      callId,
      onScreen(),
      transport,
    );
    expect(rung).toEqual([]);
  });

  test("drops a dead phone and has the screen rewrite the event", async () => {
    const screen = screenWith([contact], { [contact.userId]: [published] });
    const { transport } = scriptedGateway([[{ status: 410, reason: "Unregistered", stale: true }]]);
    await ringPlacedCall(dynamicConfig, screen.bridge, contact.roomId, callId, onScreen(), transport);
    expect(screen.devices()).toEqual({});
    expect(screen.sent).toEqual([{ type: "ring-stale", userId: contact.userId, tokens: [published] }]);
  });
});

describe("createCallRinger", () => {
  const settled = () => Bun.sleep(5);

  function pausedGateway() {
    const gateway = scriptedGateway(["down"]);
    const resume: (() => void)[] = [];
    const transport: RingTransport = {
      ...gateway.transport,
      wait: (_ms, unless) =>
        new Promise((resolve) => {
          resume.push(resolve);
          unless.addEventListener("abort", () => resolve(), { once: true });
        }),
    };
    return {
      rung: gateway.rung,
      transport,
      resumeAll: () => {
        for (const go of resume.splice(0)) go();
      },
    };
  }

  test("keeps ringing the placed call until it leaves the screen", async () => {
    const screen = screenWith([contact], { [contact.userId]: [published] });
    const gateway = pausedGateway();
    const ringer = createCallRinger(dynamicConfig, screen.bridge, gateway.transport);
    ringer.placed(contact.roomId);
    await settled();
    gateway.resumeAll();
    await settled();
    expect(gateway.rung).toHaveLength(2);
    expect(new Set(gateway.rung.map((request) => request.callId)).size).toBe(1);
    ringer.offScreen();
    await settled();
    gateway.resumeAll();
    await settled();
    expect(gateway.rung).toHaveLength(2);
  });

  test("stops ringing once the call is answered, and says so", async () => {
    const screen = screenWith([contact], { [contact.userId]: [published] });
    const gateway = pausedGateway();
    const ringer = createCallRinger(dynamicConfig, screen.bridge, gateway.transport);
    const journal = await loggedBy(async () => {
      ringer.placed(contact.roomId);
      ringer.changed({ active: true });
      await settled();
      gateway.resumeAll();
      await settled();
      expect(gateway.rung).toHaveLength(2);
      ringer.changed({ active: true, answered: true });
      await settled();
      gateway.resumeAll();
      await settled();
    });
    expect(gateway.rung).toHaveLength(2);
    expect(journal).toContain("the call was answered");
  });

  test("stops ringing once the page says the call is over", async () => {
    const screen = screenWith([contact], { [contact.userId]: [published] });
    const gateway = pausedGateway();
    const ringer = createCallRinger(dynamicConfig, screen.bridge, gateway.transport);
    ringer.placed(contact.roomId);
    await settled();
    ringer.changed({ active: false });
    await settled();
    gateway.resumeAll();
    await settled();
    expect(gateway.rung).toHaveLength(1);
  });

  test("a new call replaces the attempts of the one before", async () => {
    const other: Contact = { userId: "@joao:kazimo.dev", displayName: "Joao", roomId: "!other:kazimo.dev" };
    const screen = screenWith([contact, other], {
      [contact.userId]: [published],
      [other.userId]: [secondPublished],
    });
    const gateway = pausedGateway();
    const ringer = createCallRinger(dynamicConfig, screen.bridge, gateway.transport);
    ringer.placed(contact.roomId);
    await settled();
    ringer.placed(other.roomId);
    await settled();
    gateway.resumeAll();
    await settled();
    expect(gateway.rung.map((request) => request.roomId)).toEqual([
      contact.roomId,
      other.roomId,
      other.roomId,
    ]);
    ringer.offScreen();
  });
});
