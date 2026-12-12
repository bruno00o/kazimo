import { describe, expect, test } from "bun:test";
import { declaredCategories, privacyProblems, usedCategories } from "./privacy";

const NM_OUTPUT = ["_fstat", "_statfs$INODE64", "_malloc", "_OBJC_CLASS_$_NSUserDefaults", ""];

const manifest = (...categories: string[]) => ({
  NSPrivacyAccessedAPITypes: categories.map((category) => ({
    NSPrivacyAccessedAPIType: `NSPrivacyAccessedAPICategory${category}`,
    NSPrivacyAccessedAPITypeReasons: ["X000.1"],
  })),
});

describe("usedCategories", () => {
  test("maps required reason symbols to their categories", () => {
    expect(usedCategories(NM_OUTPUT)).toEqual([
      "NSPrivacyAccessedAPICategoryDiskSpace",
      "NSPrivacyAccessedAPICategoryFileTimestamp",
      "NSPrivacyAccessedAPICategoryUserDefaults",
    ]);
  });
});

describe("declaredCategories", () => {
  test("ignores categories without a reason", () => {
    const withoutReason = {
      NSPrivacyAccessedAPITypes: [
        {
          NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryDiskSpace",
          NSPrivacyAccessedAPITypeReasons: [],
        },
      ],
    };
    expect(declaredCategories(withoutReason)).toEqual([]);
    expect(declaredCategories(manifest("DiskSpace"))).toEqual(["NSPrivacyAccessedAPICategoryDiskSpace"]);
  });
});

describe("privacyProblems", () => {
  const used = usedCategories(NM_OUTPUT);

  test("accepts a manifest that declares every category in use", () => {
    expect(privacyProblems("App.app", used, manifest("DiskSpace", "FileTimestamp", "UserDefaults"))).toEqual(
      [],
    );
  });

  test("names each undeclared category", () => {
    expect(privacyProblems("App.app", used, manifest("FileTimestamp", "UserDefaults"))).toEqual([
      "App.app: uses NSPrivacyAccessedAPICategoryDiskSpace without declaring a reason in PrivacyInfo.xcprivacy",
    ]);
  });

  test("asks for a manifest only when a required reason API is used", () => {
    expect(privacyProblems("Service.appex", used, undefined)).toEqual([
      "Service.appex: PrivacyInfo.xcprivacy is missing",
    ]);
    expect(privacyProblems("Service.appex", [], undefined)).toEqual([]);
  });
});
