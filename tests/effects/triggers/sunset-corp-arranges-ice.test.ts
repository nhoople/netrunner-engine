/**
 * Sunset: the Corp chooses the server and the order of its ice, written
 * from the CR and the printed text alone.
 *
 * - Sunset (operation, play 0): "Choose a server. Arrange the ice
 *   protecting that server in any order."
 * - CR 1.14.5: the controller of an ability makes any choices required:
 *   Sunset is the Corp's, so the Corp chooses both.
 * - CR 8.3.1, 8.3.2: to arrange is to reposition the cards among their
 *   current locations; the player arranging ice chooses the swaps.
 */
import { describe, expect, it } from "vitest";
import { legalActions, queryLegality } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, corpInstall, newGame, play } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

/** The seats `queryLegality` lets answer the open choice. */
function choosers(s: GameState): string[] {
  return [
    ...new Set(
      queryLegality(s)
        .legal.filter((e) => e.action.type === "choose_option")
        .map((e) => e.actor),
    ),
  ];
}

function optionIds(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "choose_option" ? [a.optionId] : [],
  );
}

/** HQ's ice, outermost first, as the Corp sees it. */
function hqIce(s: GameState): string[] {
  return (
    engineIdView(s, "corp")
      .servers.find((x) => x.id === "hq")
      ?.ice.map((i) => i.id) ?? []
  );
}

/** Ice Wall then Enigma installed protecting HQ, and Sunset played. */
function played(): GameState {
  let s = newGame({ hq: ["ice-wall", "enigma", "sunset"] });
  // The Corp's credits for the second install: not under test.
  s.corp.credits = 10;
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "enigma-1", { ice: "hq" });
  // Each new piece of ice is installed outermost (CR 4.6.9d).
  expect(hqIce(s)).toEqual(["enigma-1", "ice-wall-1"]);
  return play(s, "sunset-1");
}

describe("Sunset: the Corp chooses the server and arranges its ice (CR 1.14.5, 8.3.2)", () => {
  it("the Corp, not the Runner, chooses the server, and HQ is offered", () => {
    const s = played();
    expect(choosers(s)).toEqual(["corp"]);
    expect(optionIds(s).some((id) => /\bhq\b/i.test(id))).toBe(true);
  });

  it("the Corp, not the Runner, arranges HQ's ice: putting Ice Wall outermost swaps the two", () => {
    let s = played();
    const hq = optionIds(s).find((id) => /\bhq\b/i.test(id));
    expect(hq).toBeDefined();
    s = act(s, { type: "choose_option", optionId: hq! });
    expect(choosers(s)).toEqual(["corp"]);
    const wallFirst = optionIds(s).find(
      (id) => id.includes("ice-wall-1") && /:0:/.test(id),
    );
    expect(wallFirst).toBeDefined();
    s = act(s, { type: "choose_option", optionId: wallFirst! });
    expect(optionIds(s)).toEqual([]);
    expect(hqIce(s)).toEqual(["ice-wall-1", "enigma-1"]);
    expect(s.corp.discardPile).toContain("sunset-1");
  });
});
