/**
 * A1 (TL-backfill-1, area 7): Archer's additional cost to rez, "forfeit 1
 * agenda", paid with the rez action while the Corp has two agendas in its
 * score area. The Corp chooses which agenda pays the cost, and only that
 * agenda leaves the score area (CR 1.16.4, 1.16.10, 8.2.5).
 *
 * Written from the CR and the printed text only (tests/README.md).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

function step(s: GameState, action: Action): GameState {
  expect(
    legalActions(s).some((a) => JSON.stringify(a) === JSON.stringify(action)),
    `${JSON.stringify(action)} listed at ${s.timingKey}`,
  ).toBe(true);
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} refused: ${r.error}`);
  return r.state;
}

/**
 * Two Hostile Takeovers scored, Archer unrezzed protecting HQ, and the
 * Runner approaching it, at the point where the Corp may rez it (CR 6.9.2b).
 * The Corp identity has no ability that opens a choice on the way.
 */
function approachArcher(): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "hostile-takeover", "archer"],
    corpIdentity: "weyland-consortium-building-a-better-world",
  });
  s = installAndScore(s, "hostile-takeover-1");
  s = installAndScore(s, "hostile-takeover-2");
  s = toCorpAction(s);
  s = corpInstall(s, "archer-1", { ice: "hq" });
  s = endTurn(s);
  s = startRun(s, "hq", "approach_ice", 0);
  // Pass priority until the Corp may rez Archer.
  for (let i = 0; i < 4; i++) {
    const rez = legalActions(s).find(
      (a) => a.type === "rez_ice" && a.cardId === "archer-1",
    );
    if (rez) return s;
    s = step(s, { type: "pass_window" });
  }
  throw new Error(`Archer is never offered for rez (at ${s.timingKey})`);
}

describe("Archer: the Corp chooses which agenda to forfeit to rez it (CR 1.16.10, 8.2.5)", () => {
  it("both scored agendas are offered as the forfeit for Archer's additional cost", () => {
    let s = approachArcher();
    expect(anyOrder(s.corp.scoreArea)).toEqual(
      anyOrder(["hostile-takeover-1", "hostile-takeover-2"]),
    );
    s = step(s, { type: "rez_ice", cardId: "archer-1" });
    const offered = legalActions(s)
      .filter((a) => a.type === "choose_option")
      .map((a) => (a as { optionId: string }).optionId);
    // Each scored agenda can pay the cost: the Corp picks one of the two.
    const forHt1 = offered.filter((id) => id.includes("hostile-takeover-1"));
    const forHt2 = offered.filter((id) => id.includes("hostile-takeover-2"));
    expect(forHt1).toHaveLength(1);
    expect(forHt2).toHaveLength(1);
  });

  for (const [chosen, kept] of [
    ["hostile-takeover-1", "hostile-takeover-2"],
    ["hostile-takeover-2", "hostile-takeover-1"],
  ] as const) {
    it(`forfeiting ${chosen} removes only ${chosen} from the score area, and Archer is rezzed for 4 credits`, () => {
      let s = approachArcher();
      const before = snapshot(s);
      s = step(s, { type: "rez_ice", cardId: "archer-1" });
      const option = legalActions(s).find(
        (a) => a.type === "choose_option" && a.optionId.includes(chosen),
      );
      expect(option, `an option to forfeit ${chosen}`).toBeDefined();
      s = step(s, option!);
      expect(s.pendingChoice).toBeFalsy();
      // CR 8.2.5: forfeit moves the agenda from the score area to the
      // removed-from-game zone. Archer's printed rez cost is 4.
      expectStateDelta(before, s, {
        "corp.credits": -4,
        "corp.scoreArea": { to: [kept] },
        [`cards.${chosen}.zone`]: { to: "removed-from-game" },
        "cards.archer-1.rezzed": { to: true },
      });
      expect(s.cards[kept]!.zone).toBe(before.cards[kept]!.zone);
    });
  }
});
