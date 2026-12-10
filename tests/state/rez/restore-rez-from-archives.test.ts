/**
 * Restore's rez is a real rez, paid like any other (area 7, rez and derez;
 * written from the rules and printed text alone).
 *
 * Restore: "Install and rez 1 card from Archives (paying all costs)."
 *
 * Mumba Temple: "2[recurring-credit] Use these credits to rez cards." CR
 * 1.10.4b: "If an ability specifies how a player is allowed to spend
 * credits from a card, they can be spent from that card as if they were in
 * the player's credit pool for the specified actions or abilities." CR
 * 8.1.2d: the Corp pays the rez cost "both rezzing in a paid ability window
 * and rezzing through a card ability", so Mumba Temple's credits can pay the
 * rez Restore makes.
 *
 * CR 8.1.2e: "For purposes of meeting trigger conditions, the card is
 * considered to be rezzed at the conclusion of this process." Marilyn
 * Campaign: "When you rez this asset, load 8[credit] onto it." Its rez
 * cost is 2; Restore's play cost is 1.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  play,
  rez,
  serverOf,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const MARILYN = "marilyn-campaign-1";
const MUMBA = "mumba-temple-1";
const RESTORE = "restore-1";

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

/**
 * Marilyn Campaign installed in a new remote, then trashed into Archives
 * by installing Mumba Temple in that root (CR 8.5.16c), and Mumba Temple
 * rezzed when `rezMumba`.
 */
function marilynInArchives(rezMumba: boolean): GameState {
  let s = newGame({ hq: ["marilyn-campaign", "mumba-temple", "restore"] });
  setZone(s, "corp:hq", [MARILYN, MUMBA, RESTORE]);
  s = corpInstall(s, MARILYN, "new");
  s = corpInstall(s, MUMBA, { root: serverOf(s, MARILYN) });
  s = choose(s, `cost-card:${MARILYN}`);
  expect(s.cards[MARILYN]?.zone).toBe("corp:archives");
  if (rezMumba) s = rez(s, MUMBA);
  return s;
}

/** Play Restore, choose Marilyn Campaign from Archives and install it in a new remote. */
function restoreMarilyn(s: GameState): GameState {
  s = play(s, RESTORE);
  s = choose(s, `choose-card:${MARILYN}`);
  const dest = s.pendingChoice?.options.find((o) =>
    o.id.includes("new_remote"),
  );
  if (dest) s = choose(s, dest.id);
  return s;
}

describe("Restore: the card it installs from Archives is rezzed like any rez (CR 1.10.4b, 8.1.2d, 8.1.2e)", () => {
  it("Mumba Temple's credits pay Restore's rez of Marilyn Campaign when the Corp's pool holds only the play cost (CR 1.10.4b)", () => {
    let s = marilynInArchives(true);
    // The Corp's pool: exactly Restore's play cost, so only Mumba Temple's credits can pay the rez.
    s.corp.credits = 1;
    expect(s.cards[MUMBA]?.recurringCredits).toBe(2);
    const before = snapshot(s);
    s = restoreMarilyn(s);
    expect(s.cards[MARILYN]?.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.cards[MARILYN]?.rezzed).toBe(true);
    expectStateDelta(before, s, {
      "corp.credits": -1,
      [`cards.${MUMBA}.recurringCredits`]: -2,
    });
  });

  it("Marilyn Campaign rezzed by Restore loads 8 credits, and the Corp pays 1 to play and 2 to rez (CR 8.1.2e)", () => {
    let s = marilynInArchives(false);
    // The Corp's pool: how it got there is not under test.
    s.corp.credits = 10;
    const before = snapshot(s);
    s = restoreMarilyn(s);
    expect(s.cards[MARILYN]?.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.cards[MARILYN]?.rezzed).toBe(true);
    expect(s.cards[MARILYN]?.hostedCredits).toBe(8);
    expectStateDelta(before, s, { "corp.credits": -3 });
  });
});
