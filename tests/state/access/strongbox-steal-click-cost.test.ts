/**
 * Strongbox's additional cost to steal (CR 1.16.10, 1.16.10b, 7.1.6a).
 *
 * Strongbox: "Persistent → As an additional cost to steal an agenda from
 * this server or its root, the Runner must spend [click]."
 *
 * - CR 1.16.10: "A player must pay all additional costs along with any
 *   regular costs in order to initiate an effect."
 * - CR 1.16.10b: "If they cannot pay for all of the costs at once, then they
 *   do not pay any of the costs and the corresponding effects cannot occur."
 * - CR 7.1.6a: "Some abilities can create additional costs to steal an
 *   agenda. The Runner can decline to pay such costs and not steal the
 *   agenda."
 *
 * Hostile Takeover and Strongbox (rezzed) share a remote server; the Runner
 * runs it and accesses the agenda. Every game is set up by legal actions
 * (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const AGENDA = "hostile-takeover-1";
const BOX = "strongbox-1";

function stealOffered(s: GameState): boolean {
  return legalActions(s).some(
    (a) => a.type === "steal_agenda" && a.cardId === AGENDA,
  );
}

/**
 * The Corp installs Hostile Takeover in a new remote and, with `strongbox`,
 * Strongbox in its root, rezzed. On the Runner's turn the Runner first
 * spends `clicksFirst` clicks taking credits, then runs the remote and
 * accesses Hostile Takeover. Returns the state at that access.
 */
function accessAgenda(strongbox: boolean, clicksFirst: number): GameState {
  let s = newGame({ hq: ["hostile-takeover", "strongbox"] });
  s = corpInstall(s, AGENDA, "new");
  const remote = serverOf(s, AGENDA);
  if (strongbox) {
    s = corpInstall(s, BOX, { root: remote });
    s = rez(s, BOX);
    expect(s.cards[BOX]!.rezzed).toBe(true);
  }
  s = endTurn(s);
  for (let i = 0; i < clicksFirst; i++) {
    s = act(s, { type: "basic_gain_credit" });
  }
  s = startRun(s, remote, "breach", null);
  return act(s, { type: "access_card", cardId: AGENDA });
}

describe("Strongbox: stealing an agenda from its server costs an extra click (CR 1.16.10, 1.16.10b)", () => {
  it("with clicks left, the Runner steals the agenda and spends 1 click only when stealing it (CR 1.16.10)", () => {
    const s = accessAgenda(true, 0);
    // The run took 1 of the Runner's 4 clicks; the access took none.
    expect(s.runner.clicks).toBe(3);
    expect(stealOffered(s)).toBe(true);
    const before = snapshot(s);
    const after = act(s, { type: "steal_agenda", cardId: AGENDA });
    expectStateDelta(before, after, {
      "runner.clicks": -1,
      "runner.scoreArea": { from: [], to: [AGENDA] },
    });
  });

  it("with no click left, the Runner cannot steal the agenda, and it stays in the server (CR 1.16.10b)", () => {
    let s = accessAgenda(true, 3);
    expect(s.runner.clicks).toBe(0);
    const zone = s.cards[AGENDA]!.zone;
    expect(stealOffered(s)).toBe(false);
    const result = applyAction(s, { type: "steal_agenda", cardId: AGENDA });
    expect(result.ok).toBe(false);
    // The access ends with the agenda left where it is (CR 7.1.6a).
    if (legalActions(s).some((a) => a.type === "finish_access")) {
      s = act(s, { type: "finish_access" });
    }
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.cards[AGENDA]!.zone).toBe(zone);
  });

  it("control: with no click left and no Strongbox, the Runner steals the agenda at no click (CR 7.1.6)", () => {
    const s = accessAgenda(false, 3);
    expect(s.runner.clicks).toBe(0);
    expect(stealOffered(s)).toBe(true);
    const after = act(s, { type: "steal_agenda", cardId: AGENDA });
    expect(after.runner.scoreArea).toEqual([AGENDA]);
    expect(after.runner.clicks).toBe(0);
  });
});
