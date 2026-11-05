import { describe, expect, test } from "bun:test";
import { ConfigProvider, Effect } from "effect";
import { daemonConfig } from "./config";

const REQUIRED = {
  KAZIMO_HOMESERVER: "https://matrix.example.org",
  KAZIMO_USER: "@kazimo:example.org",
  KAZIMO_DEVICE: "DEVICE",
  KAZIMO_TOKEN: "token",
};

const debugCaptureWith = (env: Record<string, string>) =>
  Effect.runPromise(
    daemonConfig
      .parse(ConfigProvider.fromEnv({ env: { ...REQUIRED, ...env } }))
      .pipe(Effect.map((config) => config.debugCapture)),
  );

describe("debug capture option", () => {
  test("is off by default", async () => {
    expect(await debugCaptureWith({})).toBe(false);
  });

  test("turns on only when asked", async () => {
    expect(await debugCaptureWith({ KAZIMO_DEBUG_CAPTURE: "true" })).toBe(true);
    expect(await debugCaptureWith({ KAZIMO_DEBUG_CAPTURE: "false" })).toBe(false);
  });
});
