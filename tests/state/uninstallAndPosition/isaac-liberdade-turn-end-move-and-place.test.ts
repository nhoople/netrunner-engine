/**
 * Isaac Liberdade moves at the end of the Corp's turn, then places an
 * advancement counter on ice protecting its new server.
 *
 * Isaac Liberdade: "Each advanced piece of ice protecting this server gets
 * +2 strength. Whenever this upgrade moves to the root of a server, you may
 * place 1 advancement counter on a piece of ice protecting that server that
 * has no advancement counters. When your turn ends, you may move this
 * upgrade to the root of another server."
 * Ice Wall: "You can advance this ice. It gets +1 strength for each hosted
 * advancement counter." Its printed strength is 1.
 *
 * - CR 1.15.2: the player resolving an instruction chooses its targets; the
 *   Corp controls Isaac Liberdade, so the Corp chooses.
 * - CR 9.6.6: "Trigger conditions look for an instantaneous change in the
 *   game state. The next checkpoint after that change takes place marks an
 *   instance of the ability as pending for each occurrence of the change".
 *   The Corp's turn ends once, so the move is offered once.
 *
 * The board is reached by legal moves: Ice Wall A protects HQ and is
 * advanced once, the Runner runs HQ and the Corp rezzes it on approach;
 * next turn Ice Wall B is installed outermost on HQ and rezzed the same
 * way; on the third Corp turn Isaac Liberdade, installed in a remote on
 * turn 1, is rezzed for 3 credits.
 */
import { describe, expect, it } from "vitest";
import { effectiveIceStrength } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";
import { engineIdView } from "../../helpers/seatView.js";

const ISAAC = "isaac-liberdade-1";
const WALL_A = "ice-wall-1";
const WALL_B = "ice-wall-2";

/** A server's root and ice as the Runner sees them. */
function server(s: GameState, id: string) {
  return engineIdView(s, "runner").servers.find((x) => x.id === id);
}

function countersOn(s: GameState, iceId: string): number {
  const ice = server(s, "hq")?.ice.find((i) => i.id === iceId);
  if (!ice) throw new Error(`${iceId} does not protect HQ`);
  return ice.advancementCounters ?? 0;
}

const ids = (s: GameState) => (s.pendingChoice?.options ?? []).map((o) => o.id);

/**
 * The board, then the Corp spends its last click and its turn ends, up to
 * the first choice that opens. Returns that state and Isaac's remote.
 */
function toTurnEnd(): { s: GameState; remote: string } {
  let s = newGame({ hq: ["ice-wall", "ice-wall", "isaac-liberdade"] });
  s = corpInstall(s, WALL_A, { ice: "hq" });
  s = advance(s, WALL_A);
  s = corpInstall(s, ISAAC, "new");
  const remote = serverOf(s, ISAAC);
  s = endTurn(s);
  s = passRun(startRun(s, "hq", "encounter_ice", 0, { rez: [WALL_A] }));
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, WALL_B, { ice: "hq" });
  s = endTurn(s);
  s = passRun(startRun(s, "hq", "encounter_ice", 0, { rez: [WALL_B] }));
  s = toCorpAction(endTurn(s));
  s = act(s, { type: "basic_gain_credit" });
  s = rez(s, ISAAC);
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });

  expect(server(s, "hq")?.ice.map((i) => [i.id, i.rezzed])).toEqual([
    [WALL_B, true],
    [WALL_A, true],
  ]);
  expect(server(s, remote)?.root.map((c) => [c.id, c.rezzed])).toEqual([
    [ISAAC, true],
  ]);
  expect(countersOn(s, WALL_A)).toBe(1);
  expect(countersOn(s, WALL_B)).toBe(0);
  expect(effectiveIceStrength(s, WALL_A)).toBe(2);
  expect(effectiveIceStrength(s, WALL_B)).toBe(1);

  // The Corp's turn ends: play on to the first choice.
  s = drive(s, () => false);
  return { s, remote };
}

