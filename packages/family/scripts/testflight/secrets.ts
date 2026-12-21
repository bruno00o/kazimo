export const EXPO_ENV_FILES = [
  ".env",
  ".env.local",
  ".env.development",
  ".env.development.local",
  ".env.production",
  ".env.production.local",
] as const;

export const PUBLIC_PREFIX = "EXPO_PUBLIC_";
export const LOCAL_ONLY = ["EXPO_PUBLIC_MATRIX_TOKEN"] as const;
export const RELEASE_PUBLIC = [
  "EXPO_PUBLIC_HOMESERVER",
  "EXPO_PUBLIC_OIDC_CLIENT_ID",
  "EXPO_PUBLIC_PUSH_GATEWAY",
] as const;
export const MIN_SCANNED_LENGTH = 8;

export type EnvEntry = {
  readonly file: string;
  readonly name: string;
  readonly value: string;
};

export type Needle = {
  readonly file: string;
  readonly name: string;
  readonly patterns: readonly Uint8Array[];
};

export type Skipped = {
  readonly file: string;
  readonly name: string;
  readonly reason: string;
};

export type Hit = {
  readonly file: string;
  readonly name: string;
  readonly path: string;
  readonly count: number;
};

const ASSIGNMENT = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;

const unquote = (raw: string): string => {
  const trimmed = raw.trim();
  const quote = trimmed[0];
  if ((quote === '"' || quote === "'") && trimmed.length >= 2 && trimmed.endsWith(quote)) {
    return trimmed.slice(1, -1);
  }
  const hash = trimmed.search(/\s#/);
  return hash === -1 ? trimmed : trimmed.slice(0, hash).trim();
};

export const parseDotenv = (file: string, text: string): EnvEntry[] =>
  text.split(/\r?\n/).flatMap((line) => {
    const match = ASSIGNMENT.exec(line);
    const name = match?.[1];
    const raw = match?.[2];
    if (name === undefined || raw === undefined) return [];
    return [{ file, name, value: unquote(raw) }];
  });

const isReleasePublic = (name: string): boolean => (RELEASE_PUBLIC as readonly string[]).includes(name);

export const needlesOf = (
  entries: readonly EnvEntry[],
  releaseEnv: Readonly<Record<string, string | undefined>>,
): { needles: Needle[]; skipped: Skipped[] } => {
  const needles: Needle[] = [];
  const skipped: Skipped[] = [];
  for (const entry of entries) {
    if (!entry.name.startsWith(PUBLIC_PREFIX) || entry.value === "") continue;
    if (entry.value.length < MIN_SCANNED_LENGTH) {
      skipped.push({ file: entry.file, name: entry.name, reason: "too short to scan" });
      continue;
    }
    if (isReleasePublic(entry.name) && releaseEnv[entry.name] === entry.value) {
      skipped.push({ file: entry.file, name: entry.name, reason: "passed explicitly for the release" });
      continue;
    }
    needles.push({
      file: entry.file,
      name: entry.name,
      patterns: [Buffer.from(entry.value, "utf8"), Buffer.from(entry.value, "utf16le")],
    });
  }
  return { needles, skipped };
};

export const occurrences = (haystack: Buffer, pattern: Uint8Array): number => {
  if (pattern.length === 0) return 0;
  let count = 0;
  let from = haystack.indexOf(pattern, 0);
  while (from !== -1) {
    count += 1;
    from = haystack.indexOf(pattern, from + pattern.length);
  }
  return count;
};

export const hitsIn = (path: string, contents: Buffer, needles: readonly Needle[]): Hit[] =>
  needles.flatMap((needle) => {
    const count = needle.patterns.reduce((total, pattern) => total + occurrences(contents, pattern), 0);
    return count === 0 ? [] : [{ file: needle.file, name: needle.name, path, count }];
  });

const HTTPS_ONLY = ["EXPO_PUBLIC_HOMESERVER", "EXPO_PUBLIC_PUSH_GATEWAY"];
const BUILD_NUMBER = /^[1-9][0-9]*(\.[0-9]+){0,2}$/;

export const releaseEnvProblems = (env: Readonly<Record<string, string | undefined>>): string[] => {
  const problems: string[] = [];
  if (env.EXPO_NO_DOTENV !== "1") {
    problems.push("EXPO_NO_DOTENV must be 1, otherwise Expo embeds .env.local in the bundle");
  }
  const build = env.KAZIMO_IOS_BUILD_NUMBER ?? "";
  if (!BUILD_NUMBER.test(build)) problems.push("KAZIMO_IOS_BUILD_NUMBER is missing or malformed");
  if (!env.EXPO_PUBLIC_PUSH_GATEWAY) {
    problems.push("EXPO_PUBLIC_PUSH_GATEWAY is missing, so the app would never register for notifications");
  }
  for (const [name, value] of Object.entries(env)) {
    if (!name.startsWith(PUBLIC_PREFIX) || value === undefined || value === "") continue;
    if ((LOCAL_ONLY as readonly string[]).includes(name)) {
      problems.push(`${name} is for local development only, never in a shipped build`);
    } else if (!isReleasePublic(name)) {
      problems.push(`${name} is not a release setting (allowed: ${RELEASE_PUBLIC.join(", ")})`);
    } else if (HTTPS_ONLY.includes(name) && !value.startsWith("https://")) {
      problems.push(`${name} must start with https:// in a shipped build`);
    }
  }
  return problems;
};
