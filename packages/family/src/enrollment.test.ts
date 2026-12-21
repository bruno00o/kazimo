import { describe, expect, test } from "bun:test";
import {
  ENROLL_SECRET_BYTES,
  type EnrollQr,
  type EnrollStatus,
  enrollConfirm,
  enrollEnvelopeOf,
  generateKeyPair,
  openEnrollment,
} from "@kazimo/shared";
import { type EnrollDeps, type EnrollStage, runEnrollment } from "./enrollment";
import { AdminAuthorizationCancelled, AdminAuthorizationRefused } from "./mas-admin";

const ISSUER = "https://auth.example.org/";
const ADDRESS = "192.168.1.23:8790";
const DEVICE_ID = "KZ7M3Q9X2A";
const FRAME_LINK = { frameUserId: "@kazimo-aaaaaa:example.org", controlRoomId: "!control:example.org" };

type Call = { method: string; url: string; body: unknown; auth: string | null };

type FrameBehaviour = {
  reachable?: boolean;
  enrolled?: boolean;
  status?: EnrollStatus;
  forge?: boolean;
  silent?: boolean;
};

type ServerBehaviour = {
  adminApi?: boolean;
  version?: string;
  conflicts?: number;
  forbidden?: boolean;
  sessionFails?: boolean;
};

const world = (frame: FrameBehaviour = {}, server: ServerBehaviour = {}) => {
  const keyPair = generateKeyPair();
  const secret = new Uint8Array(ENROLL_SECRET_BYTES).fill(3);
  const qr: EnrollQr = { deviceId: DEVICE_ID, publicKey: keyPair.publicKey, secret, addresses: [ADDRESS] };
  const calls: Call[] = [];
  const delivered: unknown[] = [];
  let conflictsLeft = server.conflicts ?? 0;
  let revoked = 0;

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    calls.push({ method, url, body, auth: headers.Authorization ?? null });

    if (url === `http://${ADDRESS}/enroll/hello`) {
      if (frame.reachable === false) throw new TypeError("Network request failed");
      return json({ v: 1, d: DEVICE_ID, enrolled: frame.enrolled === true });
    }
    if (url === `http://${ADDRESS}/enroll`) {
      if (frame.silent) throw new TypeError("Network request failed");
      const envelope = enrollEnvelopeOf(body);
      const opened = envelope ? openEnrollment(keyPair, secret, DEVICE_ID, envelope) : { ok: false as const };
      if (!opened.ok) return json({ status: "rejected", confirm: null });
      delivered.push(opened.payload);
      const status = frame.status ?? "enrolled";
      const confirmStatus = frame.forge ? "unreachable" : status;
      return json({ status, confirm: enrollConfirm(opened.context, confirmStatus, opened.payload.userId) });
    }
    if (url === "https://auth.example.org/api/spec.json") {
      return server.adminApi === false
        ? json({ errors: [] }, 404)
        : json({ paths: { "/api/admin/v1/personal-sessions": {} } });
    }
    const admin = "https://auth.example.org/api/admin/v1/";
    if (url.startsWith(admin)) {
      if (server.forbidden) return json({ errors: [{ title: "forbidden" }] }, 403);
      const path = url.slice(admin.length);
      if (path === "version") return json({ version: server.version ?? "1.31.0" });
      if (path === "users" && method === "POST") {
        if (conflictsLeft > 0) {
          conflictsLeft -= 1;
          return json({ errors: [{ title: "exists" }] }, 409);
        }
        return json(
          {
            data: {
              type: "user",
              id: "01USER",
              attributes: { username: (body as { username: string }).username },
            },
          },
          201,
        );
      }
      if (path === "personal-sessions" && method === "POST") {
        if (server.sessionFails) return json({ errors: [{ title: "Invalid scope" }] }, 400);
        return json(
          { data: { type: "personal-session", id: "01SESSION", attributes: { access_token: "mpt_secret" } } },
          201,
        );
      }
      if (path.endsWith("/revoke") || path.endsWith("/deactivate")) return json({ data: {} });
    }
    return json({ errors: [] }, 404);
  }) as unknown as typeof fetch;

  const invites: { userId: string; timeoutMs: number }[] = [];
  let inviteResult: typeof FRAME_LINK | null = FRAME_LINK;

  const deps = (overrides: Partial<EnrollDeps> = {}): EnrollDeps => ({
    fetcher,
    issuer: ISSUER,
    homeserver: "https://matrix.example.org",
    serverName: "example.org",
    adminUserId: "@admin:example.org",
    authorize: async () => ({
      issuer: ISSUER,
      accessToken: "admin-token",
      revoke: async () => {
        revoked += 1;
      },
    }),
    randomBytes: (length) => new Uint8Array(length).map((_, index) => index),
    waitForInvite: async (userId, timeoutMs) => {
      invites.push({ userId, timeoutMs });
      return inviteResult;
    },
    sleep: async () => {},
    ...overrides,
  });

  return {
    qr,
    calls,
    delivered,
    invites,
    deps,
    revoked: () => revoked,
    noInvite: () => {
      inviteResult = null;
    },
    adminCalls: () => calls.filter((call) => call.url.includes("/api/admin/v1/")),
  };
};

