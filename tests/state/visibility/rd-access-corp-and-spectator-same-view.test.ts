/**
 * While the Runner accesses the top card of R&D, the Corp and a spectator
 * may not learn what it is: their views are the same whatever that card is.
 *
 * CR 4.1.5: "A hidden zone is one where cards are not visible to either
 * player. Each player's deck is a hidden zone." CR 7.1.2: "While the Runner
 * is accessing a card, the Runner is allowed to look at that card ... the
 * Corp is allowed to look at it as well, except when the card is being
 * accessed from R&D." CR 10.2.2a: "cards in HQ or R&D" are hidden
 * information; CR 10.2.2b: "A player cannot learn hidden information
 * without the aid of a game effect, rule, or another player verbally
 * communicating the information." A spectator sees open information only
 * (CR 10.2.3a).
 *
 * Form: two games that differ only in the card on top of R&D, each named by
 * its own id (`top-<card>`), so a view that may name it differs between
 * the two games and a view that may not names it in neither. They are played the same way with actions `legalActions` lists
 * (applied with `applyAction`, so no test driver answers anything): the
 * Runner runs R&D, accesses the top card, trashes nothing, and the walk
 * goes on to the Runner's next action. None of the cards used reveals
 * itself (CR 1.21.7) or is an agenda (a stolen agenda is open information
 * in the score area). The Corp's and the spectator's views are compared
 * at every stop; the Runner, who may look at the card, is the control.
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
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { newGame, toRunnerAction } from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The id the top card of R&D is given: it differs with the card. */
const topId = (defId: string) => `top-${defId}`;

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * Run R&D with `defId` (as `top-<defId>`) on top, to the Runner's next action
 * after the run; every stop's state, in order.
 */
function rdRun(defId: string): GameState[] {
  let s = newGame();
  putCard(s, defId, "corp:rd", { id: topId(defId), index: 0 });
  s = toRunnerAction(s);
  s = step(s, { type: "basic_run", serverId: "rd" });
  const stops: GameState[] = [];
  for (let i = 0; i < 200; i++) {
    stops.push(s);
    if (!s.run && !s.pendingChoice && s.timingKey === "runner.takeAction") {
      return stops;
    }
    const legal = legalActions(s);
    const next =
      legal.find(
        (a) => a.type === "choose_option" && a.optionId === "breach",
      ) ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = step(s, next);
  }
  throw new Error("the run did not end");
}

function views(stops: readonly GameState[], viewer: Viewer): string[] {
  return stops.map((s) => JSON.stringify(engineIdView(s, viewer)));
}

/** The stops at which the Runner's view says the top card is being accessed. */
function accessing(stops: readonly GameState[], defId: string): number[] {
  return stops.flatMap((s, i) =>
    engineIdView(s, "runner").run?.accessingCardId === topId(defId) ? [i] : [],
  );
}

/** Pairs of non-revealing, non-agenda cards to swap on top of R&D. */
const PAIRS: ReadonlyArray<readonly [string, string]> = [
  // An operation and an asset with a trash cost (CR 7.1.5a).
  ["hedge-fund", "pad-campaign"],
  // An operation and a piece of ice.
  ["hedge-fund", "ice-wall"],
  // An asset and an upgrade.
  ["pad-campaign", "mumbad-virtual-tour"],
];

describe("the Corp's and a spectator's views during an R&D access are the same whatever the accessed card is (CR 4.1.5, 7.1.2, 10.2.2a)", () => {
  for (const [a, b] of PAIRS) {
    it(`${a} or ${b} on top of R&D: the Corp sees the same at every stop of the run`, () => {
      const one = rdRun(a);
      const two = rdRun(b);
      expect(two.map((s) => s.timingKey)).toEqual(one.map((s) => s.timingKey));
      expect(accessing(one, a).length).toBeGreaterThan(0);
      expect(views(two, "corp")).toEqual(views(one, "corp"));
    });

    it(`${a} or ${b} on top of R&D: a spectator sees the same at every stop of the run`, () => {
      const one = rdRun(a);
      const two = rdRun(b);
      expect(two.map((s) => s.timingKey)).toEqual(one.map((s) => s.timingKey));
      expect(accessing(one, a).length).toBeGreaterThan(0);
      expect(views(two, "spectator")).toEqual(views(one, "spectator"));
    });

    it(`control: ${a} or ${b} on top of R&D: the Runner, who may look at it, sees a difference while accessing it (CR 7.1.2)`, () => {
      const one = rdRun(a);
      const two = rdRun(b);
      expect(two.map((s) => s.timingKey)).toEqual(one.map((s) => s.timingKey));
      const at = accessing(one, a);
      expect(at.length).toBeGreaterThan(0);
      const runnerOne = views(one, "runner");
      const runnerTwo = views(two, "runner");
      expect(at.some((i) => runnerOne[i] !== runnerTwo[i])).toBe(true);
    });
  }
});
