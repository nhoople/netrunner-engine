/**
 * A card installed out of a draw is no longer set aside, though the draw it
 * came from goes on (CR 4.7.1, 8.4.2).
 *
 * - Jinja City Grid: "Whenever you draw a piece of ice, you may reveal it and
 *   install it protecting this server, paying 4[credit] less."
 * - Daily Business Show: "[interrupt] → The first time each turn you would
 *   draw any number of cards, increase the number of cards you will draw by 1.
 *   When you draw those cards, add 1 of them to the bottom of R&D."
 * - Political Dealings: "Whenever you draw an agenda, you may reveal that
 *   agenda and install it."
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, corpInstall, endTurn, newGame, rez } from "../../helpers/game.js";
import { walk } from "../../helpers/walk.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";
import { pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const JINJA = "jinja-city-grid-1";
const ICE_WALL = "ice-wall-1";
const ENIGMA = "enigma-1";

/** Jinja City Grid and The Daily Business Show, rezzed; then a click to draw 2 ice. */
function drawTwoIce(): GameState {
  let s = newGame({
    hq: ["jinja-city-grid", "daily-business-show"],
    rd: ["hedge-fund", "ice-wall", "enigma", "hedge-fund"],
  });
  s = corpInstall(s, "jinja-city-grid-1", "new");
  s = rez(s, "jinja-city-grid-1");
  s = corpInstall(s, "daily-business-show-1", "new");
  s = rez(s, "daily-business-show-1");
  // The Corp's next turn begins with its mandatory draw, of 2 cards.
  s = endTurn(s);
  s.runner.clicks = 1; // the Runner's turn is not under test
  s = act(s, { type: "basic_gain_credit" });
  s = walk(s, (now) => now.pendingChoice !== null);
  return s;
}

/** The set-aside cards the Corp's view shows. */
const setAsideSeen = (s: GameState) =>
  engineIdView(s, "corp").setAside.map((c) => c.id);

describe("a drawn card that is installed leaves the draw it came from (CR 4.7.1)", () => {
  it("the first ice, installed while the second is still offered, is no longer set aside, and The Daily Business Show cannot take it", () => {
    let s = drawTwoIce();
    expect(anyOrder(setAsideSeen(s))).toEqual(anyOrder([ICE_WALL, ENIGMA]));
    // Both ice are offered; the Corp orders the two offers (CR 9.2.8d).
    s = pick(pick(pick(s, "trigger:"), "accept"), "install-dest:");
    const installed = [ICE_WALL, ENIGMA].filter((id) =>
      /^server:.+:ice$/.test(s.cards[id]!.zone),
    );
    expect(installed).toHaveLength(1);
    const left = [ICE_WALL, ENIGMA].find((id) => id !== installed[0])!;
    expect(s.pendingChoice!.sourceId, "the second ice's offer").toBe(JINJA);
    expect(setAsideSeen(s)).toEqual([left]);
    s = pick(s, "decline");
    // Of the drawn cards, only the second can go to the bottom of R&D.
    if (s.pendingChoice) {
      const ids = s.pendingChoice.options.map((o) => o.id);
      expect(ids).toHaveLength(1);
      expect(ids[0]).toContain(left);
      s = pick(s, left);
    }
    expect(s.corp.deck.at(-1)).toBe(left);
    expect(s.cards[installed[0]!]!.zone).toMatch(/^server:.+:ice$/);
  });
});

describe("a drawn card that was installed and then trashed is not the drawn card any more (CR 1.12.2)", () => {
  it("Political Dealings installs both drawn agendas in one remote: the first one, trashed for the second, stays in Archives (CR 8.5.6a)", () => {
    let s = newGame({
      hq: ["political-dealings", "daily-business-show"],
      rd: ["hedge-fund", "hostile-takeover", "priority-requisition"],
    });
    s.corp.credits = 20;
    s = rez(
      corpInstall(s, "political-dealings-1", "new"),
      "political-dealings-1",
    );
    s = rez(
      corpInstall(s, "daily-business-show-1", "new"),
      "daily-business-show-1",
    );
    s = endTurn(s);
    s.runner.clicks = 1; // the Runner's turn is not under test
    s = act(s, { type: "basic_gain_credit" });
    s = walk(s, (now) => now.pendingChoice !== null);
    // The Corp orders the two abilities (CR 9.2.8d), then answers each in full.
    s = pick(pick(pick(s, "trigger:"), "pd:install"), "__new_remote__");
    const drawn = ["hostile-takeover-1", "priority-requisition-1"];
    const inRoot = () =>
      drawn.filter((id) => s.cards[id]!.zone.endsWith(":root"));
    const [first] = inRoot();
    const remote = s.cards[first!]!.zone.split(":")[1]!;
    s = pick(pick(s, "pd:install"), `install-dest-trash:${remote}`);
    s = pick(s, `choose-card:${first}`);
    expect(s.pendingChoice, "no drawn card is left to add to R&D").toBeNull();
    expect(s.pendingDrawSetAside ?? null, "the draw is finished").toBeNull();
    const second = drawn.find((id) => id !== first)!;
    expect(inRoot()).toEqual([second]);
    expect(s.cards[first!]!.zone).toBe("corp:archives");
    expect(s.corp.hand).not.toContain(first);
  });
});

describe("a drawn card joins the hand as the cards already there lie (CR 8.4.5c)", () => {
  it("a card the Runner draws lies in the grip as those of the opening hand do", () => {
    let s = endTurn(newGame({ grip: ["corroder"], stack: ["sure-gamble"] }));
    s = act(s, { type: "basic_draw" });
    expect(s.runner.hand).toContain("sure-gamble-1");
    expect(s.cards["sure-gamble-1"]!.faceup).toBe(
      s.cards["corroder-1"]!.faceup,
    );
  });
});
