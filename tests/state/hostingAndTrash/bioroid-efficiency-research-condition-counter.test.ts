/**
 * Bioroid Efficiency Research: it rezzes a bioroid for free and becomes a
 * condition counter on it, written from the CR and the printed text alone.
 *
 * - Bioroid Efficiency Research (operation, condition, play 3): "Rez a
 *   piece of bioroid ice, ignoring all costs, and install Bioroid
 *   Efficiency Research on that ice as a hosted condition counter with the
 *   text "Trash Bioroid Efficiency Research and derez host ice if all of
 *   its subroutines are broken during a single encounter.""
 * - Eli 1.0 (barrier, bioroid, rez 3): "Lose [click]: Break 1 subroutine on
 *   this ice. Only the Runner can use this ability." and two subroutines.
 * - CR 1.16.5c: ignoring "all costs" makes the total cost 0.
 * - CR 1.13.6d, 10.1.4: an operation becomes an installed counter through
 *   its own conversion; when the counter moves to another zone it reverts
 *   to a card with its printed characteristics and is trashed.
 * - CR 1.21.1: faceup cards are freely visible to all players.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  legalActions,
  queryLegality,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  startRun,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const ELI = "eli-1-0-1";
const BER = "bioroid-efficiency-research-1";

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

/** Eli 1.0 installed unrezzed protecting HQ; on the Corp's next turn, BER is played with exactly 3 credits. */
function played(): { before: GameState; s: GameState } {
  let s = newGame({ hq: ["eli-1-0", "bioroid-efficiency-research"] });
  s = corpInstall(s, ELI, { ice: "hq" });
  s = endTurn(s);
  s = endTurn(s);
  // Exactly the play cost: how the Corp got there is not under test.
  s.corp.credits = 3;
  const before = snapshot(s);
  s = play(s, BER);
  return { before, s };
}

/** Choose Eli 1.0 for Bioroid Efficiency Research. */
function chooseEli(s: GameState): GameState {
  const options = s.pendingChoice?.options ?? [];
  // Eli 1.0 is the only bioroid ice, so the only one offered (CR 1.15.2b).
  expect(options).toHaveLength(1);
  expect(options[0]!.label).toContain("Eli 1.0");
  return act(s, { type: "choose_option", optionId: options[0]!.id });
}

/** The cards the viewer sees hosted on HQ's ice `iceId`. */
function hostedOnHqIce(s: GameState, viewer: "corp" | "runner", iceId: string) {
  return engineIdView(s, viewer)
    .servers.find((x) => x.id === "hq")
    ?.ice.find((i) => i.id === iceId)?.hostedCards;
}

/** From the Corp's turn, the Runner runs HQ and encounters the rezzed Eli 1.0. */
function encounterEli(s: GameState): GameState {
  s = endTurn(s);
  return startRun(s, "hq", "encounter_ice", 0);
}

function breakSub(s: GameState, subIndex: number): GameState {
  const r = applyAction(s, { type: "break_bioroid_subroutine", subIndex });
  expect(r.ok, r.ok ? "" : r.error).toBe(true);
  return r.ok ? r.state : s;
}

describe("Bioroid Efficiency Research rezzes a bioroid ignoring all costs and becomes a faceup condition counter on it (CR 1.16.5c, 1.13.6d, 10.1.4)", () => {
  it("the Corp chooses the bioroid; the Corp pays 3 for the operation and nothing for the rez", () => {
    const { before, s: offered } = played();
    expect(choosers(offered)).toEqual(["corp"]);
    const s = chooseEli(offered);
    expectStateDelta(before, s, {
      "corp.credits": { from: 3, to: 0 },
      [`cards.${ELI}.rezzed`]: { from: false, to: true },
    });
  });

  it("Bioroid Efficiency Research is hosted faceup on Eli 1.0, and the Runner's view names it on that ice (CR 1.21.1)", () => {
    const s = chooseEli(played().s);
    expect(s.cards[BER]!.zone).toBe(`hosted:${ELI}`);
    expect(s.cards[BER]!.faceup).toBe(true);
    expect(s.corp.hand).not.toContain(BER);
    expect(s.corp.discardPile).not.toContain(BER);
    for (const viewer of ["runner", "corp"] as const) {
      expect(
        hostedOnHqIce(s, viewer, ELI)?.map((c) => [c.id, c.title, c.faceup]),
      ).toEqual([[BER, "Bioroid Efficiency Research", true]]);
    }
  });

  it("when the Runner breaks both of Eli 1.0's subroutines with 2 clicks, the counter is trashed to Archives faceup as an operation and Eli 1.0 is derezzed (CR 10.1.4)", () => {
    let s = encounterEli(chooseEli(played().s));
    const clicks = s.runner.clicks;
    s = breakSub(s, 0);
    s = breakSub(s, 1);
    expect(s.runner.clicks).toBe(clicks - 2);
    expect(s.cards[ELI]!.rezzed).toBe(false);
    expect(s.cards[BER]!.zone).toBe("corp:archives");
    expect(s.corp.discardPile).toContain(BER);
    expect(s.cards[BER]!.faceup).toBe(true);
    // It reverts to a card with its printed characteristics (CR 10.1.4).
    expect(s.cards[BER]!.type).toBe("operation");
    expect(s.cards[BER]!.title).toBe("Bioroid Efficiency Research");
    expect(hostedOnHqIce(s, "runner", ELI)).toEqual([]);
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).toContain(BER);
  });

  it("control: breaking only one of Eli 1.0's subroutines leaves the counter on Eli 1.0 and Eli 1.0 rezzed", () => {
    let s = encounterEli(chooseEli(played().s));
    s = breakSub(s, 0);
    expect(s.cards[ELI]!.rezzed).toBe(true);
    expect(s.cards[BER]!.zone).toBe(`hosted:${ELI}`);
    expect(s.corp.discardPile).not.toContain(BER);
    // Only the other subroutine is left to break.
    expect(
      legalActions(s).filter((a) => a.type === "break_bioroid_subroutine"),
    ).toEqual([{ type: "break_bioroid_subroutine", subIndex: 1 }]);
  });
});
