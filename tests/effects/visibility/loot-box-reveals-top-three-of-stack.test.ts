/**
 * Loot Box: its second subroutine reveals the top 3 cards of the stack, the
 * Corp adds 1 of them to the grip and gains that card's play or install
 * cost, the Runner shuffles the stack and the ice is trashed (written from
 * the rules and the printed text alone).
 *
 * Loot Box: "[subroutine] End the run unless the Runner pays 2[credit]."
 * "[subroutine] Reveal the top 3 cards of the stack. Add 1 of those cards
 * to the grip and gain X[credit], where X is equal to that card's play or
 * install cost. The Runner shuffles the stack. Trash this ice."
 *
 * CR 1.21.3: "To reveal a card is to show its front face to all players,
 * then return it to its previous state." CR 10.2.2a: cards in the stack
 * are hidden information. CR 1.2.4: "as much of that instruction as
 * possible is carried out. Any parts of the instruction that are not
 * possible to carry out are ignored."
 *
 * Printed costs: Sure Gamble play 5, Corroder install 2, Easy Mark play 0.
 * The Runner pays 2 for the first subroutine so the run goes on to the
 * second.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, seedRng } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, corpInstall, newGame, startRun } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const STACK = [
  "sure-gamble-1",
  "corroder-1",
  "easy-mark-1",
  "dirty-laundry-1",
  "daily-casts-1",
];

/** The state after the second subroutine's reveal (see `paidFirstSubroutine`). */
function toSecondSubroutine(stack: readonly string[]): GameState {
  return paidFirstSubroutine(stack).after;
}

function lootReveals(s: GameState, seat: "corp" | "runner") {
  return getPublicView(s, seat).reveals.filter(
    (r) => r.sourceTitle === "Loot Box",
  );
}

function optionNaming(s: GameState, title: string): string {
  const matches = (s.pendingChoice?.options ?? []).filter((o) =>
    o.label.includes(title),
  );
  expect(matches, `one option names ${title}`).toHaveLength(1);
  return matches[0]!.id;
}

