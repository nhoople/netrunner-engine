// Sample for tests/repo/blanked-predicate.test.ts: the patterns the old
// blanked tests used (TL-test-quality). Not a test file; never run.
import { it } from "vitest";
import { abilitiesSuppressed } from "../../src/state/continuous/abilities.js";
import { suppressAbilities } from "../../src/state/continuous/lingeringEffects.js";
import { unblankedThenBlanked } from "../blanked/blanked-helpers.js";

declare const s: Parameters<typeof abilitiesSuppressed>[0];

it("asserts the predicate after blanking", () => {
  suppressAbilities(s, "w-1");
  if (!abilitiesSuppressed(s, "w-1")) throw new Error("not blank");
});

it("copies the predicate", () => {
  const blank = s.lingeringEffects.some((e) => e.kind === "ability_blank");
  if (!blank) throw new Error("not blank");
});

it("fires the real trigger", () => {
  unblankedThenBlanked(
    () => s,
    "w-1",
    (x) => x,
  );
});
