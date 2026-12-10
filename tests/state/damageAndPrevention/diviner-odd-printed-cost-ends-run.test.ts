/**
 * Diviner ends the run only when the card its net damage trashes has an
 * odd printed play or install cost (area 9, damage; written from the rules
 * and the printed text alone, TL-backfill-1 F3).
 *
 * Diviner: "[subroutine] Do 1 net damage. If you trash a card this way with
 * a printed play or install cost that is an odd number, end the run. (0 is
 * not odd.)" CR 10.4.2a: "For each point of damage suffered, the player
 * responsible for the damage trashes 1 randomly-chosen card from the
 * grip." CR 1.2.1: the card's text is followed as printed, so what decides
 * is the trashed card's printed cost, and nothing else (not the number of
 * cards left in the grip).
 *
 * Each game: the Corp installs Diviner protecting HQ; on the Runner's turn
 * the Runner installs their default program (Marjanah), so the grip holds
 * only the cards dealt, then runs HQ. The Corp rezzes Diviner on approach, the Runner
 * breaks nothing, and the subroutine trashes the one grip card. Printed
 * costs: Armitage Codebusting installs for 1, Daily Casts for 3, Sure
 * Gamble plays for 5 (odd); Dirty Laundry plays for 2 (even) and Easy Mark
 * for 0 (not odd). Two more games hold two copies of one card, so the card
 * trashed is known and one card (an odd count) is left in the grip.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  corpInstall,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const DIVINER = "diviner-1";

/**
 * Diviner rezzed on HQ and the Runner encountering it with `copies` copies
 * of `defId` the only cards in the grip.
 */
function encounterDivinerHolding(defId: string, copies = 1): GameState {
  let s = newGame({ hq: ["diviner"], grip: Array<string>(copies).fill(defId) });
  s = corpInstall(s, DIVINER, { ice: "hq" });
  s = toRunnerAction(s);
  s = runnerInstall(s, "runner-program-1");
  expect(s.runner.hand).toHaveLength(copies);
  return startRun(s, "hq", "encounter_ice", 0, { rez: [DIVINER] });
}

/**
 * Let the subroutine resolve unbroken: pass each window (and take the
 * damage if the Runner is asked) until the run is no longer at the
 * encounter with Diviner. Returns the state then.
 */
function letSubroutineResolve(s: GameState): GameState {
  for (let i = 0; i < 20; i++) {
    const run = getPublicView(s, "runner").run;
    if (!run || run.phase !== "encounter_ice") return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "accept_damage") ??
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "continue_run");
    if (!next) {
      throw new Error(
        `no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(result.error);
    s = result.state;
  }
  throw new Error(`the encounter did not end (at ${s.timingKey})`);
}

describe("Diviner: end the run if its net damage trashes a card with an odd printed play or install cost (CR 10.4.2a, 1.2.1)", () => {
  it.each([
    ["armitage-codebusting", "install cost 1"],
    ["daily-casts", "install cost 3"],
    ["sure-gamble", "play cost 5"],
  ])("trashing %s (%s, odd) ends the run", (defId) => {
    const s = letSubroutineResolve(encounterDivinerHolding(defId));
    const view = engineIdView(s, "runner");
    expect(view.self.discardPile).toEqual([`${defId}-1`]);
    expect(view.self.handCount).toBe(0);
    expect(view.run).toBeNull();
  });

  it.each([
    ["dirty-laundry", "play cost 2"],
    ["easy-mark", "play cost 0"],
  ])(
    "control: trashing %s (%s, not odd) does not end the run, though the grip is left empty",
    (defId) => {
      const s = letSubroutineResolve(encounterDivinerHolding(defId));
      const view = engineIdView(s, "runner");
      expect(view.self.discardPile).toEqual([`${defId}-1`]);
      expect(view.self.handCount).toBe(0);
      expect(view.run).not.toBeNull();
      expect(view.run?.phase).not.toBe("encounter_ice");
    },
  );

  it("two Sure Gambles in the grip: the one trashed plays for 5 (odd), so the run ends though one card (an odd count) is left", () => {
    const s = letSubroutineResolve(encounterDivinerHolding("sure-gamble", 2));
    const view = engineIdView(s, "runner");
    expect(view.self.discardPile).toHaveLength(1);
    expect(view.self.handCount).toBe(1);
    expect(view.run).toBeNull();
  });

  it("control: two Dirty Laundries in the grip: the one trashed plays for 2 (even), so the run goes on though one card (an odd count) is left", () => {
    const s = letSubroutineResolve(encounterDivinerHolding("dirty-laundry", 2));
    const view = engineIdView(s, "runner");
    expect(view.self.discardPile).toHaveLength(1);
    expect(view.self.handCount).toBe(1);
    expect(view.run).not.toBeNull();
    expect(view.run?.phase).not.toBe("encounter_ice");
  });
});
