/**
 * What counts as a caught mutant, the one rule for a pull request
 * (stryker/pr-run.mjs, scripts/mutation-pr-list.ts) and the nightly baseline
 * (scripts/mutation-baseline.ts): a test failed on it, or it ran in circles
 * until Stryker's loop limit stopped it.
 *
 * Stryker also counts a mutant as caught when its tests run past the clock.
 * That says only that the tests were slow: in nightly run 51273871632, 1,075
 * mutants ended that way and 14 at the loop limit, and every one of the 1,075
 * had 200 or more test files to get through. Such a mutant is open, like a
 * survivor, until a test fails on it.
 *
 * Imports nothing, so CI jobs with no packages installed can load it.
 */

/**
 * Stryker lets a mutant run this many times its tests' measured time (plus
 * the config's timeoutMS and the first pass's overhead). That time leaves out
 * loading the test files, so a mutant that every test passes takes 1.4 to 2
 * times as long: Stryker's default of 1.5 stopped mutants that would have
 * survived, and mutants whose failing test came late. At 4 a pass has twice
 * the time it needs, so what still times out is stuck or very slow. One long
 * limit from the start, not a second try: a second Stryker run costs its
 * first pass over every test again, 15 to 25 minutes.
 */
export const TIMEOUT_FACTOR = 4;

/**
 * A mutant's status as we count it: Stryker's, but a timeout at the loop
 * limit is "LoopLimit", so "Timeout" is left for the clock alone.
 */
export function verdict({ status, statusReason }) {
  return status === "Timeout" && /^Hit limit reached/.test(statusReason ?? "")
    ? "LoopLimit"
    : status;
}

/** Whether a verdict means the mutant was caught. */
export function isCaught(status) {
  return status === "Killed" || status === "LoopLimit";
}
