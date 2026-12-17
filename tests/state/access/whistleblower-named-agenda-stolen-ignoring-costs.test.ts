/**
 * Whistleblower: the Runner trashes it to name a card; accessing an agenda
 * with that name steals it ignoring all costs. Written from the CR and the
 * printed text alone.
 *
 * Whistleblower: "Whenever you make a successful run, you may trash this
 * resource to choose a card name. The next time this run you access an
 * agenda with the chosen name, steal it, ignoring all costs. (You are no
 * longer accessing it.)"
 * Ikawah Project: "As an additional cost to steal Ikawah Project, the
 * Runner must spend [click] and 2[credit]."
 *
 * - CR 1.14.5: the Runner controls Whistleblower and makes its choice.
 * - CR 1.17.3d: "The Runner cannot decline to steal an agenda they access,
 *   unless there is an additional cost to steal that agenda and the Runner
 *   cannot or does not wish to pay it."
 * - CR 1.19.1: the trashed resource goes to the heap.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";

/**
 * Corp turn 1 draws Hedge Fund, leaving Ikawah Project on top of R&D.
 * Runner turn 1: Whistleblower installed and a successful run on R&D;
 * returns at Whistleblower's choice.
 */
function atChoice(): GameState {
  let s = newGame({
    rd: ["hedge-fund", "ikawah-project"],
    grip: ["whistleblower"],
  });
  s = endTurn(s);
  s = runnerInstall(s, "whistleblower-1");
  s = act(s, { type: "basic_run", serverId: "rd" });
  s = drive(s, () => false);
  expect(s.corp.deck[0]).toBe("ikawah-project-1");
  return s;
}

function name(s: GameState, title: string): GameState {
  const option = s.pendingChoice?.options.find(
    (o) => o.label.includes(title) || o.id.endsWith(title),
  );
  expect(option, `an option naming ${title}`).toBeDefined();
  return act(s, { type: "choose_option", optionId: option!.id });
}

function accessIkawah(s: GameState): GameState {
  return act(s, { type: "access_card", cardId: "ikawah-project-1" });
}

describe("Whistleblower: the named agenda is stolen ignoring all costs (CR 1.14.5, 1.17.3d)", () => {
  it("on a successful run the Runner may trash Whistleblower to name a card, Ikawah Project among them (CR 1.14.5)", () => {
    const s = atChoice();
    expect(s.pendingChoice?.chooser).toBe("runner");
    const labels = s.pendingChoice!.options.map((o) => o.label);
    expect(labels.some((l) => l.includes("Ikawah Project"))).toBe(true);
    expect(s.pendingChoice!.options.some((o) => o.id.includes("decline"))).toBe(
      true,
    );
  });

  it("naming Ikawah Project: it is stolen with no click and no credits spent, and Whistleblower is in the heap (CR 1.17.3d, 1.19.1)", () => {
    const open = atChoice();
    let s = name(open, "Ikawah Project");
    expect(s.cards["whistleblower-1"]?.zone).toBe("runner:heap");
    s = passRun(s);
    expect(s.run).toBeNull();
    expect(s.runner.scoreArea).toEqual(["ikawah-project-1"]);
    expect(s.runner.credits).toBe(open.runner.credits);
    expect(s.runner.clicks).toBe(open.runner.clicks);
  });

  it.skip("naming Ikawah Project: once accessed it is stolen, and the Runner may not decline (CR 1.17.3d; filed, area 11)", () => {
    let s = name(atChoice(), "Ikawah Project");
    s = accessIkawah(s);
    const legal = legalActions(s);
    expect(legal.some((a) => a.type === "finish_access")).toBe(false);
    if (!s.runner.scoreArea.includes("ikawah-project-1")) {
      s = act(s, { type: "steal_agenda", cardId: "ikawah-project-1" });
    }
    expect(s.runner.scoreArea).toEqual(["ikawah-project-1"]);
  });

  it("control: naming another title, Ikawah Project's steal cost is paid: a click and 2 credits, and the Runner may decline (CR 1.17.3d)", () => {
    const open = atChoice();
    let s = name(open, "Hostile Takeover");
    s = accessIkawah(s);
    const legal = legalActions(s);
    expect(legal.some((a) => a.type === "finish_access")).toBe(true);
    s = act(s, { type: "steal_agenda", cardId: "ikawah-project-1" });
    expect(s.runner.scoreArea).toEqual(["ikawah-project-1"]);
    expect(s.runner.credits).toBe(open.runner.credits - 2);
    expect(s.runner.clicks).toBe(open.runner.clicks - 1);
  });
});
