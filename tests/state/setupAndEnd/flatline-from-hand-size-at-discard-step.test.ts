/**
 * Core damage that leaves the Runner's maximum hand size below 0 flatlines
 * the Runner at the beginning of their discard step, not when the damage
 * is suffered (area 9, damage; written from the rules and the printed text
 * alone, TL-backfill-1 F1).
 *
 * CR 1.7.2b: "The Runner is flatlined immediately if they suffer more
 * damage than they have cards in their grip. ... The Runner is also
 * flatlined if, at the beginning of their discard step, their maximum hand
 * size is less than 0." CR 5.5.4a: "Before the Runner discards cards in
 * their discard step, they must check for a flatline." CR 5.5.3a: "Players
 * begin the game with a maximum hand size of five cards." CR 5.5.3b: "Each
 * point of core damage the Runner suffers permanently reduces their maximum
 * hand size by 1 card." CR 10.4.2b: each point of core damage trashes 1
 * random grip card.
 *
 * The damage comes from Edge of World, which the Corp installs in a remote
 * with 2 Ice Walls protecting it: "When the Runner accesses this asset
 * while it is installed, you may pay 3[credit]. If you do, do 1 core damage
 * for each piece of ice protecting this server." Each access past the two
 * unrezzed Ice Walls is 2 core damage. In the control, Amped Up ("Gain
 * [click][click][click] and suffer 1 core damage. This damage cannot be
 * prevented.") adds a fifth point, leaving the maximum hand size at exactly
 * 0, which is not less than 0.
 *
 * The grip always holds more cards than the damage, so no damage flatlines
 * the Runner by itself.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState, ServerId } from "../../../src/index.js";
import {
  corpInstall,
  newGame,
  passRun,
  play,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

const EDGE = "edge-of-world-1";

/**
 * Corp turn 1: Edge of World in a new remote with 2 Ice Walls protecting
 * it; then on to the Runner's first action. The grip holds the Runner's
 * default card and `grip`.
 */
function edgeOfWorldWithTwoIce(grip: readonly string[]): {
  s: GameState;
  remote: ServerId;
} {
  let s = newGame({ hq: ["edge-of-world", "ice-wall", "ice-wall"], grip });
  // The Corp's credit pool, enough for the ice and for paying 3 on each
  // access: how it got there is not what this test is about.
  s.corp.credits = 20;
  s = corpInstall(s, EDGE, "new");
  const remote = serverOf(s, EDGE);
  s = corpInstall(s, "ice-wall-1", { ice: remote });
  s = corpInstall(s, "ice-wall-2", { ice: remote });
  return { s: toRunnerAction(s), remote };
}

/** Take `wanted` when `legalActions` lists it. */
function take(s: GameState, wanted: Action): GameState {
  const listed = legalActions(s).find(
    (a) => JSON.stringify(a) === JSON.stringify(wanted),
  );
  if (!listed) {
    throw new Error(
      `${JSON.stringify(wanted)} is not legal at ${s.timingKey} (${legalActions(
        s,
      )
        .map((a) => a.type)
        .join(", ")})`,
    );
  }
  const result = applyAction(s, listed);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

/**
 * From the Runner's action: run the remote, access Edge of World, the Corp
 * pays 3 and the Runner takes the 2 core damage. Returns the state just
 * after the damage, still accessing the card.
 */
function runAndTakeTwoCoreDamage(s: GameState, remote: ServerId): GameState {
  s = take(toRunnerAction(s), { type: "basic_run", serverId: remote });
  s = passRun(s);
  // Nobody can prevent the damage, so no one is asked (CR 9.2.9c).
  return take(s, { type: "choose_option", optionId: "pay" });
}

/**
 * Play on one listed action at a time (finish the access, take a credit
 * with each click left, pass each window) until the game ends or `stop`
 * holds, returning the public timing step of every state passed through
 * while the game was still going.
 */
function stepOn(
  s: GameState,
  stop: (s: GameState) => boolean,
): { s: GameState; stepsWhileGoing: string[] } {
  const stepsWhileGoing: string[] = [];
  for (let i = 0; i < 60; i++) {
    const view = getPublicView(s, "runner");
    if (view.done || stop(s)) return { s, stepsWhileGoing };
    stepsWhileGoing.push(view.timingKey);
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = take(s, next);
  }
  throw new Error(`the game did not end or stop (at ${s.timingKey})`);
}

describe("a maximum hand size below 0 flatlines the Runner at the beginning of their discard step (CR 1.7.2b, 5.5.4a, 5.5.3b)", () => {
  it("after 6 core damage the Runner, with a card left in the grip and max hand size -1, is not flatlined yet: they still act, and the Corp wins when the Runner's discard step begins", () => {
    const start = edgeOfWorldWithTwoIce(Array(6).fill("sure-gamble"));
    const remote = start.remote;
    let s = start.s;
    expect(s.runner.hand).toHaveLength(7);
    s = runAndTakeTwoCoreDamage(s, remote);
    s = passRun(s);
    s = runAndTakeTwoCoreDamage(s, remote);
    s = passRun(s);
    s = runAndTakeTwoCoreDamage(s, remote);

    // Just after the damage: max hand size -1, one card left in the grip,
    // the game goes on (CR 1.7.2b names a later moment).
    const justAfter = getPublicView(s, "runner");
    expect(justAfter.self.maxHandSize).toBe(-1);
    expect(justAfter.self.handCount).toBe(1);
    expect(justAfter.done).toBe(false);
    expect(justAfter.winner).toBeNull();
    expect(legalActions(s).some((a) => a.type === "finish_access")).toBe(true);

    // The run ends and the Runner, with a click left, may still act.
    const atAction = stepOn(s, (x) => x.timingKey === "runner.takeAction");
    s = atAction.s;
    expect(getPublicView(s, "runner").done).toBe(false);
    expect(s.runner.clicks).toBe(1);
    expect(legalActions(s).some((a) => a.type === "basic_gain_credit")).toBe(
      true,
    );

    // Play on: the game ends at the beginning of the Runner's discard step.
    const end = stepOn(s, () => false);
    const view = getPublicView(end.s, "runner");
    expect(end.stepsWhileGoing).not.toContain("runner.discard");
    expect(view.timingKey).toBe("runner.discard");
    expect(view.done).toBe(true);
    expect(view.winner).toBe("corp");
    expect(view.winReason).toBe("flatline");
  });

  it("control: after 5 core damage the max hand size is exactly 0, not less, so the Runner is not flatlined at their discard step and play goes on to the Corp's turn", () => {
    const start = edgeOfWorldWithTwoIce([
      "amped-up",
      ...Array<string>(5).fill("sure-gamble"),
    ]);
    const remote = start.remote;
    let s = start.s;
    expect(s.runner.hand).toHaveLength(7);
    s = toRunnerAction(play(s, "amped-up-1"));
    s = runAndTakeTwoCoreDamage(s, remote);
    s = passRun(s);
    s = runAndTakeTwoCoreDamage(s, remote);
    expect(getPublicView(s, "runner").self.maxHandSize).toBe(0);
    expect(getPublicView(s, "runner").self.handCount).toBeGreaterThan(0);

    const end = stepOn(s, (x) => x.timingKey === "runner.discard");
    expect(getPublicView(end.s, "runner").done).toBe(false);
    s = toCorpAction(end.s);
    const view = getPublicView(s, "runner");
    expect(view.done).toBe(false);
    expect(view.activeSide).toBe("corp");
    expect(view.self.maxHandSize).toBe(0);
  });
});
