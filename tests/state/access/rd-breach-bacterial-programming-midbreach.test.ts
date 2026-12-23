/**
 * Stealing Bacterial Programming partway through a breach of R&D
 * (CR 7.4.7, 7.4.7a, 1.12.3, 1.14.4a).
 *
 * Bacterial Programming: "When Bacterial Programming is scored or stolen,
 * you may look at the top 7 cards of R&D, add any number of them to HQ,
 * trash any number of them, and arrange the rest in any order." Its
 * ability is the Corp's even once stolen (CR 1.14.4a).
 *
 * - CR 7.4.7: "During a breach of R&D, the Runner is presented with 1
 *   candidate from the Corp's deck at a time in turn, working down from the
 *   top of the deck. Cards are made candidates 1 at a time until the access
 *   limit is reached."
 * - CR 7.4.7a: whenever cards in the deck are reordered, "the topmost
 *   eligible card in the deck becomes a candidate. A card is eligible for
 *   this purpose if the Runner has not already chosen to access that
 *   object". Its example: the Runner accesses Celebrity Gift, then steals
 *   Bacterial Programming; the Corp rearranges R&D leaving Celebrity Gift
 *   on top; "The cards returned to the top of R&D are new objects, so the
 *   Runner must continue the breach from the top of R&D and will access
 *   Celebrity Gift again."
 * - CR 1.12.3: "A card that moves from its location to a hidden or secret
 *   location becomes a new object".
 *
 * Every game is set up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive, must, optionIds, pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const BP = "bacterial-programming-1";

/** The card ids `legalActions` offers the Runner to access now. */
function accessOffers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

/**
 * Walk the run in progress passively (windows passed, the Runner breaches
 * when the run succeeds) until the breach offers a card to access.
 */
function toAccessOffer(s: GameState): GameState {
  for (let i = 0; i < 10; i++) {
    s = drive(s, (x) => accessOffers(x).length > 0);
    if (accessOffers(s).length > 0) return s;
    const ids = optionIds(s);
    if (ids.length === 1 && ids[0] === "breach") {
      s = pick(s, "breach");
      continue;
    }
    throw new Error(`no access offer at ${s.timingKey} (${ids.join(", ")})`);
  }
  throw new Error("no access offer");
}

/**
 * Access the one card offered (it must be `cardId`) and leave it. An access
 * that offers the Runner nothing to do ends when the card is accessed.
 */
function accessAndLeave(s: GameState, cardId: string): GameState {
  expect(accessOffers(s)).toEqual([cardId]);
  s = act(s, { type: "access_card", cardId });
  return finishAccess(s);
}

/** End the access in progress, if one is still in progress. */
function finishAccess(s: GameState): GameState {
  const open = legalActions(s).some((a) => a.type === "finish_access");
  return open ? act(s, { type: "finish_access" }) : s;
}

/** Access Bacterial Programming, the one card offered, and steal it. */
function accessAndSteal(s: GameState): GameState {
  expect(accessOffers(s)).toEqual([BP]);
  s = act(s, { type: "access_card", cardId: BP });
  return act(s, { type: "steal_agenda", cardId: BP });
}

/**
 * Whether the Runner is back at an action (a run may be started) once both
 * players pass the windows open now, with no access or other step taken.
 */
function backToAction(s: GameState): boolean {
  for (let i = 0; i < 20; i++) {
    const legal = legalActions(s);
    if (legal.some((a) => a.type === "basic_run")) return true;
    if (s.pendingChoice || !legal.every((a) => a.type === "pass_window")) {
      return false;
    }
    s = must(s, { type: "pass_window" });
  }
  return false;
}

/**
 * Behavior 1: a breach of R&D with 4 accesses (R&D Interface: "Whenever
 * you breach R&D, access 1 additional card."; The Maker's Eye: "Run R&D.
 * If successful, access 2 additional cards when you breach R&D.").
 * `second` is the 2nd card from the top of R&D at the breach.
 */
function fourAccessBreach(second: string): GameState {
  let s = newGame({
    grip: ["r-d-interface", "the-makers-eye"],
    rd: [
      "hedge-fund",
      "hedge-fund",
      "celebrity-gift",
      second,
      "beanstalk-royalties",
      "ice-wall",
      "enigma",
    ],
  });
  s = endTurn(s);
  s = runnerInstall(s, "r-d-interface-1");
  s = toRunnerAction(endTurn(s));
  s = act(s, {
    type: "play_event",
    cardId: "the-makers-eye-1",
    serverId: "rd",
  });
  return toAccessOffer(s);
}

