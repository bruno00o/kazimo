import { describe, expect, test } from "bun:test";
import {
  type BundleInfo,
  bundleProblems,
  embeddedConfigProblems,
  type Release,
  sourceProblems,
} from "./bundle";

const RELEASE: Release = {
  bundleId: "com.example.family",
  extensionBundleId: "com.example.family.nse",
  version: "1.0.0",
  build: "202612121530",
  displayName: "Example",
};

const appInfo = (extra: Record<string, unknown> = {}): BundleInfo => ({
  path: "Example.app",
  info: {
    CFBundleIdentifier: RELEASE.bundleId,
    CFBundleDisplayName: RELEASE.displayName,
    CFBundleShortVersionString: RELEASE.version,
    CFBundleVersion: RELEASE.build,
    ...extra,
  },
});

const nseInfo = (extra: Record<string, unknown> = {}): BundleInfo => ({
  path: "Example.app/PlugIns/Service.appex",
  info: {
    CFBundleIdentifier: RELEASE.extensionBundleId,
    CFBundleShortVersionString: RELEASE.version,
    CFBundleVersion: RELEASE.build,
    UIRequiredDeviceCapabilities: ["arm64"],
    ...extra,
  },
});

describe("bundleProblems", () => {
  test("accepts matching versions, ids and capabilities", () => {
    expect(bundleProblems(appInfo(), [nseInfo()], RELEASE)).toEqual([]);
  });

  test("refuses an extension out of step with the app", () => {
    const problems = bundleProblems(
      appInfo(),
      [nseInfo({ CFBundleVersion: "1", UIRequiredDeviceCapabilities: undefined })],
      RELEASE,
    );
    expect(problems).toEqual([
      "Example.app/PlugIns/Service.appex: CFBundleVersion is 1 instead of 202612121530",
      "Example.app/PlugIns/Service.appex: UIRequiredDeviceCapabilities lacks arm64",
    ]);
  });

  test("refuses a missing extension and a wrong display name", () => {
    expect(bundleProblems(appInfo({ CFBundleDisplayName: "Other" }), [], RELEASE)).toEqual([
      "Example.app: CFBundleDisplayName is Other",
      "expected one extension com.example.family.nse, found ",
    ]);
  });
});

describe("embeddedConfigProblems", () => {
  test("accepts the config of this release", () => {
    const config = { ios: { bundleIdentifier: RELEASE.bundleId, buildNumber: RELEASE.build } };
    expect(embeddedConfigProblems(config, RELEASE)).toEqual([]);
  });

  test("refuses a config generated without the build number", () => {
    expect(embeddedConfigProblems({ ios: { bundleIdentifier: RELEASE.bundleId } }, RELEASE)).toEqual([
      "embedded Expo config has build undefined instead of 202612121530: KAZIMO_IOS_BUILD_NUMBER was missing during the archive",
    ]);
    expect(embeddedConfigProblems(undefined, RELEASE)).toHaveLength(1);
  });
});

describe("sourceProblems", () => {
  const appJson = {
    expo: {
      ios: { entitlements: { "com.apple.security.application-groups": ["group.com.example.family"] } },
    },
  };

  test("accepts sources that share the App Group of app.json", () => {
    expect(
      sourceProblems({
        appJson,
        storeSource: 'export const APP_GROUP = "group.com.example.family";',
        notificationServiceSource: '  static let accessGroup = "group.com.example.family"',
      }),
    ).toEqual([]);
  });

  test("refuses a drifted keychain group in the extension", () => {
    expect(
      sourceProblems({
        appJson,
        storeSource: 'export const APP_GROUP = "group.com.example.family";',
        notificationServiceSource: '  static let accessGroup = "group.com.example.other"',
      }),
    ).toEqual(["NotificationService.swift accessGroup differs from the App Group in app.json"]);
  });
});
