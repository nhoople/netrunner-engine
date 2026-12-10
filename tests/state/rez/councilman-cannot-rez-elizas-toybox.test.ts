/**
 * Councilman's "cannot rez" against Eliza's Toybox (area 7, rez and derez;
 * written from the rules and printed text alone).
 *
 * Councilman: "Whenever the Corp rezzes an asset or upgrade, you may pay
 * credits equal to its rez cost and trash Councilman. If you do, derez
 * that asset or upgrade. The Corp cannot rez it for the remainder of this
 * turn."
 * Eliza's Toybox: "[click],[click],[click]: Rez a card, ignoring all
 * costs."
 *
 * CR 1.2.2: "If a rule or ability directs something to happen, but another
 * effect states that it cannot happen, the 'cannot' ability takes
 * precedence." CR 8.1.2b: card abilities can rez cards; Councilman's
 * restriction names no way of rezzing, so it covers them all. It lasts
 * "for the remainder of this turn", so on the Corp's next turn Eliza's
 * Toybox can rez the card.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  toCorpAction,
} from "../../helpers/game.js";
import { drive, must, pick } from "../../rulings/rulings-helpers.js";

const ELIZA = "elizas-toybox-1";
const PAD = "pad-campaign-1";
const COUNCILMAN = "councilman-1";

const elizaAbility = {
  type: "use_paid_ability",
  cardId: ELIZA,
  abilityId: "eliza-rez",
} as const;

const padRezListed = (s: GameState) =>
  legalActions(s).some((a) => a.type === "rez_asset" && a.cardId === PAD);

/**
 * Turn 1: the Corp installs and rezzes Eliza's Toybox and installs PAD
 * Campaign; the Runner installs Councilman. Turn 2: in the Corp's
 * draw-phase paid ability window (CR 5.6.1b), before any click is spent,
 * the Corp rezzes PAD Campaign, and the Runner uses Councilman (paying 2,
 * PAD Campaign's rez cost) to derez it.
 */
function padDerezzedByCouncilman(): GameState {
  let s = newGame({
    hq: ["elizas-toybox", "pad-campaign"],
    grip: ["councilman"],
    corpIdentity: "weyland-consortium-building-a-better-world",
  });
  s = corpInstall(s, ELIZA, "new");
  s = rez(s, ELIZA);
  s = corpInstall(s, PAD, "new");
  s = endTurn(s);
  s = runnerInstall(s, COUNCILMAN);
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, (x) => x.activeSide === "corp" && padRezListed(x));
  // The Corp's credit pool: how it got there is not what this test is about.
  s.corp.credits = 10;
  s = must(s, { type: "rez_asset", cardId: PAD });
  expect(s.cards[PAD]?.rezzed).toBe(true);
  const runnerCredits = s.runner.credits;
  s = pick(s, "accept");
  expect(s.cards[PAD]?.rezzed, "Councilman derezzed PAD Campaign").toBe(false);
  expect(s.runner.credits).toBe(runnerCredits - 2);
  expect(s.runner.discardPile).toContain(COUNCILMAN);
  return s;
}

describe("Councilman: the Corp cannot rez the derezzed card for the remainder of the turn (CR 1.2.2, 8.1.2b)", () => {
  it("the Corp cannot rez PAD Campaign again in the same paid ability window", () => {
    const s = padDerezzedByCouncilman();
    expect(padRezListed(s)).toBe(false);
    const result = applyAction(s, { type: "rez_asset", cardId: PAD });
    const rezzed = result.ok && result.state.cards[PAD]?.rezzed === true;
    expect(rezzed, "PAD Campaign rezzed again this turn").toBe(false);
  });

  it("Eliza's Toybox cannot rez PAD Campaign for the remainder of that turn", () => {
    const s = toCorpAction(padDerezzedByCouncilman());
    expect(s.corp.clicks).toBe(3);
    const used = applyAction(s, elizaAbility);
    if (!used.ok) {
      // The ability is refused, so the game is unchanged.
      expect(s.cards[PAD]?.rezzed).toBe(false);
      return;
    }
    // Whatever the Corp chooses for "a card", PAD Campaign is not rezzed.
    const options = used.state.pendingChoice?.options ?? [];
    for (const option of options) {
      const chosen = applyAction(used.state, {
        type: "choose_option",
        optionId: option.id,
      });
      const rezzed = chosen.ok && chosen.state.cards[PAD]?.rezzed === true;
      expect(rezzed, `option ${option.id} rezzed PAD Campaign`).toBe(false);
    }
    expect(used.state.cards[PAD]?.rezzed).toBe(false);
  });

  it("control: on the Corp's next turn, Eliza's Toybox rezzes PAD Campaign", () => {
    let s = toCorpAction(padDerezzedByCouncilman());
    s = toCorpAction(endTurn(endTurn(s)));
    expect(s.cards[PAD]?.rezzed).toBe(false);
    s = must(s, elizaAbility);
    s = pick(s, PAD);
    expect(s.cards[PAD]?.rezzed).toBe(true);
  });
});
