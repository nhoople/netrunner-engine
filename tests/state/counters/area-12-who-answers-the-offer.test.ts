/**
 * Three questions next to a counter being placed or moved: who answers, what
 * is on offer, and whether the answer may be no.
 *
 * - Big Deal: "Place 4 advancement counters on 1 installed card. You may score
 *   that card, if able."
 * - Zamba: "Whenever a Corp card is exposed, you may gain 1[credit]."
 * - Trick of Light: "Choose 1 installed card you can advance. Move up to 2
 *   advancement counters from 1 other card to the chosen card."
 *
 * "You" on a card is the player who controls it, so the Corp answers Big Deal
 * and Trick of Light, and the Runner answers Zamba.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  optionFor,
  play,
  runnerInstall,
  toCorpAction,
} from "../../helpers/game.js";

/** Who the open question is put to, and each answer's label in order. */
const question = (s: GameState) => ({
  chooser: s.pendingChoice?.chooser,
  labels: s.pendingChoice?.options.map((o) => o.label),
});

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

describe("who answers the question next to a counter", () => {
  /** Hostile Takeover (2/1) on the table, and Big Deal's 4 counters put on it. */
  function bigDealOnHostileTakeover(): GameState {
    let s = newGame({ hq: ["hostile-takeover", "big-deal"] });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = toCorpAction(endTurn(s));
    s.corp.credits = 30;
    s = play(s, "big-deal-1");
    return choose(s, "adv:hostile-takeover-1");
  }

  it("Big Deal: the Corp is asked whether to score the card, and scores it", () => {
    let s = bigDealOnHostileTakeover();
    expect(question(s)).toEqual({
      chooser: "corp",
      labels: ["Score Hostile Takeover", "Decline"],
    });
    s = act(s, optionFor(s, "Score Hostile Takeover"));
    expect(s.corp.scoreArea).toEqual(["hostile-takeover-1"]);
  });

  it("Big Deal: the Corp may decline, and the card stays installed with its 4 counters", () => {
    const s = declineOffer(bigDealOnHostileTakeover());
    expect(s.corp.scoreArea).toEqual([]);
    expect(s.cards["hostile-takeover-1"]!.advancementCounters).toBe(4);
  });

  /** The Runner has Zamba and exposes PAD Campaign with Infiltration. */
  function padCampaignExposed(): GameState {
    let s = newGame({ hq: ["pad-campaign"], grip: ["zamba", "infiltration"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = runnerInstall(endTurn(s), "zamba-1");
    s = play(s, "infiltration-1");
    return choose(choose(s, "expose"), "decline-rez");
  }

  it("Zamba: the Runner is asked whether to gain the credit, and gains 1", () => {
    let s = padCampaignExposed();
    expect(question(s)).toEqual({
      chooser: "runner",
      labels: ["Gain 1¢", "Decline"],
    });
    const before = s.runner.credits;
    s = act(s, optionFor(s, "Gain 1¢"));
    expect(s.runner.credits).toBe(before + 1);
  });

  it("Zamba: the Runner may decline, and gains nothing", () => {
    const s = padCampaignExposed();
    expect(declineOffer(s).runner.credits).toBe(s.runner.credits);
  });

  it("Trick of Light: only ice with counters is offered as the source, not the ice beside it, and then 1 or 2 to move", () => {
    // Ice Wall, advanced 3 times, and Enigma with no counters protect HQ.
    let s = newGame({
      hq: ["priority-requisition", "ice-wall", "enigma", "trick-of-light"],
    });
    s = corpInstall(s, "priority-requisition-1", "new");
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = toCorpAction(endTurn(s));
    for (let n = 0; n < 3; n++) s = advance(s, "ice-wall-1");
    s = toCorpAction(endTurn(s));
    s = play(s, "trick-of-light-1");
    s = choose(s, "move-adv-to:priority-requisition-1");
    expect(question(s)).toEqual({
      chooser: "corp",
      labels: ["Move counters from Ice Wall"],
    });
    s = act(s, optionFor(s, "Move counters from Ice Wall"));
    expect(question(s)).toEqual({
      chooser: "corp",
      labels: ["Move 1 counter(s)", "Move 2 counter(s)"],
    });
    s = act(s, optionFor(s, "Move 2 counter(s)"));
    expect(s.cards["priority-requisition-1"]!.advancementCounters).toBe(2);
    expect(s.cards["ice-wall-1"]!.advancementCounters).toBe(1);
  });
});
