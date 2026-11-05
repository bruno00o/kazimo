import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCaptureStore } from "./capture";

const WAV = new Uint8Array([1, 2, 3, 4]);
const PERMISSION_BITS = 0o777;

const exists = (path: string) => Bun.file(path).exists();
const permissions = async (path: string) => (await stat(path)).mode & PERMISSION_BITS;

describe("capture store", () => {
  let dir: string;
  let path: string;
  const logged: string[] = [];
  const log = (message: string) => logged.push(message);

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "kazimo-capture-"));
    path = join(dir, "nested", "last-capture.wav");
    logged.length = 0;
  });

  afterEach(() => rm(dir, { recursive: true, force: true }));

  test("off: recording writes nothing", async () => {
    await createCaptureStore(false, path, log).record(WAV);
    expect(await exists(path)).toBe(false);
  });

  test("off: startup removes a previous capture", async () => {
    const stale = join(dir, "stale.wav");
    await writeFile(stale, WAV, { mode: 0o644 });
    await createCaptureStore(false, stale, log).prepare();
    expect(await exists(stale)).toBe(false);
    expect(logged).toEqual([]);
  });

  test("off: startup without a file is quiet", async () => {
    await createCaptureStore(false, path, log).prepare();
    expect(logged).toEqual([]);
  });

  test("on: recording writes a file only its owner can read", async () => {
    await createCaptureStore(true, path, log).record(WAV);
    expect(await permissions(path)).toBe(0o600);
    expect(new Uint8Array(await Bun.file(path).arrayBuffer())).toEqual(WAV);
  });

  test("on: overwriting a readable capture leaves it private", async () => {
    const stale = join(dir, "stale.wav");
    await writeFile(stale, WAV);
    await chmod(stale, 0o644);
    await createCaptureStore(true, stale, log).record(WAV);
    expect(await permissions(stale)).toBe(0o600);
  });

  test("on: startup tightens a previous capture and tolerates none", async () => {
    const stale = join(dir, "stale.wav");
    await writeFile(stale, WAV);
    await chmod(stale, 0o644);
    await createCaptureStore(true, stale, log).prepare();
    expect(await permissions(stale)).toBe(0o600);
    await createCaptureStore(true, path, log).prepare();
    expect(logged).toEqual([]);
  });
});
