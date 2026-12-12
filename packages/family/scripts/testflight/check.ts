import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import {
  bundleInfoOf,
  EMBEDDED_CONFIG,
  extensionsOf,
  FAMILY_ROOT,
  filesUnder,
  JS_BUNDLE,
  only,
  privacyOf,
  readJson,
  releaseOf,
  report,
  signedBundleOf,
} from "./apple";
import { appGroupOf, bundleProblems, embeddedConfigProblems, sourceProblems } from "./bundle";
import {
  archiveEntitlementProblems,
  distributionEntitlementProblems,
  type SharedGroups,
} from "./entitlements";
import { privacyProblems } from "./privacy";
import { EXPO_ENV_FILES, hitsIn, needlesOf, parseDotenv, releaseEnvProblems } from "./secrets";

const NSE_SOURCE = join("targets", "KazimoNotificationService", "NotificationService.swift");

const groupsOf = (): SharedGroups => {
  const appGroup = appGroupOf(readJson(join(FAMILY_ROOT, "app.json")));
  if (appGroup === undefined) throw new Error("app.json must declare exactly one App Group");
  return { appGroup, keychainGroup: appGroup };
};

const preflight = (): void => {
  report("release environment", releaseEnvProblems(process.env));
  report(
    "shared groups in sources",
    sourceProblems({
      appJson: readJson(join(FAMILY_ROOT, "app.json")),
      storeSource: readFileSync(join(FAMILY_ROOT, "src", "store.ts"), "utf8"),
      notificationServiceSource: readFileSync(join(FAMILY_ROOT, NSE_SOURCE), "utf8"),
    }),
  );
};

const scanSecrets = (app: string, root: string): void => {
  const entries = EXPO_ENV_FILES.filter((file) => existsSync(join(FAMILY_ROOT, file))).flatMap((file) =>
    parseDotenv(file, readFileSync(join(FAMILY_ROOT, file), "utf8")),
  );
  const { needles, skipped } = needlesOf(entries, process.env);
  for (const skip of skipped)
    console.log(`bundle secrets: ${skip.file} ${skip.name} skipped, ${skip.reason}`);
  const files = filesUnder(app);
  if (!files.some((file) => basename(file) === JS_BUNDLE)) {
    throw new Error(`bundle secrets: ${JS_BUNDLE} is missing from ${relative(root, app)}`);
  }
  const hits = files.flatMap((file) =>
    statSync(file).size === 0 ? [] : hitsIn(relative(root, file), readFileSync(file), needles),
  );
  report(
    `bundle secrets (${needles.length} value(s) from ${new Set(entries.map((e) => e.file)).size} env file(s), ${files.length} files)`,
    hits.map((hit) => `${hit.file} ${hit.name} found ${hit.count} time(s) in ${hit.path}`),
  );
};

const embeddedConfigOf = (app: string): unknown => {
  const path = filesUnder(app).find((file) => file.endsWith(EMBEDDED_CONFIG));
  return path === undefined ? undefined : readJson(path);
};

const checkBundle = (app: string, root: string): void => {
  scanSecrets(app, root);
  const release = releaseOf();
  const extensions = extensionsOf(app);
  report(
    `bundle ${release.version} (${release.build})`,
    bundleProblems(
      bundleInfoOf(app, root),
      extensions.map((extension) => bundleInfoOf(extension, root)),
      release,
    ),
  );
  report("embedded Expo config", embeddedConfigProblems(embeddedConfigOf(app), release));
  report(
    "privacy manifests",
    [app, ...extensions].flatMap((bundle) => {
      const { used, manifest } = privacyOf(bundle);
      return privacyProblems(relative(root, bundle), used, manifest);
    }),
  );
};

const signedBundles = (app: string, root: string) => [
  signedBundleOf(app, root, "app"),
  ...extensionsOf(app).map((extension) => signedBundleOf(extension, root, "extension")),
];

const describe = (bundles: ReturnType<typeof signedBundles>): void => {
  for (const bundle of bundles) {
    console.log(`${bundle.path}: ${Object.keys(bundle.entitlements).sort().join(", ") || "no entitlements"}`);
  }
};

const checkArchive = (archive: string): void => {
  const app = only(join(archive, "Products", "Applications"), ".app");
  checkBundle(app, archive);
  const bundles = signedBundles(app, archive);
  describe(bundles);
  report("archive entitlements", archiveEntitlementProblems(bundles, groupsOf()));
};

const checkIpa = (target: string): void => {
  const ipa = statSync(target).isDirectory() ? only(target, ".ipa") : target;
  const team = process.env.APPLE_TEAM_ID;
  if (!team) throw new Error("APPLE_TEAM_ID is not set");
  const root = mkdtempSync(join(tmpdir(), "kazimo-ipa-"));
  try {
    execFileSync("ditto", ["-x", "-k", ipa, root], { stdio: "inherit" });
    const app = only(join(root, "Payload"), ".app");
    checkBundle(app, root);
    const bundles = signedBundles(app, root);
    describe(bundles);
    report("distribution entitlements", distributionEntitlementProblems(bundles, { ...groupsOf(), team }));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const main = (): void => {
  const [command, target] = process.argv.slice(2);
  if (command === "preflight") preflight();
  else if (command === "archive" && target !== undefined) checkArchive(target);
  else if (command === "ipa" && target !== undefined) checkIpa(target);
  else throw new Error("usage: check.ts preflight | archive <xcarchive> | ipa <ipa or export dir>");
};

try {
  main();
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
