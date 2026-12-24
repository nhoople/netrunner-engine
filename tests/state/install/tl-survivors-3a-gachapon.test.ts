/**
 * TL-survivors-3a, topic ice-install-by-ability: Gachapon. "[trash]: Set
 * aside the top 6 cards of your stack faceup. You may install 1 program or
 * virtual resource from among those cards, paying 2[credit] less. Shuffle 3
 * of the remaining cards into your stack, then remove the rest from the
 * game." Expected values come from that text and CR 1.2.4, 1.16.2a and 4.8.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { setZone } from "../../helpers/setup.js";
import { must } from "../../rulings/rulings-helpers.js";

const choose = (s: GameState, optionId: string) =>
  must(s, { type: "choose_option", optionId });
const offered = (s: GameState) =>
  anyOrder(s.pendingChoice?.options.map((o) => o.id));
const installs = (...ids: string[]) =>
  anyOrder(["gacha-decline", ...ids.map((id) => `gacha-install:${id}`)]);
const shuffles = (...ids: string[]) =>
  anyOrder(ids.map((id) => `gacha-shuf:${id}`));

/** Gachapon used by a Runner with `credits` (the pool is set: how it got there is not tested) and exactly `stack` as the stack. */
function used(stack: string[], credits = 5): GameState {
  let s = newGame({ grip: ["gachapon"], stack });
  setZone(
    s,
    "runner:stack",
    stack.map((id) => `${id}-1`),
  );
  s = runnerInstall(toRunnerAction(s), "gachapon-1");
  s.runner.credits = credits;
  return act(s, {
    type: "use_paid_ability",
    cardId: "gachapon-1",
    abilityId: "gachapon-resolve",
  });
}

/** Cards this ability removed from the game; `setZone` removed the default ones before. */
const removed = (before: GameState, s: GameState) =>
  anyOrder(
    s.removedFromGame.filter((id) => !before.removedFromGame.includes(id)),
  );

const TEN = [
  "femme-fatale",
  "data-folding",
  "deep-thought",
  "daily-casts",
  "clone-chip",
  "sure-gamble",
  "corroder",
  "diesel",
  "ice-carver",
  "dirty-laundry",
];
const id = (defId: string) => `${defId}-1`;

describe("Gachapon with 10 cards in the stack (CR 4.8.1, 1.16.2a)", () => {
  it("sets the top 6 aside faceup for both players, and offers the program and virtual resources among them, not the other resource, hardware, event, or the cards still in the stack (CR 4.8.6, 10.2.2a)", () => {
    const s = used(TEN, 7);
    expect(s.runner.deck).toEqual(TEN.slice(6).map(id));
    expect(s.runner.discardPile).toEqual(["gachapon-1"]);
    for (const viewer of ["corp", "runner"] as const) {
      const aside = engineIdView(s, viewer).setAside;
      expect(anyOrder(aside.map((c) => c.id))).toEqual(
        anyOrder(TEN.slice(0, 6).map(id)),
      );
      expect(aside.every((c) => c.faceup && c.title !== null)).toBe(true);
    }
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(offered(s)).toEqual(
      installs("femme-fatale-1", "data-folding-1", "deep-thought-1"),
    );
  });

  it("Femme Fatale (9) costs 7: it empties a pool of 7 and is not offered to a Runner with 6 (CR 1.16.1)", () => {
    const s = choose(used(TEN, 7), "gacha-install:femme-fatale-1");
    expect(s.runner.credits).toBe(0);
    expect(s.runner.installed).toContain("femme-fatale-1");
    expect(offered(used(TEN, 6))).toEqual(
      installs("data-folding-1", "deep-thought-1"),
    );
  });

  it("Deep Thought (1) costs 0, not less: with no credits it is the only card offered, and the pool stays at 0 (CR 1.16.2a)", () => {
    let s = used(TEN, 0);
    expect(offered(s)).toEqual(installs("deep-thought-1"));
    s = choose(s, "gacha-install:deep-thought-1");
    expect(s.runner.credits).toBe(0);
    expect(s.runner.installed).toEqual(["deep-thought-1"]);
    s = used(TEN, 5);
    s = choose(s, "gacha-install:deep-thought-1");
    expect(s.runner.credits).toBe(5);
  });

  it("after an install, the Runner picks 3 of the 5 left to shuffle in with the 4 in the stack, and the other 2 leave the game (CR 4.9)", () => {
    const start = used(TEN, 5);
    let s = choose(start, "gacha-install:data-folding-1");
    expect(s.runner.credits).toBe(4);
    expect(offered(s)).toEqual(
      shuffles(
        "femme-fatale-1",
        "deep-thought-1",
        "daily-casts-1",
        "clone-chip-1",
        "sure-gamble-1",
      ),
    );
    s = choose(s, "gacha-shuf:clone-chip-1");
    expect(offered(s)).toEqual(
      shuffles(
        "femme-fatale-1",
        "deep-thought-1",
        "daily-casts-1",
        "sure-gamble-1",
      ),
    );
    s = choose(s, "gacha-shuf:sure-gamble-1");
    s = choose(s, "gacha-shuf:femme-fatale-1");
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.runner.deck)).toEqual(
      anyOrder([
        "clone-chip-1",
        "sure-gamble-1",
        "femme-fatale-1",
        ...TEN.slice(6).map(id),
      ]),
    );
    expect(removed(start, s)).toEqual(
      anyOrder(["deep-thought-1", "daily-casts-1"]),
    );
    expect(s.runner.installed).toEqual(["data-folding-1"]);
    expect(s.runner.hand).toEqual(start.runner.hand);
    expect(engineIdView(s, "corp").setAside).toEqual([]);
  });

  it("declined, 3 of the 6 are shuffled in and 3 leave the game, for no credits (CR 9.6.9c, 4.9)", () => {
    const start = used(TEN, 5);
    let s = choose(start, "gacha-decline");
    expect(offered(s)).toHaveLength(6);
    for (const card of ["femme-fatale-1", "data-folding-1", "deep-thought-1"])
      s = choose(s, `gacha-shuf:${card}`);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.deck).toHaveLength(7);
    expect(removed(start, s)).toEqual(
      anyOrder(["daily-casts-1", "clone-chip-1", "sure-gamble-1"]),
    );
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.credits).toBe(5);
  });
});

