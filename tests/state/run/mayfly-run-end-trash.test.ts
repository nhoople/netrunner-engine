/**
 * Mayfly trashes itself when a run ends in which it broke a subroutine, and
 * stays installed after a run in which it broke none (Mayfly's printed text:
 * "Interface → 1[credit]: Break 1 subroutine. When this run ends, trash this
 * program."; CR 6.9.6d). The game is set up and played by legal actions
 * (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * Ice Wall protects HQ; the Runner installs Mayfly and runs on HQ, and the
 * Corp rezzes Ice Wall as the Runner approaches it. Returns the state as the
 * Runner encounters Ice Wall.
 */
function encounterIceWallWithMayfly(): GameState {
  let s = newGame({ hq: ["ice-wall"], grip: ["mayfly"] });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, "mayfly-1");
  return startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
}

describe("Mayfly trashes itself at the end of a run in which it broke (CR 6.9.6d)", () => {
  it("Mayfly: breaking Ice Wall's subroutine trashes Mayfly when the run ends (11.4_6_d)", () => {
    let s = encounterIceWallWithMayfly();
    // Mayfly (strength 1) breaks Ice Wall's (strength 1) one subroutine for 1[credit].
    s = act(s, {
      type: "break_subroutine",
      breakerId: "mayfly-1",
      subIndex: 0,
    });
    // The run goes on to HQ and ends; play on to the Corp's next action.
    s = toCorpAction(s);
    expect(s.runner.installed).not.toContain("mayfly-1");
    expect(s.runner.discardPile).toContain("mayfly-1");
  });

  it("control: a run in which Mayfly breaks nothing leaves it installed", () => {
    // The Runner breaks nothing: Ice Wall's subroutine ends the run.
    const s = toCorpAction(encounterIceWallWithMayfly());
    expect(s.runner.installed).toContain("mayfly-1");
    expect(s.runner.discardPile).not.toContain("mayfly-1");
  });
});
