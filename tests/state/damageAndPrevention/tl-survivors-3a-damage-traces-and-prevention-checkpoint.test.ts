/**
 * TL-survivors-3a: Checkpoint's trace and the meat damage it leaves waiting.
 *
 * Checkpoint: "When you rez this ice, take 1 bad publicity. [subroutine]
 * Trace[5]. If successful, do 3 meat damage when this run becomes
 * successful."
 *
 * - CR 9.6.13: the damage is a delayed conditional ability. 6.9.5a: its
 *   condition is met as the run is declared successful, so before the breach
 *   (6.9.5b) and never in a run that ends before the Success Phase.
 * - CR 10.8.2, 10.8.3: the Corp may spend credits, then the Runner may.
 *   10.8.4: link strength equal to the trace strength beats the trace.
 * - CR 10.4.2a: each point of meat damage trashes 1 grip card.
 */
import { runnerLink } from "../../../src/state/keywordsAndCredits/link.js";
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive, must } from "../../rulings/rulings-helpers.js";
import { setZone } from "../../helpers/setup.js";

const GRIP = [
  "sure-gamble-1",
  "sure-gamble-2",
  "sure-gamble-3",
  "diesel-1",
  "diesel-2",
];

/** The Runner's first action, `ice` (outermost first) unrezzed on HQ, 10 credits for the Corp. */
function iceOnHq(ice: readonly string[], runnerCredits: number): GameState {
  let s = newGame({
    hq: ["checkpoint", "checkpoint", "ice-wall", "hedge-fund"],
    rd: Array<string>(6).fill("hedge-fund"),
    grip: ["sure-gamble", "sure-gamble", "sure-gamble", "diesel", "diesel"],
    stack: Array<string>(10).fill("easy-mark"),
  });
  setZone(s, "corp:hq", [...ice, "hedge-fund-1"]);
  setZone(s, "runner:grip", GRIP);
  for (const id of [...ice].reverse()) s = corpInstall(s, id, { ice: "hq" });
  s = endTurn(s);
  expect(s.servers.hq!.ice).toEqual(ice);
  // Set directly: the pools the situation names.
  s.corp.credits = 10;
  s.runner.credits = runnerCredits;
  return s;
}

const canSpendLink = (s: GameState) =>
  legalActions(s).flatMap((a) => (a.type === "spend_link" ? [a.amount] : []));

/** The Runner has something to access: the run became successful (CR 6.9.5). */
const breaching = (s: GameState) =>
  legalActions(s).some((a) => a.type === "access_card");

/**
 * Play the run on to `stop`: the Corp rezzes each ice as it is approached and
 * spends nothing on a trace; the Runner spends `link` on one when asked.
 */
function go(
  s: GameState,
  stop: (s: GameState) => boolean,
  link = 0,
): GameState {
  for (let i = 0; i < 60; i++) {
    if (stop(s)) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice") ??
      legal.find((a) => a.type === "boost_trace" && a.credits === 0) ??
      legal.find((a) => a.type === "spend_link" && a.amount === link);
    if (next) {
      s = must(s, next);
      continue;
    }
    let moved = false;
    s = drive(s, () => {
      const here = moved;
      moved = true;
      return here;
    });
  }
  throw new Error(`no stop at ${s.timingKey}`);
}

const runOver = (s: GameState) => !s.run;
/** Checkpoint's encounter is over and the Runner has passed it. */
const passed = (position: number) => (s: GameState) =>
  s.run?.phase === "movement" && s.run.position === position;

