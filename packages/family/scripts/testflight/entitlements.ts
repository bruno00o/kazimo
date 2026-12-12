export type Entitlements = Readonly<Record<string, unknown>>;

export type SignedBundle = {
  readonly role: "app" | "extension";
  readonly path: string;
  readonly bundleId: string;
  readonly entitlements: Entitlements;
};

export type SharedGroups = {
  readonly appGroup: string;
  readonly keychainGroup: string;
};

export type Distribution = SharedGroups & {
  readonly team: string;
};

export const APP_GROUPS = "com.apple.security.application-groups";
export const KEYCHAIN_GROUPS = "keychain-access-groups";
export const APS_ENVIRONMENT = "aps-environment";
export const PRODUCTION = "production";

const GET_TASK_ALLOW = "get-task-allow";
const BETA_REPORTS = "beta-reports-active";
const APPLICATION_IDENTIFIER = "application-identifier";
const TEAM_IDENTIFIER = "com.apple.developer.team-identifier";
const VARIABLE = /\$[({]([A-Za-z0-9_]+)[)}]/g;

const stringsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

const expand = (value: unknown, settings: Readonly<Record<string, string>>): unknown => {
  if (typeof value === "string") return value.replace(VARIABLE, (_, name: string) => settings[name] ?? "");
  if (Array.isArray(value)) return value.map((item) => expand(item, settings));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, expand(item, settings)]));
  }
  return value;
};

export const distributionEntitlements = (
  source: Entitlements,
  settings: Readonly<Record<string, string>>,
  team: string,
): Entitlements => {
  const expanded = expand(source, {
    ...settings,
    AppIdentifierPrefix: `${team}.`,
    TeamIdentifierPrefix: `${team}.`,
  }) as Record<string, unknown>;
  if (APS_ENVIRONMENT in expanded) expanded[APS_ENVIRONMENT] = PRODUCTION;
  return expanded;
};

const sharedGroupProblems = (bundle: SignedBundle, groups: SharedGroups): string[] => {
  const problems: string[] = [];
  const appGroups = stringsOf(bundle.entitlements[APP_GROUPS]);
  const keychainGroups = stringsOf(bundle.entitlements[KEYCHAIN_GROUPS]);
  if (!appGroups.includes(groups.appGroup)) {
    problems.push(`${bundle.path}: App Group ${groups.appGroup} is missing`);
  }
  if (!appGroups.includes(groups.keychainGroup) && !keychainGroups.includes(groups.keychainGroup)) {
    problems.push(`${bundle.path}: keychain group ${groups.keychainGroup} is not reachable`);
  }
  return problems;
};

const pushProblems = (bundle: SignedBundle): string[] => {
  const aps = bundle.entitlements[APS_ENVIRONMENT];
  if (aps === PRODUCTION) return [];
  if (aps === undefined) {
    return bundle.role === "app" ? [`${bundle.path}: ${APS_ENVIRONMENT} is missing`] : [];
  }
  return [`${bundle.path}: ${APS_ENVIRONMENT} is "${String(aps)}" instead of "${PRODUCTION}"`];
};

const presenceProblems = (bundles: readonly SignedBundle[]): string[] => {
  const problems: string[] = [];
  if (bundles.filter((bundle) => bundle.role === "app").length !== 1)
    problems.push("expected exactly one app");
  if (!bundles.some((bundle) => bundle.role === "extension")) problems.push("the extension is missing");
  return problems;
};

export const archiveEntitlementProblems = (
  bundles: readonly SignedBundle[],
  groups: SharedGroups,
): string[] => [
  ...presenceProblems(bundles),
  ...bundles.flatMap((bundle) => [...sharedGroupProblems(bundle, groups), ...pushProblems(bundle)]),
];

const signingProblems = (bundle: SignedBundle, team: string): string[] => {
  const problems: string[] = [];
  const claims = bundle.entitlements;
  if (claims[GET_TASK_ALLOW] !== false) {
    problems.push(`${bundle.path}: ${GET_TASK_ALLOW} must be false (development signature)`);
  }
  if (claims[APPLICATION_IDENTIFIER] !== `${team}.${bundle.bundleId}`) {
    problems.push(`${bundle.path}: ${APPLICATION_IDENTIFIER} does not match the team and bundle id`);
  }
  if (claims[TEAM_IDENTIFIER] !== team) {
    problems.push(`${bundle.path}: ${TEAM_IDENTIFIER} does not match the team`);
  }
  if (bundle.role === "app" && claims[BETA_REPORTS] !== true) {
    problems.push(`${bundle.path}: ${BETA_REPORTS} is missing, not an App Store distribution signature`);
  }
  return problems;
};

export const distributionEntitlementProblems = (
  bundles: readonly SignedBundle[],
  distribution: Distribution,
): string[] => [
  ...archiveEntitlementProblems(bundles, distribution),
  ...bundles.flatMap((bundle) => signingProblems(bundle, distribution.team)),
];