describe("Gachapon with fewer than 6 cards in the stack sets aside what is there (CR 1.2.4)", () => {
  const FIVE = [
    "corroder",
    "sure-gamble",
    "diesel",
    "clone-chip",
    "dirty-laundry",
  ];

  it("a stack of 5: with Corroder installed, 3 of the other 4 go back and 1 leaves the game", () => {
    const start = used(FIVE);
    expect(start.runner.deck).toEqual([]);
    let s = choose(start, "gacha-install:corroder-1");
    expect(offered(s)).toHaveLength(4);
    for (const card of ["sure-gamble-1", "diesel-1", "clone-chip-1"])
      s = choose(s, `gacha-shuf:${card}`);
    expect(anyOrder(s.runner.deck)).toEqual(
      anyOrder(["sure-gamble-1", "diesel-1", "clone-chip-1"]),
    );
    expect(removed(start, s)).toEqual(["dirty-laundry-1"]);
  });

  it("a stack of 4: with Corroder installed exactly 3 are left, and all go back", () => {
    const start = used(FIVE.slice(0, 4));
    const s = shuffleAll(choose(start, "gacha-install:corroder-1"));
    expect(anyOrder(s.runner.deck)).toEqual(
      anyOrder(["sure-gamble-1", "diesel-1", "clone-chip-1"]),
    );
    expect(removed(start, s)).toEqual([]);
  });

  it("a stack of 2: installing Corroder puts the other card back; declining puts both back; nothing leaves the game", () => {
    const start = used(FIVE.slice(0, 2));
    expect(offered(start)).toEqual(installs("corroder-1"));
    const installed = shuffleAll(choose(start, "gacha-install:corroder-1"));
    expect(installed.runner.installed).toEqual(["corroder-1"]);
    expect(installed.runner.deck).toEqual(["sure-gamble-1"]);
    expect(removed(start, installed)).toEqual([]);
    const declined = shuffleAll(choose(start, "gacha-decline"));
    expect(declined.runner.installed).toEqual([]);
    expect(anyOrder(declined.runner.deck)).toEqual(
      anyOrder(["corroder-1", "sure-gamble-1"]),
    );
    expect(removed(start, declined)).toEqual([]);
  });

  it("with no program or virtual resource among the cards, nothing can be installed; the rest still happens and play goes on", () => {
    const start = used(["sure-gamble", "daily-casts", "clone-chip", "diesel"]);
    const before = snapshot(start);
    expect(offered(start)).toEqual(["gacha-decline"]);
    let s = choose(start, "gacha-decline");
    for (const card of ["sure-gamble-1", "daily-casts-1", "clone-chip-1"])
      s = choose(s, `gacha-shuf:${card}`);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(s.runner.deck).toHaveLength(3);
    expect(removed(start, s)).toEqual(["diesel-1"]);
    s = act(toRunnerAction(s), { type: "basic_gain_credit" });
    expect(s.runner.credits).toBe(before.runner.credits + 1);
  });
});

/** Answer any "shuffle this card in" question left, so a test may say only where the cards end up. */
function shuffleAll(s: GameState): GameState {
  for (let i = 0; i < 3 && s.pendingChoice; i++)
    s = choose(s, s.pendingChoice.options[0]!.id);
  expect(s.pendingChoice).toBeNull();
  return s;
}
