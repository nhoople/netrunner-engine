/**
 * TL-backfill-6: Runner cards whose printed text sets a choice or a limit
 * on an install. Written from the CR and the printed text only.
 *
 * - Rabbit Hole: "+1[link]. When Rabbit Hole is installed, you may search
 *   your stack for another copy of Rabbit Hole and install it by paying its
 *   install cost. Shuffle your stack." (install cost 2)
 * - CR 9.6.9c: "Even if triggering the ability is mandatory, its controller
 *   may still decline any optional constituent effects that arise during its
 *   resolution."
 * - CR 8.7.2e: "If a player is searching a deck for one or more cards with
 *   specified criteria, they may choose to fail to find anything, even if one
 *   or more cards matching the criteria exist in that deck."
 * - CR 8.7.2b: "When a search is followed by an install instruction referring
 *   to the found card(s), then the player must be able to install the card(s)
 *   they find." Example: "They also cannot find a program, hardware, or
 *   resource that they cannot afford to install."
 * - CR 8.5.16f: "Any 'When installed...' abilities that apply to the
 *   installation meet their trigger conditions, including those on the
 *   installed card."
 * - Autoscripter: "The first time you install a program from your grip during
 *   your turn, gain [click]."
 * - Test Run: "Search either your stack or your heap for 1 program. Install
 *   that program, ignoring all costs."
 * - Savoir-faire: "You cannot use Savoir-faire more than once each turn.
 *   2[credit]: Install a program from your grip, paying the install cost."
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  play,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { must } from "../../rulings/rulings-helpers.js";

/**
 * Every state reached from `s` by answering each open choice every way it can
 * be answered, down to the states with no choice open.
 */
function everyOutcome(s: GameState, depth = 0): GameState[] {
  if (!s.pendingChoice) return [s];
  if (depth > 8) throw new Error("everyOutcome: too many nested choices");
  return s.pendingChoice.options.flatMap((o) =>
    everyOutcome(must(s, { type: "choose_option", optionId: o.id }), depth + 1),
  );
}

/** Rabbit Hole in the grip and two more copies in the stack, at the Runner's first action. */
function rabbitHoleBoard(credits: number): GameState {
  const s = toRunnerAction(
    newGame({
      grip: ["rabbit-hole"],
      stack: ["rabbit-hole", "rabbit-hole"],
    }),
  );
  // The Runner's credits: how they got there is not under test.
  s.runner.credits = credits;
  return s;
}

const copies = ["rabbit-hole-2", "rabbit-hole-3"];

describe("Rabbit Hole's search of the stack is the Runner's option (CR 9.6.9c, 8.7.2e)", () => {
  it("the Runner may install Rabbit Hole and not install another copy: both copies stay in the stack and only 2 credits are paid", () => {
    const s = runnerInstall(rabbitHoleBoard(20), "rabbit-hole-1");
    const declined = everyOutcome(s).filter(
      (x) => !copies.some((c) => x.runner.installed.includes(c)),
    );
    expect(declined.length).toBeGreaterThan(0);
    for (const x of declined) {
      const view = engineIdView(x, "runner");
      expect(view.self.installed).toContain("rabbit-hole-1");
      expect(view.self.credits).toBe(18);
      expect(view.self.link).toBe(1);
      expect(view.self.deckCount).toBe(s.runner.deck.length);
    }
  });

  it("(control) the Runner may find another copy: it is installed from the stack by paying its install cost of 2, and gives its own +1 link", () => {
    const s = runnerInstall(rabbitHoleBoard(20), "rabbit-hole-1");
    const found = everyOutcome(s).filter(
      (x) =>
        x.runner.installed.includes("rabbit-hole-2") &&
        !x.runner.installed.includes("rabbit-hole-3"),
    );
    expect(found.length).toBeGreaterThan(0);
    for (const x of found) {
      const view = engineIdView(x, "runner");
      expect(view.self.credits).toBe(16);
      expect(view.self.link).toBe(2);
      expect(view.self.deckCount).toBe(s.runner.deck.length - 1);
    }
  });

  it("the copy found and installed has its own 'when installed' ability: the Runner may go on to install the third copy, paying 2 more (CR 8.5.16f)", () => {
    const s = runnerInstall(rabbitHoleBoard(20), "rabbit-hole-1");
    const all = everyOutcome(s).filter((x) =>
      copies.every((c) => x.runner.installed.includes(c)),
    );
    expect(all.length).toBeGreaterThan(0);
    for (const x of all) {
      const view = engineIdView(x, "runner");
      expect(view.self.credits).toBe(14);
      expect(view.self.link).toBe(3);
    }
  });
});

