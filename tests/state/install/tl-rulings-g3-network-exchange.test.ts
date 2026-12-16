/**
 * TL-rulings batch g3, G3-12: Network Exchange and the only position a
 * server has (CR 6.2.2a). Expected values come from the Comprehensive Rules
 * (v26.03) and the printed text quoted below.
 *
 * Network Exchange: "The install cost of each piece of ice that is not
 * installed in the innermost position is increased by 1."
 * The Corp's install cost for ice is 1 for each ice already protecting the
 * server (CR 1.16.6b, 8.5.11a), so a server's first ice costs 0 and is its innermost.
 */
import { describe, expect, it } from "vitest";
import {
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** Network Exchange installed; the Corp at its first action of turn 2. */
function withExchange() {
  let s = newGame({
    hq: ["ice-wall", "ice-wall", "ice-wall"],
    grip: ["network-exchange"],
  });
  s = toRunnerAction(s);
  s = runnerInstall(s, "network-exchange-1");
  return endTurn(s);
}

describe("TL-rulings g3: Network Exchange and the innermost position (CR 6.2.2a)", () => {
  it("G3-12: Ice Wall installed on an unprotected HQ costs 0: its only position is the innermost (CR 6.2.2a)", () => {
    let s = withExchange();
    const before = snapshot(s);
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    // No change to the Corp's credits (a 0 delta is no state change).
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(s.servers.hq!.ice).toEqual(["ice-wall-1"]);
  });

  it("G3-12: Ice Wall installed in a new remote server costs 0 (CR 6.2.2a)", () => {
    let s = withExchange();
    const before = snapshot(s);
    s = corpInstall(s, "ice-wall-1", "new");
    expect(s.corp.credits).toBe(before.corp.credits);
  });

  it("G3-12 control: a second Ice Wall on HQ, outside the first, costs 1 + 1 = 2 (CR 6.2.2a, 8.5.11a)", () => {
    let s = withExchange();
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    const before = snapshot(s);
    s = corpInstall(s, "ice-wall-2", { ice: "hq" });
    expectStateDelta(before, s, { "corp.credits": -2 });
  });
});
