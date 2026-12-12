import { describe, expect, test } from "bun:test";
import { boundName, initialOf } from "./names";

describe("names", () => {
  test("a particle stays with the name after it, so a long name breaks before it", () => {
    expect(boundName("Maria do Carmo")).toBe("Maria do\u00a0Carmo");
    expect(boundName("João  da Silva e Sousa")).toBe("João da\u00a0Silva e\u00a0Sousa");
    expect(boundName("Inês")).toBe("Inês");
  });

  test("the initial is the first letter, capitalised", () => {
    expect(initialOf("inês")).toBe("I");
    expect(initialOf("Élodie")).toBe("É");
    expect(initialOf("  ")).toBe("");
  });
});
