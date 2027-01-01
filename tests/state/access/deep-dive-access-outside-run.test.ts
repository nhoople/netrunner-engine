/**
 * Deep Dive's accesses, outside a run (CR 7.1, 7.1.5, 7.1.6, 7.1.6a, 1.2.1).
 *
 * Deep Dive: "Play only if you made a successful run on HQ, R&D, and
 * Archives this turn. The Corp must set aside the top 8 cards of R&D
 * faceup. Access 1 of those cards. You may spend [click] to access another
 * 1 of those cards. Then, the Corp shuffles the set-aside cards into R&D."
 * Its ruling (2022-09-10): "Deep Dive grants a single opportunity to pay
 * [click] to access 1 additional card."
 *
 * - CR 7.1.5: "The Runner always has the ability "Access → Pay the trash
 *   cost of the accessed card: Trash it.""
 * - CR 7.1.6: "If, after resolving mid-access abilities, the Runner is
 *   still accessing an agenda, they must steal it."; 7.1.6a: abilities can
 *   create additional costs to steal it.
 * - The Future Perfect: "When the Runner accesses this agenda while it is
 *   not installed, play a Psi Game. ... If the bids differ, the Runner
 *   cannot steal this agenda during this access." Card text applies as
 *   printed (CR 1.2.1): it names no run.
 *
 * The Runner makes three successful runs (HQ, R&D, Archives) and plays Deep
 * Dive with their 4th click. Every game is set up by legal actions
 * (tests/helpers/game.ts) except where a comment says otherwise.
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
import { act, endTurn, newGame, passRun, play } from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const DIVE = "deep-dive-1";
const MELANGE = "melange-mining-corp-1";
const FETAL = "fetal-ai-1";
const CLONE = "clone-retirement-1";
const TFP = "the-future-perfect-1";

const accessOption = (cardId: string) => `deep-dive-access:${cardId}`;

/** The state after Deep Dive is played, and R&D's top 8 cards just before. */
interface Dive {
  s: GameState;
  top8: string[];
}

/**
 * Hedge Fund is drawn at the Corp's first turn; the R&D run accesses (and
 * leaves) the other Hedge Fund on top. The Runner's grip holds Sure
 * Gambles to take Fetal AI's net damage. `clicksAfter`: the Runner's clicks
 * once Deep Dive is played.
 */
function dive(clicksAfter = 0): Dive {
  let s = newGame({
    grip: ["deep-dive", "sure-gamble", "sure-gamble", "sure-gamble"],
    rd: [
      "hedge-fund",
      "hedge-fund",
      "melange-mining-corp",
      "fetal-ai",
      "clone-retirement",
      "the-future-perfect",
      "pad-campaign",
    ],
  });
  s = endTurn(s);
  for (const serverId of ["hq", "rd", "archives"] as const) {
    s = act(s, { type: "basic_run", serverId });
    s = passRun(s);
    expect(s.pendingChoice).toBeNull();
  }
  expect(s.runner.clicks).toBe(1);
  // Set directly: extra clicks, so a click is left to spend on Deep Dive's
  // second access. How the Runner got them is not what the test is about.
  s.runner.clicks += clicksAfter;
  const top8 = s.corp.deck.slice(0, 8);
  expect(top8).toHaveLength(8);
  s = play(s, DIVE);
  return { s, top8 };
}

/** Access `cardId` with Deep Dive's open access choice. */
function accessWithDive(s: GameState, cardId: string): GameState {
  return act(s, { type: "choose_option", optionId: accessOption(cardId) });
}

function offered(s: GameState, type: string, cardId: string): boolean {
  return legalActions(s).some(
    (a) => a.type === type && "cardId" in a && a.cardId === cardId,
  );
}

/**
 * End the access in progress, if one is still in progress: an access that
 * offers the Runner nothing to do ends by itself.
 */
function finishAccess(s: GameState): GameState {
  const open = legalActions(s).some((a) => a.type === "finish_access");
  return open ? act(s, { type: "finish_access" }) : s;
}

