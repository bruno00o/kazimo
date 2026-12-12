import { parseArgs } from "node:util";
import { DIAL_CAPABILITIES } from "@kazimo/shared";

const PROBE_PATH = `${import.meta.dir}/frame-probe.ts`;
const FIRMWARE_PROTOCOL_PATH = `${import.meta.dir}/../../../firmware/dial-moddable/src/protocol.ts`;
const SSH_TIMEOUT_MS = 180_000;

const { values: options } = parseArgs({
  options: {
    host: { type: "string", default: process.env.KAZIMO_FRAME_HOST },
    dir: { type: "string", default: "kazimo" },
    service: { type: "string", default: "kazimo-kiosk" },
    fw: { type: "string" },
  },
});

const host = options.host;
if (!host) {
  console.error("usage: frame-check --host user@frame (or KAZIMO_FRAME_HOST)");
  process.exit(2);
}

let failed = 0;

const line = (ok: boolean, check: string, detail: string) => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${check}: ${detail}`);
};

const ssh = async (command: string, stdin?: string) => {
  const child = Bun.spawn(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", host, command], {
    stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin),
    stdout: "pipe",
    stderr: "pipe",
    timeout: SSH_TIMEOUT_MS,
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, code };
};

const expectedFirmware = async () => {
  if (options.fw) return options.fw;
  const protocol = Bun.file(FIRMWARE_PROTOCOL_PATH);
  if (!(await protocol.exists())) return null;
  return /FIRMWARE_VERSION\s*=\s*"([^"]+)"/.exec(await protocol.text())?.[1] ?? null;
};

const lastIndexMatching = (lines: readonly string[], pattern: RegExp) => {
  for (let index = lines.length - 1; index >= 0; index--) {
    if (pattern.test(lines[index] ?? "")) return index;
  }
  return -1;
};

const checkService = async () => {
  const service = options.service;
  const status = await ssh(
    `systemctl --user is-active ${service}; ` +
      `systemctl --user show ${service} -p ExecMainStartTimestamp --value; ` +
      `systemctl --user show ${service} -p NRestarts --value`,
  );
  const [state = "", startedAt = "", restarts = ""] = status.stdout.trim().split("\n");
  line(
    state === "active",
    "service",
    `${service} is ${state || "unknown"} since ${startedAt || "?"} (restarts: ${restarts || "?"})`,
  );
  if (state !== "active") return null;
  const journal = await ssh(
    `journalctl --user -u ${service} --since "@$(date -d '${startedAt}' +%s)" -o cat --no-pager`,
  );
  return journal.stdout.split("\n");
};

const checkKiosk = (lines: readonly string[]) => {
  const daemonStart = lastIndexMatching(lines, /serving kiosk on/);
  const connected = lastIndexMatching(lines, /kiosk connected/);
  const disconnected = lastIndexMatching(lines, /kiosk disconnected/);
  const restarts = lines.filter((entry) => /serving kiosk on/.test(entry)).length;
  if (daemonStart === -1) {
    line(false, "kiosk", "the daemon never reported serving the kiosk since the service started");
    return;
  }
  const ok = connected > daemonStart && connected > disconnected;
  line(
    ok,
    "kiosk",
    ok
      ? `connected after the last daemon start (${restarts} daemon start(s) in this service run)`
      : connected > daemonStart
        ? "connected then disconnected, not connected now"
        : "no kiosk connection since the last daemon start",
  );
};

const checkDial = async (lines: readonly string[]) => {
  const hello = lastIndexMatching(lines, /dial: \{"t":"hello"/);
  if (hello === -1) {
    line(false, "dial", "no hello from the Dial since the service started");
    return;
  }
  const payload = (lines[hello] ?? "").slice((lines[hello] ?? "").indexOf("{"));
  const event = JSON.parse(payload) as { fw?: string; caps?: string[] };
  const lost = lines.slice(hello + 1).find((entry) => /dial: .* unavailable/.test(entry));
  const expected = await expectedFirmware();
  const caps = new Set(event.caps ?? []);
  const missingCaps = DIAL_CAPABILITIES.filter((cap) => !caps.has(cap));
  const fwOk = expected === null || event.fw === expected;
  const problems = [
    ...(fwOk ? [] : [`firmware ${event.fw}, expected ${expected}`]),
    ...(missingCaps.length ? [`missing caps ${missingCaps.join(", ")}`] : []),
    ...(lost ? [`port lost after hello: ${lost.slice(lost.indexOf("dial:"))}`] : []),
  ];
  line(
    problems.length === 0,
    "dial",
    problems.length === 0
      ? `hello fw ${event.fw}${expected === null ? " (expected version unknown, not compared)" : ""}, caps ${[...caps].join(", ")}`
      : problems.join("; "),
  );
};

const checkVoice = async () => {
  const probe = await Bun.file(PROBE_PATH).text();
  const result = await ssh(
    `cd ${options.dir}/packages/kazimod/src && bun --env-file="$HOME/${options.dir}/.env" run -`,
    probe,
  );
  const reports = result.stdout
    .split("\n")
    .filter((entry) => entry.startsWith("PROBE "))
    .map(
      (entry) =>
        JSON.parse(entry.slice("PROBE ".length)) as {
          check: string;
          ok: boolean;
          ms: number;
          detail: string;
        },
    );
  for (const report of reports) {
    line(report.ok, report.check, `${report.detail} (${report.ms} ms)`);
  }
  if (reports.length === 0 || result.code !== 0) {
    line(
      false,
      "probe",
      `exited with ${result.code}: ${result.stderr.trim().split("\n").slice(-3).join(" | ").slice(0, 300)}`,
    );
  }
};

const started = Date.now();
console.log(`frame check on ${host}`);
const lines = await checkService();
if (lines) {
  checkKiosk(lines);
  await checkDial(lines);
}
await checkVoice();
console.log(
  `${failed === 0 ? "ALL PASS" : `${failed} FAILED`} in ${((Date.now() - started) / 1000).toFixed(1)}s`,
);
process.exit(failed === 0 ? 0 : 1);
