/**
 * While the Runner accesses a card in HQ, a spectator may not learn what it
 * is: the spectator's view is the same whatever HQ card is accessed.
 *
 * CR 10.2.2a: hidden information includes "cards in HQ or R&D". CR 7.1.2:
 * "While the Runner is accessing a card, the Runner is allowed to look at
 * that card ... the Corp is allowed to look at it as well": the two
 * players may look, nobody else. A spectator sees open information only
 * (CR 10.2.3a), and cannot learn hidden information without a game effect
 * or rule (CR 10.2.2b).
 *
 * Form: two games that differ only in one HQ card, each named by its own id
 * (`hq-<card>`), so a view that may name it differs between the two games
 * and a view that may not names it in neither. They are played the same
 * way with actions `legalActions` lists (applied with `applyAction`): the
 * Runner runs HQ, the random access falls on that card (`accessFromHq`,
 * CR 7.3.4a), the Runner trashes nothing, and the walk goes on to the
 * Runner's next action. None of the cards reveals itself (CR 1.21.7) or is
 * an agenda (a stolen agenda is open information). The spectator's views
 * are compared at every stop; the Runner, who may look at the card, is the
 * control.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  HQ_RANDOM_CANDIDATE,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { newGame, toRunnerAction } from "../../helpers/game.js";
import { accessFromHq, putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The id the accessed HQ card is given: it differs with the card. */
const hqId = (defId: string) => `hq-${defId}`;

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * Run HQ with `defId` (as `hq-<defId>`) in HQ and the access falling on it,
 * to the Runner's next action after the run; every stop's state, in order.
 */
function hqRun(defId: string): GameState[] {
  let s = newGame();
  putCard(s, defId, "corp:hq", { id: hqId(defId) });
  s = toRunnerAction(s);
  s = step(s, { type: "basic_run", serverId: "hq" });
  const stops: GameState[] = [];
  for (let i = 0; i < 200; i++) {
    stops.push(s);
    if (!s.run && !s.pendingChoice && s.timingKey === "runner.takeAction") {
      return stops;
    }
    const legal = legalActions(s);
    if (
      legal.some(
        (a) => a.type === "access_card" && a.cardId === HQ_RANDOM_CANDIDATE,
      )
    ) {
      s = accessFromHq(s, hqId(defId));
      continue;
    }
    const next =
      legal.find(
        (a) => a.type === "choose_option" && a.optionId === "breach",
      ) ??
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

/** The stops at which the Runner's view says the HQ card is being accessed. */
function accessing(stops: readonly GameState[], defId: string): number[] {
  return stops.flatMap((s, i) =>
    engineIdView(s, "runner").run?.accessingCardId === hqId(defId) ? [i] : [],
  );
}

/** Pairs of non-revealing, non-agenda cards to swap in HQ. */
const PAIRS: ReadonlyArray<readonly [string, string]> = [
  // An operation and an asset with a trash cost (CR 7.1.5a).
  ["hedge-fund", "pad-campaign"],
  // An operation and a piece of ice.
  ["hedge-fund", "ice-wall"],
  // An asset and an upgrade.
  ["pad-campaign", "mumbad-virtual-tour"],
];

describe("a spectator's view during an HQ access is the same whatever HQ card is accessed (CR 10.2.2a, 7.1.2, 10.2.3a)", () => {
  for (const [a, b] of PAIRS) {
    it(`${a} or ${b} accessed from HQ: a spectator sees the same at every stop of the run`, () => {
      const one = hqRun(a);
      const two = hqRun(b);
      expect(two.map((s) => s.timingKey)).toEqual(one.map((s) => s.timingKey));
      expect(accessing(one, a).length).toBeGreaterThan(0);
      expect(accessing(two, b).length).toBeGreaterThan(0);
      expect(views(two, "spectator")).toEqual(views(one, "spectator"));
    });

    it(`control: ${a} or ${b} accessed from HQ: the Runner, who may look at it, sees a difference while accessing it (CR 7.1.2)`, () => {
      const one = hqRun(a);
      const two = hqRun(b);
      expect(two.map((s) => s.timingKey)).toEqual(one.map((s) => s.timingKey));
      const at = accessing(one, a);
      expect(at.length).toBeGreaterThan(0);
      const runnerOne = views(one, "runner");
      const runnerTwo = views(two, "runner");
      expect(at.some((i) => runnerOne[i] !== runnerTwo[i])).toBe(true);
    });
  }
});
