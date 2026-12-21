import { describe, expect, test } from "bun:test";
import { ConfigProvider, Effect } from "effect";
import { daemonConfig } from "./config";
import type { ResolvedIdentity } from "./identity";
import { kioskConfigOf } from "./kiosk-config";

const config = await Effect.runPromise(
  daemonConfig.parse(ConfigProvider.fromEnv({ env: { KAZIMO_PAIRING: "on" } })),
);

const identity = (source: ResolvedIdentity["source"]): ResolvedIdentity => ({
  source,
  homeserverUrl: "https://matrix.example.org",
  userId: "@kazimo-abc123:example.org",
  deviceId: "KZ7M3Q9X2A",
  accessToken: "mpt_fixture",
  recoveryPassphrase: "passphrase",
  bootstrap: source === "file" ? { adminUserId: "@admin:example.org", lang: "fr-FR" } : null,
});

describe("kiosk config", () => {
  test("without identity it carries only the enrollment code", () => {
    const kiosk = kioskConfigOf(config, null, "en", '{"k":"kazimo-enroll"}');
    expect(kiosk.enrollment).toEqual({ qr: '{"k":"kazimo-enroll"}' });
    expect(kiosk.accessToken).toBe("");
    expect(kiosk.pairing).toBeNull();
    expect(kiosk.bootstrap).toBeNull();
  });

  test("an enrolled frame has no pairing code and hands over its bootstrap admin", () => {
    const kiosk = kioskConfigOf(config, identity("file"), "fr-FR", null);
    expect(kiosk.enrollment).toBeNull();
    expect(kiosk.pairing).toBeNull();
    expect(kiosk.bootstrap).toEqual({ adminUserId: "@admin:example.org", lang: "fr-FR" });
    expect(kiosk.recoveryPassphrase).toBe("passphrase");
    expect(kiosk.lang).toBe("fr-FR");
  });

  test("the manual mode keeps the pairing code", () => {
    const kiosk = kioskConfigOf(config, identity("env"), "en", null);
    expect(kiosk.pairing).toEqual(config.pairing);
    expect(kiosk.pairing).not.toBeNull();
  });

  test("an identity hides any leftover enrollment code", () => {
    expect(kioskConfigOf(config, identity("file"), "en", "stale").enrollment).toBeNull();
  });
});
