import { describe, expect, test } from "bun:test";
import { launchScreenOf } from "./launch-screen";

const quiet = { securityOpen: false, primer: "settled", callAnswered: false } as const;

describe("launchScreenOf", () => {
  test("the app only shows once the security key and the notifications question are dealt with", () => {
    expect(launchScreenOf({ ...quiet, securityOpen: true, primer: "checking" })).toBe("security");
    expect(launchScreenOf({ ...quiet, primer: "checking" })).toBe("launch");
    expect(launchScreenOf({ ...quiet, primer: "ask" })).toBe("primer");
    expect(launchScreenOf(quiet)).toBe("app");
  });

  test("an answered call goes before every question", () => {
    for (const primer of ["checking", "ask", "settled"] as const) {
      for (const securityOpen of [true, false]) {
        expect(launchScreenOf({ securityOpen, primer, callAnswered: true })).toBe("app");
      }
    }
  });
});
