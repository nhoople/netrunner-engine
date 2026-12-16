/**
 * TL-rulings batch a, items 2-4: who may prevent damage, and when.
 *
 * CR 9.2.9d: "During an interrupt window, the player with priority has the
 * option to trigger an interrupt ability they control that is relevant to
 * the imminent effect." CR 9.9.3: "In order to trigger an interrupt, it must
 * be relevant to an imminent instruction." CR 9.9.5: "To prevent or avoid
 * an effect is to stop that effect from happening." A prevention is an
 * interrupt ability; with none, nothing prevents the damage.
 *
 * CR 9.3.2b: trigger conditions begin "with ordinal phrases such as 'the
 * first time'". CR 9.9.5a: an ability that looks for "an ordinal instance
 * of an effect that 'would' take place ... look[s] for the appropriate
 * number of times that effect becomes imminent".
 *
 * Edge of World: "When the Runner accesses this asset while it is installed,
 * you may pay 3[credit]. If you do, do 1 core damage for each piece of ice
 * protecting this server."
 * Feedback Filter: "[interrupt] → [trash]: Prevent up to 2 core damage."
 * No One Home: "[interrupt] → The first time each turn you would take tags
 * or suffer net damage, you may trash this resource to have the Corp
 * trace[0]. If unsuccessful, prevent all tags or all net damage."
 * Account Siphon: "Run HQ. If successful, instead of breaching HQ, you may
 * force the Corp to lose up to 5[credit], then you gain 2[credit] for each
 * credit lost and take 2 tags."
 * Shock!: "When the Runner accesses this asset, do 1 net damage."
 * Recon Drone: "[interrupt] → X[credit], [trash]: Prevent X damage from a
 * card you are accessing."
 * Project Junebug: "If you pay 1[credit] when the Runner accesses Project
 * Junebug, do 2 net damage for each advancement token on Project Junebug."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { snapshot, expectStateDelta } from "../../effects/kind-coverage.js";

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * Edge of World in a remote protected by one unrezzed Ice Wall; the Runner
 * runs it, accesses Edge of World, and the Corp pays 3 for 1 core damage.
 * With `feedbackFilter`, the Runner has installed Feedback Filter first.
 */
function edgeOfWorldPaid(feedbackFilter: boolean): GameState {
  let s = newGame({
    hq: ["edge-of-world", "ice-wall"],
    grip: ["feedback-filter", "sure-gamble"],
  });
  s = corpInstall(s, "edge-of-world-1", "new");
  s = corpInstall(s, "ice-wall-1", { ice: "remote-1" });
  s = toRunnerAction(s);
  if (feedbackFilter) s = runnerInstall(s, "feedback-filter-1");
  s = startRun(s, "remote-1", "breach", null);
  s = step(s, { type: "access_card", cardId: "edge-of-world-1" });
  expect(s.pendingChoice?.sourceId).toBe("edge-of-world-1");
  return step(s, { type: "choose_option", optionId: "pay" });
}

describe("Edge of World's core damage: prevention needs a prevention ability (CR 9.2.9d, 9.9.3)", () => {
  // TL-rulings finding: with no prevention card the Runner is offered prevent_damage, and taking it stops Edge of World's core damage, CR 9.2.9d, 9.9.3
  it.skip("with no prevention card installed, the Runner is not offered to prevent the core damage and cannot prevent it (CR 9.2.9d, 9.9.3, 9.9.5; filed, cut C)", () => {
    const s = edgeOfWorldPaid(false);
    expect(s.runner.installed).toEqual([]);
    expect(
      legalActions(s).filter((a) => a.type === "prevent_damage"),
      "no prevent_damage is listed",
    ).toEqual([]);
    expect(
      applyAction(s, { type: "prevent_damage", amount: 1 }).ok,
      "a prevent_damage with no ability is refused",
    ).toBe(false);
  });

  it("control: with Feedback Filter installed, the Runner may trash it to prevent the core damage (CR 9.2.9d)", () => {
    let s = edgeOfWorldPaid(true);
    const before = snapshot(s);
    const filter = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "feedback-filter-1",
    );
    expect(filter, "Feedback Filter's ability is offered").toBeDefined();
    s = step(s, filter!);
    // Play on past the (now empty) damage to the next access step.
    for (let i = 0; i < 5 && s.timingKey !== "access.midAccess"; i++) {
      const next =
        legalActions(s).find((a) => a.type === "accept_damage") ??
        legalActions(s).find((a) => a.type === "pass_window");
      if (!next) break;
      s = step(s, next);
    }
    expect(s.runner.coreDamage).toBe(0);
    expect(s.runner.hand).toEqual(before.runner.hand);
    expect(s.runner.discardPile).toContain("feedback-filter-1");
  });
});

