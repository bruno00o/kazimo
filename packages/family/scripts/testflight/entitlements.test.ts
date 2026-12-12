import { describe, expect, test } from "bun:test";
import {
  APP_GROUPS,
  APS_ENVIRONMENT,
  archiveEntitlementProblems,
  distributionEntitlementProblems,
  distributionEntitlements,
  KEYCHAIN_GROUPS,
  type SignedBundle,
} from "./entitlements";

const TEAM = "ABCDE12345";
const BRACED_BUNDLE_ID = ["$", "{PRODUCT_BUNDLE_IDENTIFIER}"].join("");
const BUNDLE = "com.example.family";
const GROUP = `group.${BUNDLE}`;
const GROUPS = { appGroup: GROUP, keychainGroup: GROUP };
const APP_PATH = "Payload/Example.app";
const NSE_PATH = "Payload/Example.app/PlugIns/Service.appex";

const app = (extra: Record<string, unknown> = {}): SignedBundle => ({
  role: "app",
  path: APP_PATH,
  bundleId: BUNDLE,
  entitlements: { [APP_GROUPS]: [GROUP], [APS_ENVIRONMENT]: "production", ...extra },
});

const nse = (extra: Record<string, unknown> = {}): SignedBundle => ({
  role: "extension",
  path: NSE_PATH,
  bundleId: `${BUNDLE}.nse`,
  entitlements: { [APP_GROUPS]: [GROUP], ...extra },
});

const signedBy = (bundle: SignedBundle, team: string, extra: Record<string, unknown> = {}): SignedBundle => ({
  ...bundle,
  entitlements: {
    ...bundle.entitlements,
    "application-identifier": `${team}.${bundle.bundleId}`,
    "com.apple.developer.team-identifier": team,
    "get-task-allow": false,
    ...(bundle.role === "app" ? { "beta-reports-active": true } : {}),
    ...extra,
  },
});

describe("distributionEntitlements", () => {
  test("expands build settings and the team prefixes, and forces production push", () => {
    const source = {
      [APS_ENVIRONMENT]: "development",
      [APP_GROUPS]: ["group.$(PRODUCT_BUNDLE_IDENTIFIER)"],
      [KEYCHAIN_GROUPS]: [`$(AppIdentifierPrefix)${BRACED_BUNDLE_ID}`],
    };
    expect(distributionEntitlements(source, { PRODUCT_BUNDLE_IDENTIFIER: BUNDLE }, TEAM)).toEqual({
      [APS_ENVIRONMENT]: "production",
      [APP_GROUPS]: [GROUP],
      [KEYCHAIN_GROUPS]: [`${TEAM}.${BUNDLE}`],
    });
  });

  test("never adds push to a bundle that does not ask for it", () => {
    expect(distributionEntitlements({ [APP_GROUPS]: [GROUP] }, {}, TEAM)).toEqual({ [APP_GROUPS]: [GROUP] });
  });
});

describe("archiveEntitlementProblems", () => {
  test("accepts an app with production push and an extension sharing the group", () => {
    expect(archiveEntitlementProblems([app(), nse()], GROUPS)).toEqual([]);
  });

  test("refuses a missing App Group on either side, which also loses the keychain group", () => {
    expect(archiveEntitlementProblems([app(), nse({ [APP_GROUPS]: [] })], GROUPS)).toEqual([
      `${NSE_PATH}: App Group ${GROUP} is missing`,
      `${NSE_PATH}: keychain group ${GROUP} is not reachable`,
    ]);
  });

  test("accepts a keychain group granted by keychain-access-groups", () => {
    const keychain = `${TEAM}.${BUNDLE}`;
    const groups = { appGroup: GROUP, keychainGroup: keychain };
    const bundles = [app({ [KEYCHAIN_GROUPS]: [keychain] }), nse({ [KEYCHAIN_GROUPS]: [keychain] })];
    expect(archiveEntitlementProblems(bundles, groups)).toEqual([]);
    expect(archiveEntitlementProblems([app(), nse()], groups)).toHaveLength(2);
  });

  test("asks the app for production push and lets the extension go without it", () => {
    expect(archiveEntitlementProblems([app({ [APS_ENVIRONMENT]: undefined }), nse()], GROUPS)).toEqual([
      `${APP_PATH}: ${APS_ENVIRONMENT} is missing`,
    ]);
    expect(archiveEntitlementProblems([app(), nse({ [APS_ENVIRONMENT]: "development" })], GROUPS)).toEqual([
      `${NSE_PATH}: ${APS_ENVIRONMENT} is "development" instead of "production"`,
    ]);
  });

  test("refuses an archive without its extension", () => {
    expect(archiveEntitlementProblems([app()], GROUPS)).toEqual(["the extension is missing"]);
  });
});

describe("distributionEntitlementProblems", () => {
  const distribution = { ...GROUPS, team: TEAM };

  test("accepts an App Store signature of both bundles", () => {
    expect(
      distributionEntitlementProblems([signedBy(app(), TEAM), signedBy(nse(), TEAM)], distribution),
    ).toEqual([]);
  });

  test("refuses a development signature, another team and a missing beta flag without printing the team", () => {
    const problems = distributionEntitlementProblems(
      [
        signedBy(app(), TEAM, { "get-task-allow": true, "beta-reports-active": undefined }),
        signedBy(nse(), "ZZZZZ99999"),
      ],
      distribution,
    );
    expect(problems).toEqual([
      `${APP_PATH}: get-task-allow must be false (development signature)`,
      `${APP_PATH}: beta-reports-active is missing, not an App Store distribution signature`,
      `${NSE_PATH}: application-identifier does not match the team and bundle id`,
      `${NSE_PATH}: com.apple.developer.team-identifier does not match the team`,
    ]);
    expect(problems.join("\n")).not.toContain(TEAM);
  });
});
