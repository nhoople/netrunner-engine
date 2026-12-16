/**
 * TL-rulings batch g9, items G9-7, G9-8, G9-9 and G9-11: what the Runner may
 * do in the mid-access step (CR 7.1.4, 7.1.5, 7.2.2).
 *
 * CR 7.1.3: "An ability that meets its trigger condition when its source card
 * is accessed is active even while the source card is inactive."
 * CR 9.1.8a: "Conditional abilities that meet their conditions when their
 * source card is accessed are active even while that card is inactive."
 * CR 7.1.4: "During each access, the Runner has 1 opportunity to use a
 * mid-access ability. This occurs after the reaction window at the beginning
 * of the access, and before the Runner steals an accessed agenda."
 * CR 7.1.5: "The Runner always has the ability "Access → Pay the trash cost
 * of the accessed card: Trash it." This is the basic trash ability."
 * CR 7.1.5a: "If a card does not have a trash cost, the Runner cannot pay its
 * trash cost".
 * CR 7.1.5b: "The Runner cannot trash or pay the trash cost of a card in the
 * Corp's discard pile, either with the basic trash ability or with other
 * mid-access abilities."
 * CR 7.1.5c: Mumbad Virtual Tour: "the Runner can use any mid-access ability
 * they have available that trashes the card, but they cannot decline to use a
 * mid-access ability or use one that would not trash the accessed card unless
 * they are unable to pay the cost of any ability that would trash it."
 * CR 7.1.2: the Corp may not look at a card accessed from R&D; a card the
 * Runner must reveal is shown to both players (CR 1.21.3).
 *
 * Shock!: "When the Runner accesses this asset, do 1 net damage." Trash cost 2.
 * Mumbad Virtual Tour: "When the Runner accesses this upgrade while it is
 * installed, they must trash it, if able." Trash cost 5.
 * Salsette Slums: "Access, once per turn → Pay the trash cost of the card you
 * are accessing: Remove that card from the game."
 * Imp: "When you install this program, place 2 virus counters on it. Access,
 * once per turn → Hosted virus counter: Trash the card you are accessing."
 * Gourmand: "Access → [trash]: Trash the non-agenda card you are accessing.
 * If you do, draw 1 card."
 * Cupellation: "Access → 1[credit]: Host the non-agenda card you are
 * accessing faceup on this program."
 * Chrysalis: "While the Runner is accessing this ice in R&D, they must reveal
 * it. When the Runner accesses this ice anywhere except in Archives, they
 * encounter it. [subroutine] Do 2 net damage." Trash cost 1.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/** `action` is not offered, and the engine refuses it. */
function expectRefused(s: GameState, action: Action, why: string): void {
  expect(legalActions(s), `${why}: not listed`).not.toContainEqual(action);
  expect(applyAction(s, action).ok, `${why}: refused`).toBe(false);
}

