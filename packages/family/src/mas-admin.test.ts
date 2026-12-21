import { describe, expect, test } from "bun:test";
import {
  adminBaseOf,
  frameUsername,
  MasAdminError,
  masAdmin,
  offersAdminApi,
  versionSupportsFrames,
} from "./mas-admin";

type Seen = { url: string; method: string; body: unknown };

const recording = (reply: (seen: Seen) => Response) => {
  const seen: Seen[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const entry = {
      url: String(input),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    };
    seen.push(entry);
    return reply(entry);
  }) as unknown as typeof fetch;
  return { seen, fetcher };
};

const created = (attributes: Record<string, unknown>) =>
  new Response(JSON.stringify({ data: { type: "x", id: "01ID", attributes }, links: {} }), { status: 201 });

describe("frame session scope sent to MAS", () => {
  test("is the frozen matrix scope for the frame device and never the admin scope", async () => {
    const { seen, fetcher } = recording(() => created({ access_token: "mpt_x" }));
    await masAdmin("https://auth.example.org", "admin", fetcher).issueFrameSession(
      "01USER",
      "KZ7M3Q9X2A",
      "Kazimo",
    );
    const body = seen[0]?.body as { scope: string; expires_in?: unknown };
    expect(body.scope).toBe("urn:matrix:client:api:* urn:matrix:client:device:KZ7M3Q9X2A");
    expect(body.scope).not.toContain("urn:mas:admin");
    expect("expires_in" in body).toBe(false);
  });

  test("a device id that tries to add a scope is refused before any request", async () => {
    const { seen, fetcher } = recording(() => created({ access_token: "mpt_x" }));
    const admin = masAdmin("https://auth.example.org", "admin", fetcher);
    await expect(admin.issueFrameSession("01USER", "KZ7M3Q9X2A urn:mas:admin", "Kazimo")).rejects.toThrow();
    expect(seen).toHaveLength(0);
  });

  test("a creation answer without a token is a failure", async () => {
    const { fetcher } = recording(() => created({}));
    await expect(
      masAdmin("https://auth.example.org", "admin", fetcher).issueFrameSession(
        "01USER",
        "KZ7M3Q9X2A",
        "Kazimo",
      ),
    ).rejects.toBeInstanceOf(MasAdminError);
  });
});

describe("mas admin client", () => {
  test("creates a user with its display name and reads the id", async () => {
    const { seen, fetcher } = recording(() => created({ username: "kazimo-abc123" }));
    const user = await masAdmin("https://auth.example.org/", "admin", fetcher).createUser(
      "kazimo-abc123",
      "Avó",
    );
    expect(user).toEqual({ id: "01ID", username: "kazimo-abc123" });
    expect(seen[0]).toEqual({
      url: "https://auth.example.org/api/admin/v1/users",
      method: "POST",
      body: { username: "kazimo-abc123", displayname: "Avó" },
    });
  });

  test("maps statuses to failures", async () => {
    for (const [status, failure] of [
      [409, "conflict"],
      [403, "forbidden"],
      [401, "forbidden"],
      [404, "missing"],
      [400, "invalid"],
      [500, "failed"],
    ] as const) {
      const { fetcher } = recording(() => new Response("{}", { status }));
      const error = await masAdmin("https://auth.example.org", "admin", fetcher)
        .createUser("kazimo-x", "X")
        .catch((caught: unknown) => caught);
      expect((error as MasAdminError).failure).toBe(failure);
    }
  });

  test("lists active sessions of the frame account", async () => {
    const { seen, fetcher } = recording(
      () =>
        new Response(JSON.stringify({ data: [{ id: "01A" }, { id: "01B" }], links: {} }), { status: 200 }),
    );
    expect(await masAdmin("https://auth.example.org", "admin", fetcher).activeSessions("01USER")).toEqual([
      "01A",
      "01B",
    ]);
    expect(seen[0]?.url).toBe(
      "https://auth.example.org/api/admin/v1/personal-sessions?filter[actor_user]=01USER&filter[status]=active",
    );
  });

  test("revokes and deactivates by id", async () => {
    const { seen, fetcher } = recording(() => new Response("{}", { status: 200 }));
    const admin = masAdmin("https://auth.example.org", "admin", fetcher);
    await admin.revokeSession("01S");
    await admin.deactivateUser("01U");
    expect(seen.map((entry) => `${entry.method} ${entry.url}`)).toEqual([
      "POST https://auth.example.org/api/admin/v1/personal-sessions/01S/revoke",
      "POST https://auth.example.org/api/admin/v1/users/01U/deactivate",
    ]);
  });
});

describe("admin api detection", () => {
  test("needs the spec with personal sessions", async () => {
    const yes = recording(
      () =>
        new Response(JSON.stringify({ paths: { "/api/admin/v1/personal-sessions": {} } }), { status: 200 }),
    );
    expect(await offersAdminApi("https://auth.example.org/", yes.fetcher)).toBe(true);
    expect(yes.seen[0]?.url).toBe("https://auth.example.org/api/spec.json");
    const missing = recording(() => new Response("nope", { status: 404 }));
    expect(await offersAdminApi("https://auth.example.org", missing.fetcher)).toBe(false);
    const old = recording(() => new Response(JSON.stringify({ paths: { "/api/admin/v1/users": {} } })));
    expect(await offersAdminApi("https://auth.example.org", old.fetcher)).toBe(false);
  });

  test("version gate at 1.18", () => {
    expect(versionSupportsFrames("1.31.0")).toBe(true);
    expect(versionSupportsFrames("v1.18.0")).toBe(true);
    expect(versionSupportsFrames("1.17.9")).toBe(false);
    expect(versionSupportsFrames("0.20.0")).toBe(false);
    expect(versionSupportsFrames("2.0.0-rc.1")).toBe(true);
    expect(versionSupportsFrames(null)).toBe(true);
  });

  test("the admin base keeps one trailing slash", () => {
    expect(adminBaseOf("https://auth.example.org")).toBe("https://auth.example.org/");
    expect(adminBaseOf("https://example.org/auth//")).toBe("https://example.org/auth/");
  });
});

describe("frame usernames", () => {
  test("carry the kazimo prefix and a lowercase suffix", () => {
    expect(frameUsername(new Uint8Array(16).map((_, index) => index))).toBe("kazimo-abcdef");
    expect(frameUsername(crypto.getRandomValues(new Uint8Array(16)))).toMatch(/^kazimo-[a-z0-9]{6}$/);
  });
});
