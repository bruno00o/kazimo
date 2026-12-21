import { beforeEach, describe, expect, test } from "bun:test";
import {
  purgeStores,
  resolveSessionPaths,
  type StoreDirs,
  staleStoresOf,
  storeNamesOf,
  storeSuffixOf,
} from "./store";

const GROUP_URI = "file:///group";
const DOCUMENT_URI = "file:///docs";
const CACHE_URI = "file:///cache";

const USER = { userId: "@maria:example.org", deviceId: "KZ7M3Q9X2A" };
const names = storeNamesOf(USER);

let present: Set<string>;
let moves: { uri: string; into: string }[];

const dirsWith = (container: string | null): StoreDirs => ({
  document: DOCUMENT_URI,
  cache: CACHE_URI,
  container,
  exists: (uri) => present.has(uri),
  move: async (uri, into) => {
    moves.push({ uri, into });
    present.delete(uri);
    present.add(`${into}/${uri.split("/").pop()}`);
  },
  list: (uri) =>
    [...present].filter((entry) => entry.startsWith(`${uri}/`)).map((entry) => entry.slice(uri.length + 1)),
  remove: async (uri) => {
    present.delete(uri);
  },
});

beforeEach(() => {
  present = new Set<string>();
  moves = [];
});

describe("store names", () => {
  test("keeps one store per user and device", () => {
    expect(storeSuffixOf(USER.userId)).toBe("-maria-example-org");
    expect(names.data).toBe("matrix-data--maria-example-org--KZ7M3Q9X2A");
    expect(names.cache).toBe("matrix-cache--maria-example-org--KZ7M3Q9X2A");
  });

  test("a new sign in of the same user gets a new store", () => {
    expect(storeNamesOf({ ...USER, deviceId: "QW3RTY7UIO" }).data).not.toBe(names.data);
  });
});

const LEGACY_DATA = "matrix-data--maria-example-org";
const LEGACY_CACHE = "matrix-cache--maria-example-org";
const OLD_DEVICE = storeNamesOf({ ...USER, deviceId: "OLD0DEVICE" });

describe("stale stores", () => {
  test("keeps the current session and flags every other matrix store", () => {
    expect(
      staleStoresOf(
        [names.data, names.cache, LEGACY_DATA, LEGACY_CACHE, OLD_DEVICE.data, "photos", "matrix-notes"],
        names,
      ),
    ).toEqual([LEGACY_DATA, LEGACY_CACHE, OLD_DEVICE.data]);
  });

  test("without a session every matrix store is stale", () => {
    expect(staleStoresOf([names.data, names.cache, "photos"], null)).toEqual([names.data, names.cache]);
  });
});

describe("store purge", () => {
  test("removes the legacy and older stores in the sandbox and the shared container", async () => {
    for (const uri of [
      `${GROUP_URI}/${names.data}`,
      `${GROUP_URI}/${names.cache}`,
      `${GROUP_URI}/${LEGACY_DATA}`,
      `${GROUP_URI}/${LEGACY_CACHE}`,
      `${DOCUMENT_URI}/${OLD_DEVICE.data}`,
      `${CACHE_URI}/${OLD_DEVICE.cache}`,
      `${DOCUMENT_URI}/photos`,
    ]) {
      present.add(uri);
    }
    const removed = await purgeStores(dirsWith(`${GROUP_URI}/`), names);
    expect(removed.sort()).toEqual(
      [
        `${GROUP_URI}/${LEGACY_DATA}`,
        `${GROUP_URI}/${LEGACY_CACHE}`,
        `${DOCUMENT_URI}/${OLD_DEVICE.data}`,
        `${CACHE_URI}/${OLD_DEVICE.cache}`,
      ].sort(),
    );
    expect([...present].sort()).toEqual(
      [`${GROUP_URI}/${names.data}`, `${GROUP_URI}/${names.cache}`, `${DOCUMENT_URI}/photos`].sort(),
    );
  });

  test("sign out removes every matrix store", async () => {
    present.add(`${GROUP_URI}/${names.data}`);
    present.add(`${CACHE_URI}/${names.cache}`);
    await purgeStores(dirsWith(GROUP_URI), null);
    expect(present.size).toBe(0);
  });

  test("an unreadable or locked folder does not stop the purge", async () => {
    present.add(`${DOCUMENT_URI}/${LEGACY_DATA}`);
    present.add(`${CACHE_URI}/${LEGACY_CACHE}`);
    const dirs: StoreDirs = {
      ...dirsWith(null),
      list: (uri) => {
        if (uri === DOCUMENT_URI) throw new Error("denied");
        return dirsWith(null).list(uri);
      },
    };
    expect(await purgeStores(dirs, names)).toEqual([`${CACHE_URI}/${LEGACY_CACHE}`]);
  });
});

describe("session paths", () => {
  test("falls back to the sandbox when no shared container exists", async () => {
    const paths = await resolveSessionPaths(dirsWith(null), USER);
    expect(paths.dataPath).toBe(`/docs/${names.data}`);
    expect(paths.cachePath).toBe(`/cache/${names.cache}`);
    expect(moves).toHaveLength(0);
  });

  test("uses the shared container when nothing was stored before", async () => {
    const paths = await resolveSessionPaths(dirsWith(GROUP_URI), USER);
    expect(paths.dataPath).toBe(`/group/${names.data}`);
    expect(paths.cachePath).toBe(`/group/${names.cache}`);
    expect(moves).toHaveLength(0);
  });

  test("tolerates a container uri with a trailing slash", async () => {
    const paths = await resolveSessionPaths(dirsWith(`${GROUP_URI}/`), USER);
    expect(paths.dataPath).toBe(`/group/${names.data}`);
  });

  test("moves an existing sandbox store into the shared container", async () => {
    present.add(`${DOCUMENT_URI}/${names.data}`);
    present.add(`${CACHE_URI}/${names.cache}`);
    const paths = await resolveSessionPaths(dirsWith(GROUP_URI), USER);
    expect(paths.dataPath).toBe(`/group/${names.data}`);
    expect(present.has(`${GROUP_URI}/${names.data}`)).toBe(true);
    expect(present.has(`${GROUP_URI}/${names.cache}`)).toBe(true);
    expect(present.has(`${DOCUMENT_URI}/${names.data}`)).toBe(false);
  });

  test("moves the data store even when no sandbox cache exists", async () => {
    present.add(`${DOCUMENT_URI}/${names.data}`);
    await resolveSessionPaths(dirsWith(GROUP_URI), USER);
    expect(moves).toHaveLength(1);
    expect(present.has(`${GROUP_URI}/${names.data}`)).toBe(true);
  });

  test("leaves an already migrated store alone", async () => {
    present.add(`${GROUP_URI}/${names.data}`);
    present.add(`${DOCUMENT_URI}/${names.data}`);
    await resolveSessionPaths(dirsWith(GROUP_URI), USER);
    expect(moves).toHaveLength(0);
    expect(present.has(`${DOCUMENT_URI}/${names.data}`)).toBe(true);
  });

  test("keeps the shared paths when the move fails", async () => {
    present.add(`${DOCUMENT_URI}/${names.data}`);
    const dirs: StoreDirs = {
      ...dirsWith(GROUP_URI),
      move: async () => {
        throw new Error("no room left");
      },
    };
    const paths = await resolveSessionPaths(dirs, USER);
    expect(paths.dataPath).toBe(`/group/${names.data}`);
  });
});
