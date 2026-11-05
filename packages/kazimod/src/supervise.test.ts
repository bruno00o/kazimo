import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";

const SUPERVISE = join(import.meta.dir, "../../../scripts/supervise.sh");
const RESTART_DELAY_SECONDS = 0.2;
const POLL_MS = 20;

let dir = "";
let supervisor: Subprocess | null = null;

const startsLog = () => join(dir, "starts.log");

const starts = (): number[] => {
  if (!existsSync(startsLog())) return [];
  return readFileSync(startsLog(), "utf8").trim().split("\n").filter(Boolean).map(Number);
};

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const until = async (condition: () => boolean, timeoutMs = 3000) => {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) return false;
    await Bun.sleep(POLL_MS);
  }
  return true;
};

const supervise = (daemonScript: string) => {
  dir = mkdtempSync(join(tmpdir(), "kazimo-supervise-"));
  supervisor = Bun.spawn(
    ["sh", SUPERVISE, String(RESTART_DELAY_SECONDS), "sh", "-c", daemonScript, startsLog()],
    { stderr: "ignore" },
  );
  return supervisor;
};

afterEach(() => {
  supervisor?.kill("SIGTERM");
  for (const pid of starts()) if (alive(pid)) process.kill(pid, "SIGKILL");
  supervisor = null;
  rmSync(dir, { recursive: true, force: true });
});

describe("scripts/supervise.sh", () => {
  test("a daemon that exits is started again, never faster than the restart delay", async () => {
    const launchedAt = Date.now();
    supervise('echo $$ >> "$0"; exit 1');
    expect(await until(() => starts().length >= 3)).toBe(true);
    expect(Date.now() - launchedAt).toBeGreaterThanOrEqual(2 * RESTART_DELAY_SECONDS * 1000);
  });

  test("stopping the supervisor stops the running daemon and the restart loop", async () => {
    const running = supervise('echo $$ >> "$0"; exec sleep 30');
    expect(await until(() => starts().length === 1)).toBe(true);
    const [daemon = 0] = starts();
    running.kill("SIGTERM");
    await running.exited;
    expect(await until(() => !alive(daemon))).toBe(true);
    await Bun.sleep(2 * RESTART_DELAY_SECONDS * 1000);
    expect(starts()).toHaveLength(1);
  });
});
