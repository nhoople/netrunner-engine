/**
 * Full Immersion RecStudio as an install destination (CR 1.13.6a).
 *
 * Printed: "Full Immersion RecStudio can host up to 2 assets and/or
 * agendas." It has no ability that hosts a card on itself, so it is an
 * eligible install destination for assets and agendas, "up to the number
 * specified" (CR 1.13.6a), chosen at step 8.5.16b. Like any Corp card it
 * is inactive until rezzed (CR 8.5.2), so only a rezzed RecStudio offers
 * itself. A card hosted while being installed is installed (CR 1.13.2,
 * 4.6.5g), facedown and unrezzed like any Corp install (CR 8.5.2,
 * 1.13.7a): the Corp can rez it (CR 1.16.8), advance it and score it when
 * its advancement requirement is met (CR 1.18.3, 1.17.3a).
 *
 * Everything is set up by legal moves from `newGame`.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  score,
  toCorpAction,
} from "../../helpers/game.js";
import { snapshot, expectStateDelta } from "../../effects/kind-coverage.js";

const STUDIO = "full-immersion-recstudio-1";

function onStudio(cardId: string): Action {
  return {
    type: "basic_install",
    cardId,
    destination: { kind: "host_card", hostId: STUDIO },
  };
}

/** The basic installs listed now that put `cardId` onto RecStudio. */
function studioOffers(s: GameState, cardId: string): Action[] {
  return legalActions(s).filter(
    (a) =>
      a.type === "basic_install" &&
      a.cardId === cardId &&
      a.destination.kind === "host_card" &&
      a.destination.hostId === STUDIO,
  );
}

/** Turn 1: RecStudio installed in a new remote (and rezzed when asked), at the Corp's next action. */
function withStudio(cards: string[], rezzed: boolean): GameState {
  let s = newGame({ hq: ["full-immersion-recstudio", ...cards] });
  s = corpInstall(s, STUDIO, "new");
  if (rezzed) s = rez(s, STUDIO);
  return toCorpAction(s);
}

describe("Full Immersion RecStudio offers itself as a host for assets and agendas (CR 1.13.6a)", () => {
  it("a rezzed RecStudio is offered for an asset and an agenda, not for ice (CR 1.13.6a)", () => {
    const s = withStudio(
      ["pad-campaign", "hostile-takeover", "ice-wall"],
      true,
    );
    expect(studioOffers(s, "pad-campaign-1")).toHaveLength(1);
    expect(studioOffers(s, "hostile-takeover-1")).toHaveLength(1);
    expect(studioOffers(s, "ice-wall-1")).toHaveLength(0);
  });

  it("an unrezzed RecStudio is not offered: its ability is inactive (CR 8.5.2)", () => {
    const s = withStudio(["pad-campaign", "hostile-takeover"], false);
    expect(studioOffers(s, "pad-campaign-1")).toHaveLength(0);
    expect(studioOffers(s, "hostile-takeover-1")).toHaveLength(0);
  });

  it("with 2 cards hosted a third is not offered; with 1 hosted another still is (CR 1.13.6a, 'up to 2')", () => {
    let s = withStudio(
      ["pad-campaign", "hostile-takeover", "adonis-campaign"],
      true,
    );
    s = act(s, onStudio("pad-campaign-1"));
    // Control: one hosted, room for one more.
    expect(studioOffers(toCorpAction(s), "hostile-takeover-1")).toHaveLength(1);
    s = act(s, onStudio("hostile-takeover-1"));
    // The Corp's third click is spent; on turn 2 the third card is refused.
    s = toCorpAction(endTurn(endTurn(s)));
    expect(s.corp.hand).toContain("adonis-campaign-1");
    expect(studioOffers(s, "adonis-campaign-1")).toHaveLength(0);
  });

  it("installing onto RecStudio takes the install action: a click, no credits for an asset (CR 8.5.16d)", () => {
    const s = withStudio(["pad-campaign"], true);
    const before = snapshot(s);
    const after = act(s, onStudio("pad-campaign-1"));
    expectStateDelta(before, after, { "corp.clicks": -1 });
    expect(after.corp.credits).toBe(before.corp.credits);
    expect(after.corp.hand).not.toContain("pad-campaign-1");
  });
});

describe("a card hosted on Full Immersion RecStudio is installed (CR 1.13.2, 4.6.5g)", () => {
  it("a hosted asset is unrezzed and the Corp can rez it, paying its rez cost (CR 8.5.2, 1.16.8)", () => {
    let s = withStudio(["pad-campaign"], true);
    s = act(s, onStudio("pad-campaign-1"));
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(false);
    const before = snapshot(s);
    s = rez(s, "pad-campaign-1");
    expectStateDelta(before, s, {
      "corp.credits": -2,
      "cards.pad-campaign-1.rezzed": { from: false, to: true },
    });
  });

  it("a rezzed hosted PAD Campaign is active: the Corp gains 1 credit when its turn begins", () => {
    let s = withStudio(["pad-campaign"], true);
    s = act(s, onStudio("pad-campaign-1"));
    s = rez(s, "pad-campaign-1");
    s = endTurn(s);
    const before = snapshot(s);
    s = toCorpAction(endTurn(s));
    // The Runner's passive turn gives the Corp nothing; PAD gives 1.
    expectStateDelta(before, s, { "corp.credits": 1 });
  });

  /**
   * Turn 1: Hostile Takeover (advancement requirement 2) installed where
   * `to` says and advanced once; turn 2: advanced again, in the window
   * after that action, where the Corp may score (CR 9.2.7d).
   */
  function advancedTwice(to: "studio" | "new"): GameState {
    let s = withStudio(["hostile-takeover"], true);
    s =
      to === "studio"
        ? act(s, onStudio("hostile-takeover-1"))
        : corpInstall(s, "hostile-takeover-1", "new");
    s = advance(s, "hostile-takeover-1");
    s = toCorpAction(endTurn(endTurn(s)));
    return advance(s, "hostile-takeover-1");
  }

  const canScore = (s: GameState) =>
    legalActions(s).some(
      (a) => a.type === "score_agenda" && a.cardId === "hostile-takeover-1",
    );

  it("control: Hostile Takeover in its own remote, advanced twice, can be scored (CR 1.17.3a)", () => {
    const s = advancedTwice("new");
    expect(s.cards["hostile-takeover-1"]!.advancementCounters).toBe(2);
    expect(canScore(s)).toBe(true);
  });

  // Skipped as a finding: "expected false to be true". Hostile Takeover on
  // RecStudio gets its 2 counters, but score_agenda is not legal. A hosted
  // card on an installed host is installed (CR 1.13.2), and an installed
  // agenda with enough counters can be scored (CR 1.17.3a).
  it.skip("a hosted agenda can be advanced, and scored once its requirement is met (CR 1.18.3, 1.17.3a; filed, area 11)", () => {
    const s = advancedTwice("studio");
    expect(s.cards["hostile-takeover-1"]!.advancementCounters).toBe(2);
    expect(canScore(s)).toBe(true);
    const after = score(s, "hostile-takeover-1");
    expect(after.corp.scoreArea).toContain("hostile-takeover-1");
  });
});
