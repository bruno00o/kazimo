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

const parse = (env: Record<string, string>) =>
  Effect.runPromise(daemonConfig.parse(ConfigProvider.fromEnv({ env })));

describe("matrix identity from the environment", () => {
  test("is complete when every variable is set", async () => {
    const config = await parse(REQUIRED);
    expect(config.matrix).toEqual({
      homeserverUrl: "https://matrix.example.org",
      userId: "@kazimo:example.org",
      deviceId: "DEVICE",
      accessToken: "token",
      recoveryPassphrase: null,
    });
  });

  test("is absent when none is set, so the frame waits for enrollment", async () => {
    expect((await parse({})).matrix).toBeNull();
  });

  test("a half configured identity is an error, never a silent enrollment", async () => {
    await expect(parse({ KAZIMO_HOMESERVER: "https://matrix.example.org" })).rejects.toThrow();
  });
});

describe("language from the environment", () => {
  test("pins the language when set", async () => {
    const config = await parse({ KAZIMO_LANG: "pt-PT" });
    expect(config.pinnedLang).toBe("pt-PT");
    expect(config.lang).toBe("pt-PT");
  });

  test("leaves it to the control room otherwise", async () => {
    const config = await parse({});
    expect(config.pinnedLang).toBeNull();
    expect(config.lang).toBe("en");
  });
});

describe("listening", () => {
  test("the kiosk server stays on localhost by default", async () => {
    expect((await parse({})).host).toBe("127.0.0.1");
  });

  test("the enrollment port has a default", async () => {
    expect((await parse({})).enrollPort).toBe(8790);
  });
});
