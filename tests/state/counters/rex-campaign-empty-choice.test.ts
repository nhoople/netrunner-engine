/**
 * Rex Campaign removes its last power counter and pays out.
 *
 * Rex Campaign: "When you rez this asset, load 3 power counters onto it.
 * When it is empty, trash it and either remove 1 bad publicity or gain
 * 5[credit]. When your turn begins, remove 1 hosted power counter."
 *
 * CR 1.15.2: the Corp, resolving the ability, chooses which of the two it
 * resolves; only the chosen one happens.
 *
 * Setup by legal moves: Rex Campaign installed and rezzed on the Corp's
 * first turn (3 power counters); turns 2 and 3 each begin by removing one,
 * so the Corp's turn 4 begins with 1 left.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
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
  rez,
  toCorpAction,
} from "../../helpers/game.js";
import { atCorpAction, drive } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const REX = "rex-campaign-1";

describe("Rex Campaign, emptied, is trashed and the Corp's chosen reward happens (CR 1.15.2)", () => {
  it("with 1 power counter left, the Corp's turn begins: the counter is removed, the Corp chooses between removing 1 bad publicity and gaining 5 credits, only the chosen one happens, and Rex Campaign is trashed", () => {
    let s = newGame({ hq: ["rex-campaign"] });
    s = corpInstall(s, REX, "new");
    s = rez(s, REX);
    s = toCorpAction(endTurn(endTurn(s)));
    s = toCorpAction(endTurn(endTurn(s)));
    expect(s.cards[REX]?.powerCounters, "setup: 1 power counter left").toBe(1);
    // The Corp holds 1 bad publicity, so removing one is possible; how it
    // came to have it is not what the test is about.
    s.corp.badPublicity = 1;
    s = endTurn(s);
    while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    s = drive(s, atCorpAction);
    expect(s.pendingChoice?.sourceId, "Rex Campaign asks the Corp").toBe(REX);
    expect(s.corp.badPublicity, "setup: 1 bad publicity").toBe(1);

    const at: GameState = s;
    const outcomes = at.pendingChoice!.options.map((o) => {
      const r = applyAction(at, { type: "choose_option", optionId: o.id });
      if (!r.ok) throw new Error(`${o.id}: ${r.error}`);
      const end = drive(r.state, atCorpAction);
      return {
        badPublicity: (end.corp.badPublicity ?? 0) - 1,
        credits: end.corp.credits - at.corp.credits,
        rexZone: end.cards[REX]?.zone,
        choiceOpen: Boolean(end.pendingChoice),
      };
    });
    const byOutcome = (x: { credits: number }, y: { credits: number }) =>
      x.credits - y.credits;
    expect(outcomes.sort(byOutcome)).toEqual(
      [
        {
          badPublicity: -1,
          credits: 0,
          rexZone: "corp:archives",
          choiceOpen: false,
        },
        {
          badPublicity: 0,
          credits: 5,
          rexZone: "corp:archives",
          choiceOpen: false,
        },
      ].sort(byOutcome),
    );
  });
});
