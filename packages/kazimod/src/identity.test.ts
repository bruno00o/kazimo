import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { clearIdentity, readIdentity, resolveIdentity, type StoredIdentity, writeIdentity } from "./identity";

const STORED: StoredIdentity = {
  v: 1,
  homeserverUrl: "https://matrix.example.org",
  userId: "@kazimo-abc123:example.org",
  deviceId: "KZ7M3Q9X2A",
  accessToken: "mpt_fixture",
  recoveryPassphrase: "passphrase",
  bootstrap: { adminUserId: "@admin:example.org", lang: "pt-PT" },
};

const ENV = {
  homeserverUrl: "https://env.example.org",
  userId: "@frame:env.example.org",
  deviceId: "ENVDEVICE",
  accessToken: "env-token",
  recoveryPassphrase: null,
};

const folders: string[] = [];

const freshFolder = async () => {
  const folder = await mkdtemp(join(tmpdir(), "kazimo-identity-"));
  folders.push(folder);
  return folder;
};

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

describe("identity resolution", () => {
  test("the environment wins over the file", () => {
    expect(resolveIdentity(ENV, STORED)).toEqual({ ...ENV, source: "env", bootstrap: null });
  });

  test("the file is used when the environment has none", () => {
    expect(resolveIdentity(null, STORED)).toMatchObject({
      source: "file",
      userId: STORED.userId,
      recoveryPassphrase: "passphrase",
      bootstrap: STORED.bootstrap,
    });
  });

  test("no identity means enrollment", () => {
    expect(resolveIdentity(null, null)).toBeNull();
  });
});

describe("identity file", () => {
  test("round trips, owner only, with no temporary file left behind", async () => {
    const folder = await freshFolder();
    const path = join(folder, "state", "identity.json");
    await Effect.runPromise(writeIdentity(path, STORED));
    expect(await Effect.runPromise(readIdentity(path))).toEqual(STORED);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(await readdir(join(folder, "state"))).toEqual(["identity.json"]);
  });

  test("a rewrite replaces the whole file", async () => {
    const folder = await freshFolder();
    const path = join(folder, "identity.json");
    await Effect.runPromise(writeIdentity(path, STORED));
    await Effect.runPromise(writeIdentity(path, { ...STORED, bootstrap: null }));
    expect((await Effect.runPromise(readIdentity(path)))?.bootstrap).toBeNull();
  });

  test("a missing file reads as none", async () => {
    const folder = await freshFolder();
    expect(await Effect.runPromise(readIdentity(join(folder, "identity.json")))).toBeNull();
  });

  test("an unreadable file is moved aside instead of crashing the frame", async () => {
    const folder = await freshFolder();
    const path = join(folder, "identity.json");
    await writeFile(path, '{"v":1,"userId":3}');
    expect(await Effect.runPromise(readIdentity(path))).toBeNull();
    const left = await readdir(folder);
    expect(left).toHaveLength(1);
    expect(left[0]).toStartWith("identity.json.invalid-");
  });

  test("a brazilian portuguese bootstrap language is refused", async () => {
    const folder = await freshFolder();
    const path = join(folder, "identity.json");
    await writeFile(path, JSON.stringify({ ...STORED, bootstrap: { adminUserId: "@a:b", lang: "pt-BR" } }));
    expect(await Effect.runPromise(readIdentity(path))).toBeNull();
  });

  test("clearing removes the file and tolerates its absence", async () => {
    const folder = await freshFolder();
    const path = join(folder, "identity.json");
    await Effect.runPromise(writeIdentity(path, STORED));
    await Effect.runPromise(clearIdentity(path));
    await Effect.runPromise(clearIdentity(path));
    expect(await readdir(folder)).toEqual([]);
  });
});
