/**
 * Two rezzed Open Forums and one unrezzed after the Corp's one mandatory
 * draw: each rezzed one resolves once, one after the other, and the
 * unrezzed one never does. Expected values come from the rules and the
 * printed text only:
 *
 * - Open Forum (asset): "After your mandatory draw, reveal the top card of
 *   R&D and add it to HQ. Add 1 card from HQ to the top of R&D."
 * - CR 5.3.2: "The mandatory draw is a card draw performed by the Corp."
 *   One draw: one card from R&D to HQ.
 * - CR 9.6.6: "The next checkpoint after that change takes place marks an
 *   instance of the ability as pending for each occurrence of the change
 *   that was looked for." CR 9.6.5b: "A conditional ability can only
 *   recognize its trigger condition occurring if the ability is active at
 *   the time [...]". An unrezzed asset is not active (CR 1.8), so it gets
 *   no instance; a blank card has no abilities (CR 9.12.1d), so it gets
 *   none either.
 * - Each instance resolves in full before the next begins (CR 9.6.2: each
 *   instance "resolves independently of the others"), so while the first
 *   Open Forum asks which HQ card to add to R&D, the second has not yet
 *   revealed a card.
 *
 * So each resolved Open Forum moves one card R&D to HQ and one back: with
 * one draw and two Open Forums, HQ ends one card larger and R&D one card
 * smaller, and HQ plus R&D never changes.
 *
 * Form: the Open Forums are dealt into HQ, installed and rezzed by legal
 * actions on turn 1; the Runner takes a credit with each click; every
 * window is passed and each Open Forum question is answered with an
 * option the engine lists.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { unblankedThenBlanked } from "../../blanked/blanked-helpers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  toCorpAction,
} from "../../helpers/game.js";
import { atCorpAction, drive, must } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Open Forums installed on turn 1, those in `rezzed` rezzed; at the Runner's first action. */
function withOpenForums(count: number, rezzed: readonly number[]): GameState {
  let s = newGame({ hq: Array.from({ length: count }, () => "open-forum") });
  for (let i = 1; i <= count; i++) {
    s = corpInstall(s, `open-forum-${i}`, "new");
    if (rezzed.includes(i)) s = rez(s, `open-forum-${i}`);
  }
  return endTurn(s);
}

interface Question {
  sourceId: string;
  /** HQ and R&D sizes while the question is open. */
  hq: number;
  rd: number;
}

/**
 * From the Runner's action: the Runner takes a credit with each click, and
 * play goes on to the Corp's first action, answering each Corp question
 * with the first listed option and recording it.
 */
function toCorpFirstAction(s: GameState): {
  end: GameState;
  questions: Question[];
} {
  while (s.activeSide === "runner" && s.runner.clicks > 0) {
    s = act(s, { type: "basic_gain_credit" });
  }
  const questions: Question[] = [];
  for (let i = 0; i < 20; i++) {
    s = drive(s, atCorpAction);
    const choice = s.pendingChoice;
    if (!choice) return { end: toCorpAction(s), questions };
    questions.push({
      sourceId: choice.sourceId,
      hq: s.corp.hand.length,
      rd: s.corp.deck.length,
    });
    const answer = legalActions(s).find((a) => a.type === "choose_option");
    if (!answer) throw new Error(`no listed answer at ${s.timingKey}`);
    s = must(s, answer);
  }
  throw new Error(`the Corp's first action was not reached (${s.timingKey})`);
}

describe("Two rezzed Open Forums and one unrezzed after the mandatory draw (CR 5.3.2, 9.6.5b, 9.6.6)", () => {
  it("control: Open Forums 1 and 3 are rezzed and Open Forum 2 is not", () => {
    const s = withOpenForums(3, [1, 3]);
    expect(s.cards["open-forum-1"]?.rezzed).toBe(true);
    expect(s.cards["open-forum-2"]?.rezzed).toBe(false);
    expect(s.cards["open-forum-3"]?.rezzed).toBe(true);
  });

  it("exactly the two rezzed Open Forums resolve, once each, and the unrezzed one never does (CR 9.6.5b, 9.6.6)", () => {
    const { questions } = toCorpFirstAction(withOpenForums(3, [1, 3]));
    expect(questions.map((q) => q.sourceId).sort()).toEqual([
      "open-forum-1",
      "open-forum-3",
    ]);
  });

  it("they resolve one after the other: at each Open Forum's HQ pick the Corp has drawn one card and that Open Forum alone has added one (CR 9.6.2)", () => {
    const start = withOpenForums(3, [1, 3]);
    const hq = start.corp.hand.length;
    const rd = start.corp.deck.length;
    const { questions } = toCorpFirstAction(start);
    expect(questions).toHaveLength(2);
    for (const q of questions) {
      expect(q.hq, `HQ at ${q.sourceId}'s pick`).toBe(hq + 2);
      expect(q.rd, `R&D at ${q.sourceId}'s pick`).toBe(rd - 2);
    }
  });

  it("the Corp draws once: HQ ends one card larger and R&D one smaller, and the Runner saw two Open Forum reveals (CR 5.3.2)", () => {
    const start = withOpenForums(3, [1, 3]);
    const hq = start.corp.hand.length;
    const rd = start.corp.deck.length;
    const seen = new Set(
      getPublicView(start, "runner").reveals.map((r) => r.seq),
    );
    const { end } = toCorpFirstAction(start);
    expect(end.corp.hand.length, "HQ").toBe(hq + 1);
    expect(end.corp.deck.length, "R&D").toBe(rd - 1);
    expect(end.corp.hand.length + end.corp.deck.length, "HQ + R&D").toBe(
      hq + rd,
    );
    const reveals = getPublicView(end, "runner").reveals.filter(
      (r) => !seen.has(r.seq) && r.sourceTitle === "Open Forum",
    );
    expect(reveals, "Open Forum reveals").toHaveLength(2);
  });
});

/** The Open Forum questions each walk met, by the state it ended in. */
const questionsOf = new WeakMap<GameState, Question[]>();

describe("A blank Open Forum does not resolve after the mandatory draw (CR 9.12.1d, 9.6.5b)", () => {
  it("as printed it asks once; blank it asks nothing, and the Corp still draws one card", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => withOpenForums(1, [1]),
      "open-forum-1",
      (s) => {
        const walk = toCorpFirstAction(s);
        questionsOf.set(walk.end, walk.questions);
        return walk.end;
      },
    );
    expect(
      questionsOf.get(unblanked.after)?.map((q) => q.sourceId),
      "control: as printed",
    ).toEqual(["open-forum-1"]);
    expect(questionsOf.get(blanked.after), "blank").toEqual([]);
    for (const { before, after } of [unblanked, blanked]) {
      expect(after.corp.hand.length, "HQ").toBe(before.corp.hand.length + 1);
      expect(after.corp.deck.length, "R&D").toBe(before.corp.deck.length - 1);
    }
  });
});
