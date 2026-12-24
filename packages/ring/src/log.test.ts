import { describe, expect, test } from "bun:test";
import { createLogGate, LOG_GATE_WINDOW_MS } from "./log";

describe("createLogGate", () => {
  test("reports the first refusal at once, then one count per window", () => {
    const gate = createLogGate();
    expect(gate.countToReport(1000)).toBe(1);
    for (let attempt = 0; attempt < 500; attempt += 1) expect(gate.countToReport(2000)).toBe(0);
    expect(gate.countToReport(1000 + LOG_GATE_WINDOW_MS)).toBe(501);
    expect(gate.countToReport(1000 + LOG_GATE_WINDOW_MS)).toBe(0);
  });
});
