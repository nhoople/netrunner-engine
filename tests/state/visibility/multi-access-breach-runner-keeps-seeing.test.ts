/**
 * On a breach that accesses several cards in HQ or R&D, each card the
 * Runner has accessed stays visible to the Runner for the rest of the
 * breach, and is hidden from them again once the breach is over.
 *
 * CR 7.3.1a: "After the Runner accesses a card during a breach, that object
 * remains visible to the Runner for the remainder of the breach." CR 7.1.2:
 * the Runner may look at a card while accessing it. CR 10.2.2a: "cards in
 * HQ or R&D" are hidden information, so a card left in HQ or R&D after the
 * breach is hidden from the Runner again; CR 10.2.2b: a player cannot learn
 * hidden information without a game effect or rule.
 *
 * Printed text:
 * - Legwork: "Run HQ. If successful, access 2 additional cards when you
 *   breach HQ."
 * - The Maker's Eye: "Run R&D. If successful, access 2 additional cards
 *   when you breach R&D."
 *
 * A seat's view names a card when it holds the card's id (`engineIdView`
 * turns the view's refs back into ids, and leaves out an id the seat may
 * not hold). Every step is an action `legalActions` lists, applied with
 * `applyAction`; HQ's random accesses fall on the named cards in order
 * (`accessFromHq`, CR 7.3.4a). The Runner trashes nothing, so every
 * accessed card stays in HQ or R&D.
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
import { newGame, toRunnerAction } from "../../helpers/game.js";
import { accessFromHq, putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Three non-agenda cards without an access ability, accessed in this order. */
const CARDS = ["hedge-fund", "ice-wall", "pad-campaign"] as const;

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * Play `event` from the grip, then walk its run to the Runner's next action;
 * every stop's state, in order. `draws` are the HQ cards the random
 * accesses fall on, in order.
 */
function playRun(
  s: GameState,
  event: string,
  draws: readonly string[],
): GameState[] {
  const play = legalActions(s).find(
    (a) => a.type === "play_event" && a.cardId === event,
  );
  if (!play) throw new Error(`${event} may not be played`);
  s = step(s, play);
  const queue = [...draws];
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
      const next = queue.shift();
      if (!next) throw new Error("more HQ accesses than draws named");
      s = accessFromHq(s, next);
      continue;
    }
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

/** Which of `ids` the Runner's view names at `s`. */
function runnerNames(s: GameState, ids: readonly string[]): string[] {
  const json = JSON.stringify(engineIdView(s, "runner"));
  return ids.filter((id) => json.includes(`"${id}"`));
}

/** The first stop at which the Runner's view says `id` is being accessed. */
function accessOf(stops: readonly GameState[], id: string): GameState {
  const at = stops.find(
    (s) => engineIdView(s, "runner").run?.accessingCardId === id,
  );
  if (!at) throw new Error(`${id} was never accessed`);
  return at;
}

function legworkOnHq(): { stops: GameState[]; ids: string[] } {
  let s = newGame({ grip: ["legwork"] });
  const ids = CARDS.map((defId) => `hq-${defId}`);
  CARDS.forEach((defId, i) => putCard(s, defId, "corp:hq", { id: ids[i] }));
  s = toRunnerAction(s);
  return { stops: playRun(s, "legwork-1", ids), ids };
}

function makersEyeOnRd(): { stops: GameState[]; ids: string[] } {
  let s = newGame({ grip: ["the-makers-eye"] });
  const ids = CARDS.map((defId) => `rd-${defId}`);
  CARDS.forEach((defId, i) =>
    putCard(s, defId, "corp:rd", { id: ids[i], index: i }),
  );
  s = toRunnerAction(s);
  return { stops: playRun(s, "the-makers-eye-1", []), ids };
}

const BREACHES = [
  { name: "HQ, with Legwork", build: legworkOnHq },
  { name: "R&D, with The Maker's Eye", build: makersEyeOnRd },
] as const;

describe("a card accessed earlier in a breach stays visible to the Runner for the rest of the breach (CR 7.3.1a)", () => {
  for (const { name, build } of BREACHES) {
    it(`breach of ${name}: while accessing the second card, the Runner's view names the first`, () => {
      const { stops, ids } = build();
      expect(runnerNames(accessOf(stops, ids[1]!), ids.slice(0, 2))).toEqual(
        ids.slice(0, 2),
      );
    });

    it(`breach of ${name}: while accessing the third card, the Runner's view names the first two`, () => {
      const { stops, ids } = build();
      expect(runnerNames(accessOf(stops, ids[2]!), ids)).toEqual(ids);
    });

    it(`breach of ${name}: at every stop of the breach after the first card's access, the Runner's view names it`, () => {
      const { stops, ids } = build();
      const from = stops.indexOf(accessOf(stops, ids[0]!));
      const rest = stops
        .slice(from)
        .filter((s) => engineIdView(s, "runner").run?.breaching === true);
      expect(rest.length).toBeGreaterThan(2);
      for (const s of rest) {
        expect({ at: s.timingKey, named: runnerNames(s, [ids[0]!]) }).toEqual({
          at: s.timingKey,
          named: [ids[0]],
        });
      }
    });
  }
});

describe("once the breach is over, a card it accessed that is still in HQ or R&D is hidden from the Runner again (CR 7.3.1a, 10.2.2a)", () => {
  for (const { name, build } of BREACHES) {
    it(`breach of ${name}: at the Runner's next action, the Runner's view names none of the three accessed cards`, () => {
      const { stops, ids } = build();
      // All three were accessed during the breach.
      for (const id of ids) accessOf(stops, id);
      const after = stops[stops.length - 1]!;
      expect(after.timingKey).toBe("runner.takeAction");
      expect(runnerNames(after, ids)).toEqual([]);
    });
  }
});
