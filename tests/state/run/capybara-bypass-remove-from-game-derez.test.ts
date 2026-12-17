/**
 * Capybara: whenever the Runner bypasses a piece of ice, they may remove
 * Capybara from the game to derez that ice. Written from the CR and the
 * printed text alone.
 *
 * Capybara: "Whenever you bypass a piece of ice, you may remove this
 * hardware from the game to derez that ice."
 * Inside Job: "Run any server. The first time you encounter a piece of ice
 * during that run, bypass it."
 *
 * - CR 4.9.2: "If a card is removed from the game, it is moved from its
 *   current zone to the removed-from-game zone."
 * - CR 1.14.5: the Runner controls Capybara and makes its choice.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
} from "../../helpers/game.js";

/**
 * Corp turn 1: Ice Wall protecting HQ. Runner turn 1: Capybara installed,
 * Inside Job played on HQ, the Corp rezzes Ice Wall on approach, and Inside
 * Job bypasses it; returns at the first choice that opens.
 */
function bypassed(): GameState {
  let s = newGame({ hq: ["ice-wall"], grip: ["capybara", "inside-job"] });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, "capybara-1");
  s = act(s, { type: "play_event", cardId: "inside-job-1", serverId: "hq" });
  for (let i = 0; i < 30 && s.run && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && a.cardId === "ice-wall-1") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) break;
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(result.error);
    s = result.state;
  }
  expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
  return s;
}

describe("Capybara: remove it from the game to derez the bypassed ice (CR 4.9.2)", () => {
  it("on the bypass the Runner may use Capybara or decline (CR 1.14.5)", () => {
    const s = bypassed();
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options).toHaveLength(2);
  });

  it("using it: Capybara is removed from the game and Ice Wall is derezzed, still protecting HQ (CR 4.9.2)", () => {
    const open = bypassed();
    const use = open.pendingChoice!.options.find(
      (o) => !o.id.includes("decline"),
    )!;
    const s = act(open, { type: "choose_option", optionId: use.id });
    expect(s.cards["capybara-1"]?.zone).toBe("removed-from-game");
    expect(s.removedFromGame).toContain("capybara-1");
    expect(s.runner.installed).not.toContain("capybara-1");
    expect(s.runner.discardPile).not.toContain("capybara-1");
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(false);
    expect(s.servers.hq!.ice).toEqual(["ice-wall-1"]);
  });

  it("control: declining leaves Capybara installed and Ice Wall rezzed", () => {
    const open = bypassed();
    const decline = open.pendingChoice!.options.find((o) =>
      o.id.includes("decline"),
    )!;
    const s = act(open, { type: "choose_option", optionId: decline.id });
    expect(s.cards["capybara-1"]?.zone).toBe("runner:installed");
    expect(s.runner.installed).toContain("capybara-1");
    expect(s.removedFromGame).not.toContain("capybara-1");
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
    expect(s.servers.hq!.ice).toEqual(["ice-wall-1"]);
  });
});
