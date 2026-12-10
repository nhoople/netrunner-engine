/**
 * Edge of World does what it prints and nothing more (area 9, damage;
 * written from the rules and the printed text alone, TL-backfill-1 F2).
 *
 * Edge of World: "When the Runner accesses this asset while it is
 * installed, you may pay 3[credit]. If you do, do 1 core damage for each
 * piece of ice protecting this server."
 *
 * CR 10.4.2b: "For each point of core damage suffered, the player
 * responsible for the damage trashes 1 randomly-chosen card from the grip,
 * and the Runner's maximum hand size is permanently reduced by 1. The
 * Runner takes a core damage counter for each core damage suffered".
 * CR 5.5.3a: "Players begin the game with a maximum hand size of five
 * cards." CR 1.2.1: card text is followed as printed, so Edge of World
 * changes nothing else (the Runner's clicks, credits and tags).
 *
 * Each game: the Corp installs Edge of World in a new remote and 0 or 2
 * Ice Walls protecting it, then the Runner runs the remote past the
 * unrezzed ice and accesses Edge of World while it is installed. The grip
 * holds the Runner's default card and three Sure Gambles, so 2 damage never
 * flatlines the Runner (CR 1.7.2b).
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  newGame,
  passRun,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { snapshot } from "../../effects/kind-coverage.js";

const EDGE = "edge-of-world-1";

/**
 * The game at the point the Runner has accessed Edge of World, installed in
 * a remote protected by `ice` Ice Walls (0 to 2).
 */
function accessEdgeOfWorld(ice: number): GameState {
  let s = newGame({
    hq: ["edge-of-world", "ice-wall", "ice-wall"],
    grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  // The Corp's credit pool, so it can pay the install costs and 3 for Edge
  // of World: how it got there is not what this test is about.
  s.corp.credits = 10;
  s = corpInstall(s, EDGE, "new");
  const remote = serverOf(s, EDGE);
  for (let i = 1; i <= ice; i++) {
    s = corpInstall(s, `ice-wall-${i}`, { ice: remote });
  }
  s = toRunnerAction(s);
  const run = applyAction(s, { type: "basic_run", serverId: remote });
  if (!run.ok) throw new Error(run.error);
  s = passRun(run.state);
  expect(s.servers[remote]?.ice ?? []).toHaveLength(ice);
  expect(s.cards[EDGE]?.zone).toBe(`server:${remote}:root`);
  return s;
}

/**
 * The Corp's answer to Edge of World's offer, taken as a listed action, and
 * then, when the Runner is offered to prevent damage (CR 10.4), the Runner's
 * listed choice to take it.
 */
function answer(s: GameState, optionId: "pay" | "decline"): GameState {
  s = take(s, { type: "choose_option", optionId });
  return legalActions(s).some((a) => a.type === "accept_damage")
    ? take(s, { type: "accept_damage" })
    : s;
}

/** Take `wanted` when `legalActions` lists it. */
function take(s: GameState, wanted: Action): GameState {
  const action = legalActions(s).find(
    (a) => JSON.stringify(a) === JSON.stringify(wanted),
  );
  if (!action) {
    throw new Error(
      `${JSON.stringify(wanted)} is not legal at ${s.timingKey} (${legalActions(
        s,
      )
        .map((a) => JSON.stringify(a))
        .join(", ")})`,
    );
  }
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

/** What the Runner sees of their own pools and zones. */
function runnerSees(s: GameState) {
  const self = getPublicView(s, "runner").self;
  return {
    clicks: self.clicks,
    credits: self.credits,
    tags: self.tags,
    coreDamage: self.coreDamage,
    maxHandSize: self.maxHandSize,
    handCount: self.handCount,
    heapCount: self.discardPile.length,
  };
}

describe("Edge of World: pay 3 to do 1 core damage for each ice protecting its server (CR 10.4.2b, 1.2.1)", () => {
  it("with 2 ice protecting the server, the Corp pays 3 and the Runner suffers 2 core damage: 2 grip cards trashed, max hand size 5 to 3, nothing else changed", () => {
    const before = snapshot(accessEdgeOfWorld(2));
    const was = runnerSees(before);
    expect(was.maxHandSize).toBe(5);
    const after = answer(before, "pay");
    expect(after.done).toBe(false);
    expect(runnerSees(after)).toEqual({
      ...was,
      coreDamage: was.coreDamage + 2,
      maxHandSize: 3,
      handCount: was.handCount - 2,
      heapCount: was.heapCount + 2,
    });
    expect(after.corp.credits).toBe(before.corp.credits - 3);
  });

  it("with no ice protecting the server, the Runner suffers no damage, whether or not the Corp pays", () => {
    const before = snapshot(accessEdgeOfWorld(0));
    const was = runnerSees(before);
    const offered = legalActions(before).some(
      (a) => a.type === "choose_option" && a.optionId === "pay",
    );
    const after = offered ? answer(before, "pay") : before;
    expect(after.done).toBe(false);
    expect(runnerSees(after)).toEqual(was);
  });

  it("with 2 ice protecting the server, when the Corp declines to pay, nothing happens: no damage and no credits spent", () => {
    const before = snapshot(accessEdgeOfWorld(2));
    const was = runnerSees(before);
    const after = answer(before, "decline");
    expect(runnerSees(after)).toEqual(was);
    expect(after.corp.credits).toBe(before.corp.credits);
  });
});
