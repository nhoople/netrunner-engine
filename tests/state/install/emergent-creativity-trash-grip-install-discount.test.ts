/**
 * Emergent Creativity: trash programs and hardware from the grip, then
 * install a program or hardware from the stack for X less, X being the
 * trashed cards' total install cost. Written from the CR and the printed
 * text alone.
 *
 * Emergent Creativity (play cost 2): "As an additional cost to play this
 * event, spend [click]. Trash any number of programs and/or pieces of
 * hardware from your grip. Search your stack for 1 program or piece of
 * hardware. Install it, paying X[credit] less. X is equal to the total
 * install cost of the trashed cards."
 * Corroder: program, install cost 2. Rabbit Hole: hardware, install cost 2.
 * Daily Casts: resource, install cost 3. Dyson Mem Chip: hardware, install
 * cost 3.
 *
 * - CR 2.3.4: "Hardware, programs, and resources have an install cost."
 * - CR 1.15.2b: only valid targets: a resource is not a program or a piece
 *   of hardware.
 * - CR 1.19.1: trashed cards go to the heap.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  endTurn,
  newGame,
  play,
  runnerInstall,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

function cardOf(s: GameState, optionId: string): string | undefined {
  return Object.keys(s.cards).find(
    (id) => optionId === id || optionId.endsWith(`:${id}`),
  );
}

function offeredCards(s: GameState): string[] {
  return (s.pendingChoice?.options ?? [])
    .map((o) => cardOf(s, o.id))
    .filter((id): id is string => id !== undefined);
}

function pickCard(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find(
    (o) => cardOf(s, o.id) === cardId,
  );
  expect(option, `an option naming ${cardId}`).toBeDefined();
  return act(s, { type: "choose_option", optionId: option!.id });
}

/** Stop trashing: the one option naming no card. */
function stopTrashing(s: GameState): GameState {
  const others = (s.pendingChoice?.options ?? []).filter(
    (o) => cardOf(s, o.id) === undefined,
  );
  expect(others).toHaveLength(1);
  return act(s, { type: "choose_option", optionId: others[0]!.id });
}

/** Answer any choice that names no card (an opening "begin" prompt). */
function toCardChoice(s: GameState): GameState {
  for (let i = 0; i < 3 && s.pendingChoice; i++) {
    if (offeredCards(s).length > 0) return s;
    expect(s.pendingChoice.options).toHaveLength(1);
    s = act(s, {
      type: "choose_option",
      optionId: s.pendingChoice.options[0]!.id,
    });
  }
  return s;
}

/**
 * Runner turn 1 with Corroder, Rabbit Hole, Daily Casts and Emergent
 * Creativity in the grip and Dyson Mem Chip as the stack. The default
 * program in the grip is installed first (install cost 0) so the grip's
 * programs and hardware are only Corroder and Rabbit Hole.
 */
function runnerTurn1(): GameState {
  let s = newGame({
    grip: ["corroder", "rabbit-hole", "daily-casts", "emergent-creativity"],
    stack: ["dyson-mem-chip"],
  });
  s = endTurn(s);
  s = runnerInstall(s, "runner-program-1");
  expect(s.runner.credits).toBe(5);
  return s;
}

describe("Emergent Creativity: trashed programs and hardware pay for the installed card (CR 2.3.4)", () => {
  it("offers Corroder and Rabbit Hole, never Daily Casts; trashing both installs Dyson Mem Chip for 0 (CR 2.3.4, 1.15.2b, 1.19.1)", () => {
    const ready = runnerTurn1();
    const before = snapshot(ready);
    let s = toCardChoice(play(ready, "emergent-creativity-1"));
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(offeredCards(s))).toEqual(
      anyOrder(["corroder-1", "rabbit-hole-1"]),
    );
    expect(s.pendingChoice?.options).toHaveLength(3);
    s = pickCard(s, "corroder-1");
    expect(offeredCards(s)).toEqual(["rabbit-hole-1"]);
    s = pickCard(s, "rabbit-hole-1");
    if (offeredCards(s).includes("dyson-mem-chip-1") === false) {
      s = stopTrashing(s);
    }
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(offeredCards(s)).toEqual(["dyson-mem-chip-1"]);
    s = pickCard(s, "dyson-mem-chip-1");

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toContain("dyson-mem-chip-1");
    expect(s.runner.deck).not.toContain("dyson-mem-chip-1");
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["corroder-1", "rabbit-hole-1", "emergent-creativity-1"]),
    );
    expect(s.runner.hand).toEqual(["daily-casts-1"]);
    // Play cost 2; Dyson Mem Chip's 3 less X = 4 is 0.
    expectStateDelta(before, s, { "runner.credits": -2, "runner.clicks": -2 });
  });

  it("control: trashing nothing, Dyson Mem Chip costs its full 3", () => {
    const ready = runnerTurn1();
    const before = snapshot(ready);
    let s = toCardChoice(play(ready, "emergent-creativity-1"));
    s = stopTrashing(s);
    expect(offeredCards(s)).toEqual(["dyson-mem-chip-1"]);
    s = pickCard(s, "dyson-mem-chip-1");

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toContain("dyson-mem-chip-1");
    expect(s.runner.discardPile).toEqual(["emergent-creativity-1"]);
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(["corroder-1", "rabbit-hole-1", "daily-casts-1"]),
    );
    expectStateDelta(before, s, { "runner.credits": -5, "runner.clicks": -2 });
  });
});
