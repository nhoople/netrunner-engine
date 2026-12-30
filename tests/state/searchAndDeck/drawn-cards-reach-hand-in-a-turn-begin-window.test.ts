/**
 * An ability that draws as the turn begins, while another one waits: the
 * cards are in HQ before the drawing ability's next instruction, and before
 * the other ability is resolved (CR 8.4.5c, 9.2.8d, 9.11.3), also when Jinja
 * City Grid asks about a drawn piece of ice in between.
 *
 * - Jinja City Grid: "Whenever you draw a piece of ice, you may reveal it and
 *   install it protecting this server, paying 4[credit] less."
 * - Rashida Jaheem: "When your turn begins, you may trash this asset. If you
 *   do, gain 3[credit] and draw 3 cards."
 * - Sensie Actors Union: "When your turn begins, if there is no ice
 *   protecting this server, you may draw 3 cards. If you do, add 1 card from
 *   HQ to the bottom of R&D."
 * - Bug: "Whenever the Corp draws a card, you may pay 2[credit]. If you do,
 *   the Corp reveals that card."
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
} from "../../helpers/game.js";
import { walk } from "../../helpers/walk.js";
import { pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const DRAWN = ["ice-wall-1", "hedge-fund-1", "hedge-fund-2"];
const RASHIDA = "rashida-jaheem-1";
const SENSIE = "sensie-actors-union-1";

/** The Corp's second turn begins: Rashida Jaheem and Sensie Actors Union wait. */
function turnBegins(grip: string[] = []): GameState {
  let s = newGame({
    hq: ["jinja-city-grid", "rashida-jaheem", "sensie-actors-union"],
    rd: ["pad-campaign", "ice-wall", "hedge-fund", "hedge-fund"],
    grip,
  });
  s.corp.credits = 20;
  for (const id of ["jinja-city-grid-1", RASHIDA, SENSIE]) {
    s = rez(corpInstall(s, id, "new"), id);
  }
  s = endTurn(s);
  for (const id of grip) {
    // Bug: "Install only if you made a successful run on HQ this turn."
    s.turn.successfulHqRunThisTurn = true;
    s = runnerInstall(s, `${id}-1`);
  }
  s.runner.clicks = 1; // the Runner's turn is not under test
  s = act(s, { type: "basic_gain_credit" });
  s = walk(s, (now) => now.pendingChoice !== null);
  return s;
}

/** The Corp takes this card's ability first, and its 3 cards are drawn. */
function drawWith(s: GameState, source: string): GameState {
  const first = s.pendingChoice!.options.find((o) =>
    o.label.includes(s.cards[source]!.title),
  )!;
  const drew = pick(pick(s, first.id), "accept");
  expect(drew.pendingChoice!.sourceId).toBe("jinja-city-grid-1");
  return drew;
}

const inHq = (s: GameState) => DRAWN.filter((id) => s.corp.hand.includes(id));

describe("cards drawn as the turn begins, while another ability waits (CR 8.4.5c, 9.2.8d)", () => {
  it("are in HQ before the waiting ability is resolved", () => {
    const s = pick(drawWith(turnBegins(), RASHIDA), "decline");
    expect(s.pendingChoice!.sourceId).toBe(SENSIE);
    expect(inHq(s)).toEqual(DRAWN);
  });

  it("are in HQ for the next instruction of the ability that drew them", () => {
    const s = pick(drawWith(turnBegins(), SENSIE), "decline");
    expect(s.pendingChoice!.sourceId).toBe(SENSIE);
    const offered = s.pendingChoice!.options.map((o) => o.id).join(" ");
    for (const id of DRAWN) expect(offered).toContain(id);
  });

  it("are offered to Bug, one by one, before the waiting ability is resolved", () => {
    let s = pick(drawWith(turnBegins(["bug"]), RASHIDA), "decline");
    for (const id of DRAWN) {
      expect(s.pendingChoice!.sourceId, id).toBe("bug-1");
      s = pick(s, "bug-skip");
    }
    expect(s.pendingChoice!.sourceId).toBe(SENSIE);
  });
});
