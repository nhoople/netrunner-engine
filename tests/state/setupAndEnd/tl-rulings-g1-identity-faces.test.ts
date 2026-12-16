/**
 * TL-rulings batch g1 (gap-finder run G1, CR 1.5): which copy and which face
 * of an identity is in play, written from the rules and printed text alone.
 *
 * - Méliès U: Only the Brightest: "When your discard phase ends, secretly
 *   set your identity to any copy of Méliès U: Only the Brightest. When the
 *   Runner makes a successful run on a central server, flip this identity."
 *   CR 1.5.2b: "the player secretly chooses either their current identity
 *   card or 1 of the Méliès U identity cards outside the game ... The chosen
 *   identity card always enters the play area with its Méliès U: Only the
 *   Brightest side faceup."
 * - Rebirth: "Switch your identity with another identity from the same
 *   faction. Remove Rebirth from the game instead of trashing it." CR 1.5.4d:
 *   "If the Runner switches their identity with a double-sided identity, it
 *   enters play with the front side faceup. If the Runner switches a
 *   double-sided identity with another identity, the new identity enters
 *   play faceup regardless of the previous identity's current status."
 *   CR 1.5.4b: "If an identity card leaves the play area, it must be
 *   returned to the pile outside the game."
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  play,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { drive } from "../../rulings/rulings-helpers.js";

/**
 * From the Corp's first action: the Corp takes a credit with each click and
 * plays on to the end of its discard phase, where Méliès U's choice opens.
 */
function toMeliesChoice(s: GameState): GameState {
  for (let click = 0; click < 3; click++) {
    s = act(s, { type: "basic_gain_credit" });
  }
  s = drive(s, () => false);
  expect(
    s.pendingChoice?.options.map((o) => o.id),
    "Méliès U's choice is open",
  ).toEqual(
    expect.arrayContaining([
      "melies-face:hq",
      "melies-face:rd",
      "melies-face:archives",
    ]),
  );
  return s;
}

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

describe("Méliès U: the copy the Corp sets is secret (CR 1.5.2b)", () => {
  it("G1-5: the Runner's seat view is the same whichever copy the Corp chose, right after the choice and at the Runner's first action", () => {
    const atChoice = toMeliesChoice(
      newGame({ corpIdentity: "melies-u-only-the-brightest" }),
    );
    const hq = choose(atChoice, "melies-face:hq");
    const archives = choose(atChoice, "melies-face:archives");
    expect(getPublicView(archives, "runner")).toEqual(
      getPublicView(hq, "runner"),
    );
    expect(getPublicView(toRunnerAction(archives), "runner")).toEqual(
      getPublicView(toRunnerAction(hq), "runner"),
    );
  });
});

describe("Méliès U: the copy set at the end of the discard phase is front side faceup (CR 1.5.2b)", () => {
  it("G1-6: flipped after the Runner's successful run on HQ, the identity is front side faceup once the Corp keeps the same copy", () => {
    let s = newGame({ corpIdentity: "melies-u-only-the-brightest" });
    const id = s.corp.identityId;
    s = choose(toMeliesChoice(s), "melies-face:rd");

    // The Runner's successful run on a central server flips it.
    s = passRun(startRun(s, "hq", "breach", null));
    expect(s.cards[id]!.identityFlipped, "flipped by the run").toBe(true);

    // The Corp's next discard phase ends: it keeps the same copy.
    s = endTurn(s);
    s = choose(toMeliesChoice(s), "melies-face:rd");
    expect(engineIdView(s, "runner").opponent.identityId).toBe(id);
    expect(s.cards[id]!.faceup).toBe(true);
    expect(s.cards[id]!.identityFlipped ?? false).toBe(false);
  });
});

describe("Rebirth with a double-sided identity (CR 1.5.4d)", () => {
  it("G1-14 (a): Reina Roja plays Rebirth choosing Hoshiko Shiro: Hoshiko is the identity, front side faceup", () => {
    let s = newGame({
      runnerIdentity: "reina-roja-freedom-fighter",
      grip: ["rebirth"],
    });
    // The extra identity brought along with the deck (CR 1.5.4a).
    const hoshiko = putCard(
      s,
      "hoshiko-shiro-untold-protagonist",
      "runner:outside-game-identities",
    ).id;
    s = toRunnerAction(s);
    s = play(s, "rebirth-1");
    for (const option of s.pendingChoice?.options ?? []) {
      if (option.id.includes("hoshiko")) s = choose(s, option.id);
    }
    expect(engineIdView(s, "runner").self.identityId).toBe(hoshiko);
    expect(engineIdView(s, "corp").opponent.identityId).toBe(hoshiko);
    expect(s.cards[hoshiko]!.faceup).toBe(true);
    expect(s.cards[hoshiko]!.identityFlipped ?? false).toBe(false);
  });

  it("G1-14 (b): flipped Hoshiko Shiro plays Rebirth choosing Reina Roja: Reina enters faceup and Hoshiko goes to the pile outside the game (CR 1.5.4b)", () => {
    let s = newGame({
      runnerIdentity: "hoshiko-shiro-untold-protagonist",
      grip: ["rebirth"],
    });
    const hoshiko = s.runner.identityId;
    // The extra identity brought along with the deck (CR 1.5.4a).
    const reina = putCard(
      s,
      "reina-roja-freedom-fighter",
      "runner:outside-game-identities",
    ).id;

    // The Runner accesses a card this turn; Hoshiko flips as the turn ends.
    s = passRun(startRun(s, "hq", "breach", null));
    s = toRunnerAction(endTurn(s));
    expect(s.cards[hoshiko]!.identityFlipped, "Hoshiko flipped").toBe(true);

    s = play(s, "rebirth-1");
    for (const option of s.pendingChoice?.options ?? []) {
      if (option.id.includes("reina")) s = choose(s, option.id);
    }
    expect(engineIdView(s, "runner").self.identityId).toBe(reina);
    expect(s.cards[reina]!.faceup).toBe(true);
    expect(s.cards[reina]!.identityFlipped ?? false).toBe(false);
    expect(s.cards[hoshiko]!.zone).toBe("runner:outside-game-identities");
  });

  // TL-rulings finding: Rebirth goes to the heap after it resolves, not out
  // of the game as its text says ("Remove Rebirth from the game instead of
  // trashing it"), CR 1.2.1, 8.6. Found beside G1-14; filed to area 11,
  // which owns the event play path.
  it.skip("G1-14 (extra): Rebirth is removed from the game, not trashed (CR 1.2.1; filed, area 11)", () => {
    let s = newGame({
      runnerIdentity: "reina-roja-freedom-fighter",
      grip: ["rebirth"],
    });
    putCard(
      s,
      "hoshiko-shiro-untold-protagonist",
      "runner:outside-game-identities",
    );
    s = toRunnerAction(s);
    s = play(s, "rebirth-1");
    for (const option of s.pendingChoice?.options ?? []) {
      if (option.id.includes("hoshiko")) s = choose(s, option.id);
    }
    expect(engineIdView(s, "runner").self.discardPile).not.toContain(
      "rebirth-1",
    );
    expect(s.cards["rebirth-1"]!.zone).toBe("removed-from-game");
  });
});
