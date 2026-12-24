/**
 * Punitive Counterstrike adds up the printed agenda points of every agenda
 * the Runner stole during their last turn (area 9, damage; written from the
 * rules and the printed text alone).
 *
 * Punitive Counterstrike: "Trace[5]. If successful, do X meat damage. X is
 * equal to the sum of the printed agenda points on all agendas the Runner
 * stole during their last turn."
 * Merger (2 printed points): "Merger is worth 1 additional agenda point
 * while in the Runner's score area." Hostile Takeover prints 1 point.
 *
 * CR 10.8.4: the trace is successful when the trace strength exceeds the
 * link strength; here it is 5 against 0. CR 10.4.2a: each point of meat
 * damage trashes 1 card from the grip. CR 9.12.2b: an amount of 0 does not
 * take place at all.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  play,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const PUNITIVE = "punitive-counterstrike-1";
const MERGER = "merger-1";
const TAKEOVER = "hostile-takeover-1";

/**
 * The Corp's action on turn 2, after a Runner turn in which the Runner ran
 * the remotes of `stolen` and stole each agenda.
 */
function corpTurnAfterStealing(stolen: readonly string[]): GameState {
  let s = newGame({
    hq: ["merger", "hostile-takeover", "punitive-counterstrike"],
    grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
  });
  s = corpInstall(s, MERGER, "new");
  s = corpInstall(s, TAKEOVER, "new");
  s = toRunnerAction(s);
  for (const id of stolen) {
    s = passRun(act(s, { type: "basic_run", serverId: serverOf(s, id) }));
  }
  s = toCorpAction(s);
  expect(s.runner.scoreArea).toEqual(stolen);
  // The Corp's credit pool: how it got there is not what this test is about.
  s.corp.credits = 10;
  return s;
}

/** Play Punitive Counterstrike; neither player spends credits on the trace. */
function playPunitive(s: GameState): GameState {
  s = play(s, PUNITIVE);
  for (let i = 0; i < 5; i++) {
    const next = legalActions(s).find(
      (a) =>
        (a.type === "boost_trace" && a.credits === 0) ||
        (a.type === "spend_link" && a.amount === 0) ||
        a.type === "resolve_trace" ||
        a.type === "accept_damage",
    );
    if (!next) break;
    s = act(s, next);
  }
  expect(s.trace ?? null).toBeNull();
  expect(engineIdView(s, "corp").self.discardPile).toContain(PUNITIVE);
  return s;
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

describe("Punitive Counterstrike: X is the sum of the printed points the Runner stole during their last turn (CR 1.2.1, 10.4.2a)", () => {
  it.each([
    { what: "nothing", stolen: [], damage: 0 },
    {
      what: "a 2-point agenda worth 3 to them",
      stolen: [MERGER],
      damage: 2,
    },
    {
      what: "that agenda and a 1-point one",
      stolen: [MERGER, TAKEOVER],
      damage: 3,
    },
  ])(
    "when the Runner stole $what, a successful trace does $damage meat damage (CR 9.12.2b, 10.4.2a, 10.8.4)",
    ({ stolen, damage }) => {
      const s = corpTurnAfterStealing(stolen);
      const was = runnerSees(s);
      expect(was.handCount).toBe(5);
      expect(runnerSees(playPunitive(s))).toEqual({
        ...was,
        handCount: was.handCount - damage,
        heapCount: was.heapCount + damage,
      });
    },
  );
});
