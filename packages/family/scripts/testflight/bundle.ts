export type BundleInfo = {
  readonly path: string;
  readonly info: Readonly<Record<string, unknown>>;
};

export type Release = {
  readonly bundleId: string;
  readonly extensionBundleId: string;
  readonly version: string;
  readonly build: string;
  readonly displayName: string;
};

const REQUIRED_CAPABILITY = "arm64";

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null && key in value
    ? (value as Record<string, unknown>)[key]
    : undefined;

const versionProblems = (bundle: BundleInfo, release: Release): string[] => {
  const problems: string[] = [];
  const build = bundle.info.CFBundleVersion;
  const version = bundle.info.CFBundleShortVersionString;
  if (build !== release.build) {
    problems.push(`${bundle.path}: CFBundleVersion is ${String(build)} instead of ${release.build}`);
  }
  if (version !== release.version) {
    problems.push(
      `${bundle.path}: CFBundleShortVersionString is ${String(version)} instead of ${release.version}`,
    );
  }
  return problems;
};

export const bundleProblems = (
  app: BundleInfo,
  extensions: readonly BundleInfo[],
  release: Release,
): string[] => {
  const problems = versionProblems(app, release);
  if (app.info.CFBundleIdentifier !== release.bundleId) {
    problems.push(`${app.path}: CFBundleIdentifier is ${String(app.info.CFBundleIdentifier)}`);
  }
  if (app.info.CFBundleDisplayName !== release.displayName) {
    problems.push(`${app.path}: CFBundleDisplayName is ${String(app.info.CFBundleDisplayName)}`);
  }
  const ids = extensions.map((extension) => extension.info.CFBundleIdentifier);
  if (ids.length !== 1 || ids[0] !== release.extensionBundleId) {
    problems.push(`expected one extension ${release.extensionBundleId}, found ${ids.map(String).join(", ")}`);
  }
  for (const extension of extensions) {
    problems.push(...versionProblems(extension, release));
    const capabilities = extension.info.UIRequiredDeviceCapabilities;
    if (!Array.isArray(capabilities) || !capabilities.includes(REQUIRED_CAPABILITY)) {
      problems.push(`${extension.path}: UIRequiredDeviceCapabilities lacks ${REQUIRED_CAPABILITY}`);
    }
  }
  return problems;
};

export const embeddedConfigProblems = (config: unknown, release: Release): string[] => {
  if (config === undefined) return ["embedded Expo config (EXConstants.bundle/app.config) not found"];
  const problems: string[] = [];
  const ios = field(config, "ios");
  const bundleId = field(ios, "bundleIdentifier");
  const build = field(ios, "buildNumber");
  if (bundleId !== release.bundleId) {
    problems.push(`embedded Expo config is for ${String(bundleId)} instead of ${release.bundleId}`);
  }
  if (build !== release.build) {
    problems.push(
      `embedded Expo config has build ${String(build)} instead of ${release.build}: KAZIMO_IOS_BUILD_NUMBER was missing during the archive`,
    );
  }
  return problems;
};

export type Sources = {
  readonly appJson: unknown;
  readonly storeSource: string;
  readonly notificationServiceSource: string;
};

const APP_GROUPS = "com.apple.security.application-groups";
const STORE_GROUP = /export const APP_GROUP = "([^"]+)"/;
const SWIFT_GROUP = /static let accessGroup = "([^"]+)"/;

export const appGroupOf = (appJson: unknown): string | undefined => {
  const groups = field(field(field(field(appJson, "expo"), "ios"), "entitlements"), APP_GROUPS);
  return Array.isArray(groups) && groups.length === 1 && typeof groups[0] === "string"
    ? groups[0]
    : undefined;
};

export const sourceProblems = (sources: Sources): string[] => {
  const group = appGroupOf(sources.appJson);
  if (group === undefined) return ["app.json must declare exactly one App Group"];
  const problems: string[] = [];
  if (STORE_GROUP.exec(sources.storeSource)?.[1] !== group) {
    problems.push("src/store.ts APP_GROUP differs from the App Group in app.json");
  }
  if (SWIFT_GROUP.exec(sources.notificationServiceSource)?.[1] !== group) {
    problems.push("NotificationService.swift accessGroup differs from the App Group in app.json");
  }
  return problems;
};
