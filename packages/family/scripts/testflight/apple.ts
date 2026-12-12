import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import type { BundleInfo, Release } from "./bundle";
import type { Entitlements, SignedBundle } from "./entitlements";
import { usedCategories } from "./privacy";

export const FAMILY_ROOT = resolve(import.meta.dir, "../..");
export const NSE_SUFFIX = ".nse";
export const EMBEDDED_CONFIG = join("EXConstants.bundle", "app.config");
export const JS_BUNDLE = "main.jsbundle";
const PRIVACY_MANIFEST = "PrivacyInfo.xcprivacy";
const EXTENSION_DIR = "PlugIns";

export const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

export const plistJson = (input: string | Buffer): unknown => {
  if (input.length === 0) return {};
  return JSON.parse(
    execFileSync("plutil", ["-convert", "json", "-o", "-", "--", "-"], { input, encoding: "utf8" }),
  );
};

export const plistFile = (path: string): Record<string, unknown> =>
  plistJson(readFileSync(path)) as Record<string, unknown>;

export const releaseOf = (): Release => {
  const expo = (readJson(join(FAMILY_ROOT, "app.json")) as { expo: Record<string, unknown> }).expo;
  const ios = expo.ios as Record<string, unknown>;
  const bundleId = String(ios.bundleIdentifier);
  return {
    bundleId,
    extensionBundleId: `${bundleId}${NSE_SUFFIX}`,
    version: String(expo.version),
    build: process.env.KAZIMO_IOS_BUILD_NUMBER ?? "",
    displayName: String(expo.name),
  };
};

export const only = (dir: string, suffix: string): string => {
  const found = readdirSync(dir).filter((name) => name.endsWith(suffix));
  const [name] = found;
  if (name === undefined || found.length > 1) {
    throw new Error(`${dir} must hold exactly one ${suffix}, found ${found.length}`);
  }
  return join(dir, name);
};

export const extensionsOf = (app: string): string[] => {
  const dir = join(app, EXTENSION_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".appex"))
    .map((name) => join(dir, name));
};

export const bundleInfoOf = (path: string, root: string): BundleInfo => ({
  path: relative(root, path),
  info: plistFile(join(path, "Info.plist")),
});

export const privacyOf = (path: string): { used: string[]; manifest: unknown } => {
  const executable = String(plistFile(join(path, "Info.plist")).CFBundleExecutable);
  const symbols = execFileSync("nm", ["-u", join(path, executable)], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  }).split("\n");
  const manifest = join(path, PRIVACY_MANIFEST);
  return { used: usedCategories(symbols), manifest: existsSync(manifest) ? plistFile(manifest) : undefined };
};

export const signedEntitlements = (path: string): Entitlements => {
  const xml = execFileSync("codesign", ["-d", "--entitlements", "-", "--xml", path], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  return plistJson(xml) as Entitlements;
};

export const signedBundleOf = (path: string, root: string, role: SignedBundle["role"]): SignedBundle => ({
  role,
  path: relative(root, path),
  bundleId: String(plistFile(join(path, "Info.plist")).CFBundleIdentifier),
  entitlements: signedEntitlements(path),
});

export const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

export const report = (title: string, problems: readonly string[]): void => {
  if (problems.length === 0) {
    console.log(`${title}: ok`);
    return;
  }
  for (const problem of problems) console.error(`${title}: ${problem}`);
  throw new Error(`${title}: ${problems.length} problem(s), nothing is shipped`);
};
