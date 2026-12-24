/**
 * Damage "for each" of something there is none of (area 9, damage; written
 * from the rules and the printed text alone).
 *
 * Urtica Cipher: "When the Runner accesses this asset while it is installed,
 * do 2 net damage plus 1 net damage for each hosted advancement counter."
 * Philotic Entanglement: "When you score Philotic Entanglement, do 1 net
 * damage for each agenda in the Runner's score area."
 *
 * CR 9.12.2b: "the effects are performed only once, with the values included
 * in the effect aggregated according to the calculated quantity. If a value
 * aggregated in this way is less than or equal to 0, instead the part of the
 * effect associated with that value does not take place at all."
 * CR 10.4.2a: each point of net damage trashes 1 card from the grip.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  installAndScore,
  newGame,
  passRun,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

const URTICA = "urtica-cipher-1";
const PHILOTIC = "philotic-entanglement-1";
const AGENDAS = ["merger-1", "hostile-takeover-1"];

function game(hq: readonly string[]): GameState {
  const s = newGame({
    hq,
    grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    // No ability, so nothing else happens when an agenda is scored.
    corpIdentity: "the-syndicate-profit-over-principle",
  });
  // The Corp's credit pool: how it got there is not what this test is about.
  s.corp.credits = 20;
  return s;
}

/** On the Runner's turn, run the remote `id` is in and access it. */
function runOn(s: GameState, id: string): GameState {
  const remote = serverOf(s, id);
  return passRun(
    act(toRunnerAction(s), { type: "basic_run", serverId: remote }),
  );
}

/** What the Runner sees of their own hand size, grip and heap. */
function runnerSees(s: GameState) {
  const self = getPublicView(s, "runner").self;
  return {
    coreDamage: self.coreDamage,
    maxHandSize: self.maxHandSize,
    handCount: self.handCount,
    heapCount: self.discardPile.length,
  };
}

function expectNetDamage(before: GameState, after: GameState, damage: number) {
  const was = runnerSees(before);
  expect(was.handCount).toBe(5);
  expect(runnerSees(after)).toEqual({
    ...was,
    handCount: was.handCount - damage,
    heapCount: was.heapCount + damage,
  });
}

describe("Urtica Cipher: 2 net damage plus 1 for each hosted advancement counter (CR 9.12.2b, 10.4.2a)", () => {
  it.each([
    { counters: 0, damage: 2 },
    { counters: 2, damage: 4 },
  ])(
    "accessed with $counters advancement counters, it does $damage net damage (CR 9.12.2b)",
    ({ counters, damage }) => {
      let s = corpInstall(game(["urtica-cipher"]), URTICA, "new");
      for (let i = 0; i < counters; i++) s = advance(s, URTICA);
      expectNetDamage(s, runOn(s, URTICA), damage);
    },
  );
});

describe("Philotic Entanglement: 1 net damage for each agenda in the Runner's score area (CR 9.12.2b, 10.4.2a)", () => {
  it.each([
    { agendas: 0, damage: 0 },
    { agendas: 2, damage: 2 },
  ])(
    "scored with $agendas agendas in the Runner's score area, it does $damage net damage (CR 9.12.2b)",
    ({ agendas, damage }) => {
      let s = game(["philotic-entanglement", "merger", "hostile-takeover"]);
      for (const id of AGENDAS.slice(0, agendas)) {
        s = runOn(corpInstall(toCorpAction(s), id, "new"), id);
      }
      expect(s.runner.scoreArea).toHaveLength(agendas);
      const after = installAndScore(s, PHILOTIC);
      expect(after.corp.scoreArea).toEqual([PHILOTIC]);
      expectNetDamage(s, after, damage);
    },
  );
});
