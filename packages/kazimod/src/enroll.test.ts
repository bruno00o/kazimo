import { describe, expect, test } from "bun:test";
import {
  confirmMatches,
  ENROLL_MAX_FAILURES,
  ENROLL_QR_LIFETIME_MS,
  type EnrollmentPayload,
  generateKeyPair,
  parseEnrollQr,
  sealEnrollment,
} from "@kazimo/shared";
import {
  createEnrollDesk,
  type EnrollDeskDeps,
  enrollRequestHandler,
  lanAddresses,
  storedIdentityOf,
  verifyWithWhoami,
  type WhoamiVerdict,
} from "./enroll";
import type { StoredIdentity } from "./identity";

const ADDRESS = "192.168.1.23:8790";

const fakeDesk = (overrides: Partial<EnrollDeskDeps> = {}) => {
  let now = 1_000_000;
  const adopted: StoredIdentity[] = [];
  const logs: string[] = [];
  let verdict: WhoamiVerdict = "ok";
  const desk = createEnrollDesk({
    addresses: () => [ADDRESS],
    now: () => now,
    randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
    keyPair: generateKeyPair,
    verify: async () => verdict,
    adopt: async (identity) => {
      adopted.push(identity);
    },
    log: (message) => logs.push(message),
    ...overrides,
  });
  return {
    desk,
    adopted,
    logs,
    advance: (ms: number) => {
      now += ms;
    },
    setVerdict: (next: WhoamiVerdict) => {
      verdict = next;
    },
  };
};

const payloadFor = (deviceId: string): EnrollmentPayload => ({
  v: 1,
  homeserver: "https://matrix.example.org",
  userId: "@kazimo-abc123:example.org",
  deviceId,
  accessToken: "mpt_fixture",
  adminUserId: "@admin:example.org",
  lang: "fr-FR",
});

const scan = (desk: ReturnType<typeof fakeDesk>["desk"]) => {
  const qr = parseEnrollQr(desk.qr());
  if (!qr) throw new Error("frame qr unreadable");
  return qr;
};

describe("enrollment desk", () => {
  test("a sealed payload from the code enrolls the frame and confirms it", async () => {
    const { desk, adopted } = fakeDesk();
    const qr = scan(desk);
    const payload = payloadFor(qr.deviceId);
    const { envelope, context } = sealEnrollment(qr, payload);
    const response = await desk.enroll(envelope);
    expect(response.status).toBe("enrolled");
    expect(confirmMatches(context, response, payload.userId)).toBe(true);
    expect(adopted).toHaveLength(1);
    expect(adopted[0]?.userId).toBe(payload.userId);
    expect(adopted[0]?.bootstrap).toEqual({ adminUserId: "@admin:example.org", lang: "fr-FR" });
    expect(adopted[0]?.recoveryPassphrase.length).toBeGreaterThanOrEqual(43);
    expect(desk.enrolled()).toBe(true);
    expect(desk.hello().enrolled).toBe(true);
  });

  test("each enrollment draws its own recovery passphrase", async () => {
    const first = fakeDesk();
    const second = fakeDesk();
    for (const { desk } of [first, second]) {
      const qr = scan(desk);
      await desk.enroll(sealEnrollment(qr, payloadFor(qr.deviceId)).envelope);
    }
    expect(first.adopted[0]?.recoveryPassphrase).not.toBe(second.adopted[0]?.recoveryPassphrase);
  });

  test("a second phone after success hears already-enrolled", async () => {
    const { desk, adopted } = fakeDesk();
    const qr = scan(desk);
    await desk.enroll(sealEnrollment(qr, payloadFor(qr.deviceId)).envelope);
    const late = { ...payloadFor(qr.deviceId), userId: "@kazimo-other:example.org" };
    const { envelope, context } = sealEnrollment(qr, late);
    const response = await desk.enroll(envelope);
    expect(response.status).toBe("already-enrolled");
    expect(confirmMatches(context, response, late.userId)).toBe(true);
    expect(adopted).toHaveLength(1);
  });

  test("two phones at once: the first success wins", async () => {
    const { desk, adopted } = fakeDesk();
    const qr = scan(desk);
    const first = sealEnrollment(qr, payloadFor(qr.deviceId)).envelope;
    const second = sealEnrollment(qr, {
      ...payloadFor(qr.deviceId),
      userId: "@kazimo-two:example.org",
    }).envelope;
    const [a, b] = await Promise.all([desk.enroll(first), desk.enroll(second)]);
    expect([a.status, b.status]).toEqual(["enrolled", "already-enrolled"]);
    expect(adopted).toHaveLength(1);
  });

  test("an unreachable homeserver keeps the same code and writes nothing", async () => {
    const { desk, adopted, setVerdict } = fakeDesk();
    setVerdict("unreachable");
    const before = desk.qr();
    const qr = scan(desk);
    const { envelope, context } = sealEnrollment(qr, payloadFor(qr.deviceId));
    const response = await desk.enroll(envelope);
    expect(response.status).toBe("unreachable");
    expect(confirmMatches(context, response, payloadFor(qr.deviceId).userId)).toBe(true);
    expect(adopted).toHaveLength(0);
    expect(desk.qr()).toBe(before);
  });

  test("a token for another account is rejected", async () => {
    const { desk, adopted, setVerdict } = fakeDesk();
    setVerdict("mismatch");
    const qr = scan(desk);
    const response = await desk.enroll(sealEnrollment(qr, payloadFor(qr.deviceId)).envelope);
    expect(response).toEqual({ status: "rejected", confirm: null });
    expect(adopted).toHaveLength(0);
  });

  test("garbage and wrong keys are rejected, and five failures renew the code", async () => {
    const { desk } = fakeDesk();
    const before = desk.qr();
    const qr = scan(desk);
    const stranger = { ...qr, publicKey: generateKeyPair().publicKey };
    for (let attempt = 0; attempt < ENROLL_MAX_FAILURES - 1; attempt += 1) {
      expect((await desk.enroll(sealEnrollment(stranger, payloadFor(qr.deviceId)).envelope)).status).toBe(
        "rejected",
      );
    }
    expect(desk.qr()).toBe(before);
    expect((await desk.enroll({ nope: true })).status).toBe("rejected");
    expect(desk.qr()).not.toBe(before);
    const stale = await desk.enroll(sealEnrollment(qr, payloadFor(qr.deviceId)).envelope);
    expect(stale.status).toBe("rejected");
  });

  test("the code expires after its lifetime", () => {
    const { desk, advance } = fakeDesk();
    let changes = 0;
    desk.onChange(() => {
      changes += 1;
    });
    const before = desk.qr();
    advance(ENROLL_QR_LIFETIME_MS - 1);
    desk.tick();
    expect(desk.qr()).toBe(before);
    advance(1);
    desk.tick();
    expect(desk.qr()).not.toBe(before);
    expect(changes).toBe(1);
  });

  test("a new network address refreshes the code with the same keys", () => {
    let addresses = [ADDRESS];
    const { desk } = fakeDesk({ addresses: () => addresses });
    const before = scan(desk);
    addresses = ["10.0.0.7:8790"];
    desk.tick();
    const after = scan(desk);
    expect(after.addresses).toEqual(["10.0.0.7:8790"]);
    expect(after.publicKey).toEqual(before.publicKey);
  });

  test("a failed identity write is not reported as enrolled", async () => {
    const { desk } = fakeDesk({
      adopt: async () => {
        throw new Error("disk full");
      },
    });
    const qr = scan(desk);
    await expect(desk.enroll(sealEnrollment(qr, payloadFor(qr.deviceId)).envelope)).rejects.toThrow();
    expect(desk.enrolled()).toBe(false);
  });
});