describe("stealing Bacterial Programming partway through a breach of R&D does not end the breach (CR 7.4.7, 7.4.7a)", () => {
  it("after the Corp declines Bacterial Programming's ability, the Runner goes on to access the 3rd and 4th cards of R&D, and the breach then ends normally (CR 7.4.7)", () => {
    let s = fourAccessBreach("bacterial-programming");
    s = accessAndLeave(s, "celebrity-gift-1");
    s = accessAndSteal(s);
    // The Corp controls the stolen agenda's ability (CR 1.14.4a).
    expect(s.pendingChoice?.sourceId).toBe(BP);
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = act(s, { type: "choose_option", optionId: "decline" });
    s = accessAndLeave(s, "beanstalk-royalties-1");
    s = accessAndLeave(s, "ice-wall-1");
    // The 4th access was the last: the run is over and Enigma unaccessed.
    expect(accessOffers(s)).toEqual([]);
    expect(s.runner.scoreArea).toEqual([BP]);
    expect(s.corp.deck.slice(0, 4)).toEqual([
      "celebrity-gift-1",
      "beanstalk-royalties-1",
      "ice-wall-1",
      "enigma-1",
    ]);
    expect(backToAction(s)).toBe(true);
  });

  it("control: with Hedge Fund in Bacterial Programming's place, the same breach accesses those 4 cards (CR 7.4.7)", () => {
    let s = fourAccessBreach("hedge-fund");
    s = accessAndLeave(s, "celebrity-gift-1");
    s = accessAndLeave(s, "hedge-fund-3");
    s = accessAndLeave(s, "beanstalk-royalties-1");
    s = accessAndLeave(s, "ice-wall-1");
    expect(accessOffers(s)).toEqual([]);
    expect(s.corp.deck.slice(0, 5)).toEqual([
      "celebrity-gift-1",
      "hedge-fund-3",
      "beanstalk-royalties-1",
      "ice-wall-1",
      "enigma-1",
    ]);
    expect(backToAction(s)).toBe(true);
  });
});

/**
 * Behavior 2, the example of CR 7.4.7a: The Maker's Eye (3 accesses);
 * Celebrity Gift on top of R&D, Bacterial Programming under it.
 */
function makersEyeBreach(): GameState {
  let s = newGame({
    grip: ["the-makers-eye"],
    rd: [
      "hedge-fund",
      "celebrity-gift",
      "bacterial-programming",
      "beanstalk-royalties",
      "ice-wall",
      "enigma",
    ],
  });
  s = toRunnerAction(endTurn(s));
  s = act(s, {
    type: "play_event",
    cardId: "the-makers-eye-1",
    serverId: "rd",
  });
  s = toAccessOffer(s);
  s = accessAndLeave(s, "celebrity-gift-1");
  return accessAndSteal(s);
}

describe("cards rearranged in R&D during a breach are new objects the Runner accesses again from the top (CR 7.4.7a, 1.12.3)", () => {
  it.skip("when the Corp uses Bacterial Programming and leaves Celebrity Gift on top, the Runner's 3rd and last access is Celebrity Gift again (CR 7.4.7a, 1.12.3) (filed, area 13)", () => {
    let s = makersEyeBreach();
    // R&D as it is now, top first: the Corp keeps this order.
    const order = s.corp.deck.slice(0, 7);
    expect(s.cards[order[0]!]!.title).toBe("Celebrity Gift");
    s = act(s, { type: "choose_option", optionId: "accept" });
    for (let i = 0; i < 12 && s.pendingChoice?.sourceId === BP; i++) {
      const ids = optionIds(s);
      // Add none to HQ, trash none, and arrange the rest as they were.
      const next =
        order.map((id) => `rd-arrange:${id}`).find((id) => ids.includes(id)) ??
        ids.find((id) => !id.startsWith("hq:") && !id.startsWith("trash:"));
      if (!next) throw new Error(`no option to take: ${ids.join(", ")}`);
      s = act(s, { type: "choose_option", optionId: next });
    }
    expect(s.pendingChoice).toBeNull();
    const offers = accessOffers(s);
    expect(offers).toEqual([s.corp.deck[0]]);
    expect(s.cards[offers[0]!]!.title).toBe("Celebrity Gift");
    s = act(s, { type: "access_card", cardId: offers[0]! });
    s = finishAccess(s);
    // That was the 3rd access: the breach is over.
    expect(accessOffers(s)).toEqual([]);
    expect(backToAction(s)).toBe(true);
  });

  it("control: when the Corp declines Bacterial Programming's ability, the Runner's 3rd access is the next card down, Beanstalk Royalties (CR 7.4.7, 7.4.7a)", () => {
    let s = makersEyeBreach();
    s = act(s, { type: "choose_option", optionId: "decline" });
    s = accessAndLeave(s, "beanstalk-royalties-1");
    expect(accessOffers(s)).toEqual([]);
    expect(backToAction(s)).toBe(true);
  });
});
