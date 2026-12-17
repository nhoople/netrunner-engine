/**
 * Cortez Chip: the Runner chooses the ice whose rez costs more, written from
 * the CR and the printed text alone.
 *
 * - Cortez Chip: "[trash]: Choose a piece of ice. The Corp must pay
 *   2[credit] as an additional cost to rez that ice until the end of the
 *   turn."
 * - CR 1.14.5: the controller of an ability makes any choices required.
 *   CR 1.15.2b, 1.15.2c: only installed ice is a valid target.
 * - Ice Wall rez cost 1; Enigma rez cost 3.
 */
import { describe, expect, it } from "vitest";
import { legalActions, queryLegality } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { drive, must } from "../../rulings/rulings-helpers.js";

/** The seats `queryLegality` lets answer the open choice. */
function choosers(s: GameState): string[] {
  return [
    ...new Set(
      queryLegality(s)
        .legal.filter((e) => e.action.type === "choose_option")
        .map((e) => e.actor),
    ),
  ];
}

function optionIds(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "choose_option" ? [a.optionId] : [],
  );
}

/** Ice Wall on HQ and Enigma on R&D, unrezzed; Cortez Chip installed and trashed. */
function trashed(): GameState {
  let s = newGame({ hq: ["ice-wall", "enigma"], grip: ["cortez-chip"] });
  // The Corp's credits for both rezzes: not under test.
  s.corp.credits = 10;
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "enigma-1", { ice: "rd" });
  s = toRunnerAction(endTurn(s));
  s = runnerInstall(s, "cortez-chip-1");
  return act(s, {
    type: "use_paid_ability",
    cardId: "cortez-chip-1",
    abilityId: "cortez-chip-rez",
  });
}

/** The Corp's credits spent rezzing `iceId` as the Runner approaches it on `server`. */
function rezAtApproach(
  s: GameState,
  server: "hq" | "rd",
  iceId: string,
): { s: GameState; paid: number } {
  s = startRun(s, server, "approach_ice", 0);
  s = must(s, { type: "pass_window" });
  const credits = s.corp.credits;
  s = must(s, { type: "rez_ice", cardId: iceId });
  const seen = engineIdView(s, "runner")
    .servers.find((x) => x.id === server)
    ?.ice.find((i) => i.id === iceId);
  expect(seen?.rezzed).toBe(true);
  const paid = credits - s.corp.credits;
  return { s: drive(s, (x) => !x.run), paid };
}

describe("Cortez Chip: the Runner chooses the ice (CR 1.14.5, 1.15.2b)", () => {
  it("the Runner, not the Corp, chooses between exactly the two installed ice", () => {
    const s = trashed();
    expect(s.runner.discardPile).toEqual(["cortez-chip-1"]);
    expect(choosers(s)).toEqual(["runner"]);
    const named = optionIds(s).map(
      (id) =>
        ["ice-wall-1", "enigma-1"].find((card) => id.includes(card)) ?? id,
    );
    expect(anyOrder(named)).toEqual(anyOrder(["ice-wall-1", "enigma-1"]));
  });

  it("choosing Enigma: this turn Enigma costs 2 more to rez (5) and Ice Wall its printed 1", () => {
    let s = trashed();
    const enigma = optionIds(s).find((id) => id.includes("enigma-1"));
    expect(enigma).toBeDefined();
    s = act(s, { type: "choose_option", optionId: enigma! });
    const rd = rezAtApproach(s, "rd", "enigma-1");
    expect(rd.paid).toBe(5);
    const hq = rezAtApproach(rd.s, "hq", "ice-wall-1");
    expect(hq.paid).toBe(1);
  });

  it("choosing Ice Wall: this turn Ice Wall costs 2 more to rez (3) and Enigma its printed 3", () => {
    let s = trashed();
    const wall = optionIds(s).find((id) => id.includes("ice-wall-1"));
    expect(wall).toBeDefined();
    s = act(s, { type: "choose_option", optionId: wall! });
    const hq = rezAtApproach(s, "hq", "ice-wall-1");
    expect(hq.paid).toBe(3);
    const rd = rezAtApproach(hq.s, "rd", "enigma-1");
    expect(rd.paid).toBe(3);
  });
});
