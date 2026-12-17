/**
 * The legality agreement check (`src/debug/legalityAgreement.ts`) with an
 * identity's ability named wrongly in a hand-made list: an identity's
 * ability may be named as the identity's ability or as a paid ability of the
 * identity card, and a move naming a card not in the game is refused, not a
 * crash.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  legalityDisagreements,
  type Disagreement,
} from "../../src/debug/legalityAgreement.js";
import { corpInstall, newGame, toRunnerAction } from "../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
});

/** Omar Keung's first action, 1 tag, with Sure Gamble, Easy Mark, Dirty Laundry and Corroder in the grip. */
function omarAction(): GameState {
  let s = newGame({
    runnerIdentity: "omar-keung-conspiracy-theorist",
    hq: ["pad-campaign"],
    grip: ["sure-gamble", "easy-mark", "dirty-laundry", "corroder"],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = toRunnerAction(s);
  // Set directly: how the Runner was tagged is not what the test is about.
  s.runner.tags = 1;
  return s;
}

const same = (d: Disagreement, a: Action) =>
  JSON.stringify(d.action) === JSON.stringify(a);

describe("an identity's ability named in a hand-made list (CR 5.2.7, 9.2.7a)", () => {
  const madeUp: Action = {
    type: "use_identity_ability",
    abilityId: "no-such-ability",
  };
  const unknownCard: Action = {
    type: "use_paid_ability",
    cardId: "no-such-card",
    abilityId: "no-such-ability",
  };
  // Corroder's "1[credit]: +1 strength." named as the identity's ability.
  const corroderAsIdentity: Action = {
    type: "use_identity_ability",
    abilityId: "corroder-pump",
  };
  const list = [madeUp, unknownCard, corroderAsIdentity];

  it("Omar Keung's real ability is reported as accepted but not listed, in the form the real list uses", () => {
    const s = omarAction();
    // Omar Keung: "Once per turn → [click]: Run Archives. ..."
    const real = legalActions(s).find(
      (a) =>
        (a.type === "use_identity_ability" &&
          a.abilityId === "omar-archives") ||
        (a.type === "use_paid_ability" &&
          a.cardId === s.runner.identityId &&
          a.abilityId === "omar-archives"),
    );
    expect(real).toBeDefined();
    const found = legalityDisagreements(s, list);
    expect(
      found.filter((d) => d.code === "ACCEPTED_UNLISTED" && same(d, real!)),
    ).toHaveLength(1);
  });

  it("the move on a card not in the game is reported as listed but refused, naming the raw id", () => {
    const s = omarAction();
    const found = legalityDisagreements(s, list);
    expect(found.filter((d) => same(d, unknownCard))).toEqual([
      expect.objectContaining({
        code: "LISTED_REFUSED",
        defId: "no-such-card",
      }),
    ]);
  });

  it("the check does not crash: no move threw, and the made-up identity abilities are listed but refused", () => {
    const s = omarAction();
    let found: Disagreement[] = [];
    expect(() => {
      found = legalityDisagreements(s, list);
    }).not.toThrow();
    expect(found.filter((d) => d.code === "APPLY_THREW")).toEqual([]);
    for (const move of [madeUp, corroderAsIdentity]) {
      expect(
        found.filter((d) => same(d, move)).map((d) => d.code),
        JSON.stringify(move),
      ).toEqual(["LISTED_REFUSED"]);
    }
  });
});
