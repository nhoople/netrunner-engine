/**
 * LEO Construction: Labor Solutions trashes a rezzed bioroid at the attacked
 * server to end the run, once per turn, written from the CR and the printed
 * text alone.
 *
 * LEO Construction: "Once per turn → Trash 1 rezzed bioroid card in the
 * root of or protecting the attacked server: End the run."
 * Eli 1.0 and Ichi 1.0 are bioroid ice; Ice Wall is not a bioroid.
 *
 * - CR 1.16.1: "If a player cannot pay the full cost of an ability, they
 *   cannot use the effect." With no rezzed bioroid at the attacked server
 *   the ability cannot be used.
 * - CR 1.15.2b, 1.15.2c: the Corp, who pays, picks among valid cards only:
 *   Ichi 1.0 protecting R&D is not at the attacked server (HQ).
 * - CR 9.1.6 ("Once per turn"): the ability cannot be used again this turn.
 * - CR 1.19.1: trashing moves a card to its owner's discard pile.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  passRun,
  startRun,
} from "../../helpers/game.js";
import { must } from "../../rulings/rulings-helpers.js";

const LEO: Action = {
  type: "use_paid_ability",
  cardId: "leo-construction-labor-solutions-1",
  abilityId: "leo-etr",
};

const listed = (s: GameState, action: Action) =>
  legalActions(s).some((a) => JSON.stringify(a) === JSON.stringify(action));

/**
 * Corp turn 1: Ice Wall then Eli 1.0 protecting HQ (Eli outermost), Ichi
 * 1.0 protecting R&D. Runner turn 1: a run on HQ where the Corp rezzes Ice
 * Wall, and a run on R&D where the Corp rezzes Ichi 1.0. Runner turn 2: a
 * run on HQ, at the approach to Eli 1.0, unrezzed. With `rezEli`, the Corp
 * rezzes Eli 1.0 there.
 */
function approachEli(rezEli: boolean): GameState {
  let s = newGame({
    corpIdentity: "leo-construction-labor-solutions",
    hq: ["ice-wall", "eli-1-0", "ichi-1-0"],
    grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "eli-1-0-1", { ice: "hq" });
  s = corpInstall(s, "ichi-1-0-1", { ice: "rd" });
  s = endTurn(s);
  // Credits for the rez costs: how the Corp got them is not under test.
  s.corp.credits = 20;
  expect(s.servers.hq.ice).toEqual(["eli-1-0-1", "ice-wall-1"]);
  s = startRun(s, "hq", "encounter_ice", 1, { rez: ["ice-wall-1"] });
  s = passRun(s);
  s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ichi-1-0-1"] });
  s = passRun(s);
  expect(s.run).toBeNull();
  expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
  expect(s.cards["ichi-1-0-1"]!.rezzed).toBe(true);
  s = startRun(endTurn(s), "hq", "approach_ice", 0);
  if (rezEli) {
    const rezEliAction: Action = { type: "rez_ice", cardId: "eli-1-0-1" };
    while (!listed(s, rezEliAction)) s = must(s, { type: "pass_window" });
    s = must(s, rezEliAction);
    expect(s.cards["eli-1-0-1"]!.rezzed).toBe(true);
  }
  return s;
}

describe("LEO Construction: once per turn, trash 1 rezzed bioroid at the attacked server: end the run (CR 1.16.1, 1.15.2b, 9.1.6)", () => {
  it("on the approach to rezzed Eli 1.0 on HQ, the Corp is offered only Eli 1.0 (not Ice Wall, not Ichi 1.0 on R&D); Eli is trashed and the run ends", () => {
    let s = approachEli(true);
    expect(s.run?.attackedServerId).toBe("hq");
    s = must(s, LEO);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const options = s.pendingChoice!.options;
    expect(options).toHaveLength(1);
    expect(options[0]!.id).toContain("eli-1-0-1");
    s = must(s, { type: "choose_option", optionId: options[0]!.id });
    expect(s.cards["eli-1-0-1"]!.zone).toBe("corp:archives");
    expect(s.cards["ice-wall-1"]!.zone).not.toBe("corp:archives");
    expect(s.cards["ichi-1-0-1"]!.zone).not.toBe("corp:archives");
    expect(s.run).toBeNull();
  });

  it("once per turn: on a second run the same turn, on R&D with Ichi 1.0 rezzed, the ability cannot be used", () => {
    let s = approachEli(true);
    s = must(s, LEO);
    s = must(s, {
      type: "choose_option",
      optionId: s.pendingChoice!.options[0]!.id,
    });
    expect(s.run).toBeNull();
    const turn = s.turnNumber;
    s = startRun(s, "rd", "approach_ice", 0);
    expect(s.turnNumber).toBe(turn);
    expect(s.cards["ichi-1-0-1"]!.rezzed).toBe(true);
    expect(listed(s, LEO)).toBe(false);
    expect(applyAction(s, LEO).ok).toBe(false);
  });

  it("control: with no rezzed bioroid at HQ (Eli 1.0 unrezzed) the Corp cannot use the ability (applyAction refuses it)", () => {
    const s = approachEli(false);
    expect(s.run?.attackedServerId).toBe("hq");
    expect(applyAction(s, LEO).ok).toBe(false);
  });

  it("with no rezzed bioroid at HQ (Eli 1.0 unrezzed) the ability is not among the legal actions", () => {
    const s = approachEli(false);
    expect(s.run?.attackedServerId).toBe("hq");
    expect(listed(s, LEO)).toBe(false);
  });
});
