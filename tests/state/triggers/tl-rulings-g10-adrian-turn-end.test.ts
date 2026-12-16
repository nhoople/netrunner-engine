/**
 * TL-rulings batch g10: Adrian Seis's optional "when your turn ends" move,
 * found while writing G10-2 (tests/state/access/tl-rulings-g10-cr-7-4-candidates.test.ts).
 *
 * Adrian Seis, printed: "When your turn ends, you may move this upgrade to
 * the root of another server." CR 9.6.9: an ability with "may" is an
 * optional conditional ability. CR 9.6.9a: "Players are not required to
 * trigger optional conditional abilities." CR 9.2.8e: the player with
 * priority "may pass with optional conditional abilities still pending, in
 * which case those abilities lose their pending status without being
 * triggered." The turn-end condition is met once per turn end, so once the
 * Corp declines, Adrian is not offered again that turn and the turn ends.
 *
 * Every game is set up with `newGame` and played forward with actions
 * `legalActions` lists.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive, pick } from "../../rulings/rulings-helpers.js";

/** Adrian rezzed in a new remote, the Corp's clicks spent, played to the turn-end choice. */
function atAdrianTurnEnd(): GameState {
  let s = newGame({ hq: ["adrian-seis", "hedge-fund", "hedge-fund"] });
  s = corpInstall(s, "adrian-seis-1", "new");
  s = rez(s, "adrian-seis-1");
  while (s.activeSide === "corp" && s.corp.clicks > 0) {
    s = act(s, { type: "basic_gain_credit" });
  }
  s = drive(s, () => false);
  expect(s.activeSide).toBe("corp");
  expect(legalActions(s).some((a) => a.type === "choose_option")).toBe(true);
  return s;
}

describe("Adrian Seis's turn-end move is optional and offered once per turn end (CR 9.6.9a, 9.2.8e)", () => {
  // TL-rulings finding: after the Corp declines Adrian Seis's optional
  // "when your turn ends, you may move this upgrade", the engine offers the
  // same choice again at corp.turnEnds, forever, so the Corp's turn never
  // ends. CR 9.6.9a, 9.2.8e (a declined optional ability loses its pending
  // status). Owner: cut C.
  it.skip("the Corp declines the move: Adrian is not offered again, the turn ends and Adrian stays in its remote (filed, cut C)", () => {
    let s = atAdrianTurnEnd();
    const remote = serverOf(s, "adrian-seis-1");
    s = pick(s, "decline");
    expect(legalActions(s).some((a) => a.type === "choose_option")).toBe(false);
    s = toRunnerAction(s);
    expect(s.activeSide).toBe("runner");
    expect(serverOf(s, "adrian-seis-1")).toBe(remote);
  });

  // TL-rulings finding: after the Corp moves Adrian Seis with its "when
  // your turn ends, you may move this upgrade", the move is made but the
  // engine offers the same choice again at corp.turnEnds (now from the new
  // root), forever, so the Corp's turn never ends. The turn-end condition
  // was met once, so the ability resolves once. CR 9.6.9d, 9.2.8a, 9.2.8e.
  // Owner: cut C.
  it.skip("the Corp moves Adrian to the HQ root: it moves once, is not offered again, and the turn ends (filed, cut C)", () => {
    let s = atAdrianTurnEnd();
    s = pick(s, "move-root:hq");
    expect(serverOf(s, "adrian-seis-1")).toBe("hq");
    expect(legalActions(s).some((a) => a.type === "choose_option")).toBe(false);
    s = toRunnerAction(s);
    expect(s.activeSide).toBe("runner");
    expect(serverOf(s, "adrian-seis-1")).toBe("hq");
  });

  it("control: Adrian installed but unrezzed offers nothing at turn end, and the turn ends", () => {
    let s = newGame({ hq: ["adrian-seis", "hedge-fund", "hedge-fund"] });
    s = corpInstall(s, "adrian-seis-1", "new");
    const remote = serverOf(s, "adrian-seis-1");
    while (s.activeSide === "corp" && s.corp.clicks > 0) {
      s = act(s, { type: "basic_gain_credit" });
    }
    s = drive(s, (x) => x.activeSide === "runner");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.activeSide).toBe("runner");
    s = toRunnerAction(s);
    expect(serverOf(s, "adrian-seis-1")).toBe(remote);
  });
});
