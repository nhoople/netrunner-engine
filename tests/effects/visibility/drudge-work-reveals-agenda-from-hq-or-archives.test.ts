/**
 * Drudge Work: for a click and a hosted power counter, the Corp reveals an
 * agenda in HQ or Archives, gains its agenda points in credits and
 * shuffles it into R&D (written from the rules and the printed text
 * alone).
 *
 * Drudge Work (rez cost 2): "Place 3 power counters on Drudge Work when it
 * is rezzed. When there are no power counters left on Drudge Work, trash
 * it. [click], hosted power counter: Reveal an agenda in HQ or Archives.
 * Gain credits equal to its agenda points, then shuffle it into R&D."
 *
 * CR 1.21.3: "To reveal a card is to show its front face to all players,
 * then return it to its previous state." CR 10.2.2a: cards in HQ and
 * facedown cards in Archives are hidden information.
 *
 * Priority Requisition is worth 3 agenda points, Hostile Takeover 1. The
 * Corp's identity is Jinteki: Personal Evolution, which changes no hand
 * size, so the Corp's maximum hand size is 5 and the discard at the end of
 * turn 1 takes exactly the one card last added to HQ, Priority
 * Requisition, facedown into Archives.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, seedRng } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, corpInstall, endTurn, newGame, rez } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { atCorpAction, drive } from "../../rulings/rulings-helpers.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/**
 * Turn 1: the Corp installs Drudge Work in a new remote, rezzes it (3
 * power counters) and ends the turn with 6 cards in HQ, discarding
 * Priority Requisition. The Runner's turn passes. Returns the Corp's first
 * action of turn 2.
 */
function corpTurnTwo(): GameState {
  let s = newGame({
    corpIdentity: "jinteki-personal-evolution",
    hq: [
      "hedge-fund",
      "hostile-takeover",
      "drudge-work",
      "ice-wall",
      "ice-wall",
      "enigma",
      "priority-requisition",
    ],
    rd: ["pad-campaign", "ice-wall", "enigma", "pad-campaign", "ice-wall"],
  });
  // HQ and R&D are exactly the cards the case needs, Priority Requisition
  // last in HQ; the card drawn at the turn's start and the new game's
  // placeholders leave the game.
  setZone(s, "corp:hq", [
    "hedge-fund-1",
    "hostile-takeover-1",
    "drudge-work-1",
    "ice-wall-1",
    "ice-wall-2",
    "enigma-1",
    "priority-requisition-1",
  ]);
  setZone(s, "corp:rd", [
    "ice-wall-3",
    "enigma-2",
    "pad-campaign-2",
    "ice-wall-4",
  ]);
  s = corpInstall(s, "drudge-work-1", "new");
  s = rez(s, "drudge-work-1");
  expect(s.cards["drudge-work-1"]?.powerCounters).toBe(3);
  s = endTurn(s);
  expect(s.corp.discardPile).toEqual(["priority-requisition-1"]);
  expect(s.cards["priority-requisition-1"]?.faceup).toBeFalsy();
  // The Runner takes a credit with each click.
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atCorpAction);
  // The engine opens a Corp-only "Continue" at the turn's start, from the
  // facedown Priority Requisition (see the report); take it.
  if (s.pendingChoice?.options.length === 1) {
    s = act(s, {
      type: "choose_option",
      optionId: s.pendingChoice.options[0]!.id,
    });
    s = drive(s, atCorpAction);
  }
  expect(s.pendingChoice).toBeNull();
  expect(s.timingKey).toBe("corp.takeAction");
  return s;
}

function useDrudgeWork(s: GameState): GameState {
  return act(s, {
    type: "use_paid_ability",
    cardId: "drudge-work-1",
    abilityId: "drudge-work-reveal",
  });
}

function optionNaming(s: GameState, title: string): string {
  const option = s.pendingChoice?.options.find((o) => o.label.includes(title));
  if (!option) throw new Error(`no option names ${title}`);
  return option.id;
}

function drudgeReveals(s: GameState, seat: "corp" | "runner") {
  return getPublicView(s, seat)
    .reveals.filter((r) => r.sourceTitle === "Drudge Work")
    .map((r) => r.cards.map((c) => c.title));
}

describe("Drudge Work reveals an agenda from HQ or Archives, gains its agenda points and shuffles it into R&D (Drudge Work, CR 1.21.3, 10.2.2a)", () => {
  it("the Corp is offered Hostile Takeover and Priority Requisition only; Priority Requisition from Archives is shown to both seats, gains 3 and goes to R&D; again, Hostile Takeover from HQ gains 1", () => {
    let s = corpTurnTwo();
    const hq = [...s.corp.hand];
    const rdCount = s.corp.deck.length;

    s = useDrudgeWork(s);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const labels = s.pendingChoice?.options.map((o) => o.label) ?? [];
    expect(labels).toHaveLength(2);
    expect(
      anyOrder(
        labels.map(
          (l) =>
            ["Hostile Takeover", "Priority Requisition"].find((t) =>
              l.includes(t),
            ) ?? l,
        ),
      ),
    ).toEqual(anyOrder(["Hostile Takeover", "Priority Requisition"]));
    // The Runner's view names neither hidden card (CR 10.2.2a).
    const runnerChoice = JSON.stringify(
      getPublicView(s, "runner").pendingChoice,
    );
    expect(runnerChoice).not.toContain("Hostile Takeover");
    expect(runnerChoice).not.toContain("Priority Requisition");

    let before = snapshot(s);
    s = act(s, {
      type: "choose_option",
      optionId: optionNaming(s, "Priority Requisition"),
    });
    expect(drudgeReveals(s, "corp")).toEqual([["Priority Requisition"]]);
    expect(drudgeReveals(s, "runner")).toEqual([["Priority Requisition"]]);
    expectStateDelta(before, s, {
      "corp.credits": 3,
      "cards.priority-requisition-1.zone": {
        from: "corp:archives",
        to: "corp:rd",
      },
    });
    expect(s.corp.discardPile).toEqual([]);
    expect(s.corp.deck).toHaveLength(rdCount + 1);
    expect(s.corp.hand).toEqual(hq);
    expect(s.cards["drudge-work-1"]?.powerCounters).toBe(2);

    s = drive(s, atCorpAction);
    before = snapshot(s);
    s = useDrudgeWork(s);
    s = act(s, {
      type: "choose_option",
      optionId: optionNaming(s, "Hostile Takeover"),
    });
    expect(drudgeReveals(s, "runner")).toEqual([
      ["Priority Requisition"],
      ["Hostile Takeover"],
    ]);
    expectStateDelta(before, s, {
      "corp.credits": 1,
      "corp.clicks": -1,
      "cards.hostile-takeover-1.zone": { from: "corp:hq", to: "corp:rd" },
    });
    expect(s.corp.hand).toHaveLength(hq.length - 1);
    expect(s.corp.deck).toHaveLength(rdCount + 2);
  });

  it("R&D is shuffled: over 20 seeds Priority Requisition is not always at the same depth (printed text)", () => {
    const base = useDrudgeWork(corpTurnTwo());
    const pick = optionNaming(base, "Priority Requisition");
    const depths = new Set<number>();
    for (let seed = 1; seed <= 20; seed++) {
      const s = structuredClone(base);
      seedRng(s, seed);
      const after = act(s, { type: "choose_option", optionId: pick });
      depths.add(after.corp.deck.indexOf("priority-requisition-1"));
    }
    expect(depths.has(-1)).toBe(false);
    expect(depths.size).toBeGreaterThan(1);
  });
});
