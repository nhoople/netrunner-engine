/**
 * An agenda forfeited to pay an additional rez cost still meets its own
 * "when you forfeit" trigger.
 *
 * Corporate Town: "As an additional cost to rez this asset, forfeit 1
 * agenda." (rez cost 1)
 * Greenmail: "When you score this agenda, gain 2[credit]. When you forfeit
 * this agenda, gain 4[credit]." (1 agenda point)
 * Hostile Takeover: "When you score this agenda, gain 7[credit] and take 1
 * bad publicity." (1 agenda point, no forfeit ability)
 *
 * - CR 1.16.10: "A player must pay all additional costs along with any
 *   regular costs in order to initiate an effect."
 * - CR 8.2.5: "To forfeit an agenda is to move it from a player's score
 *   area to the removed-from-game zone. When a player forfeits an agenda,
 *   its agenda points no longer contribute to that player's score".
 * - CR 9.3.7c: a conditional ability has a trigger condition ("When you
 *   forfeit this agenda") and an instruction ("gain 4[credit]").
 *
 * So rezzing Corporate Town by forfeiting Greenmail costs 1 credit and
 * gains 4: 5 - 1 + 4 = 8. Forfeiting Hostile Takeover instead gains
 * nothing: 5 - 1 = 4.
 *
 * The agenda is scored by legal play (installed, advanced twice, scored);
 * Corporate Town is installed with the Corp's install action and rezzed in
 * the paid ability window after it.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  toCorpAction,
} from "../../helpers/game.js";

const TOWN = "corporate-town-1";

/**
 * The Corp's second turn: `agenda` scored and the Corp's only agenda,
 * Corporate Town installed unrezzed in a new remote, the Corp at 5 credits.
 */
function townReady(agenda: "greenmail" | "hostile-takeover"): GameState {
  const agendaId = `${agenda}-1`;
  let s = newGame({ hq: [agenda, "corporate-town"] });
  s = installAndScore(s, agendaId);
  // The default Corp identity, Precision Design, offers to add a card from
  // Archives to HQ on a score; it is not what this test is about.
  s = act(s, { type: "choose_option", optionId: "decline" });
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, TOWN, "new");

  expect(s.corp.scoreArea).toEqual([agendaId]);
  expect(getPublicView(s, "corp").self.scorePoints).toBe(1);
  expect(s.cards[TOWN]?.rezzed).toBe(false);
  // Set directly: how the Corp came to hold 5 credits (Greenmail's or
  // Hostile Takeover's score gain, clicks for credits) is not what this
  // test is about.
  s.corp.credits = 5;
  return s;
}

describe("Forfeiting an agenda to pay Corporate Town's rez cost (CR 8.2.5, 1.16.10, 9.3.7c)", () => {
  it("Greenmail forfeited to rez Corporate Town is removed from the game and its forfeit ability gains 4: the Corp ends with 5 - 1 + 4 = 8 credits and 0 agenda points (CR 8.2.5, 9.3.7c)", () => {
    let s = townReady("greenmail");
    s = rez(s, TOWN);

    expect(s.pendingChoice).toBeNull();
    expect(s.cards[TOWN]?.rezzed).toBe(true);
    expect(s.cards["greenmail-1"]?.zone).toBe("removed-from-game");
    expect(s.corp.scoreArea).toEqual([]);
    expect(getPublicView(s, "corp").self.scorePoints).toBe(0);
    expect(getPublicView(s, "runner").opponent.scorePoints).toBe(0);
    expect(s.corp.credits).toBe(8);
  });

  it("control: Hostile Takeover, which has no forfeit ability, forfeited to rez Corporate Town: the Corp ends with 5 - 1 = 4 credits (CR 1.16.10, 8.2.5)", () => {
    let s = townReady("hostile-takeover");
    s = rez(s, TOWN);

    expect(s.pendingChoice).toBeNull();
    expect(s.cards[TOWN]?.rezzed).toBe(true);
    expect(s.cards["hostile-takeover-1"]?.zone).toBe("removed-from-game");
    expect(s.corp.scoreArea).toEqual([]);
    expect(getPublicView(s, "corp").self.scorePoints).toBe(0);
    expect(s.corp.credits).toBe(4);
  });
});