describe("enrollment http", () => {
  test("hello, enroll and unknown paths", async () => {
    const { desk } = fakeDesk();
    const handle = enrollRequestHandler(desk);
    const hello = await handle(new Request("http://192.168.1.23:8790/enroll/hello"));
    expect(await hello.json()).toEqual({ v: 1, d: scan(desk).deviceId, enrolled: false });
    const qr = scan(desk);
    const posted = await handle(
      new Request("http://192.168.1.23:8790/enroll", {
        method: "POST",
        body: JSON.stringify(sealEnrollment(qr, payloadFor(qr.deviceId)).envelope),
      }),
    );
    expect(((await posted.json()) as { status: string }).status).toBe("enrolled");
    expect((await handle(new Request("http://192.168.1.23:8790/enroll"))).status).toBe(405);
    expect((await handle(new Request("http://192.168.1.23:8790/api/config"))).status).toBe(404);
  });

  test("a write failure answers 500 so the app compensates", async () => {
    const { desk } = fakeDesk({
      adopt: async () => {
        throw new Error("disk full");
      },
    });
    const qr = scan(desk);
    const response = await enrollRequestHandler(desk)(
      new Request("http://192.168.1.23:8790/enroll", {
        method: "POST",
        body: JSON.stringify(sealEnrollment(qr, payloadFor(qr.deviceId)).envelope),
      }),
    );
    expect(response.status).toBe(500);
  });
});

describe("lan addresses", () => {
  test("keeps private ipv4 of real interfaces", () => {
    const entry = (address: string, family: "IPv4" | "IPv6", internal = false) => ({
      address,
      family,
      internal,
      netmask: "",
      mac: "",
      cidr: null,
    });
    expect(
      lanAddresses(
        {
          lo: [entry("127.0.0.1", "IPv4", true)],
          eth0: [entry("192.168.8.20", "IPv4"), entry("fe80::1", "IPv6")],
          tailscale0: [entry("100.101.1.2", "IPv4")],
          wlan0: [entry("10.0.0.5", "IPv4")],
        } as never,
        8790,
      ),
    ).toEqual(["10.0.0.5:8790", "192.168.8.20:8790"]);
  });
});

describe("whoami verification", () => {
  const payload = payloadFor("KZ7M3Q9X2A");
  const answering = (status: number, body: unknown) =>
    (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  test("accepts the expected account and device", async () => {
    expect(
      await verifyWithWhoami(
        payload,
        answering(200, { user_id: payload.userId, device_id: payload.deviceId }),
      ),
    ).toBe("ok");
  });

  test("another device or account is a mismatch", async () => {
    expect(
      await verifyWithWhoami(payload, answering(200, { user_id: payload.userId, device_id: "OTHER" })),
    ).toBe("mismatch");
  });

  test("a refused token is unreachable", async () => {
    expect(await verifyWithWhoami(payload, answering(401, { errcode: "M_UNKNOWN_TOKEN" }))).toBe(
      "unreachable",
    );
  });
});

describe("stored identity", () => {
  test("carries the admin to invite and the chosen language", () => {
    const stored = storedIdentityOf(payloadFor("KZ7M3Q9X2A"), "passphrase");
    expect(stored).toEqual({
      v: 1,
      homeserverUrl: "https://matrix.example.org",
      userId: "@kazimo-abc123:example.org",
      deviceId: "KZ7M3Q9X2A",
      accessToken: "mpt_fixture",
      recoveryPassphrase: "passphrase",
      bootstrap: { adminUserId: "@admin:example.org", lang: "fr-FR" },
    });
  });
});
