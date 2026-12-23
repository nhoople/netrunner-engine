/**
 * Mushin No Shin: "As an additional cost to play this operation, spend
 * [click]. Install 1 asset, agenda, or upgrade from HQ in the root of a new
 * server. Place 3 advancement counters on that card. You cannot score or
 * rez that card until your next turn begins."
 *
 * The install is a normal install (CR 8.5.16) whose destination the text
 * fixes as a new server (CR 8.5.2a), created when the card goes in it
 * (CR 8.5.16e). Ice is not a card it may pick. The card is facedown and
 * unrezzed (CR 8.5.2).
 *
 * Setup by legal moves on turn 1: PAD Campaign installed in a new remote
 * by the basic action, then Mushin No Shin played.
 *
 * Option ids: `choose-card:<id>` picks a card, `install-dest:<server>`
 * declares the destination (`__new_remote__` for a new remote).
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
  score,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import {
  atCorpAction,
  drive,
  optionIds,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const NEW = "__new_remote__";

/** Answer the open choice with one step, so the next choice stays open. */
function choose(s: GameState, optionId: string): GameState {
  const result = applyAction(s, { type: "choose_option", optionId });
  if (!result.ok) throw new Error(`${optionId}: ${result.error}`);
  return result.state;
}

/**
 * Test-local: from the Corp's turn to the Corp's next action. The Runner
 * takes a credit with each click; at the Corp's turn start a one-option
 * "continue" choice can open while a card is in Archives, which this
 * answers (no shared helper does yet).
 */
function nextCorpTurn(s: GameState): GameState {
  s = endTurn(s);
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atCorpAction);
  if (s.pendingChoice) {
    expect(optionIds(s)).toEqual(["continue"]);
    s = act(s, { type: "choose_option", optionId: "continue" });
  }
  return toCorpAction(s);
}

/** Turn 1: PAD Campaign in `remote`, Mushin No Shin played: the Corp is choosing the card. */
function played(): { s: GameState; remote: string } {
  let s = newGame({
    hq: [
      "mushin-no-shin",
      "pad-campaign",
      "adonis-campaign",
      "ice-wall",
      "hostile-takeover",
    ],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  const remote = serverOf(s, "pad-campaign-1");
  s = act(s, { type: "play_operation", cardId: "mushin-no-shin-1" });
  return { s, remote };
}

/** Install `cardId` with Mushin No Shin in a new server. */
function installed(cardId: string): GameState {
  let t = choose(played().s, `choose-card:${cardId}`);
  t = choose(t, `install-dest:${NEW}`);
  return t;
}

describe("Mushin No Shin installs in the root of a new server (CR 8.5.2a, 8.5.16)", () => {
  it("ice is not offered, and an asset is offered only a new server, not the remote PAD Campaign is in (printed text)", () => {
    const { s } = played();
    expect(optionIds(s)).not.toContain("choose-card:ice-wall-1");
    const t = choose(s, "choose-card:adonis-campaign-1");
    expect(optionIds(t)).toEqual([`install-dest:${NEW}`]);
  });

  it("the card is facedown and unrezzed, alone in a new server's root, with 3 advancement counters (CR 8.5.2, 8.5.16e)", () => {
    const { s, remote } = played();
    let t = choose(s, "choose-card:adonis-campaign-1");
    t = choose(t, `install-dest:${NEW}`);
    const server = serverOf(t, "adonis-campaign-1");
    expect(server).not.toBe(remote);
    expect(t.servers[server as never]!.root).toEqual(["adonis-campaign-1"]);
    expect(t.servers[remote as never]!.root).toEqual(["pad-campaign-1"]);
    expect(t.cards["adonis-campaign-1"]!.faceup).toBe(false);
    expect(t.cards["adonis-campaign-1"]!.rezzed).toBe(false);
    expect(t.cards["adonis-campaign-1"]!.advancementCounters).toBe(3);
  });

  it("the card cannot be rezzed this turn, while PAD Campaign installed by the basic action can (control); it can be on the Corp's next turn (printed text)", () => {
    let t = installed("adonis-campaign-1");
    const rezzable = legalActions(t)
      .filter((a) => a.type === "rez_asset")
      .map((a) => (a as { cardId: string }).cardId);
    expect(rezzable).toContain("pad-campaign-1");
    expect(rezzable).not.toContain("adonis-campaign-1");
    // Nor at any later window up to the Corp's next action this turn.
    expect(() => rez(t, "adonis-campaign-1")).toThrow(/not a legal action/);
    // Next turn: an action, then the window after it where a rez may come.
    t = act(nextCorpTurn(t), { type: "basic_gain_credit" });
    t = rez(t, "adonis-campaign-1");
    expect(t.cards["adonis-campaign-1"]!.rezzed).toBe(true);
  });

  it("an agenda with 3 counters (it needs 2) cannot be scored this turn; it can be on the Corp's next turn (printed text)", () => {
    let t = installed("hostile-takeover-1");
    expect(t.cards["hostile-takeover-1"]!.advancementCounters).toBe(3);
    // Not listed at any window up to the end of this turn (no click is left).
    expect(() => score(t, "hostile-takeover-1")).toThrow(/not a legal action/);
    t = act(nextCorpTurn(t), { type: "basic_gain_credit" });
    t = score(t, "hostile-takeover-1");
    expect(t.corp.scoreArea).toContain("hostile-takeover-1");
  });
});