describe("Checkpoint's 3 meat damage waits for its own run to become successful (CR 9.6.13, 6.9.5a)", () => {
  it("Ice Wall ends the run on HQ: no damage at the trace, at the end of that run, or when a later run on R&D is successful (CR 9.6.13, 6.9.5a)", () => {
    let s = iceOnHq(["checkpoint-1", "ice-wall-1"], 0);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = go(s, passed(0));
    expect(s.cards["checkpoint-1"]!.rezzed).toBe(true);
    expect(s.corp.badPublicity).toBe(1);
    expect(s.runner.hand).toEqual(GRIP);

    s = go(s, (x) => runOver(x) || breaching(x));
    expect(s.run, "Ice Wall ended the run").toBeNull();
    expect(s.runner.hand).toEqual(GRIP);

    s = act(toRunnerAction(s), { type: "basic_run", serverId: "rd" });
    s = go(s, (x) => runOver(x) || breaching(x));
    expect(s.run?.attackedServerId, "the run on R&D is successful").toBe("rd");
    expect(s.runner.hand).toEqual(GRIP);
    s = toRunnerAction(s);
    expect(s.runner.hand).toEqual(GRIP);
    expect(s.runner.discardPile).toEqual([]);
    expect(s.runner.deck).toHaveLength(10 + 3);
    expect(s.runner.clicks).toBe(2);
  });

  it("the trace succeeds and the run on HQ is successful: 3 meat damage then, before the Runner accesses a card (CR 6.9.5a, 10.4.2a)", () => {
    let s = iceOnHq(["checkpoint-1"], 0);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = go(s, passed(0));
    expect(s.runner.hand).toEqual(GRIP);
    s = go(s, (x) => runOver(x) || breaching(x));
    expect(s.run?.attackedServerId).toBe("hq");
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.discardPile).toHaveLength(3);
    expect(s.corp.badPublicity).toBe(1);
    expect(s.corp.credits).toBe(6);
    s = toRunnerAction(s);
    expect(s.runner.hand).toHaveLength(2);
  });

  it("two Checkpoints on HQ: nothing until the run is successful, then 6 meat damage leaves 1 of 7 cards and the Runner is not flatlined (CR 9.6.13, 6.9.5a, 10.4.2a)", () => {
    let s = iceOnHq(["checkpoint-1", "checkpoint-2"], 0);
    s = act(s, { type: "basic_draw" });
    s = act(s, { type: "basic_draw" });
    s = toRunnerAction(s);
    expect(s.runner.hand).toHaveLength(7);
    const grip = [...s.runner.hand];
    s = act(s, { type: "basic_run", serverId: "hq" });
    for (const position of [0, 1]) {
      s = go(s, passed(position));
      expect(s.runner.hand).toEqual(grip);
    }
    s = go(s, (x) => runOver(x) || breaching(x) || !!x.done);
    expect(s.done).toBe(false);
    expect(s.run?.attackedServerId).toBe("hq");
    expect(s.runner.hand).toHaveLength(1);
    expect(s.runner.discardPile).toHaveLength(6);
    expect(s.corp.badPublicity).toBe(2);
    s = toRunnerAction(s);
    expect(s.runner.hand).toHaveLength(1);
    expect(s.runner.clicks).toBe(1);
  });
});

describe("the Runner may spend credits on link against Checkpoint's Trace[5] (CR 10.8.3)", () => {
  /** The Runner, with 5 credits and 0 link, is asked what to spend. */
  function asked(): GameState {
    let s = iceOnHq(["checkpoint-1"], 5);
    expect(runnerLink(s)).toBe(0);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = go(s, (x) => canSpendLink(x).length > 0 || passed(0)(x));
    expect(
      canSpendLink(s),
      "the Runner may spend 0 to 5 credits on link strength",
    ).toEqual([0, 1, 2, 3, 4, 5]);
    return s;
  }

  it.skip("spending 5 ties the trace, so it fails: the run is successful and no meat damage is done (filed, area 11, CR 10.8.4)", () => {
    let s = must(asked(), { type: "spend_link", amount: 5 });
    s = go(s, (x) => runOver(x) || breaching(x));
    expect(s.run?.attackedServerId).toBe("hq");
    expect(s.runner.credits).toBe(0);
    expect(s.runner.hand).toEqual(GRIP);
    s = toRunnerAction(s);
    expect(s.runner.hand).toEqual(GRIP);
    expect(s.runner.discardPile).toEqual([]);
    expect(s.corp.badPublicity).toBe(1);
  });

  it.skip("spending 4 does not beat it: 3 meat damage when the run becomes successful, before the Runner accesses (filed, area 11, CR 10.8.4, 6.9.5a)", () => {
    let s = must(asked(), { type: "spend_link", amount: 4 });
    s = go(s, passed(0));
    expect(s.runner.credits).toBe(1);
    expect(s.runner.hand).toEqual(GRIP);
    s = go(s, (x) => runOver(x) || breaching(x));
    expect(s.run?.attackedServerId).toBe("hq");
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.discardPile).toHaveLength(3);
    expect(s.corp.badPublicity).toBe(1);
  });
});
