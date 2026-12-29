/**
 * Backstitching's printed ability is met as the Runner encounters the ice, at
 * the same time as Tollbooth's "when the Runner encounters this ice". The
 * Runner is the active player and answers first (CR 9.2.8b), and an encounter
 * that was bypassed is over before Tollbooth's ability resolves (CR 9.2.8f).
 *
 * The card data still models Backstitching as a paid ability, so these tests
 * give the installed copy the conditional ability it prints (a row for cut C).
 */
import { describe, expect, it } from "vitest";
import type { Effect } from "../../../src/effects/ir/effect.js";
import type { GameState } from "../../../src/state/types.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
} from "../../helpers/game.js";
import { walk } from "../../helpers/walk.js";

const BACKSTITCHING = "backstitching-1";
const TOLLBOOTH = "tollbooth-1";

const NOTHING: Effect = {
  op: "do",
  action: { kind: "gain_credits", side: "runner", amount: 0 },
};
const OFFER: Effect = {
  op: "choose",
  chooser: "runner",
  options: [
    {
      id: "bypass",
      label: "Trash Backstitching to bypass the ice",
      effect: {
        op: "seq",
        effects: [
          { op: "do", action: { kind: "trash_self" } },
          { op: "do", action: { kind: "bypass_ice" } },
        ],
      },
    },
    { id: "decline", label: "Do not use it", effect: NOTHING },
  ],
};

/** A run on HQ, stopped where the Runner is asked as Tollbooth is encountered. */
function asked(): GameState {
  let s = newGame({
    hq: ["tollbooth", "hedge-fund", "hedge-fund"],
    grip: ["backstitching"],
    rd: Array<string>(8).fill("hedge-fund"),
    stack: Array<string>(5).fill("sure-gamble"),
  });
  s = corpInstall(s, TOLLBOOTH, { ice: "hq" });
  s = runnerInstall(endTurn(s), BACKSTITCHING);
  const card = s.cards[BACKSTITCHING]!;
  card.paidAbilities = [];
  card.abilities = [];
  card.onEncounterAnyIceOncePerTurn = OFFER;
  s.runner.credits = 5;
  s.corp.credits = 20;
  return walk(
    act(s, { type: "basic_run", serverId: "hq" }),
    (now) => !now.run || now.pendingChoice?.sourceId === BACKSTITCHING,
    { rez: [TOLLBOOTH] },
  );
}

describe("the Runner's offer as an encounter begins comes before the ice's own ability (CR 9.2.8b)", () => {
  it("is asked before Tollbooth takes any credits", () => {
    const s = asked();
    expect(s.pendingChoice?.sourceId).toBe(BACKSTITCHING);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.runner.credits).toBe(5);
  });

  it("bypassing Tollbooth pays nothing and the run goes on (CR 9.2.8f)", () => {
    const s = act(asked(), { type: "choose_option", optionId: "bypass" });
    const passed = walk(s, (now) => now.run?.phase !== "encounter_ice");
    expect(passed.run?.attackedServerId).toBe("hq");
    expect(passed.runner.credits).toBe(5);
    expect(passed.cards[BACKSTITCHING]!.zone).toBe("runner:heap");
  });

  it("declining it lets Tollbooth take its 3 credits, once", () => {
    const s = act(asked(), { type: "choose_option", optionId: "decline" });
    const window = walk(
      s,
      (now) => !now.run || now.timingKey === "run.encounterPaw",
    );
    expect(window.timingKey).toBe("run.encounterPaw");
    expect(window.runner.credits).toBe(2);
    expect(walk(window, (now) => !now.run).runner.credits).toBe(2);
  });
});
