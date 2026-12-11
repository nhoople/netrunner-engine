/**
 * Printed text that sets when a Corp card can be advanced or scored
 * (TL-backfill-6), written from the CR and the printed text alone.
 *
 * Medical Breakthrough: "Lower the advancement requirement of each Medical
 * Breakthrough by 1. This ability is active even while Medical Breakthrough
 * is in the Runner's score area." Only copies in a score area, the Corp's
 * or the Runner's, lower it: copies in HQ, R&D or Archives do not
 * (CR 9.1.8b, 9.1.8e; decided by Nathaniel 2026-11-21: 4, 3, 2).
 *
 * Urtica Cipher and Clearinghouse: "You can advance this asset." Such a card
 * can be advanced even while unrezzed (CR 1.18.3, 9.1.8f).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  serverOf,
  toCorpAction,
  toRunnerAction,
  act,
} from "../helpers/game.js";
import { engineIdView } from "../helpers/seatView.js";

/** No score trigger of its own, so scoring opens no identity choice. */
const CORP_ID = "nbn-making-news";

/**
 * Whether the Corp may score `cardId` in the paid ability window right
 * after its advance action (CR 5.6.2a: "the Corp may score agendas").
 */
function scoreListed(s: GameState, cardId: string): boolean {
  return legalActions(s).some(
    (a) => a.type === "score_agenda" && a.cardId === cardId,
  );
}

function counters(s: GameState, cardId: string): number | null | undefined {
  for (const server of engineIdView(s, "corp").servers) {
    const card = server.root.find((c) => c.id === cardId);
    if (card) return card.advancementCounters;
  }
  return undefined;
}

/** Install `cardId` in a new remote and advance it twice (turn 1), then advance it once more on turn 2. */
function advanceToThreeOverTwoTurns(s: GameState, cardId: string): GameState {
  s = corpInstall(s, cardId, "new");
  s = advance(s, cardId);
  s = advance(s, cardId);
  s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
  return advance(s, cardId);
}

/**
 * Play on passively (each click takes a credit, the discard takes the
 * engine's default, every window is passed) until a choice opens or the
 * Corp's next action. `endTurn` throws on a choice and returns nothing, so
 * a turn-begin choice is met here and made by the test.
 */
function playToChoiceOrCorpAction(s: GameState): GameState {
  for (let step = 0; step < 300; step++) {
    if (s.pendingChoice) return s;
    if (s.activeSide === "corp" && s.timingKey === "corp.takeAction") return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(result.error);
    s = result.state;
  }
  throw new Error("neither a choice nor the Corp's action was reached");
}

