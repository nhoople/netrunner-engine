/**
 * Back Channels: the Corp chooses 1 card in the root of a remote server
 * (never a central server's root), gains 3 credits for each advancement
 * counter on it, then trashes it. Expected values come from the printed text
 * and the Comprehensive Rules (v26.03) alone.
 *
 * - Back Channels: "Choose 1 card in the root of a remote server. Gain
 *   3[credit] for each advancement counter on that card, then trash it."
 * - Mushin No Shin: "Install 1 asset, agenda, or upgrade from HQ in the root
 *   of a new server. Place 3 advancement counters on that card."
 * - CR 1.14.5: the controller of an ability makes any choices required.
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction."
 * - CR 1.18.2: "Resolving an instruction that directly places an
 *   advancement counter onto a card is not the same as advancing a card."
 * - CR 1.19.1: "Trashing is the act of moving an object to its owner's
 *   discard pile."
 *
 * Set up by legal actions: the Corp installs Adonis Campaign in a new remote
 * and Caprice Nisei in the root of HQ, and on its next turn plays Mushin No
 * Shin to install PAD Campaign with 3 advancement counters. The case asked
 * for 2 counters on PAD Campaign; no legal play here gave it 2 (see the
 * report), so it has 3 and the gain is 9.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  toCorpAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

const PAD = "pad-campaign-1";
const ADONIS = "adonis-campaign-1";
const CAPRICE = "caprice-nisei-1";
const MUSHIN = "mushin-no-shin-1";
const BACK_CHANNELS = "back-channels-1";

/** The Corp's last click of its second turn, with Back Channels in HQ. */
function board(): GameState {
  let s = newGame({
    hq: [
      "pad-campaign",
      "adonis-campaign",
      "caprice-nisei",
      "mushin-no-shin",
      "back-channels",
    ],
  });
  s = corpInstall(s, ADONIS, "new");
  s = corpInstall(s, CAPRICE, { root: "hq" });
  s = endTurn(s);
  s = endTurn(s);
  s = play(s, MUSHIN);
  s = act(s, { type: "choose_option", optionId: `choose-card:${PAD}` });
  s = act(s, {
    type: "choose_option",
    optionId: "install-dest:__new_remote__",
  });
  expect(s.cards[PAD]!.advancementCounters).toBe(3);
  expect(s.cards[ADONIS]!.advancementCounters ?? 0).toBe(0);
  expect(s.cards[CAPRICE]!.zone).toBe("server:hq:root");
  // Back Channels' gain is counted from here: set, not earned.
  s.corp.credits = 5;
  return s;
}

describe("Back Channels: the Corp chooses a card in a remote root and gains 3 per advancement counter (card text, CR 1.14.5, 1.15.2b)", () => {
  it("the Corp is offered exactly PAD Campaign and Adonis Campaign, not Caprice Nisei in HQ's root; choosing PAD Campaign (3 counters) gains 9 and trashes it", () => {
    let s = board();
    s = play(s, BACK_CHANNELS);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const ids = s.pendingChoice!.options.map((o) => o.id);
    expect(anyOrder(ids)).toEqual(
      anyOrder([`back-ch:${PAD}`, `back-ch:${ADONIS}`]),
    );
    expect(ids.join(" ")).not.toContain(CAPRICE);
    const before = snapshot(s);
    s = act(s, { type: "choose_option", optionId: `back-ch:${PAD}` });
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, {
      "corp.credits": 9,
      [`cards.${PAD}.zone`]: { to: "corp:archives" },
    });
    expect(s.corp.credits).toBe(14);
    expect(s.cards[ADONIS]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.cards[CAPRICE]!.zone).toBe("server:hq:root");
  });

  it("control: choosing Adonis Campaign (no counters) gains 0 and trashes it", () => {
    let s = board();
    s = play(s, BACK_CHANNELS);
    s = act(s, { type: "choose_option", optionId: `back-ch:${ADONIS}` });
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(5);
    expect(s.cards[ADONIS]!.zone).toBe("corp:archives");
    expect(s.cards[PAD]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.cards[CAPRICE]!.zone).toBe("server:hq:root");
  });

  it("control: with no card in any remote root, Back Channels may still be played and nothing is gained or trashed", () => {
    let s = newGame({ hq: ["caprice-nisei", "back-channels"] });
    s = toCorpAction(corpInstall(s, CAPRICE, { root: "hq" }));
    expect(legalActions(s)).toContainEqual({
      type: "play_operation",
      cardId: BACK_CHANNELS,
    });
    const credits = s.corp.credits;
    s = play(s, BACK_CHANNELS);
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(credits);
    expect(s.cards[CAPRICE]!.zone).toBe("server:hq:root");
    expect(s.corp.discardPile).toEqual([BACK_CHANNELS]);
  });
});
