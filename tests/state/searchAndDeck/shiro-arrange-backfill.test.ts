/**
 * Shiro's first subroutine, written from the rules alone (TL-backfill-6):
 * "Look at the top 3 cards of R&D and arrange them in any order."
 *
 * To arrange cards "in any order", the player sets them aside facedown,
 * secretly puts them in the order of their choice, and returns them to the
 * top of the deck (CR 8.3.3). Each card is in exactly one zone at a time
 * and never in none (CR 4.1.1c, 4.1.2b).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { checkInvariants } from "../../../src/debug/invariants.js";
import { corpInstall, endTurn, newGame, startRun } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const TOP_THREE = ["ice-wall", "enigma", "pad-campaign"] as const;

function step(s: GameState, action: Action): GameState {
  expect(legalActions(s)).toContainEqual(action);
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/** The card definitions on top of R&D, top first. */
function rdTop(s: GameState, n: number): string[] {
  return s.corp.deck.slice(0, n).map((id) => s.cards[id]!.defId ?? "?");
}

/**
 * Shiro rezzed protecting R&D, the Runner encountering it with no breaker,
 * played on until the Corp's choice from its first subroutine opens. R&D's
 * top 3 cards are Ice Wall, Enigma and PAD Campaign (dealt under Hedge Fund,
 * which the Corp's first draw takes, CR 5.6.2).
 */
function arranging(): { s: GameState; rdBefore: number; restBefore: string[] } {
  let s = newGame({ hq: ["shiro"], rd: ["hedge-fund", ...TOP_THREE] });
  expect(rdTop(s, 3)).toEqual([...TOP_THREE]);
  s = corpInstall(s, "shiro-1", { ice: "rd" });
  // The Corp's last 2 clicks take credits: 7, enough for Shiro's rez cost of 6.
  s = endTurn(s);
  s = startRun(s, "rd", "encounter_ice", 0, { rez: ["shiro-1"] });
  const rdBefore = engineIdView(s, "runner").opponent.deckCount;
  const restBefore = s.corp.deck.slice(3);
  for (let i = 0; i < 20 && !s.pendingChoice; i++) {
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass) break;
    s = step(s, pass);
  }
  expect(s.pendingChoice?.sourceId).toBe("shiro-1");
  expect(s.pendingChoice?.chooser).toBe("corp");
  return { s, rdBefore, restBefore };
}

/** The Corp's option that names the card `defId` (one of the 3 being arranged). */
function optionFor(s: GameState, defId: string): Action {
  const option = legalActions(s).find(
    (a) =>
      a.type === "choose_option" &&
      a.optionId.includes(
        Object.values(s.cards).find(
          (c) => c.defId === defId && c.zone !== "corp:rd",
        )?.id ?? "?",
      ),
  );
  if (!option) throw new Error(`no option for ${defId}`);
  return option;
}

/** Arrange the 3 cards by picking them in `picks` order; return R&D afterwards. */
function arrange(picks: readonly string[]) {
  const start = arranging();
  let s = start.s;
  for (const defId of picks) s = step(s, optionFor(s, defId));
  return { s, rdBefore: start.rdBefore, restBefore: start.restBefore };
}

describe("Shiro arranges the top 3 cards of R&D in the Corp's chosen order (CR 8.3.3)", () => {
  it("while the Corp arranges, each of the 3 cards is still in exactly one zone both seats count: R&D or the set-aside zone (CR 4.1.1c, 4.1.2b)", () => {
    const { s, rdBefore } = arranging();
    for (const viewer of ["corp", "runner"] as const) {
      const view = engineIdView(s, viewer);
      const rd =
        viewer === "corp" ? view.self.deckCount : view.opponent.deckCount;
      const setAsideCorp = view.setAside.filter((c) => c.side === "corp");
      expect(rd + setAsideCorp.length).toBe(rdBefore);
      // Set aside facedown (CR 8.3.3); the Runner may not look (8.3.3a).
      for (const card of setAsideCorp) expect(card.faceup).toBe(false);
      if (viewer === "runner") {
        for (const card of setAsideCorp) expect(card.title).toBeNull();
      }
    }
    expect(checkInvariants(s)).toEqual([]);
  });

  it("every order of the 3 cards can be chosen, the picks set it the same way each time, and the rest of R&D is untouched", () => {
    const orders = [
      ["ice-wall", "enigma", "pad-campaign"],
      ["ice-wall", "pad-campaign", "enigma"],
      ["enigma", "ice-wall", "pad-campaign"],
      ["enigma", "pad-campaign", "ice-wall"],
      ["pad-campaign", "ice-wall", "enigma"],
      ["pad-campaign", "enigma", "ice-wall"],
    ];
    const results = orders.map((picks) => {
      const { s, rdBefore, restBefore } = arrange(picks);
      // All 3 returned to R&D (CR 8.3.3), the rest under them as before.
      expect(engineIdView(s, "runner").opponent.deckCount).toBe(rdBefore);
      expect(s.corp.deck.slice(3)).toEqual(restBefore);
      expect(checkInvariants(s)).toEqual([]);
      return { picks, top: rdTop(s, 3) };
    });

    // The Corp's choices reach all 6 orders.
    expect(new Set(results.map((r) => r.top.join(","))).size).toBe(6);
    // Each pick names a position: the order on top is the pick order, or
    // its reverse, the same way for every order.
    const asPicked = results.every((r) => r.top.join() === [...r.picks].join());
    const reversed = results.every(
      (r) => r.top.join() === [...r.picks].reverse().join(),
    );
    expect(asPicked || reversed).toBe(true);
  });
});