describe("Shock! accessed in Archives does its net damage, and cannot be trashed there (CR 9.1.8a, 7.1.3, 7.1.5b)", () => {
  it("G9-7: the Runner accessing Shock! in Archives takes 1 net damage and cannot pay to trash it", () => {
    let s = newGame({
      hq: ["shock", "pad-campaign"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "shock-1", "new");
    // Installing PAD Campaign in the same root, the Corp must trash Shock!
    // (CR 8.5.6a).
    s = corpInstall(s, "pad-campaign-1", { root: "remote-1" });
    s = act(s, { type: "choose_option", optionId: "cost-card:shock-1" });
    if (s.pendingChoice?.options.some((o) => o.id === "cost-card-done")) {
      s = act(s, { type: "choose_option", optionId: "cost-card-done" });
    }
    expect(s.cards["shock-1"]!.zone).toBe("corp:archives");
    s = startRun(s, "archives", "breach", null);
    const before = snapshot(s);
    s = act(s, { type: "access_card", cardId: "shock-1" });
    expectStateDelta(before, s, {
      "runner.hand.length": -1,
      "runner.discardPile.length": 1,
    });
    expectRefused(
      s,
      { type: "trash_accessed", cardId: "shock-1" },
      "the basic trash ability on a card in Archives",
    );
  });

  it("G9-7 control: accessed in a remote, Shock! may be trashed for 2", () => {
    let s = newGame({
      hq: ["shock"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "shock-1", "new");
    s = startRun(s, "remote-1", "breach", null);
    s = act(s, { type: "access_card", cardId: "shock-1" });
    const before = snapshot(s);
    s = act(s, { type: "trash_accessed", cardId: "shock-1" });
    expectStateDelta(before, s, {
      "runner.credits": -2,
      "cards.shock-1.zone": { to: "corp:archives" },
    });
  });
});

describe("Mumbad Virtual Tour must be trashed when the Runner can pay to trash it (CR 7.1.5c)", () => {
  /**
   * Mumbad Virtual Tour alone in a remote; the Runner installs Salsette
   * Slums, takes `creditClicks` credits and runs the remote, to its breach.
   */
  function tourBreach(creditClicks: number): GameState {
    let s = newGame({
      hq: ["mumbad-virtual-tour"],
      grip: ["salsette-slums", "sure-gamble"],
    });
    s = corpInstall(s, "mumbad-virtual-tour-1", "new");
    s = toRunnerAction(s);
    s = runnerInstall(s, "salsette-slums-1");
    for (let i = 0; i < creditClicks; i++) {
      s = act(s, { type: "basic_gain_credit" });
    }
    return startRun(s, "remote-1", "breach", null);
  }

  it("G9-8: with 5 credits, Salsette Slums and finishing without a trash are refused; the Tour is trashed for 5 and goes to Archives", () => {
    let s = tourBreach(2);
    expect(s.runner.credits).toBe(5);
    const before = snapshot(s);
    s = step(s, { type: "access_card", cardId: "mumbad-virtual-tour-1" });
    // While the Runner is still choosing a mid-access ability, only one that
    // trashes the Tour is allowed.
    if (s.run?.accessingCardId === "mumbad-virtual-tour-1") {
      expectRefused(
        s,
        {
          type: "access_rfg_paying_trash_cost",
          cardId: "mumbad-virtual-tour-1",
          slumsId: "salsette-slums-1",
        },
        "Salsette Slums removes the Tour from the game rather than trashing it",
      );
      expectRefused(
        s,
        { type: "finish_access" },
        "declining every mid-access ability",
      );
      s = step(s, { type: "trash_accessed", cardId: "mumbad-virtual-tour-1" });
    }
    expectStateDelta(before, s, {
      "runner.credits": -5,
      "cards.mumbad-virtual-tour-1.zone": { to: "corp:archives" },
    });
  });

  it("G9-8 control: with 4 credits, the Runner cannot pay to trash the Tour and may finish the access", () => {
    let s = tourBreach(1);
    expect(s.runner.credits).toBe(4);
    s = step(s, { type: "access_card", cardId: "mumbad-virtual-tour-1" });
    s = step(s, { type: "finish_access" });
    expect(s.cards["mumbad-virtual-tour-1"]!.zone).toBe("server:remote-1:root");
    expect(s.runner.credits).toBe(4);
  });
});

describe("Imp may trash an accessed agenda; Gourmand and Cupellation may not (CR 7.1.4, 7.2.2, 7.2.3)", () => {
  /**
   * Project Beale (or PAD Campaign) alone in a remote; the Runner installs
   * Imp, Gourmand and Cupellation and runs the remote, accessing it.
   */
  function accessWithPrograms(card: string): GameState {
    let s = newGame({
      hq: [card],
      grip: ["imp", "gourmand", "cupellation", "sure-gamble"],
    });
    s = corpInstall(s, `${card}-1`, "new");
    s = toRunnerAction(s);
    s = runnerInstall(s, "imp-1");
    s = runnerInstall(s, "gourmand-1");
    s = runnerInstall(s, "cupellation-1");
    expect(s.cards["imp-1"]!.virusCounters).toBe(2);
    s = startRun(s, "remote-1", "breach", null);
    return act(s, { type: "access_card", cardId: `${card}-1` });
  }

  it("G9-9: on the accessed agenda, Gourmand and Cupellation are refused; Imp trashes it, so it is not stolen", () => {
    let s = accessWithPrograms("project-beale");
    expectRefused(
      s,
      {
        type: "access_trash_self_non_agenda_draw",
        cardId: "project-beale-1",
        gourmandId: "gourmand-1",
      },
      "Gourmand trashes only a non-agenda card",
    );
    expectRefused(
      s,
      { type: "access_host_non_agenda_faceup", cardId: "project-beale-1" },
      "Cupellation hosts only a non-agenda card",
    );
    const before = snapshot(s);
    s = step(s, {
      type: "access_trash_with_virus",
      cardId: "project-beale-1",
    });
    expectStateDelta(before, s, {
      "cards.project-beale-1.zone": { to: "corp:archives" },
      "cards.imp-1.virusCounters": -1,
    });
    expect(s.runner.scoreArea).toEqual([]);
  });

  it("G9-9 control: on an accessed PAD Campaign, Gourmand and Cupellation are offered", () => {
    const s = accessWithPrograms("pad-campaign");
    const legal = legalActions(s);
    expect(legal).toContainEqual({
      type: "access_trash_self_non_agenda_draw",
      cardId: "pad-campaign-1",
      gourmandId: "gourmand-1",
    });
    expect(legal).toContainEqual({
      type: "access_host_non_agenda_faceup",
      cardId: "pad-campaign-1",
    });
  });
});

describe("Chrysalis accessed from R&D: the access goes on after the encounter it forces (CR 7.1.4, 7.1.5a, 7.1.2)", () => {
  it("G9-11: after the encounter, the Runner may pay 1 to trash Chrysalis, which goes to Archives; both seats see it revealed", () => {
    let s = newGame({
      // The first card is drawn at the Corp's turn 1; Chrysalis is then on top.
      rd: ["hedge-fund", "chrysalis"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = startRun(s, "rd", "breach", null);
    s = step(s, { type: "access_card", cardId: "chrysalis-1" });
    const trash: Action = { type: "trash_accessed", cardId: "chrysalis-1" };
    // Play through the encounter passively: no subroutine is broken, the
    // damage is taken, every window passed.
    for (let i = 0; i < 30; i++) {
      const legal = legalActions(s);
      if (legal.some((a) => a.type === "trash_accessed")) break;
      const choice = s.pendingChoice?.options[0];
      const next: Action | undefined = choice
        ? { type: "choose_option", optionId: choice.id }
        : (legal.find((a) => a.type === "accept_damage") ??
          legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "pass_window"));
      if (!next) break;
      s = step(s, next);
    }
    expect(s.run, "the run goes on after the encounter").not.toBeNull();
    expect(legalActions(s), "the basic trash is offered").toContainEqual(trash);
    for (const seat of ["corp", "runner"] as const) {
      const titles = engineIdView(s, seat).reveals.flatMap((r) =>
        r.cards.map((c) => c.title),
      );
      expect(titles, `${seat} sees Chrysalis revealed`).toContain("Chrysalis");
    }
    const before = snapshot(s);
    s = step(s, trash);
    expectStateDelta(before, s, {
      "runner.credits": -1,
      "cards.chrysalis-1.zone": { to: "corp:archives" },
    });
  });
});