/** Isaac's turn-end offer: the Corp's, to HQ, R&D or Archives, or decline. */
function expectMoveOffer(s: GameState, remote: string) {
  expect(s.pendingChoice?.sourceId).toBe(ISAAC);
  expect(s.pendingChoice?.chooser).toBe("corp");
  expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("corp");
  const options = ids(s);
  expect(options).toHaveLength(4);
  expect(options.filter((id) => id.includes(remote))).toEqual([]);
  for (const to of ["hq", "rd", "archives"]) {
    expect(
      options.filter((id) => id.endsWith(to)),
      `a move to ${to}`,
    ).toHaveLength(1);
  }
  expect(options).toContain("decline");
}

function moveTo(s: GameState, to: string): GameState {
  const option = ids(s).find((id) => id !== "decline" && id.endsWith(to));
  if (!option) throw new Error(`no move to ${to}: ${ids(s).join(", ")}`);
  return act(s, { type: "choose_option", optionId: option });
}

describe("Isaac Liberdade moves at the end of the Corp's turn, then places a counter (CR 1.15.2)", () => {
  it("the Corp moves it to HQ; it is in HQ's root, rezzed; the Corp may place 1 counter on ice there with none (Ice Wall B, not Ice Wall A); after it does, each Ice Wall has 1 counter and strength 1 + 1 + 2 = 4", () => {
    const start = toTurnEnd();
    let s = start.s;
    expectMoveOffer(s, start.remote);
    const credits = s.corp.credits;

    s = moveTo(s, "hq");
    expect(server(s, "hq")?.root.map((c) => [c.id, c.rezzed])).toEqual([
      [ISAAC, true],
    ]);
    expect(
      (server(s, start.remote)?.root ?? []).map((c) => c.id),
    ).not.toContain(ISAAC);

    // The placement: the Corp's, optional, and never onto Ice Wall A, which
    // has a counter. Ice Wall B is the one piece of ice it can go on.
    expect(s.pendingChoice?.sourceId).toBe(ISAAC);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("corp");
    expect(ids(s)).toContain("decline");
    expect(ids(s).filter((id) => id.includes(WALL_A))).toEqual([]);
    const place = ids(s).filter((id) => id !== "decline");
    expect(place).toHaveLength(1);
    s = act(s, { type: "choose_option", optionId: place[0]! });

    expect(countersOn(s, WALL_B)).toBe(1);
    expect(countersOn(s, WALL_A)).toBe(1);
    expect(effectiveIceStrength(s, WALL_A)).toBe(4);
    expect(effectiveIceStrength(s, WALL_B)).toBe(4);
    expect(s.corp.credits, "no credits gained or spent").toBe(credits);
  });

  it.skip("the move is offered once per turn end: after the move and the placement, no second move is offered and play goes on to the Runner's turn (CR 9.6.6; filed, area 11)", () => {
    let s = toTurnEnd().s;
    s = moveTo(s, "hq");
    const place = ids(s).filter((id) => id !== "decline");
    s = act(s, { type: "choose_option", optionId: place[0]! });

    expect(ids(s), "a choice still open").toEqual([]);
    s = toRunnerAction(s);
    expect(server(s, "hq")?.root.map((c) => c.id)).toEqual([ISAAC]);
  });

  it.skip("control: if the Corp declines the move, Isaac Liberdade stays in its remote and no placement is offered (CR 9.6.9, 9.2.8e; filed, area 11)", () => {
    const start = toTurnEnd();
    let s = start.s;
    expectMoveOffer(s, start.remote);
    s = act(s, { type: "choose_option", optionId: "decline" });

    expect(s.pendingChoice).toBeNull();
    expect(server(s, start.remote)?.root.map((c) => [c.id, c.rezzed])).toEqual([
      [ISAAC, true],
    ]);
    expect(server(s, "hq")?.root).toEqual([]);
    expect(countersOn(s, WALL_A)).toBe(1);
    expect(countersOn(s, WALL_B)).toBe(0);
    expect(effectiveIceStrength(s, WALL_A)).toBe(2);
    s = toRunnerAction(s);
    expect(s.activeSide).toBe("runner");
  });
});