const CHOICE = { name: "Avó", lang: "pt-PT" as const };

describe("frame enrollment", () => {
  test("the nominal path creates, delivers, revokes and links", async () => {
    const w = world();
    const stages: EnrollStage[] = [];
    const outcome = await runEnrollment(w.qr, CHOICE, w.deps(), (stage) => stages.push(stage));
    expect(outcome).toEqual({ ok: true, frameUserId: "@kazimo-abcdef:example.org", link: FRAME_LINK });
    expect(stages).toEqual(["finding", "authorizing", "creating", "sending", "connecting"]);
    expect(w.revoked()).toBe(1);
    expect(w.delivered).toEqual([
      {
        v: 1,
        homeserver: "https://matrix.example.org",
        userId: "@kazimo-abcdef:example.org",
        deviceId: DEVICE_ID,
        accessToken: "mpt_secret",
        adminUserId: "@admin:example.org",
        lang: "pt-PT",
      },
    ]);
    const created = w.adminCalls().find((call) => call.url.endsWith("/users"));
    expect(created?.body).toEqual({ username: "kazimo-abcdef", displayname: "Avó" });
    const session = w.adminCalls().find((call) => call.url.endsWith("/personal-sessions"));
    expect(session?.body).toEqual({
      actor_user_id: "01USER",
      human_name: "Kazimo frame KZ7M3Q9X2A",
      scope: "urn:matrix:client:api:* urn:matrix:client:device:KZ7M3Q9X2A",
    });
    expect(w.adminCalls().every((call) => call.auth === "Bearer admin-token")).toBe(true);
  });

  test("the frame token never travels in clear on the lan", async () => {
    const w = world();
    await runEnrollment(w.qr, CHOICE, w.deps());
    const lan = w.calls.filter((call) => call.url.startsWith("http://"));
    expect(JSON.stringify(lan)).not.toContain("mpt_secret");
    expect(JSON.stringify(lan)).not.toContain("admin-token");
  });

  test("an unreachable frame stops before anything is created", async () => {
    const w = world({ reachable: false });
    let authorized = false;
    const outcome = await runEnrollment(
      w.qr,
      CHOICE,
      w.deps({
        authorize: async () => {
          authorized = true;
          throw new Error("should not run");
        },
      }),
    );
    expect(outcome).toEqual({ ok: false, failure: "lan-unreachable" });
    expect(authorized).toBe(false);
    expect(w.adminCalls()).toHaveLength(0);
  });

  test("a frame that says it is enrolled is not touched", async () => {
    const w = world({ enrolled: true });
    expect(await runEnrollment(w.qr, CHOICE, w.deps())).toEqual({ ok: false, failure: "already-enrolled" });
    expect(w.adminCalls()).toHaveLength(0);
  });

  test("a server without the admin api is explained, nothing created", async () => {
    const w = world({}, { adminApi: false });
    expect(await runEnrollment(w.qr, CHOICE, w.deps())).toEqual({ ok: false, failure: "no-admin-api" });
    expect(w.adminCalls()).toHaveLength(0);
  });

  test("an old server is refused before creating the account", async () => {
    const w = world({}, { version: "1.17.2" });
    expect(await runEnrollment(w.qr, CHOICE, w.deps())).toEqual({ ok: false, failure: "server-too-old" });
    expect(w.adminCalls().some((call) => call.url.endsWith("/users"))).toBe(false);
    expect(w.revoked()).toBe(1);
  });

  test("cancelling or being refused at sign in creates nothing", async () => {
    const cancelled = world();
    expect(
      await runEnrollment(
        cancelled.qr,
        CHOICE,
        cancelled.deps({
          authorize: async () => {
            throw new AdminAuthorizationCancelled();
          },
        }),
      ),
    ).toEqual({ ok: false, failure: "cancelled" });
    const refused = world();
    expect(
      await runEnrollment(
        refused.qr,
        CHOICE,
        refused.deps({
          authorize: async () => {
            throw new AdminAuthorizationRefused();
          },
        }),
      ),
    ).toEqual({ ok: false, failure: "not-allowed" });
    expect(cancelled.adminCalls()).toHaveLength(0);
    expect(refused.adminCalls()).toHaveLength(0);
  });

  test("an account without admin rights is told so and the grant is revoked", async () => {
    const w = world({}, { forbidden: true });
    expect(await runEnrollment(w.qr, CHOICE, w.deps())).toEqual({ ok: false, failure: "not-allowed" });
    expect(w.revoked()).toBe(1);
  });

  test("a taken username draws another one", async () => {
    const w = world({}, { conflicts: 2 });
    let draw = 0;
    const outcome = await runEnrollment(
      w.qr,
      CHOICE,
      w.deps({
        randomBytes: (length) => {
          draw += 1;
          return new Uint8Array(length).fill(draw);
        },
      }),
    );
    expect(outcome.ok).toBe(true);
    expect(w.adminCalls().filter((call) => call.url.endsWith("/users"))).toHaveLength(3);
  });

  test("a frame without internet: session revoked, account deactivated", async () => {
    const w = world({ status: "unreachable" });
    expect(await runEnrollment(w.qr, CHOICE, w.deps())).toEqual({ ok: false, failure: "frame-offline" });
    const paths = w.adminCalls().map((call) => call.url.split("/api/admin/v1/")[1]);
    expect(paths).toContain("personal-sessions/01SESSION/revoke");
    expect(paths).toContain("users/01USER/deactivate");
    expect(w.revoked()).toBe(1);
  });

  test("a second phone that loses the race compensates", async () => {
    const w = world({ status: "already-enrolled" });
    expect(await runEnrollment(w.qr, CHOICE, w.deps())).toEqual({ ok: false, failure: "already-enrolled" });
    expect(w.adminCalls().some((call) => call.url.endsWith("/deactivate"))).toBe(true);
  });

  test("a forged success is not believed: the app waits for an invitation", async () => {
    const w = world({ forge: true });
    w.noInvite();
    expect(await runEnrollment(w.qr, CHOICE, w.deps())).toEqual({ ok: false, failure: "failed" });
    expect(w.invites).toEqual([{ userId: "@kazimo-abcdef:example.org", timeoutMs: 60_000 }]);
    expect(w.adminCalls().some((call) => call.url.endsWith("/deactivate"))).toBe(true);
  });

  test("a lost answer is rescued by the frame's invitation", async () => {
    const w = world({ silent: true });
    const outcome = await runEnrollment(w.qr, CHOICE, w.deps());
    expect(outcome).toEqual({ ok: true, frameUserId: "@kazimo-abcdef:example.org", link: FRAME_LINK });
    expect(w.adminCalls().some((call) => call.url.endsWith("/deactivate"))).toBe(false);
  });

  test("a session that cannot be issued leaves no account behind", async () => {
    const w = world({}, { sessionFails: true });
    expect(await runEnrollment(w.qr, CHOICE, w.deps())).toEqual({ ok: false, failure: "failed" });
    expect(w.adminCalls().some((call) => call.url.endsWith("/users/01USER/deactivate"))).toBe(true);
    expect(w.revoked()).toBe(1);
  });

  test("success without an invitation yet still reports the frame", async () => {
    const w = world();
    w.noInvite();
    expect(await runEnrollment(w.qr, CHOICE, w.deps())).toEqual({
      ok: true,
      frameUserId: "@kazimo-abcdef:example.org",
      link: null,
    });
  });
});
