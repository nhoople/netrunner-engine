/**
 * Satellite Uplink when the Corp has no card that can be exposed (written
 * from the rules and the printed text alone).
 *
 * Satellite Uplink (event, play cost 2): "Expose up to 2 cards."
 *
 * CR 1.21.4: "To expose a card is to reveal it, except that only
 * installed, unrezzed cards can be exposed." CR 1.2.4: "as much of that
 * instruction as possible is carried out. Any parts of the instruction that
 * are not possible to carry out are ignored."
 *
 * The Corp's only installed card is Ice Wall protecting HQ. In the main
 * test the Corp rezzes it on the Runner's first turn (CR 6.9.2b), so on the
 * Runner's second turn nothing can be exposed and the event has nothing to
 * ask. In the control Ice Wall stays unrezzed, so the Runner has a card to
 * choose.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

const UPLINK = "satellite-uplink-1";
const ICE_WALL = "ice-wall-1";

/**
 * Ice Wall installed protecting HQ on the Corp's first turn; on the
 * Runner's first turn the Runner runs HQ and the Corp rezzes Ice Wall on
 * approach (or not, for the control). Returns the Runner's first action of
 * their second turn, with Satellite Uplink in the grip.
 */
function setUp(rezIceWall: boolean): GameState {
  let s = newGame({ hq: ["ice-wall"], grip: ["satellite-uplink"] });
  s = corpInstall(s, ICE_WALL, { ice: "hq" });
  s = endTurn(s);
  // The Corp rezzes Ice Wall as the Runner approaches it, and Ice Wall
  // ends the run; unrezzed, the Runner passes it.
  s = rezIceWall
    ? startRun(s, "hq", "encounter_ice", 0, { rez: [ICE_WALL] })
    : startRun(s, "hq", "approach_ice", 0);
  s = passRun(s);
  s = endTurn(s);
  s = endTurn(s);
  s = toRunnerAction(s);
  expect(s.cards[ICE_WALL]?.rezzed).toBe(rezIceWall);
  expect(s.runner.clicks).toBe(4);
  expect(s.runner.credits).toBeGreaterThanOrEqual(2);
  return s;
}

function revealedDefIds(s: GameState): string[] {
  return getPublicView(s, "runner").reveals.flatMap((r) =>
    r.cards.map((c) => c.defId),
  );
}

describe("Satellite Uplink with no installed unrezzed card (CR 1.21.4, CR 1.2.4)", () => {
  it("resolves at once with no expose choice when the Corp's only card is rezzed ice (CR 1.21.4, CR 1.2.4)", () => {
    let s = setUp(true);
    const before = snapshot(s);
    const revealsBefore = revealedDefIds(s);

    s = play(s, UPLINK);

    // No expose choice and no "stop exposing" choice is offered.
    expect(s.pendingChoice).toBeNull();
    expect(engineIdView(s, "runner").pendingChoice).toBeNull();
    expect(revealedDefIds(s)).toEqual(revealsBefore);
    expect(s.cards[UPLINK]?.zone).toBe("runner:heap");
    expectStateDelta(before, s, { "runner.credits": -2 });

    // The game goes on to the Runner's next action, with 3 clicks left.
    s = toRunnerAction(s);
    expect(s.activeSide).toBe("runner");
    expect(s.runner.clicks).toBe(3);
    expect(s.cards[ICE_WALL]?.rezzed).toBe(true);
  });

  it("control: with Ice Wall unrezzed the Runner is asked which card to expose (CR 1.21.4)", () => {
    let s = setUp(false);
    s = play(s, UPLINK);

    const choice = engineIdView(s, "runner").pendingChoice;
    expect(choice?.chooser).toBe("runner");
    const options = choice?.options ?? [];
    expect(options).toHaveLength(2);
    expect(options.filter((o) => o.id.includes(ICE_WALL))).toHaveLength(1);
  });
});
