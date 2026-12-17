/**
 * Climactic Showdown: the Runner chooses a server protected by ice and the
 * Corp may trash ice there, written from the CR and the printed text alone.
 *
 * Climactic Showdown: "When your turn begins, remove this resource from
 * the game. Choose a server protected by ice. The Corp may trash 1 piece
 * of ice protecting that server. If they do not, the first time this turn
 * you breach either R&D or HQ, access 2 additional cards."
 *
 * - CR 1.14.5: the Runner controls the resource and "Choose a server"
 *   names no player, so the Runner chooses; "The Corp may trash" names the
 *   Corp for that part.
 * - CR 1.15.2b: only a server protected by ice is a valid target.
 * - CR 1.2.4: "If an instruction does not include the words "if able," as
 *   much of that instruction as possible is carried out. Any parts of the
 *   instruction that are not possible to carry out are ignored." With no
 *   ice anywhere no server is chosen and the Corp trashes nothing, so the
 *   Corp has not trashed ice and the extra access applies.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { drive } from "../../rulings/rulings-helpers.js";

/**
 * Corp turn 1: Ice Wall protecting HQ when `withIce`. Runner turn 1:
 * Climactic Showdown installed. Corp turn 2: three clicks for credits.
 * Returns the state at the start of Runner turn 2, with Climactic
 * Showdown's choice open, or at the Runner's first action when none opens.
 * R&D holds Hedge Funds (operations: nothing to steal or trash) so a
 * breach of R&D can access 3 cards.
 */
function runnerTurnTwo(withIce: boolean): GameState {
  let s = newGame({
    hq: withIce ? ["ice-wall"] : [],
    rd: Array<string>(8).fill("hedge-fund"),
    grip: ["climactic-showdown"],
  });
  if (withIce) s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, "climactic-showdown-1");
  s = toCorpAction(endTurn(s));
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  // The game builder throws on a turn-begin choice; drive stops at it.
  return drive(s, (x) => x.timingKey === "runner.takeAction" && !x.run);
}

/** Run R&D and access every card the breach offers; returns how many were accessed. */
function breachRd(s: GameState): { s: GameState; accessed: number } {
  s = toRunnerAction(s);
  s = act(s, { type: "basic_run", serverId: "rd" });
  let accessed = 0;
  for (let step = 0; step < 60 && s.run; step++) {
    expect(s.pendingChoice).toBeNull();
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    expect(next, `a passive step at ${s.timingKey}`).toBeDefined();
    if (next!.type === "access_card") accessed++;
    s = act(s, next!);
  }
  expect(s.run).toBeNull();
  return { s, accessed };
}

/** The Runner chooses HQ; returns the Corp's choice that follows. */
function hqChosen(): GameState {
  let s = runnerTurnTwo(true);
  const hq = s.pendingChoice?.options.find((o) => /hq$/.test(o.id));
  expect(hq).toBeDefined();
  s = act(s, { type: "choose_option", optionId: hq!.id });
  return s;
}

describe("Climactic Showdown: the Runner chooses a server protected by ice (CR 1.14.5, 1.15.2b)", () => {
  it("when the Runner's turn begins, the Runner chooses and the only server offered is HQ, the one protected by ice (CR 1.14.5, 1.15.2b)", () => {
    const s = runnerTurnTwo(true);
    expect(s.cards["climactic-showdown-1"]!.zone).toBe("removed-from-game");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options).toHaveLength(1);
    expect(s.pendingChoice!.options[0]!.id).toMatch(/hq$/);
  });

  it("after HQ is chosen the Corp may trash Ice Wall; when it does, Ice Wall is in Archives and the first R&D breach accesses 1 card (CR 1.14.5)", () => {
    let s = hqChosen();
    expect(s.pendingChoice?.chooser).toBe("corp");
    const options = s.pendingChoice?.options ?? [];
    expect(options).toHaveLength(2);
    const trash = options.find((o) => o.id.includes("ice-wall-1"));
    expect(trash).toBeDefined();
    s = act(s, { type: "choose_option", optionId: trash!.id });
    expect(s.corp.discardPile).toContain("ice-wall-1");
    expect(
      engineIdView(s, "runner").servers.find((x) => x.id === "hq")?.ice,
    ).toEqual([]);
    expect(breachRd(s).accessed).toBe(1);
  });

  it("when the Corp does not trash Ice Wall, it stays and the first R&D breach accesses 2 additional cards (CR 1.14.5)", () => {
    let s = hqChosen();
    const decline = s.pendingChoice?.options.find(
      (o) => !o.id.includes("ice-wall-1"),
    );
    expect(decline).toBeDefined();
    s = act(s, { type: "choose_option", optionId: decline!.id });
    expect(s.corp.discardPile).not.toContain("ice-wall-1");
    expect(breachRd(s).accessed).toBe(3);
  });

  it("control: with no ice anywhere no choice opens, and only the first R&D breach this turn accesses 2 additional cards (CR 1.2.4)", () => {
    const s = runnerTurnTwo(false);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["climactic-showdown-1"]!.zone).toBe("removed-from-game");
    const first = breachRd(s);
    expect(first.accessed).toBe(3);
    expect(breachRd(first.s).accessed).toBe(1);
  });
});
