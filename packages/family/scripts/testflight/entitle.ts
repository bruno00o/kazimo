import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { extensionsOf, only, plistFile } from "./apple";
import { distributionEntitlements } from "./entitlements";

type Settings = Readonly<Record<string, string>>;

const sign = (bundle: string, entitlements?: string, deep = false): void => {
  const command = ["--force", "--sign", "-", "--timestamp=none", "--generate-entitlement-der"];
  if (deep) command.push("--deep");
  if (entitlements !== undefined) command.push("--entitlements", entitlements);
  execFileSync("codesign", [...command, bundle], { stdio: ["ignore", "ignore", "inherit"] });
};

const settingsByProduct = (path: string): Map<string, Settings> => {
  const entries = JSON.parse(readFileSync(path, "utf8")) as { buildSettings: Settings }[];
  return new Map(
    entries.flatMap(({ buildSettings }) =>
      buildSettings.FULL_PRODUCT_NAME === undefined ? [] : [[buildSettings.FULL_PRODUCT_NAME, buildSettings]],
    ),
  );
};

const main = (): void => {
  const [archive, settingsPath] = process.argv.slice(2);
  const team = process.env.APPLE_TEAM_ID;
  if (archive === undefined || settingsPath === undefined) {
    throw new Error("usage: entitle.ts <xcarchive> <settings.json>");
  }
  if (!team) throw new Error("APPLE_TEAM_ID is not set");
  const app = only(join(archive, "Products", "Applications"), ".app");
  const settings = settingsByProduct(settingsPath);
  const work = mkdtempSync(join(tmpdir(), "kazimo-entitle-"));
  try {
    sign(app, undefined, true);
    for (const bundle of [...extensionsOf(app), app]) {
      const name = basename(bundle);
      const target = settings.get(name);
      if (target === undefined) throw new Error(`no build settings for ${name}`);
      const source = target.CODE_SIGN_ENTITLEMENTS;
      if (!source || !target.SRCROOT) throw new Error(`${name}: CODE_SIGN_ENTITLEMENTS is not set`);
      const entitlements = distributionEntitlements(plistFile(join(target.SRCROOT, source)), target, team);
      const json = join(work, `${name}.json`);
      const plist = join(work, `${name}.entitlements`);
      writeFileSync(json, JSON.stringify(entitlements));
      execFileSync("plutil", ["-convert", "xml1", "-o", plist, json]);
      sign(bundle, plist);
      console.log(`${name}: signed ad hoc with ${Object.keys(entitlements).sort().join(", ")}`);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
};

try {
  main();
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
