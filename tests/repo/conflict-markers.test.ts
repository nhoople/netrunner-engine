/**
 * Leftover merge conflict markers in damage.ts (CR G2 hygiene). Moved here
 * from tests/state/damageAndPrevention/damage-interrupt.test.ts because it
 * reads src/ as text, which Stryker's runs cannot do (stryker/areas.mjs,
 * strykerSkipsTest).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("CR G2 — damage interrupt hygiene", () => {
  it("damage.ts has no leftover conflict markers", () => {
    const src = readFileSync("src/state/damageAndPrevention/damage.ts", "utf8");
    expect(src.includes("<<<<<<<")).toBe(false);
    expect(src.includes(">>>>>>>")).toBe(false);
  });
});
