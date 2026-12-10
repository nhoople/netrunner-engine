/**
 * Biawak's forfeit payment is offered on a rez by a card ability too
 * (area 7, rez and derez; written from the rules and printed text alone).
 *
 * Biawak (rez cost 14): "You can forfeit 1 agenda as you rez this ice to
 * pay for 10[credit] of its rez cost."
 *
 * CR 1.16.2e: "Some abilities modify a cost by allowing a player to pay
 * part or all of that cost in an alternate way. This does not change the
 * value of the cost, but gives the player an additional option when
 * deciding how to pay that cost." Its example is Biawak, rezzed by
 * "spending 2{c} from their credit pool, spending 2{c} from a Mahkota Langit
 * Grid, and forfeiting 1 agenda."
 *
 * CR 8.1.2d: "Before rezzing a card, the Corp must pay that card's rez
 * cost. This includes both rezzing in a paid ability window and rezzing
 * through a card ability." So whenever Biawak's rez cost is paid, the
 * printed option to pay 10 of it by forfeiting an agenda is there, the
 * Corp's to take ("You can forfeit 1 agenda": the Corp picks which).
 *
 * Divert Power: "Derez any number of cards. You may rez a card, lowering
 * its rez cost by 3 for each card that you derezzed this way." Derezzing
 * none, it rezzes Biawak at its full rez cost of 14.
 *
 * The Corp has 2 Hostile Takeovers scored and 4 credits, so it can pay 14
 * only with 4 credits and a forfeited agenda (CR 8.2.5: forfeiting moves
 * the agenda out of the score area).
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { drive } from "../../rulings/rulings-helpers.js";

const BIAWAK = "biawak-1";
const TAKEOVER_1 = "hostile-takeover-1";
const TAKEOVER_2 = "hostile-takeover-2";

const biawakRezListed = (s: GameState) =>
  legalActions(s).some((a) => a.type === "rez_ice" && a.cardId === BIAWAK);

/**
 * Score an agenda; the Corp's identity, Haas-Bioroid: Precision Design,
 * may then add a card from Archives to HQ, which it declines.
 */
function scoreDecliningIdentity(s: GameState, agendaId: string): GameState {
  s = installAndScore(s, agendaId);
  if (s.pendingChoice?.options.some((o) => o.id === "decline")) {
    s = act(s, { type: "choose_option", optionId: "decline" });
  }
  return toCorpAction(endTurn(s));
}

/** Two Hostile Takeovers scored, Biawak installed unrezzed protecting HQ. */
function biawakOnHqWithTwoAgendas(): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "hostile-takeover", "biawak", "divert-power"],
  });
  s = scoreDecliningIdentity(s, TAKEOVER_1);
  s = scoreDecliningIdentity(s, TAKEOVER_2);
  expect(anyOrder(s.corp.scoreArea)).toEqual(
    anyOrder([TAKEOVER_1, TAKEOVER_2]),
  );
  return corpInstall(s, BIAWAK, { ice: "hq" });
}

/**
 * The Corp pays Biawak's rez cost: each scored agenda is offered to
 * forfeit, in the choice the rez opens, and
 * the Corp picks the second Hostile Takeover.
 */
function forfeitTakeover2(s: GameState): GameState {
  const ids = s.pendingChoice?.options.map((o) => o.id) ?? [];
  expect(
    ids.some((id) => id.includes(TAKEOVER_1)),
    `forfeiting ${TAKEOVER_1} offered (${ids.join(", ")})`,
  ).toBe(true);
  expect(
    ids.some((id) => id.includes(TAKEOVER_2)),
    `forfeiting ${TAKEOVER_2} offered (${ids.join(", ")})`,
  ).toBe(true);
  const forfeit2 = ids.find((id) => id.includes(TAKEOVER_2))!;
  return act(s, { type: "choose_option", optionId: forfeit2 });
}

/** After Biawak is rezzed for 4 credits and the second Hostile Takeover. */
function expectPaidWithTakeover2(s: GameState): void {
  expect(s.cards[BIAWAK]?.rezzed).toBe(true);
  expect(s.corp.credits).toBe(0);
  expect(s.corp.scoreArea).toEqual([TAKEOVER_1]);
  expect(s.cards[TAKEOVER_2]?.zone).not.toBe(s.cards[TAKEOVER_1]?.zone);
}

describe("Biawak's forfeit-an-agenda payment is offered on any rez that pays its cost, and the Corp picks the agenda (CR 1.16.2e, 8.1.2d)", () => {
  it("Divert Power rezzing Biawak with the Corp at 4 credits: the Corp may forfeit either scored agenda, and picks the second", () => {
    let s = biawakOnHqWithTwoAgendas();
    // The Corp's credit pool (4 once Divert Power's 2 is paid): how it got
    // there is not what this test is about.
    s.corp.credits = 6;
    s = play(s, "divert-power-1");
    expect(s.corp.credits).toBe(4);
    // Derez nothing.
    const done = s.pendingChoice?.options.find((o) => o.id.includes("done"));
    expect(done, "Divert Power's derez step").toBeDefined();
    s = act(s, { type: "choose_option", optionId: done!.id });
    // Rez Biawak.
    const rezBiawak = s.pendingChoice?.options.find((o) =>
      o.id.includes(BIAWAK),
    );
    expect(rezBiawak, "Divert Power offers to rez Biawak").toBeDefined();
    s = act(s, { type: "choose_option", optionId: rezBiawak!.id });
    s = forfeitTakeover2(s);
    expectPaidWithTakeover2(s);
  });

  it("control: the Corp's rez of Biawak as the Runner approaches it, at 4 credits, offers forfeiting either scored agenda, and the Corp picks the second", () => {
    let s = biawakOnHqWithTwoAgendas();
    s = endTurn(s);
    s = startRun(s, "hq", "approach_ice", 0);
    // The Corp's credit pool: how it got there is not what this test is about.
    s.corp.credits = 4;
    // On to the Corp's priority in the approach's paid ability window
    // (CR 6.9.2b).
    s = drive(s, biawakRezListed);
    s = act(s, { type: "rez_ice", cardId: BIAWAK });
    s = forfeitTakeover2(s);
    expectPaidWithTakeover2(s);
  });
});
