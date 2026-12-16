/**
 * TL-rulings batch c: installs directed by Clone Chip, Muse and Eureka!,
 * and Bazaar's "from your grip".
 */
import { describe, expect, it } from "vitest";
import { applyAction } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  endTurn,
  newGame,
  play,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { must, pick } from "../../rulings/rulings-helpers.js";

describe("Clone Chip with one program in the heap (CR 1.16.4b, 1.2.4)", () => {
  // Clone Chip: "[trash]: Install a program from your heap (paying the
  // install cost)." CR 1.16.4b: "If an effect directs a player to install
  // ... a card, they must pay the associated cost if able."
  /** Runner's turn 2, after one action: Clone Chip installed, `programs` in the heap. */
  function cloneChipReady(heapPrograms: number): GameState {
    let s = newGame({
      grip: [
        "clone-chip",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        ...Array<string>(heapPrograms).fill("datasucker"),
      ],
    });
    s = toRunnerAction(s);
    s = runnerInstall(s, "clone-chip-1");
    // The discard to hand size at the end of turn 1 puts the last cards
    // added, the Datasuckers, in the heap (CR 5.5.4c).
    s = toRunnerAction(endTurn(s));
    const heap = s.runner.discardPile.filter((id) =>
      id.startsWith("datasucker-"),
    );
    expect(heap).toHaveLength(heapPrograms);
    // Clone Chip's ability is used in the paid ability window after an
    // action (CR 9.5.2f).
    const r = applyAction(s, { type: "basic_gain_credit" });
    if (!r.ok) throw new Error(r.error);
    return r.state;
  }

  it("with a single program in the heap, using Clone Chip installs it, paying its cost, and Clone Chip goes to the heap", () => {
    const s = cloneChipReady(1);
    const after = must(s, {
      type: "use_paid_ability",
      cardId: "clone-chip-1",
      abilityId: "clone-chip-install",
    });
    // Either the install happened at once, or the one option is offered.
    const done = after.pendingChoice ? pick(after, "datasucker-1") : after;
    expect(done.runner.installed).toContain("datasucker-1");
    expect(done.runner.discardPile).toContain("clone-chip-1");
    // Datasucker's install cost is 1.
    expect(done.runner.credits).toBe(s.runner.credits - 1);
  });

  it("with two programs in the heap, the Runner chooses which one Clone Chip installs", () => {
    const s = must(cloneChipReady(2), {
      type: "use_paid_ability",
      cardId: "clone-chip-1",
      abilityId: "clone-chip-install",
    });
    const ids = (s.pendingChoice?.options ?? []).map((o) => o.id).join(" ");
    expect(ids).toContain("datasucker-1");
    expect(ids).toContain("datasucker-2");
  });
});

describe("Muse hosting a non-trojan program over the memory limit (CR 8.5.6c, 3.9.3b)", () => {
  // Muse: "When you install this program, search your stack, heap, or grip
  // for 1 non-daemon program. ... If that program is a trojan, install it
  // on a piece of ice. Otherwise, install it on this program." CR 8.5.6c:
  // "When installing a program, the Runner may first trash any number of
  // programs already installed. They must do so if installing the new
  // program would exceed their memory limit."
  function museWith(installedFirst: number): GameState {
    let s = newGame({
      grip: [
        ...Array<string>(installedFirst).fill("datasucker"),
        "muse",
        "datasucker",
      ],
    });
    s = toRunnerAction(s);
    const grip = [
      ...Array.from(
        { length: installedFirst },
        (_, i) => `datasucker-${i + 1}`,
      ),
      "muse-1",
      `datasucker-${installedFirst + 1}`,
    ];
    setZone(s, "runner:grip", grip);
    // Enough credits for every install: how they got there is not the test.
    s.runner.credits = 10;
    for (let i = 1; i <= installedFirst; i++) {
      s = runnerInstall(s, `datasucker-${i}`);
    }
    s = runnerInstall(s, "muse-1");
    expect(s.pendingChoice?.sourceId).toBe("muse-1");
    s = pick(s, "grip");
    return pick(s, `datasucker-${installedFirst + 1}`);
  }

  const muUsed = (s: GameState) =>
    s.runner.installed
      .map((id) => s.cards[id]!)
      .filter((c) => c.type === "program")
      .reduce((n, c) => n + (c.memoryCost ?? 0), 0);

  it("with 3 Datasuckers and Muse using all 4 MU, Muse's Datasucker is hosted on Muse after the Runner trashes 1 installed program", () => {
    let s = museWith(3);
    // Trash Datasucker 1 when asked, then finish the choice.
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      const ids = s.pendingChoice.options.map((o) => o.id);
      s = ids.includes("choose-cards-done")
        ? pick(s, "choose-cards-done")
        : pick(s, "datasucker-1");
    }
    expect(s.cards["datasucker-4"]!.hostId).toBe("muse-1");
    expect(s.runner.installed).toContain("datasucker-4");
    expect(s.runner.discardPile).toEqual(["datasucker-1"]);
    expect(muUsed(s)).toBeLessThanOrEqual(s.runner.memoryLimit);
  });

  it("control: with 2 Datasuckers and Muse, Muse's Datasucker fits the memory limit and nothing is trashed", () => {
    let s = museWith(2);
    // CR 8.5.6c: the Runner "may first trash any number of programs"; they
    // trash none.
    if (s.pendingChoice) s = pick(s, "choose-cards-done");
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["datasucker-3"]!.hostId).toBe("muse-1");
    expect(s.runner.discardPile).toEqual([]);
    expect(muUsed(s)).toBe(4);
  });
});

describe("Bazaar and an install from the stack (printed: 'install a piece of hardware from your grip')", () => {
  // Bazaar: "Whenever you install a piece of hardware from your grip, you
  // may install another copy of that hardware from your grip (paying all
  // costs)." Eureka!: "Reveal the top card of your stack. You may install
  // that card, lowering the install cost by 10[credit], if able;
  // otherwise, trash it."
  it("hardware Eureka! installs from the stack does not meet Bazaar's condition: no second copy is offered from the grip", () => {
    let s = newGame({
      grip: ["bazaar", "eureka", "akamatsu-mem-chip"],
      stack: ["akamatsu-mem-chip"],
    });
    s = toRunnerAction(s);
    // Enough credits for Bazaar and Eureka!: how they got there is not the test.
    s.runner.credits = 10;
    s = runnerInstall(s, "bazaar-1");
    s = play(s, "eureka-1");
    expect(s.pendingChoice?.sourceId).toBe("eureka-1");
    s = pick(s, "eureka-install");
    expect(s.runner.installed).toContain("akamatsu-mem-chip-2");
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.hand).toContain("akamatsu-mem-chip-1");
    expect(s.runner.installed).not.toContain("akamatsu-mem-chip-1");
  });

  it("control: hardware installed from the grip lets Bazaar offer the other copy from the grip", () => {
    let s = newGame({
      grip: ["bazaar", "akamatsu-mem-chip", "akamatsu-mem-chip"],
    });
    s = toRunnerAction(s);
    s = runnerInstall(s, "bazaar-1");
    s = runnerInstall(s, "akamatsu-mem-chip-1");
    expect(s.pendingChoice?.sourceId).toBe("bazaar-1");
    expect(s.pendingChoice?.options.map((o) => o.id).join(" ")).toContain(
      "akamatsu-mem-chip-2",
    );
  });
});