describe("Rabbit Hole cannot find a copy the Runner cannot afford to install (CR 8.7.2b)", () => {
  it("with 2 credits, after paying for the first Rabbit Hole no answer to its ability installs another copy", () => {
    const s = runnerInstall(rabbitHoleBoard(2), "rabbit-hole-1");
    expect(s.runner.credits).toBe(0);
    for (const x of everyOutcome(s)) {
      const view = engineIdView(x, "runner");
      expect(view.self.installed).not.toContain("rabbit-hole-2");
      expect(view.self.installed).not.toContain("rabbit-hole-3");
      expect(view.self.credits).toBe(0);
    }
  });
});

/** Autoscripter installed (the Runner's first click this turn), no program installed yet this turn. */
function autoscripterBoard(grip: readonly string[], stack: string[] = []) {
  let s = toRunnerAction(newGame({ grip: ["autoscripter", ...grip], stack }));
  // Credits to install: not under test.
  s.runner.credits = 30;
  s = runnerInstall(s, "autoscripter-1");
  return s;
}

describe("Autoscripter gains a click the first time a program is installed from the grip during the Runner's turn", () => {
  it("(control) the first program installed from the grip on the Runner's turn gains a click: the install's click is given back", () => {
    const s = autoscripterBoard(["corroder"]);
    const clicks = s.runner.clicks;
    const after = runnerInstall(s, "corroder-1");
    expect(engineIdView(after, "runner").self.clicks).toBe(clicks);
  });

  it("a second program installed from the grip in the same turn gains no click", () => {
    let s = autoscripterBoard(["corroder", "gordian-blade"]);
    s = runnerInstall(s, "corroder-1");
    const clicks = s.runner.clicks;
    s = runnerInstall(s, "gordian-blade-1");
    expect(engineIdView(s, "runner").self.clicks).toBe(clicks - 1);
  });

  it("a program Test Run installs from the stack is not installed from the grip: no click; the first program from the grip after it still gains one", () => {
    let s = autoscripterBoard(["test-run", "gordian-blade"], ["datasucker"]);
    const clicks = s.runner.clicks;
    s = play(s, "test-run-1");
    // Answer Test Run's search: the stack, and in it Datasucker.
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      const option =
        s.pendingChoice.options.find((o) => o.id.includes("datasucker-1")) ??
        s.pendingChoice.options.find((o) => o.id.includes("stack"));
      if (!option) throw new Error("Test Run offered no stack search");
      s = act(s, { type: "choose_option", optionId: option.id });
    }
    expect(s.runner.installed).toContain("datasucker-1");
    // Test Run's own click only: the install from the stack gave none.
    expect(engineIdView(s, "runner").self.clicks).toBe(clicks - 1);

    s = runnerInstall(s, "gordian-blade-1");
    expect(engineIdView(s, "runner").self.clicks).toBe(clicks - 1);
  });

  it("a program installed from the grip during the Corp's turn (Savoir-faire) gains no click", () => {
    let s = autoscripterBoard(["savoir-faire", "corroder"]);
    s = runnerInstall(s, "savoir-faire-1");
    s = toCorpAction(endTurn(s));
    s = act(s, { type: "basic_gain_credit" });
    const clicks = s.runner.clicks;
    s = act(s, {
      type: "use_paid_ability",
      cardId: "savoir-faire-1",
      abilityId: "savoir-faire-install",
    });
    // Choose Corroder; trash no program first (CR 8.5.6c: "may").
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      const option =
        s.pendingChoice.options.find((o) => o.id.includes("corroder-1")) ??
        s.pendingChoice.options.find((o) => o.id === "choose-cards-done");
      if (!option) throw new Error("Savoir-faire offered no Corroder");
      s = act(s, { type: "choose_option", optionId: option.id });
    }
    expect(s.activeSide).toBe("corp");
    expect(engineIdView(s, "runner").self.installed).toContain("corroder-1");
    expect(engineIdView(s, "runner").self.clicks).toBe(clicks);
  });
});
