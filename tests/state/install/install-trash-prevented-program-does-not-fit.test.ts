/**
 * When the trash a program install needs to fit is prevented, the program
 * cannot be installed: Mutual Favor's program goes to the grip, and a basic
 * install leaves it in the grip. Expected values come from the rules and
 * the printed text only:
 *
 * - CR 3.9.3b: "When the Runner installs a program that would increase the
 *   total memory cost of installed programs over their memory limit, they
 *   must trash one or more installed programs such that the total memory
 *   cost of installed programs including the new program will not exceed
 *   their memory limit."
 * - CR 8.5.6c: "They must do so if installing the new program would exceed
 *   their memory limit."; CR 8.5.16c: "Trash like cards as described in
 *   section 8.5.6."
 * - CR 9.9.5: "To prevent or avoid an effect is to stop that effect from
 *   happening."
 * - Sacrificial Construct: "[trash]: Prevent a player from trashing 1
 *   installed program or piece of hardware." (an interrupt)
 * - Mutual Favor: "Search your stack for 1 icebreaker and reveal it. ...
 *   If you made a successful run this turn, you may install that program.
 *   If you do not, add it to your grip."
 * - Origami and Gordian Blade take 1 MU each, so four of them fill the
 *   Runner's 4 MU; Corroder takes 1 MU and costs 2.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const FULL_RIG = ["origami-1", "origami-2", "origami-3", "gordian-blade-1"];

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

/**
 * The Runner's second turn: 4 MU of programs installed on the first, and
 * Sacrificial Construct installed with this turn's first click.
 */
function fullRigWithConstruct(last: string): GameState {
  let s = newGame({
    grip: [
      "origami",
      "origami",
      "origami",
      "gordian-blade",
      "sacrificial-construct",
      last,
    ],
    stack: ["sure-gamble", "corroder", "sure-gamble"],
  });
  s = toRunnerAction(s);
  // Credits for the setup installs: how the Runner got them is not what
  // the test is about.
  s.runner.credits = 10;
  for (const id of FULL_RIG) s = toRunnerAction(runnerInstall(s, id));
  s = toRunnerAction(endTurn(s));
  s = toRunnerAction(runnerInstall(s, "sacrificial-construct-1"));
  expect(s.runner.memoryLimit).toBe(4);
  expect(s.runner.installed).toEqual(
    expect.arrayContaining([...FULL_RIG, "sacrificial-construct-1"]),
  );
  return s;
}

/** At the forced trash-first choice: trash Origami alone and stop. */
function trashOneOrigami(s: GameState, prefix: string, done: string) {
  // CR 3.9.3b: one program must go, so stopping is not offered yet.
  expect(s.pendingChoice?.chooser).toBe("runner");
  expect(anyOrder(s.pendingChoice!.options.map((o) => o.id))).toEqual(
    anyOrder(FULL_RIG.map((id) => `${prefix}${id}`)),
  );
  s = choose(s, `${prefix}origami-1`);
  return choose(s, done);
}

/** In the trash's interrupt window, Sacrificial Construct prevents it. */
function preventWithConstruct(s: GameState): GameState {
  expect(
    legalActions(s).some(
      (a) =>
        a.type === "use_paid_ability" &&
        a.cardId === "sacrificial-construct-1" &&
        a.abilityId === "sacrificial-prevent-trash",
    ),
    "Sacrificial Construct may prevent the trash",
  ).toBe(true);
  return act(s, {
    type: "use_paid_ability",
    cardId: "sacrificial-construct-1",
    abilityId: "sacrificial-prevent-trash",
  });
}

describe("A prevented trash leaves the program unable to fit, so it is not installed (CR 3.9.3b, 8.5.6c, 8.5.16c, 9.9)", () => {
  it("Mutual Favor: Corroder goes to the grip, unpaid, and every Origami stays installed (CR 3.9.3b, 9.9.5)", () => {
    let s = fullRigWithConstruct("mutual-favor");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = toRunnerAction(passRun(s));
    const before = snapshot(s);
    s = play(s, "mutual-favor-1");
    s = choose(s, "search-find:corroder-1");
    s = choose(s, "install:corroder-1");
    s = trashOneOrigami(s, "choose-card:", "choose-cards-done");
    s = preventWithConstruct(s);

    expect(s.cards["sacrificial-construct-1"]!.zone).toBe("runner:heap");
    expect(s.runner.discardPile).toContain("sacrificial-construct-1");
    for (const id of FULL_RIG) {
      expect(s.cards[id]!.zone, id).toBe("runner:installed");
    }
    expect(s.runner.discardPile).not.toContain("origami-1");
    expect(s.runner.installed).not.toContain("corroder-1");
    expect(s.cards["corroder-1"]!.zone).toBe("runner:grip");
    expect(s.runner.hand).toContain("corroder-1");
    expect(s.runner.deck).not.toContain("corroder-1");
    // Mutual Favor costs 0 and Corroder's 2 is never paid; the event's
    // click is spent.
    expect(s.runner.credits).toBe(before.runner.credits);
    expectStateDelta(before, s, { "runner.clicks": -1 });
  });

  it("control: a basic install of Corroder leaves it in the grip, spends the click but no credits, and the Runner acts on (CR 3.9.3b, 5.2.2a)", () => {
    let s = fullRigWithConstruct("corroder");
    const before = snapshot(s);
    s = act(s, {
      type: "basic_install",
      cardId: "corroder-1",
      destination: { kind: "installed" },
    });
    s = trashOneOrigami(s, "cost-card:", "cost-card-done");
    s = preventWithConstruct(s);

    expect(s.cards["sacrificial-construct-1"]!.zone).toBe("runner:heap");
    for (const id of FULL_RIG) {
      expect(s.cards[id]!.zone, id).toBe("runner:installed");
    }
    expect(s.runner.installed).not.toContain("corroder-1");
    expect(s.cards["corroder-1"]!.zone).toBe("runner:grip");
    expect(s.runner.credits).toBe(before.runner.credits);
    expectStateDelta(before, s, { "runner.clicks": -1 });

    // The action is over: the Runner takes their next action normally.
    s = toRunnerAction(s);
    expect(s.timingKey).toBe("runner.takeAction");
    const after = snapshot(s);
    s = act(s, { type: "basic_gain_credit" });
    expectStateDelta(after, s, { "runner.clicks": -1, "runner.credits": 1 });
  });
});
