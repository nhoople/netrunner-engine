/**
 * Ichi 2.0 against a rig with no program (TL-backfill-6). Written from the
 * Comprehensive Rules and the printed card only.
 *
 * - Ichi 2.0: "[subroutine] Trash 1 installed program. [subroutine] Trash
 *   1 installed program. [subroutine] Trace[3]. If successful, do 1 core
 *   damage and give the Runner 1 tag."
 * - CR 1.2.4: "If an instruction does not include the words "if able," as
 *   much of that instruction as possible is carried out. Any parts of the
 *   instruction that are not possible to carry out are ignored."
 * - CR 10.8.2 to 10.8.4: the Corp spends credits for trace strength (base
 *   plus credits), then the Runner for link strength (link plus credits);
 *   "If the trace strength exceeds the link strength, the trace attempt is
 *   successful".
 * - CR 10.4.2b: "For each point of core damage suffered, the player
 *   responsible for the damage trashes 1 randomly-chosen card from the
 *   grip, and the Runner's maximum hand size is permanently reduced by 1."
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
  endTurn,
  newGame,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

function find(s: GameState, type: Action["type"]): Action | undefined {
  return legalActions(s).find((a) => a.type === type);
}

/** Take `action`, which must be one `legalActions` lists now. */
function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * Let every subroutine on the encountered ice resolve: the Corp and the
 * Runner each spend 0 credits on a trace, damage and tags are accepted, and
 * otherwise each player passes. Stops when the encounter is over. Local:
 * no shared helper walks an encounter through a trace.
 */
function letSubroutinesResolve(s: GameState): GameState {
  for (let i = 0; i < 40 && s.run?.phase === "encounter_ice"; i++) {
    const zeroBoost = legalActions(s).find(
      (a) => a.type === "boost_trace" && a.credits === 0,
    );
    const zeroLink = legalActions(s).find(
      (a) => a.type === "spend_link" && a.amount === 0,
    );
    const next =
      zeroBoost ??
      zeroLink ??
      find(s, "resolve_trace") ??
      find(s, "accept_damage") ??
      find(s, "accept_tags") ??
      find(s, "pass_window");
    if (!next) break;
    s = step(s, next);
  }
  return s;
}

describe("Ichi 2.0 with no program installed: its trash subroutines trash nothing, and its trace still does 1 core damage and gives 1 tag (CR 1.2.4, 10.8.4)", () => {
  it("the Runner with only Armitage Codebusting installed and no credits to raise link: no card is trashed from the rig, the Runner takes 1 core damage and 1 tag, and the run goes on", () => {
    let s = newGame({
      hq: ["ichi-2-0"],
      grip: ["armitage-codebusting", "sure-gamble", "sure-gamble"],
    });
    // Set directly: enough credits to rez Ichi 2.0; how the Corp came by
    // them is not what this test is about.
    s.corp.credits = 20;
    s = corpInstall(s, "ichi-2-0-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "armitage-codebusting-1");
    // Set directly: with 0 credits the Runner's link strength stays 0, so
    // the trace (strength 3) succeeds (CR 10.8.4).
    s.runner.credits = 0;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ichi-2-0-1"] });

    const rigBefore = Object.values(s.cards)
      .filter((c) => c.zone === "runner:installed")
      .map((c) => c.id);
    expect(rigBefore, "no program, only Armitage Codebusting").toEqual([
      "armitage-codebusting-1",
    ]);

    const before = snapshot(s);
    s = letSubroutinesResolve(s);

    expect(s.cards["armitage-codebusting-1"]!.zone).toBe("runner:installed");
    expectStateDelta(before, s, {
      "runner.tags": 1,
      "runner.coreDamage": 1,
      // 1 random grip card for the 1 core damage (CR 10.4.2b).
      "runner.hand.length": -1,
      "runner.discardPile.length": 1,
    });
    expect(
      getPublicView(s, "runner").run,
      "Ichi 2.0 does not end the run",
    ).not.toBeNull();
  });
});
