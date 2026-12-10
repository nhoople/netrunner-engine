/**
 * New Construction's rez is a real rez (area 7, rez and derez; written from
 * the rules and printed text alone).
 *
 * New Construction: "Whenever you advance this agenda, you may install 1
 * card from HQ in the root of a new server. If there are 5 or more hosted
 * advancement counters, rez that card, ignoring all costs."
 *
 * CR 8.1.2: "To rez an unrezzed card is to turn it faceup." CR 8.1.2e: "For
 * purposes of meeting trigger conditions, the card is considered to be
 * rezzed at the conclusion of this process." So a card New Construction
 * rezzes meets its own "when you rez" condition like any other rez: Marilyn
 * Campaign ("When you rez this asset, load 8[credit] onto it.") is loaded
 * with 8 credits. "Ignoring all costs": the Corp spends nothing for the rez
 * (CR 8.1.2d: "Card abilities can modify or ignore rez costs"). With only 4
 * counters the second sentence does not apply, and the card stays unrezzed.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  toCorpAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const NC = "new-construction-1";
const MARILYN = "marilyn-campaign-1";

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

/**
 * New Construction installed and advanced over two Corp turns until it has
 * `countersBefore` advancement counters, the Corp declining each install, at
 * the Corp's action with a click left and Marilyn Campaign in HQ.
 */
function advancedTo(countersBefore: number): GameState {
  let s = newGame({ hq: ["new-construction", "marilyn-campaign"] });
  setZone(s, "corp:hq", [NC, MARILYN]);
  // Credits to pay for the advances: how they got there is not under test.
  s.corp.credits = 10;
  s = corpInstall(s, NC, "new");
  for (let i = 0; i < 2; i++) {
    s = advance(s, NC);
    s = choose(s, "decline");
  }
  s = toCorpAction(endTurn(s));
  while ((s.cards[NC]!.advancementCounters ?? 0) < countersBefore) {
    s = advance(s, NC);
    s = choose(s, "decline");
  }
  return s;
}

/** Advance New Construction once more and install Marilyn Campaign with it in a new server. */
function advanceAndInstallMarilyn(s: GameState): GameState {
  s = advance(s, NC);
  s = choose(s, "accept");
  const pick = s.pendingChoice?.options.find((o) => o.id.includes(MARILYN));
  expect(pick, "Marilyn Campaign offered from HQ").toBeDefined();
  s = choose(s, pick!.id);
  const dest = s.pendingChoice?.options.find((o) =>
    o.id.startsWith("install-dest"),
  );
  if (dest) s = choose(s, dest.id);
  return s;
}

describe("New Construction: the card it installs is rezzed at 5+ counters, ignoring all costs, and its 'when rezzed' ability fires (CR 8.1.2, 8.1.2d, 8.1.2e)", () => {
  it("the fifth advance installs Marilyn Campaign rezzed with 8 credits loaded, spending only the advance's 1 credit (CR 8.1.2e)", () => {
    const s = advancedTo(4);
    expect(s.cards[NC]!.advancementCounters).toBe(4);
    const before = snapshot(s);
    const after = advanceAndInstallMarilyn(s);
    const marilyn = after.cards[MARILYN]!;
    expect(marilyn.zone).toMatch(/^server:remote-\d+:root$/);
    expect(marilyn.rezzed).toBe(true);
    expect(marilyn.hostedCredits).toBe(8);
    // Only the advance's cost: the rez ignores all costs.
    expectStateDelta(before, after, { "corp.credits": -1 });
  });

  it("the fourth advance installs Marilyn Campaign unrezzed, with no credits loaded", () => {
    const s = advancedTo(3);
    expect(s.cards[NC]!.advancementCounters).toBe(3);
    const before = snapshot(s);
    const after = advanceAndInstallMarilyn(s);
    const marilyn = after.cards[MARILYN]!;
    expect(marilyn.zone).toMatch(/^server:remote-\d+:root$/);
    expect(marilyn.rezzed).toBe(false);
    expect(marilyn.hostedCredits ?? 0).toBe(0);
    expectStateDelta(before, after, { "corp.credits": -1 });
  });
});
