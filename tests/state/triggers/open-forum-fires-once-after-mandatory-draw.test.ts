/**
 * Open Forum resolves once per Corp turn: the Corp's draw phase has one
 * mandatory draw, and a conditional ability becomes pending once for each
 * occurrence of its trigger condition. Expected values come from the rules
 * and the printed text only:
 *
 * - Open Forum: "After your mandatory draw, reveal the top card of R&D and
 *   add it to HQ. Add 1 card from HQ to the top of R&D."
 * - CR 5.6.1e: "The Corp performs their mandatory draw." It is one step of
 *   the draw phase; CR 5.3.2: "The mandatory draw is a card draw performed
 *   by the Corp."
 * - CR 9.6.6: "The next checkpoint after that change takes place marks an
 *   instance of the ability as pending for each occurrence of the change
 *   that was looked for."
 * - CR 9.6.2: "Each instance of a conditional ability is a separate copy of
 *   that ability that resolves independently of the others." Two Open
 *   Forums are two abilities, each with one instance.
 *
 * So one Open Forum asks its question once, the Corp reaches its first
 * action, and HQ ends one card larger (one drawn, one revealed and added,
 * one returned) and R&D one card smaller. With two Open Forums each asks
 * once; the net change is the same (each adds one and returns one).
 *
 * Form: Open Forum is dealt into HQ, installed and rezzed by legal actions
 * on the Corp's first turn; the game is played on with listed actions only.
 * The Runner's turn is passed by taking credits. Each Open Forum question
 * is answered with its first option.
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
import { corpInstall, endTurn, newGame, rez } from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** One move as the match host takes it: only a listed action. */
function hostStep(s: GameState, action: Action): GameState {
  const listed = legalActions(s).some(
    (a) => JSON.stringify(a) === JSON.stringify(action),
  );
  if (!listed) {
    throw new Error(
      `${JSON.stringify(action)} is not listed at ${s.timingKey}`,
    );
  }
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/** `count` Open Forums installed and rezzed on turn 1, at the Runner's first action. */
function withOpenForums(count: 1 | 2): GameState {
  const ids = Array.from({ length: count }, (_, i) => `open-forum-${i + 1}`);
  let s = newGame({ hq: ids.map(() => "open-forum") });
  for (const id of ids) {
    s = corpInstall(s, id, "new");
    s = rez(s, id);
  }
  return endTurn(s);
}

interface Walk {
  /** The state where the walk stopped. */
  end: GameState;
  /** Whether the walk reached the Corp's first action of the next turn. */
  reachedAction: boolean;
  /** How many times each Open Forum's question opened. */
  asked: Record<string, number>;
}

/**
 * From the Runner's action, play the Runner's turn out by taking credits
 * and passing, and the Corp's draw phase by passing, answering each Open
 * Forum question with its first option, to the Corp's first action. Stops
 * after `limit` steps if that action is not reached.
 */
function toCorpFirstAction(s: GameState, limit = 200): Walk {
  const asked: Record<string, number> = {};
  for (let step = 0; step < limit; step++) {
    if (s.done) break;
    if (
      s.activeSide === "corp" &&
      s.timingKey === "corp.takeAction" &&
      !s.pendingChoice &&
      !s.run
    ) {
      return { end: s, reachedAction: true, asked };
    }
    const choice = s.pendingChoice;
    if (choice) {
      if (!choice.sourceId.startsWith("open-forum-")) {
        throw new Error(
          `a choice from ${choice.sourceId} opened at ${s.timingKey}`,
        );
      }
      asked[choice.sourceId] = (asked[choice.sourceId] ?? 0) + 1;
      s = hostStep(s, {
        type: "choose_option",
        optionId: choice.options[0]!.id,
      });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = hostStep(s, next);
  }
  return { end: s, reachedAction: false, asked };
}

describe("Open Forum resolves once after the Corp's mandatory draw (CR 5.6.1e, 9.6.6)", () => {
  it("one Open Forum asks once, the Corp reaches its first action, HQ grows by one card and R&D shrinks by one (CR 5.6.1e, 9.6.6)", () => {
    const s = withOpenForums(1);
    const hqBefore = s.corp.hand.length;
    const rdBefore = s.corp.deck.length;
    const walk = toCorpFirstAction(s);
    expect(walk.asked, "Open Forum's questions").toEqual({
      "open-forum-1": 1,
    });
    expect(walk.reachedAction, "the Corp reaches its first action").toBe(true);
    expect(walk.end.corp.hand.length - hqBefore, "HQ, net").toBe(1);
    expect(walk.end.corp.deck.length - rdBefore, "R&D, net").toBe(-1);
  });

  it("two Open Forums each ask once, two questions in all, and the Corp reaches its first action (CR 9.6.2, 9.6.6)", () => {
    const s = withOpenForums(2);
    const hqBefore = s.corp.hand.length;
    const rdBefore = s.corp.deck.length;
    const walk = toCorpFirstAction(s);
    expect(walk.asked, "each Open Forum's questions").toEqual({
      "open-forum-1": 1,
      "open-forum-2": 1,
    });
    expect(walk.reachedAction, "the Corp reaches its first action").toBe(true);
    expect(walk.end.corp.hand.length - hqBefore, "HQ, net").toBe(1);
    expect(walk.end.corp.deck.length - rdBefore, "R&D, net").toBe(-1);
  });
});
