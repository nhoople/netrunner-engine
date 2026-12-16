/**
 * Records which abilities resolve (CR audit tool 1.18). Not a test file.
 *
 * The recorder is the engine's own debug hook (src/debug/abilityFire.ts):
 * `evalEffect`, `applyChooseCard` and `collectCandidateActions` report to it
 * where they are defined, in the tests, the playout workers and
 * netrunner-game's visibility fuzz alike. These are its names in the tests.
 */
export {
  abilityFirePaused as paused,
  setAbilityFireSink as setSink,
} from "../../src/debug/abilityFire.js";
export type { AbilityFireSink as Sink } from "../../src/debug/abilityFire.js";
