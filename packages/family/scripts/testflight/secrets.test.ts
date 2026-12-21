import { describe, expect, test } from "bun:test";
import { hitsIn, needlesOf, occurrences, parseDotenv, releaseEnvProblems } from "./secrets";

const TOKEN = "syt_fake_token_for_tests_only";
const HOMESERVER = "https://matrix.example.org";
const GATEWAY = "https://push.example.org";

const DOTENV = [
  `EXPO_PUBLIC_HOMESERVER=${HOMESERVER}`,
  `export EXPO_PUBLIC_MATRIX_TOKEN="${TOKEN}"`,
  "",
  "APPLE_TEAM_ID=ABCDE12345",
  "EXPO_PUBLIC_SHORT=yes # a flag",
  "EXPO_PUBLIC_EMPTY=",
].join("\n");

describe("parseDotenv", () => {
  test("reads assignments, export prefixes, quotes and trailing notes", () => {
    expect(parseDotenv(".env.local", DOTENV).map(({ name, value }) => [name, value])).toEqual([
      ["EXPO_PUBLIC_HOMESERVER", HOMESERVER],
      ["EXPO_PUBLIC_MATRIX_TOKEN", TOKEN],
      ["APPLE_TEAM_ID", "ABCDE12345"],
      ["EXPO_PUBLIC_SHORT", "yes"],
      ["EXPO_PUBLIC_EMPTY", ""],
    ]);
  });
});

describe("needlesOf", () => {
  const entries = parseDotenv(".env.local", DOTENV);

  test("scans every public value, skipping short ones and non public names", () => {
    const { needles, skipped } = needlesOf(entries, {});
    expect(needles.map((needle) => needle.name)).toEqual([
      "EXPO_PUBLIC_HOMESERVER",
      "EXPO_PUBLIC_MATRIX_TOKEN",
    ]);
    expect(skipped).toEqual([{ file: ".env.local", name: "EXPO_PUBLIC_SHORT", reason: "too short to scan" }]);
  });

  test("lets a release setting through only when passed explicitly with the same value", () => {
    const { needles } = needlesOf(entries, { EXPO_PUBLIC_HOMESERVER: HOMESERVER });
    expect(needles.map((needle) => needle.name)).toEqual(["EXPO_PUBLIC_MATRIX_TOKEN"]);
    const other = needlesOf(entries, { EXPO_PUBLIC_HOMESERVER: "https://other.example.org" });
    expect(other.needles.map((needle) => needle.name)).toContain("EXPO_PUBLIC_HOMESERVER");
  });

  test("never lets the dev token through, even when passed", () => {
    const { needles } = needlesOf(entries, { EXPO_PUBLIC_MATRIX_TOKEN: TOKEN });
    expect(needles.map((needle) => needle.name)).toContain("EXPO_PUBLIC_MATRIX_TOKEN");
  });
});

describe("hitsIn", () => {
  const { needles } = needlesOf(parseDotenv(".env.local", DOTENV), {});

  test("counts UTF-8 and UTF-16 copies inside binary content", () => {
    const content = Buffer.concat([
      Buffer.from([0xc6, 0x1f, 0xbc, 0x03]),
      Buffer.from(`a${TOKEN}b${TOKEN}`),
      Buffer.from(TOKEN, "utf16le"),
    ]);
    expect(hitsIn("main.jsbundle", content, needles)).toEqual([
      { file: ".env.local", name: "EXPO_PUBLIC_MATRIX_TOKEN", path: "main.jsbundle", count: 3 },
    ]);
  });

  test("finds nothing in a clean bundle", () => {
    expect(hitsIn("main.jsbundle", Buffer.from("process.env.EXPO_PUBLIC_MATRIX_TOKEN"), needles)).toEqual([]);
  });

  test("counts overlapping-free occurrences", () => {
    expect(occurrences(Buffer.from("aaaa"), Buffer.from("aa"))).toBe(2);
    expect(occurrences(Buffer.from("abc"), Buffer.from(""))).toBe(0);
  });
});

describe("releaseEnvProblems", () => {
  const base = { EXPO_NO_DOTENV: "1", KAZIMO_IOS_BUILD_NUMBER: "202612121530" };

  test("accepts a clean release environment with explicit public settings", () => {
    expect(
      releaseEnvProblems({ ...base, EXPO_PUBLIC_HOMESERVER: HOMESERVER, EXPO_PUBLIC_PUSH_GATEWAY: GATEWAY }),
    ).toEqual([]);
  });

  test("refuses a build without a push gateway, since notifications would silently never register", () => {
    expect(releaseEnvProblems(base)).toEqual([
      "EXPO_PUBLIC_PUSH_GATEWAY is missing, so the app would never register for notifications",
    ]);
  });

  test("refuses dotenv loading, a missing build number and dev-only settings, naming them only", () => {
    const problems = releaseEnvProblems({
      EXPO_PUBLIC_MATRIX_TOKEN: TOKEN,
      EXPO_PUBLIC_DEBUG_PANEL: "1",
      EXPO_PUBLIC_PUSH_GATEWAY: "http://192.168.1.2:8090",
    });
    expect(problems).toEqual([
      "EXPO_NO_DOTENV must be 1, otherwise Expo embeds .env.local in the bundle",
      "KAZIMO_IOS_BUILD_NUMBER is missing or malformed",
      "EXPO_PUBLIC_MATRIX_TOKEN is for local development only, never in a shipped build",
      "EXPO_PUBLIC_DEBUG_PANEL is not a release setting (allowed: EXPO_PUBLIC_HOMESERVER, EXPO_PUBLIC_OIDC_CLIENT_ID, EXPO_PUBLIC_PUSH_GATEWAY)",
      "EXPO_PUBLIC_PUSH_GATEWAY must start with https:// in a shipped build",
    ]);
    expect(problems.join("\n")).not.toContain(TOKEN);
  });
});