describe("Deep Dive: the Runner picks the card, and it is accessed through the normal access (CR 7.1, 7.1.5, 7.1.6)", () => {
  it("the Runner, not the engine, chooses which of the 8 set-aside cards to access (Deep Dive's printed text)", () => {
    const { s, top8 } = dive();
    expect(s.pendingChoice?.sourceId).toBe(DIVE);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(optionIds(s))).toEqual(anyOrder(top8.map(accessOption)));
    // The Runner takes a card that is not the top one: it is the one accessed.
    expect(top8[0]).not.toBe(MELANGE);
    const after = accessWithDive(s, MELANGE);
    expect(offered(after, "trash_accessed", MELANGE)).toBe(true);
  });

  it("the Runner may trash the accessed card by paying its trash cost (CR 7.1.5)", () => {
    const { s } = dive();
    const accessing = accessWithDive(s, MELANGE);
    const before = snapshot(accessing);
    const after = act(accessing, { type: "trash_accessed", cardId: MELANGE });
    // Melange Mining Corp.'s trash cost is 1.
    expectStateDelta(before, after, { "runner.credits": -1 });
    expect(after.corp.discardPile).toContain(MELANGE);
  });

  it("an agenda's additional cost to steal is paid on a Deep Dive access: Fetal AI costs 2 credits (CR 7.1.6a, 1.16.10)", () => {
    const { s } = dive();
    const accessing = accessWithDive(s, FETAL);
    expect(offered(accessing, "steal_agenda", FETAL)).toBe(true);
    const before = snapshot(accessing);
    const after = act(accessing, { type: "steal_agenda", cardId: FETAL });
    expectStateDelta(before, after, { "runner.credits": -2 });
    expect(after.runner.scoreArea).toEqual([FETAL]);
  });

  it("a stolen agenda's 'when stolen' ability resolves: Clone Retirement gives the Corp 1 bad publicity (CR 7.1.6, 1.17.7)", () => {
    const { s } = dive();
    const accessing = accessWithDive(s, CLONE);
    const before = snapshot(accessing);
    const after = act(accessing, { type: "steal_agenda", cardId: CLONE });
    expect(after.runner.scoreArea).toEqual([CLONE]);
    expect(before.corp.badPublicity ?? 0).toBe(0);
    expect(after.corp.badPublicity).toBe(1);
  });
});

describe("Deep Dive: the click for a second access can be spent only once (Deep Dive's printed text and ruling)", () => {
  it("after the Runner spends 1 click on a second access, no third access is offered and no other click is spent", () => {
    let { s } = dive(2);
    expect(s.runner.clicks).toBe(2);
    s = accessWithDive(s, "hedge-fund-2");
    s = finishAccess(s);
    expect(optionIds(s)).toContain("deep-dive-spend-click");
    expect(s.pendingChoice!.chooser).toBe("runner");
    expect(s.pendingChoice!.options.map((o) => o.label)).toEqual([
      "Spend [click] to access another card",
      "Do not access another card",
    ]);
    s = act(s, { type: "choose_option", optionId: "deep-dive-spend-click" });
    expect(s.runner.clicks).toBe(1);
    // "another 1 of those cards": the card already accessed is not offered.
    expect(optionIds(s)).not.toContain(accessOption("hedge-fund-2"));
    expect(optionIds(s)).toContain(accessOption(MELANGE));
    s = accessWithDive(s, MELANGE);
    s = act(s, { type: "finish_access" });
    // The Runner still has a click, but Deep Dive offers no other access.
    expect(s.runner.clicks).toBe(1);
    expect(s.pendingChoice).toBeNull();
    expect(legalActions(s).some((a) => a.type === "choose_option")).toBe(false);
    expect(legalActions(s).some((a) => a.type === "access_card")).toBe(false);
  });
});

describe("The Future Perfect accessed with Deep Dive: its psi game applies outside a run (CR 1.2.1, 7.1)", () => {
  function bid(s: GameState, runner: number, corp: number): GameState {
    s = act(s, { type: "psi_runner_bid", amount: runner });
    return act(s, { type: "psi_corp_bid", amount: corp });
  }

  it("when the bids differ, the Runner cannot steal The Future Perfect (The Future Perfect's printed text)", () => {
    let { s } = dive();
    s = accessWithDive(s, TFP);
    s = bid(s, 0, 1);
    expect(offered(s, "steal_agenda", TFP)).toBe(false);
    expect(applyAction(s, { type: "steal_agenda", cardId: TFP }).ok).toBe(
      false,
    );
    s = finishAccess(s);
    expect(s.runner.scoreArea).toEqual([]);
    expect(
      s.corp.deck.some((id) => s.cards[id]!.title === "The Future Perfect"),
    ).toBe(true);
  });

  it("control: when the bids match, the Runner steals The Future Perfect (CR 7.1.6)", () => {
    let { s } = dive();
    s = accessWithDive(s, TFP);
    s = bid(s, 1, 1);
    expect(offered(s, "steal_agenda", TFP)).toBe(true);
    s = act(s, { type: "steal_agenda", cardId: TFP });
    expect(s.runner.scoreArea).toEqual([TFP]);
  });
});
