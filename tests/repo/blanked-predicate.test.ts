/**
 * Blanked tests fire the card, not the predicate (TL-test-quality).
 *
 * The tests in tests/blanked/ once blanked a card and asserted the engine's
 * own blanking predicate, so deleting the engine's blanking checks left them
 * passing (test-quality audit, 2026-12-07). This fails a blanked test that
 * names the blanking machinery, imports from src/state/continuous/, or does
 * not fire the card through `unblankedThenBlanked`
 * (tests/blanked/blanked-helpers.ts): see tests/repo/blanked-predicate.ts.
 */
import { describe, expect, it } from "vitest";
import { scanBlankedTests } from "./blanked-predicate.js";

const SAMPLE = "tests/fixtures/blanked-predicate-sample.ts";

describe("blanked tests fire the card, not the blanking predicate (CR 9.12.1d)", () => {
  it("sees the predicate imported and called, the blank's record read, an import from src/state/continuous/, and a test that does not fire the card", () => {
    const found = scanBlankedTests(SAMPLE).map((p) => [p.kind, p.line, p.text]);
    expect(found).toEqual([
      ["continuousImport", 4, "../../src/state/continuous/abilities.js"],
      ["predicate", 4, "abilitiesSuppressed"],
      ["continuousImport", 5, "../../src/state/continuous/lingeringEffects.js"],
      ["predicate", 8, "abilitiesSuppressed"],
      ["noFire", 10, "asserts the predicate after blanking"],
      ["predicate", 12, "abilitiesSuppressed"],
      ["noFire", 15, "copies the predicate"],
      ["predicate", 16, "lingeringEffects"],
    ]);
  });

  it("no test in tests/blanked/ reads the blanking predicate or skips firing the card: fire it with unblankedThenBlanked and check what a player sees", () => {
    const problems = scanBlankedTests().map(
      (p) => `${p.file}:${p.line} ${p.kind}: ${p.text}`,
    );
    expect(problems).toEqual([]);
  });
});
