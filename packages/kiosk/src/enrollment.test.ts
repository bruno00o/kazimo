import { describe, expect, test } from "bun:test";
import type { KioskConfig } from "@kazimo/shared";
import { enrollmentFlipped } from "./enrollment";

const base = { enrollment: null } as unknown as KioskConfig;
const enrolling = { enrollment: { qr: "code" } } as unknown as KioskConfig;

describe("enrollment transitions", () => {
  test("the kiosk reloads when the frame gets or loses its identity", () => {
    expect(enrollmentFlipped(enrolling, base)).toBe(true);
    expect(enrollmentFlipped(base, enrolling)).toBe(true);
  });

  test("a renewed code or the first config never reloads", () => {
    expect(enrollmentFlipped(enrolling, { enrollment: { qr: "renewed" } } as unknown as KioskConfig)).toBe(
      false,
    );
    expect(enrollmentFlipped(null, enrolling)).toBe(false);
    expect(enrollmentFlipped(base, base)).toBe(false);
  });
});
