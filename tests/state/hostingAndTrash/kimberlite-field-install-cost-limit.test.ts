/**
 * Kimberlite Field: the Runner card trashed must have a printed install cost
 * no greater than the printed rez cost of the Corp card trashed. Written
 * from the CR and the printed text alone.
 *
 * Kimberlite Field: "When you score this agenda, you may trash 1 of your
 * rezzed cards. If you do, trash 1 installed Runner card with a printed
 * install cost equal to or less than the printed rez cost of the Corp card
 * you trashed."
 *
 * - CR 1.15.2: the Corp resolves its agenda's ability and chooses.
 * - CR 1.15.2b: only valid targets: Ice Wall's printed rez cost is 1, so
 *   Akamatsu Mem Chip (install 1) and Datasucker (install 1) are valid and
 *   Corroder (install 2) is not; Enigma's is 3, so all three are valid.
 * - CR 1.15.2e: with no valid target, none is chosen.
 * - CR 1.19.1: a trashed card goes to its owner's heap or Archives.
 */
import { describe, expect, it } from "vitest";
import { queryLegality } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Side } from "../../../src/state/types/shared.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  score,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";

const RIG = ["akamatsu-mem-chip-1", "datasucker-1", "corroder-1"];

/** The cards among `ids` that `side` may choose now. */
function offered(s: GameState, side: Side, ids: readonly string[]): string[] {
  const legal = queryLegality(s).legal.filter((e) => e.actor === side);
  return ids.filter((id) =>
    legal.some(
      ({ action: a }) =>
        (a.type === "choose_option" && a.optionId.includes(id)) ||
        (a.type === "choose_trash_program" && a.cardId === id),
    ),
  );
}

/** `side` chooses `id` among the offered cards. */
function choose(s: GameState, side: Side, id: string): GameState {
  const entry = queryLegality(s).legal.find(
    ({ actor, action: a }) =>
      actor === side &&
      ((a.type === "choose_option" && a.optionId.includes(id)) ||
        (a.type === "choose_trash_program" && a.cardId === id)),
  );
  if (!entry) throw new Error(`${side} is not offered ${id}`);
  return act(s, entry.action);
}

/**
 * Corp turn 1: `ice` protecting HQ, Kimberlite Field in a new remote,
 * advanced once. Runner turn 1: `rig` installed, then a run on HQ where the
 * Corp rezzes the ice and its subroutines end the run. Corp turn 2:
 * Kimberlite Field advanced 3 more times and scored, then the Corp trashes
 * the ice. Returns there. The Corp's credits are set on turn 2: what it
 * paid with is not what these tests are about.
 */
function scoredTrashing(ice: string, rig: readonly string[]): GameState {
  let s = newGame({
    hq: [ice.replace(/-1$/, ""), "kimberlite-field"],
    grip: rig.map((id) => id.replace(/-1$/, "")),
  });
  s = corpInstall(s, ice, { ice: "hq" });
  s = corpInstall(s, "kimberlite-field-1", "new");
  s = advance(s, "kimberlite-field-1");
  s = endTurn(s);
  for (const id of rig) s = runnerInstall(s, id);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [ice] });
  s = passRun(s);
  s = toCorpAction(endTurn(s));
  expect(s.cards[ice]!.rezzed).toBe(true);
  s.corp.credits = 10;
  for (let i = 0; i < 3; i++) s = advance(s, "kimberlite-field-1");
  s = score(s, "kimberlite-field-1");
  expect(s.pendingChoice?.chooser).toBe("corp");
  return choose(s, "corp", ice);
}

describe("Kimberlite Field trashes a Runner card whose printed install cost is at most the trashed Corp card's printed rez cost (CR 1.15.2b)", () => {
  it("after trashing Ice Wall (rez 1), the Corp is offered Akamatsu Mem Chip and Datasucker, not Corroder, and Datasucker is trashed (CR 1.15.2b, 1.19.1)", () => {
    let s = scoredTrashing("ice-wall-1", RIG);
    expect(s.corp.discardPile).toContain("ice-wall-1");
    expect(anyOrder(offered(s, "corp", RIG))).toEqual(
      anyOrder(["akamatsu-mem-chip-1", "datasucker-1"]),
    );
    expect(offered(s, "runner", RIG)).toEqual([]);
    s = choose(s, "corp", "datasucker-1");

    expect(s.pendingChoice).toBeNull();
    expect(offered(s, "corp", RIG)).toEqual([]);
    expect(s.runner.discardPile).toEqual(["datasucker-1"]);
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["akamatsu-mem-chip-1", "corroder-1"]),
    );
    expect(s.corp.scoreArea).toContain("kimberlite-field-1");
  });

  it("after trashing Enigma (rez 3), Corroder is offered too (CR 1.15.2b)", () => {
    let s = scoredTrashing("enigma-1", RIG);
    expect(s.corp.discardPile).toContain("enigma-1");
    expect(anyOrder(offered(s, "corp", RIG))).toEqual(anyOrder(RIG));
    s = choose(s, "corp", "corroder-1");

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual(["corroder-1"]);
  });

  it("with only Corroder installed, trashing Ice Wall trashes no Runner card (CR 1.15.2e)", () => {
    const s = scoredTrashing("ice-wall-1", ["corroder-1"]);

    expect(s.corp.discardPile).toContain("ice-wall-1");
    expect(s.pendingChoice).toBeNull();
    expect(offered(s, "corp", ["corroder-1"])).toEqual([]);
    expect(s.runner.installed).toEqual(["corroder-1"]);
    expect(s.runner.discardPile).toEqual([]);
  });
});