/** Shock! installed in a remote; No One Home installed on the Runner's turn. */
function noOneHomeBoard(): GameState {
  let s = newGame({
    hq: ["shock"],
    grip: ["no-one-home", "account-siphon", "sure-gamble"],
  });
  s = corpInstall(s, "shock-1", "new");
  s = toRunnerAction(s);
  return runnerInstall(s, "no-one-home-1");
}

/** Run the remote, access Shock!, and stop where its net damage is imminent. */
function accessShock(s: GameState): GameState {
  s = startRun(s, "remote-1", "breach", null);
  return step(s, { type: "access_card", cardId: "shock-1" });
}

const noOneHomeOffered = (s: GameState) =>
  legalActions(s).some(
    (a) => a.type === "use_paid_ability" && a.cardId === "no-one-home-1",
  );

describe("No One Home: the first time each turn the Runner would take tags or suffer net damage (CR 9.3.2b, 9.9.5a)", () => {
  it("after the Runner took Account Siphon's 2 tags this turn, No One Home is not offered on Shock!'s net damage later that turn (CR 9.9.5a)", () => {
    let s = noOneHomeBoard();
    s = act(s, {
      type: "play_event",
      cardId: "account-siphon-1",
      serverId: "hq",
    });
    // Walk the run to its success, where Account Siphon's choice opens.
    for (let i = 0; i < 30 && !s.pendingTags; i++) {
      const choice = s.pendingChoice;
      if (choice) {
        // Account Siphon's replacement of the breach, and 0 credits lost:
        // the 2 tags follow either way.
        const option =
          choice.options.find((o) => o.id === "siphon:0") ??
          choice.options.find((o) => o.id.startsWith("trigger:")) ??
          choice.options.find((o) => o.id === "breach");
        s = step(s, { type: "choose_option", optionId: option!.id });
        continue;
      }
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      s = step(s, next!);
    }
    // The 2 tags are imminent: No One Home may be used on them; the Runner
    // takes them instead.
    expect(noOneHomeOffered(s), "No One Home is offered on the tags").toBe(
      true,
    );
    s = act(s, { type: "accept_tags" });
    expect(s.runner.tags).toBe(2);
    expect(s.runner.installed).toContain("no-one-home-1");

    const before = snapshot(s);
    s = accessShock(s);
    expect(noOneHomeOffered(s), "No One Home is not offered").toBe(false);
    // The net damage was not prevented: 1 card left the grip.
    while (legalActions(s).some((a) => a.type === "accept_damage")) {
      s = step(s, { type: "accept_damage" });
    }
    expectStateDelta(before, s, { "runner.hand.length": -1 });
  });

  it("control: with no tags taken this turn, No One Home is offered on Shock!'s net damage (CR 9.9.5a)", () => {
    const s = accessShock(noOneHomeBoard());
    expect(noOneHomeOffered(s), "No One Home is offered").toBe(true);
  });
});

describe("Recon Drone on Project Junebug's net damage while it is accessed", () => {
  it("the Runner pays 2 and trashes Recon Drone to prevent the 2 net damage from the Project Junebug they are accessing (Recon Drone's printed text; CR 9.9.5)", () => {
    let s = newGame({
      hq: ["project-junebug"],
      grip: ["recon-drone", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "project-junebug-1", "new");
    s = advance(s, "project-junebug-1");
    s = toRunnerAction(s);
    s = runnerInstall(s, "recon-drone-1");
    s = startRun(s, "remote-1", "breach", null);
    s = step(s, { type: "access_card", cardId: "project-junebug-1" });
    expect(s.pendingChoice?.sourceId).toBe("project-junebug-1");
    s = step(s, { type: "choose_option", optionId: "pay" });

    const before = snapshot(s);
    const drone: Action = {
      type: "use_paid_ability",
      cardId: "recon-drone-1",
      abilityId: "recon-drone-prevent",
      costX: 2,
    };
    expect(
      legalActions(s).some(
        (a) => a.type === "use_paid_ability" && a.cardId === "recon-drone-1",
      ),
      "Recon Drone's ability is offered",
    ).toBe(true);
    s = step(s, drone);
    for (let i = 0; i < 5 && s.timingKey !== "access.midAccess"; i++) {
      const next =
        legalActions(s).find((a) => a.type === "accept_damage") ??
        legalActions(s).find((a) => a.type === "pass_window");
      if (!next) break;
      s = step(s, next);
    }
    expectStateDelta(before, s, { "runner.credits": -2 });
    expect(s.runner.hand).toEqual(before.runner.hand);
    expect(s.runner.discardPile).toEqual(["recon-drone-1"]);
  });
});