describe("Medical Breakthrough counts only copies in a score area (CR 9.1.8b, 9.1.8e)", () => {
  function withCopiesInHqAndRd(): GameState {
    // MB-1 and MB-2 start in HQ; MB-3 is third from the top of R&D, so the
    // draws of turns 1 and 2 take the two Hedge Funds above it.
    const s = newGame({
      corpIdentity: CORP_ID,
      hq: ["medical-breakthrough", "medical-breakthrough"],
      rd: ["hedge-fund", "hedge-fund", "medical-breakthrough"],
    });
    // Credits to pay for advancing; how they got there is not under test.
    s.corp.credits = 10;
    return advanceToThreeOverTwoTurns(s, "medical-breakthrough-1");
  }

  it("copies in HQ and R&D do not lower it: an installed copy with 3 counters cannot be scored (CR 9.1.8b, 9.1.8e)", () => {
    const s = withCopiesInHqAndRd();
    expect(s.corp.hand).toContain("medical-breakthrough-2");
    expect(s.corp.deck).toContain("medical-breakthrough-3");
    expect(counters(s, "medical-breakthrough-1")).toBe(3);
    expect(scoreListed(s, "medical-breakthrough-1")).toBe(false);
  });

  it("control: with no copy scored, an installed copy with 4 counters can be scored (CR 9.1.8e)", () => {
    let s = withCopiesInHqAndRd();
    s = advance(s, "medical-breakthrough-1");
    expect(counters(s, "medical-breakthrough-1")).toBe(4);
    expect(scoreListed(s, "medical-breakthrough-1")).toBe(true);
  });

  it("a copy in Archives does not lower it: an installed copy with 3 counters cannot be scored (CR 9.1.8b, 9.1.8e)", () => {
    // Hand of 7 after the turn 1 draw (MB-2 from R&D); one install leaves
    // 6, and the discard to 5 (CR 5.6.3a) puts the last card drawn, MB-2,
    // in Archives.
    let s = newGame({
      corpIdentity: CORP_ID,
      hq: [
        "medical-breakthrough",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
      ],
      rd: ["medical-breakthrough"],
    });
    // Credits to pay for advancing; how they got there is not under test.
    s.corp.credits = 10;
    s = corpInstall(s, "medical-breakthrough-1", "new");
    s = advance(s, "medical-breakthrough-1");
    s = advance(s, "medical-breakthrough-1");
    s = toRunnerAction(endTurn(s));
    // The engine opens a choice from the Archives copy as the Corp's turn
    // begins; the Corp takes its only option.
    s = playToChoiceOrCorpAction(s);
    while (s.pendingChoice) {
      s = act(s, {
        type: "choose_option",
        optionId: s.pendingChoice.options[0]!.id,
      });
      s = playToChoiceOrCorpAction(s);
    }
    s = advance(s, "medical-breakthrough-1");
    expect(s.corp.discardPile).toContain("medical-breakthrough-2");
    expect(counters(s, "medical-breakthrough-1")).toBe(3);
    expect(scoreListed(s, "medical-breakthrough-1")).toBe(false);
  });

  function withOneScored(): GameState {
    let s = newGame({
      corpIdentity: CORP_ID,
      hq: [
        "medical-breakthrough",
        "medical-breakthrough",
        "medical-breakthrough",
      ],
    });
    // Credits to pay for advancing; how they got there is not under test.
    s.corp.credits = 15;
    // Turn 1: install MB-1 and advance it twice; turn 2: advance it to 4
    // (no copy scored yet) and score it.
    s = corpInstall(s, "medical-breakthrough-1", "new");
    s = advance(s, "medical-breakthrough-1");
    s = advance(s, "medical-breakthrough-1");
    s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
    s = advance(s, "medical-breakthrough-1");
    s = advance(s, "medical-breakthrough-1");
    s = act(s, { type: "score_agenda", cardId: "medical-breakthrough-1" });
    expect(s.corp.scoreArea).toEqual(["medical-breakthrough-1"]);
    return s;
  }

  it("with 1 copy scored, an installed copy with 2 counters cannot be scored (CR 9.1.8b)", () => {
    let s = withOneScored();
    s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
    s = corpInstall(s, "medical-breakthrough-2", "new");
    s = advance(s, "medical-breakthrough-2");
    s = advance(s, "medical-breakthrough-2");
    expect(counters(s, "medical-breakthrough-2")).toBe(2);
    expect(scoreListed(s, "medical-breakthrough-2")).toBe(false);
  });

  it("with 1 copy scored, an installed copy with 3 counters can be scored (CR 9.1.8b)", () => {
    let s = withOneScored();
    s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
    s = corpInstall(s, "medical-breakthrough-2", "new");
    s = advance(s, "medical-breakthrough-2");
    s = advance(s, "medical-breakthrough-2");
    s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
    s = advance(s, "medical-breakthrough-2");
    expect(counters(s, "medical-breakthrough-2")).toBe(3);
    expect(scoreListed(s, "medical-breakthrough-2")).toBe(true);
  });

  /** MB-1 scored by the Corp and MB-2 stolen by the Runner, at the Corp's turn 3. */
  function withOneScoredAndOneStolen(): GameState {
    let s = withOneScored();
    // Turn 2's last click: install MB-2 for the Runner to steal.
    s = corpInstall(s, "medical-breakthrough-2", "new");
    const remote = serverOf(s, "medical-breakthrough-2");
    s = toRunnerAction(endTurn(s));
    s = act(s, { type: "basic_run", serverId: remote });
    s = passRun(s);
    expect(s.runner.scoreArea).toEqual(["medical-breakthrough-2"]);
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "medical-breakthrough-3", "new");
    return advance(s, "medical-breakthrough-3");
  }

  it("with 1 copy scored and 1 stolen, an installed copy with 1 counter cannot be scored (CR 9.1.8b)", () => {
    const s = withOneScoredAndOneStolen();
    expect(counters(s, "medical-breakthrough-3")).toBe(1);
    expect(scoreListed(s, "medical-breakthrough-3")).toBe(false);
  });

  it("with 1 copy scored and 1 stolen, an installed copy with 2 counters can be scored (CR 9.1.8b)", () => {
    let s = withOneScoredAndOneStolen();
    s = advance(s, "medical-breakthrough-3");
    expect(counters(s, "medical-breakthrough-3")).toBe(2);
    expect(scoreListed(s, "medical-breakthrough-3")).toBe(true);
  });
});

describe('"You can advance this asset": the advance action is legal on it while unrezzed (CR 1.18.3)', () => {
  function advanceListedAfterInstall(defId: string): boolean {
    let s = newGame({ corpIdentity: CORP_ID, hq: [defId] });
    const cardId = `${defId}-1`;
    s = corpInstall(s, cardId, "new");
    s = toCorpAction(s);
    expect(
      engineIdView(s, "corp").servers.some((sv) =>
        sv.root.some((c) => c.id === cardId && !c.rezzed),
      ),
    ).toBe(true);
    return legalActions(s).some(
      (a) => a.type === "advance" && a.cardId === cardId,
    );
  }

  it("Urtica Cipher can be advanced when installed (CR 1.18.3)", () => {
    expect(advanceListedAfterInstall("urtica-cipher")).toBe(true);
  });

  it("Clearinghouse can be advanced when installed (CR 1.18.3)", () => {
    expect(advanceListedAfterInstall("clearinghouse")).toBe(true);
  });

  it("control: Melange Mining Corp., which does not say it can be advanced, cannot be (CR 1.18.3)", () => {
    expect(advanceListedAfterInstall("melange-mining-corp")).toBe(false);
  });
});
