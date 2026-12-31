/**
 * Chiyashi looks for an installed AI, and a facedown card is not one,
 * written from the CR and the printed text alone.
 *
 * - Chiyashi (barrier, strength 8, three subroutines): "Whenever the Runner
 *   breaks a subroutine on Chiyashi while there is an AI installed, trash
 *   the top 2 cards of the Runner's stack."
 * - Apex: Invasive Predator: "When your turn begins, you may install 1 card
 *   from your grip facedown."
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active."
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  declineOffer,
  newGame,
  runnerInstall,
  startRun,
  takeOffer,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";

const CHIYASHI = "chiyashi-1";
const CORRODER = "corroder-1";
const CRYPSIS = "crypsis-1";

/**
 * Chiyashi protects HQ, and Apex has Corroder installed. Crypsis, an AI, is
 * in the grip, faceup in the rig (installed with a click) or facedown there
 * (installed by Apex as the turn began). The Runner is at an action.
 */
function board(crypsis: "in the grip" | "faceup" | "facedown"): GameState {
  let s = newGame({
    hq: ["chiyashi"],
    grip: ["corroder", "crypsis"],
    stack: Array<string>(8).fill("sure-gamble"),
    runnerIdentity: "apex-invasive-predator",
  });
  // Credits for the rez, the installs and the breaks: not what is under test.
  s.corp.credits = 30;
  s = corpInstall(s, CHIYASHI, { ice: "hq" });
  s = toTurnBeginChoice(s, "runner");
  s.runner.credits = 40;
  s =
    crypsis === "facedown"
      ? takeOffer(takeOffer(s, "facedown"), "Crypsis")
      : declineOffer(s);
  s = runnerInstall(toRunnerAction(s), CORRODER);
  if (crypsis === "faceup") s = runnerInstall(s, CRYPSIS);
  expect(s.runner.installed.includes(CRYPSIS)).toBe(crypsis !== "in the grip");
  if (crypsis !== "in the grip") {
    expect(s.cards[CRYPSIS]!.faceup).toBe(crypsis === "faceup");
  }
  return toRunnerAction(s);
}

/** Encounter Chiyashi with Corroder raised from strength 2 to 8. */
function encounter(s: GameState): GameState {
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [CHIYASHI] });
  for (let i = 0; i < 6; i++) {
    s = act(s, {
      type: "use_paid_ability",
      cardId: CORRODER,
      abilityId: "corroder-pump",
    });
  }
  return s;
}

/** Corroder breaks each of Chiyashi's subroutines in `subs`. */
function breakSubs(s: GameState, subs: readonly number[]): GameState {
  for (const subIndex of subs) {
    s = act(s, { type: "break_subroutine", breakerId: CORRODER, subIndex });
  }
  return s;
}

function expectNothingTrashed(before: GameState, after: GameState): void {
  expect(after.runner.deck).toEqual(before.runner.deck);
  expect(after.runner.discardPile).toEqual(before.runner.discardPile);
}

describe("Chiyashi and an AI installed facedown (card text; CR 8.1.4a)", () => {
  it("with Crypsis facedown, breaking a subroutine trashes nothing from the stack: a facedown card has no subtypes", () => {
    const s = encounter(board("facedown"));
    expectNothingTrashed(s, breakSubs(s, [0]));
  });

  it("with Crypsis facedown, breaking all three subroutines and playing the run out trashes nothing from the stack", () => {
    const s = encounter(board("facedown"));
    expectNothingTrashed(s, toRunnerAction(breakSubs(s, [0, 1, 2])));
  });

  it("control: with Crypsis faceup, each subroutine Corroder breaks trashes the top 2 cards of the stack", () => {
    const start = encounter(board("faceup"));
    let s = start;
    for (const sub of [0, 1]) {
      const before = snapshot(s);
      s = breakSubs(s, [sub]);
      expectStateDelta(before, s, {
        "runner.deck": { to: before.runner.deck.slice(2) },
      });
      expect(s.runner.discardPile).toEqual(
        expect.arrayContaining(before.runner.deck.slice(0, 2)),
      );
      expect(s.runner.discardPile).toHaveLength(
        before.runner.discardPile.length + 2,
      );
    }
  });

  it("control: with Crypsis in the grip, no AI is installed and nothing is trashed", () => {
    const s = encounter(board("in the grip"));
    expectNothingTrashed(s, breakSubs(s, [0]));
  });
});
