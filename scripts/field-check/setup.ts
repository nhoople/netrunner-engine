/** Collects the state invariant problems a test finds, for the runner to compare. */
import { existsSync } from "node:fs";
import { join } from "node:path";

const problems = new Set<string>();
(globalThis as Record<string, unknown>).__fieldProblems = problems;

const debug = join(process.cwd(), "src/debug");
if (existsSync(debug)) {
  const { setApplyHook } = await import(join(debug, "applyHook.ts"));
  const { checkInvariants } = await import(join(debug, "invariants.ts"));
  setApplyHook((state: unknown) => {
    for (const p of checkInvariants(state)) problems.add(p.code);
  });
}
