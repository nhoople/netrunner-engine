/**
 * Every ability a rez triggers still resolves when one of them opens a
 * choice (area 7, rez; written from the rules and printed text alone).
 *
 * CR 8.1.2e: "For purposes of meeting trigger conditions, the card is
 * considered to be rezzed at the conclusion of this process." CR 9.6.2:
 * "When a conditional ability has met its condition, one or more instances
 * of that conditional ability is created pending in the next reaction
 * window that opens." CR 9.2.8b: "Reaction windows give both players
 * priority, starting with the active player." CR 9.2.8d: each player "may
 * trigger their pending abilities in any order until they decide to pass
 * ... Each ability they trigger must be fully resolved before another is
 * chosen." CR 9.2.8e: "The player with priority cannot pass if they
 * control any pending mandatory abilities."
 *
 * Surat City Grid: "Whenever you rez another card in the root of or
 * protecting this server, you may rez 1 card, paying 2[credit] less." That
 * ability asks the Corp a question (which card, or none). Whatever the
 * answer, the other abilities the same rez triggered are still pending in
 * that reaction window and resolve; and a card Surat rezzes meets its own
 * rez conditions (CR 8.1.2e), which resolve in turn.
 *
 * - Compromised Employee: "Gain 1[credit] whenever the Corp rezzes a piece
 *   of ice." Zed 1.0 (rez cost 2) protects Surat's server and another Zed
 *   1.0 protects HQ. The Corp rezzes the first as the Runner approaches it:
 *   the Runner gains 1 for it whatever Surat's answer, and 1 more when
 *   Surat rezzes the second (for 2 - 2 = 0).
 * - Marilyn Campaign: "When you rez this asset, load 8[credit] onto it."
 *   One is in Surat's root, another in a second remote. The Corp rezzes the
 *   first (rez cost 2): it is loaded with 8 whatever Surat's answer, and the
 *   second, rezzed by Surat for 2 - 2 = 0, is loaded with 8 too.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { atRunnerAction, drive } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { engineIdView } from "../../helpers/seatView.js";

/** Take an action `legalActions` lists, without any other step. */
function take(s: GameState, action: Action): GameState {
  expect(legalActions(s)).toContainEqual(action);
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/** Pass each priority window until `action` is listed, then take it. */
function passUntil(s: GameState, action: Action): GameState {
  for (let i = 0; i < 10; i++) {
    if (
      legalActions(s).some((a) => JSON.stringify(a) === JSON.stringify(action))
    ) {
      return take(s, action);
    }
    s = take(s, { type: "pass_window" });
  }
  throw new Error(`${JSON.stringify(action)} was never listed`);
}

/** The choice Surat City Grid opened: its option naming `cardId`, or its decline. */
function answerSurat(s: GameState, rezCardId: string | null): GameState {
  const options = legalActions(s).filter(
    (a): a is Extract<Action, { type: "choose_option" }> =>
      a.type === "choose_option",
  );
  expect(s.pendingChoice?.sourceId).toBe("surat-city-grid-1");
  const option =
    rezCardId === null
      ? options.find((a) => /decline/i.test(a.optionId))
      : options.find((a) => a.optionId.includes(rezCardId));
  expect(option, `an option for ${rezCardId ?? "declining"}`).toBeDefined();
  return take(s, option!);
}

describe("a rez's other triggered abilities resolve around Surat City Grid's choice (CR 8.1.2e, 9.6.2, 9.2.8e)", () => {
  const ZED_OUTER = "zed-1-0-1";
  const ZED_HQ = "zed-1-0-2";

  /**
   * Surat rezzed in a remote with Zed 1.0 protecting it, another Zed 1.0
   * on HQ; the Runner has Compromised Employee installed and approaches
   * the remote's Zed, at the Runner's first priority there.
   */
  function approachSuratServer(): GameState {
    let s = newGame({
      hq: ["surat-city-grid", "zed-1-0", "zed-1-0"],
      grip: ["compromised-employee"],
    });
    s = corpInstall(s, "surat-city-grid-1", "new");
    const remote = serverOf(s, "surat-city-grid-1");
    s = corpInstall(s, ZED_OUTER, { ice: remote });
    s = corpInstall(s, ZED_HQ, { ice: "hq" });
    s = rez(s, "surat-city-grid-1");
    s = endTurn(s);
    s = runnerInstall(s, "compromised-employee-1");
    return startRun(s, remote, "approach_ice", 0);
  }

  it("Compromised Employee gains 1 for the rezzed ice when the Corp declines Surat's rez", () => {
    const before = snapshot(approachSuratServer());
    let s = passUntil(before, { type: "rez_ice", cardId: ZED_OUTER });
    s = drive(s, (x) => x.run?.phase === "encounter_ice");
    s = answerSurat(s, null);
    s = drive(s, (x) => x.run?.phase === "encounter_ice");
    expectStateDelta(before, s, {
      "runner.credits": 1,
      "corp.credits": -2,
    });
    expect(s.cards[ZED_HQ]!.rezzed).toBe(false);
  });

  it("Compromised Employee gains 1 for each ice rezzed when Surat rezzes the HQ ice for 0", () => {
    const before = snapshot(approachSuratServer());
    let s = passUntil(before, { type: "rez_ice", cardId: ZED_OUTER });
    s = drive(s, (x) => x.run?.phase === "encounter_ice");
    s = answerSurat(s, ZED_HQ);
    s = drive(s, (x) => x.run?.phase === "encounter_ice");
    expectStateDelta(before, s, {
      "runner.credits": 2,
      "corp.credits": -2,
      [`cards.${ZED_HQ}.rezzed`]: { from: false, to: true },
    });
  });
});

describe("Marilyn Campaign's rez ability resolves around Surat City Grid's choice (CR 8.1.2e, 9.6.2, 9.2.8e)", () => {
  const MARILYN_ROOT = "marilyn-campaign-1";
  const MARILYN_OTHER = "marilyn-campaign-2";

  /**
   * Surat rezzed in a remote with Marilyn Campaign beside it, another
   * Marilyn Campaign in a second remote, at the Corp's paid ability window
   * after its last action.
   */
  function corpWindowAfterInstalls(): GameState {
    let s = newGame({
      hq: ["surat-city-grid", "marilyn-campaign", "marilyn-campaign"],
    });
    s = corpInstall(s, "surat-city-grid-1", "new");
    s = corpInstall(s, MARILYN_ROOT, {
      root: serverOf(s, "surat-city-grid-1"),
    });
    s = corpInstall(s, MARILYN_OTHER, "new");
    return rez(s, "surat-city-grid-1");
  }

  /** The credits loaded on `cardId` as both seats see them. */
  function loaded(s: GameState, cardId: string): (number | null)[] {
    return (["corp", "runner"] as const).map((viewer) => {
      const view = engineIdView(s, viewer);
      for (const server of view.servers) {
        const card = server.root.find((c) => c.id === cardId);
        if (card) return card.hostedCredits;
      }
      throw new Error(`${cardId} is not in a root`);
    });
  }

  it("the Marilyn Campaign rezzed in Surat's server is loaded with 8 when the Corp declines Surat's rez", () => {
    const before = snapshot(corpWindowAfterInstalls());
    let s = passUntil(before, { type: "rez_asset", cardId: MARILYN_ROOT });
    s = drive(s, atRunnerAction);
    s = answerSurat(s, null);
    s = drive(s, atRunnerAction);
    expectStateDelta(before, s, { "corp.credits": -2 });
    expect(loaded(s, MARILYN_ROOT)).toEqual([8, 8]);
    expect(s.cards[MARILYN_OTHER]!.rezzed).toBe(false);
  });

  it("both Marilyn Campaigns are loaded with 8 when Surat rezzes the second for 0", () => {
    const before = snapshot(corpWindowAfterInstalls());
    let s = passUntil(before, { type: "rez_asset", cardId: MARILYN_ROOT });
    s = drive(s, atRunnerAction);
    s = answerSurat(s, MARILYN_OTHER);
    s = drive(s, atRunnerAction);
    expectStateDelta(before, s, {
      "corp.credits": -2,
      [`cards.${MARILYN_OTHER}.rezzed`]: { from: false, to: true },
    });
    expect(loaded(s, MARILYN_ROOT)).toEqual([8, 8]);
    expect(loaded(s, MARILYN_OTHER)).toEqual([8, 8]);
  });
});