describe("Loot Box reveals the top 3 cards of the stack to both players and the Corp adds 1 to the grip (Loot Box, CR 1.21.3, 10.2.2a)", () => {
  it.skip("the 3 top cards are shown to both seats and the Corp is asked to add 1; adding Corroder gains the Corp 2, leaves 4 cards in the stack and trashes Loot Box (CR 1.21.3, 4.1.2b; filed, area 13)", () => {
    let s = toSecondSubroutine(STACK);

    for (const seat of ["corp", "runner"] as const) {
      const reveals = lootReveals(s, seat);
      expect(reveals).toHaveLength(1);
      expect(reveals[0]?.by).toBe("runner");
      expect(anyOrder(reveals[0]?.cards.map((c) => c.title) ?? [])).toEqual(
        anyOrder(["Sure Gamble", "Corroder", "Easy Mark"]),
      );
    }

    // Revealing does not move a card (CR 1.21.3): while the Corp chooses,
    // the 3 revealed cards are still in the stack, so both seats count 5.
    expect(getPublicView(s, "runner").self.deckCount).toBe(5);
    expect(getPublicView(s, "corp").opponent.deckCount).toBe(5);

    // The Corp, the ice's controller, chooses among exactly the 3 revealed cards.
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options).toHaveLength(3);
    for (const title of ["Sure Gamble", "Corroder", "Easy Mark"]) {
      optionNaming(s, title);
    }
    for (const title of ["Dirty Laundry", "Daily Casts"]) {
      expect(
        s.pendingChoice?.options.some((o) => o.label.includes(title)),
      ).toBe(false);
    }

    const before = snapshot(s);
    s = act(s, {
      type: "choose_option",
      optionId: optionNaming(s, "Corroder"),
    });
    expectStateDelta(before, s, {
      "corp.credits": 2,
      "cards.corroder-1.zone": { from: "runner:stack", to: "runner:grip" },
      "cards.loot-box-1.zone": { to: "corp:archives" },
    });
    expect(s.runner.hand).toContain("corroder-1");
    expect(anyOrder(s.runner.deck)).toEqual(
      anyOrder(STACK.filter((id) => id !== "corroder-1")),
    );
    expect(s.corp.discardPile).toContain("loot-box-1");
    expect(s.pendingChoice).toBeNull();
  });

  it.skip("the Runner shuffles the stack: over 20 seeds the 4 cards left are not always in the same order (printed text) (CR 1.21.3, 4.1.2b; filed, area 13)", () => {
    const base = toSecondSubroutine(STACK);
    const corroder = base.pendingChoice?.options.find((o) =>
      o.label.includes("Corroder"),
    );
    if (!corroder) throw new Error("Corroder was not offered");
    const orders = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const s = structuredClone(base);
      seedRng(s, seed);
      const after = act(s, { type: "choose_option", optionId: corroder.id });
      expect(after.runner.deck).toHaveLength(4);
      orders.add(after.runner.deck.join(","));
    }
    expect(orders.size).toBeGreaterThan(1);
  });

  it("a stack of 1 card: Sure Gamble is added to the grip with no choice, the Corp gains 5 and Loot Box is trashed (CR 1.2.4)", () => {
    const s = paidFirstSubroutine(["sure-gamble-1"]);
    expect(s.after.pendingChoice).toBeNull();
    expectStateDelta(s.before, s.after, {
      "corp.credits": 5,
      "cards.sure-gamble-1.zone": { from: "runner:stack", to: "runner:grip" },
      "cards.loot-box-1.zone": { to: "corp:archives" },
    });
    expect(s.after.runner.deck).toEqual([]);
    for (const seat of ["corp", "runner"] as const) {
      const reveals = lootReveals(s.after, seat);
      expect(reveals).toHaveLength(1);
      expect(reveals[0]?.cards.map((c) => c.title)).toEqual(["Sure Gamble"]);
    }
  });

  it("an empty stack: nothing is revealed or added, the Corp gains nothing, Loot Box is trashed and the run goes on (CR 1.2.4)", () => {
    const s = paidFirstSubroutine([]);
    expect(s.after.pendingChoice).toBeNull();
    expect(s.after.corp.credits).toBe(s.before.corp.credits);
    expect(s.after.runner.hand).toEqual(s.before.runner.hand);
    expect(s.after.runner.deck).toEqual([]);
    expect(s.after.cards["loot-box-1"]?.zone).toBe("corp:archives");
    expect(s.after.run).not.toBeNull();
    for (const seat of ["corp", "runner"] as const) {
      const cards = lootReveals(s.after, seat).flatMap((r) => r.cards);
      expect(cards).toEqual([]);
    }
  });
});

/**
 * The Corp installs Loot Box protecting HQ on turn 1; the Runner runs HQ
 * and the Corp rezzes it on approach (rez cost 0). No icebreaker is
 * installed, so the subroutines resolve, and the Runner pays 2 for the
 * first. `before` is the state as the Runner pays (the second subroutine
 * has not resolved), `after` the state once it has. `stack` is the
 * Runner's stack, top first.
 */
function paidFirstSubroutine(stack: readonly string[]): {
  before: GameState;
  after: GameState;
} {
  let s = newGame({
    hq: ["loot-box"],
    stack: [
      "sure-gamble",
      "corroder",
      "easy-mark",
      "dirty-laundry",
      "daily-casts",
    ],
  });
  // The stack is exactly the cards the case needs; the others leave the game.
  setZone(s, "runner:stack", stack);
  s = corpInstall(s, "loot-box-1", { ice: "hq" });
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["loot-box-1"] });
  expect(s.cards["loot-box-1"]?.rezzed).toBe(true);
  s = act(s, { type: "pass_window" });
  const pay = s.pendingChoice?.options.find((o) => /pay/i.test(o.label));
  if (!pay) throw new Error("the first subroutine offered no payment");
  // The Corp's credits are compared from here: paying 2 moves only the
  // Runner's credits.
  const before = snapshot(s);
  const after = act(s, { type: "choose_option", optionId: pay.id });
  return { before, after };
}
