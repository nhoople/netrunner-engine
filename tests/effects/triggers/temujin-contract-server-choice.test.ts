/**
 * Temüjin Contract: the Runner chooses a server on install, written from
 * the CR and the printed text alone.
 *
 * Temüjin Contract: "Choose a server and place 20[credit] from the bank on
 * Temüjin Contract when you install it. When there are no credits left on
 * Temüjin Contract, trash it. Whenever you make a successful run on the
 * chosen server, take 4[credit] from Temüjin Contract."
 *
 * - CR 1.14.5: the Runner controls Temüjin Contract and "Choose a server"
 *   names no player, so the Runner chooses.
 * - CR 1.15.2b: the instruction sets no requirement on the server, so
 *   every server is a valid target: HQ, R&D, Archives and each remote.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

/** The server an option names, read from the end of its id. */
function serverNamed(optionId: string): string | undefined {
  return /(hq|rd|archives|remote-\d+)$/.exec(optionId)?.[1];
}

/**
 * Corp turn 1: PAD Campaign in a new remote, so a remote exists. Runner
 * turn 1: Temüjin Contract installed, its server choice open. R&D holds
 * Hedge Funds, so a breach steals and trashes nothing.
 */
function installed(): { before: GameState; s: GameState } {
  let s = newGame({
    hq: ["pad-campaign"],
    rd: Array<string>(6).fill("hedge-fund"),
    grip: ["temujin-contract"],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = endTurn(s);
  // Credits for the install cost: how they got there is not under test.
  s.runner.credits = 10;
  const before = snapshot(s);
  return { before, s: runnerInstall(s, "temujin-contract-1") };
}

function choose(s: GameState, server: ServerId): GameState {
  const option = s.pendingChoice?.options.find(
    (o) => serverNamed(o.id) === server,
  );
  expect(option).toBeDefined();
  return toRunnerAction(
    act(s, { type: "choose_option", optionId: option!.id }),
  );
}

/** A successful run on `server` with nothing broken or trashed. */
function runOn(s: GameState, server: ServerId): GameState {
  s = passRun(act(s, { type: "basic_run", serverId: server }));
  return toRunnerAction(s);
}

describe("Temüjin Contract: the Runner chooses a server (CR 1.14.5, 1.15.2b)", () => {
  it("on install the Runner chooses among every server, and 20 credits are placed on it (CR 1.14.5, 1.15.2b)", () => {
    const { before, s } = installed();
    expect(s.pendingChoice?.chooser).toBe("runner");
    const remote = serverOf(s, "pad-campaign-1");
    const named = (s.pendingChoice?.options ?? []).map((o) =>
      serverNamed(o.id),
    );
    expect(anyOrder(named as string[])).toEqual(
      anyOrder(["hq", "rd", "archives", remote]),
    );
    expect(s.cards["temujin-contract-1"]!.hostedCredits).toBe(20);
    expectStateDelta(before, s, { "runner.credits": -4 });
  });

  for (const [chosen, other] of [
    ["rd", "hq"],
    ["hq", "rd"],
  ] as const) {
    it(`with ${chosen} chosen, a successful run there takes 4 credits (16 left) and a successful run on ${other} the same turn takes none (card text)`, () => {
      let s = choose(installed().s, chosen);
      expect(s.cards["temujin-contract-1"]!.hostedCredits).toBe(20);
      const beforeChosen = snapshot(s);
      s = runOn(s, chosen);
      expectStateDelta(beforeChosen, s, {
        "runner.credits": 4,
        "cards.temujin-contract-1.hostedCredits": -4,
      });
      expect(s.cards["temujin-contract-1"]!.hostedCredits).toBe(16);

      const beforeOther = snapshot(s);
      s = runOn(s, other);
      expect(s.runner.credits).toBe(beforeOther.runner.credits);
      expect(s.cards["temujin-contract-1"]!.hostedCredits).toBe(16);
    });
  }
});
