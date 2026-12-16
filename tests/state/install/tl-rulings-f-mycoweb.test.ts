/**
 * TL-rulings batch f: Mycoweb's "install 1 piece of ice from Archives",
 * seen in TL-backfill-6 (engine #1229, #1230) and not tested. Expected
 * values come from the CR (v26.03) and the printed card text only.
 */
import { describe, expect, it } from "vitest";
import { corpInstall, endTurn, newGame, startRun } from "../../helpers/game.js";
import { applyAction, getPublicView } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

function choiceIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/**
 * Mycoweb on HQ. On the Corp's second turn the mandatory draw brings Ice
 * Wall (corp-ice-1, top of R&D) into HQ and the discard to hand size puts
 * it in Archives. The Runner then encounters Mycoweb and its first
 * subroutine resolves, up to the target choice.
 */
function mycowebTargetChoice(): GameState {
  let s = newGame({
    hq: ["mycoweb", "hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
  });
  s.corp.credits = 20; // pool for the rez
  s = corpInstall(s, "mycoweb-1", { ice: "hq" });
  s = endTurn(s);
  s = endTurn(s);
  s = endTurn(s);
  expect(s.corp.discardPile).toEqual(["corp-ice-1"]);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["mycoweb-1"] });
  for (let i = 0; i < 6 && !s.pendingChoice; i++) {
    s = take(s, { type: "pass_window" });
  }
  return s;
}

describe("Mycoweb: choosing the ice in Archives does not move it; installing it moves it to the play area, then the destination is chosen (CR 1.15.2a, 8.5.16a, 8.5.16b)", () => {
  it("Ice Wall stays in Archives while the Corp chooses it", () => {
    const s = mycowebTargetChoice();
    expect(choiceIds(s)).toContain("choose-card:corp-ice-1");
    expect(s.cards["corp-ice-1"]!.zone).toBe("corp:archives");
    const corp = getPublicView(s, "corp").self;
    expect(corp.discardPile).toHaveLength(1);
    expect(corp.playArea).toHaveLength(0);
  });

  it("once chosen, Ice Wall is in the play area and not yet installed while the Corp chooses where to install it, then installs there", () => {
    let s = take(mycowebTargetChoice(), {
      type: "choose_option",
      optionId: "choose-card:corp-ice-1",
    });
    expect(choiceIds(s)).toContain("install-dest:rd");
    expect(s.cards["corp-ice-1"]!.zone).toBe("corp:play-area");
    const corp = getPublicView(s, "corp").self;
    expect(corp.discardPile).toHaveLength(0);
    expect(corp.playArea).toHaveLength(1);
    expect(s.servers.rd!.ice).toEqual([]);
    const credits = s.corp.credits;
    s = take(s, { type: "choose_option", optionId: "install-dest:rd" });
    expect(s.servers.rd!.ice).toEqual(["corp-ice-1"]);
    expect(s.cards["corp-ice-1"]!.rezzed).toBe(false);
    // "ignoring all costs": no credits for the install (R&D has no other ice).
    expect(s.corp.credits).toBe(credits);
  });
});
