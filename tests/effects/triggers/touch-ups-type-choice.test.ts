/**
 * Touch-ups: the Corp chooses the card type, written from the CR and the
 * printed text alone.
 *
 * Touch-ups: "As an additional cost to play this operation, spend [click].
 * Place 2 advancement counters on 1 installed card you can advance. If you
 * do, choose a card type and reveal the grip. Choose up to 2 revealed cards
 * of that type. The Runner shuffles those cards into the stack."
 *
 * Ice Wall: "You can advance this ice."
 *
 * - CR 1.14.5: "Unless otherwise noted, the controller of an ability
 *   carries out its effects and makes any choices required. If a player is
 *   specified to perform all or part of an effect, the specified player
 *   carries out that part of the effect". Touch-ups is the Corp's
 *   operation: the Corp chooses the type and the cards; only the shuffle
 *   names the Runner.
 * - CR 1.16.1: the extra click is paid with the play cost.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import { act, corpInstall, newGame, play } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

const TYPES = ["event", "hardware", "program", "resource"] as const;

/** The Runner card type an option's label names, if any. */
function typeNamed(label: string): string | undefined {
  return TYPES.find((t) => new RegExp(`\\b${t}\\b`, "i").test(label));
}

/** Advancement counters on Ice Wall, as the Runner sees them. */
function iceWallCounters(s: GameState): number | null | undefined {
  return engineIdView(s, "runner")
    .servers.find((x) => x.id === "hq")
    ?.ice.find((i) => i.id === "ice-wall-1")?.advancementCounters;
}

/**
 * Corp turn 1: Ice Wall protecting HQ, then Touch-ups played (2 credits
 * and the other 2 clicks). The grip holds the Runner's starting program
 * (Marjanah), Sure Gamble (event) and Corroder (program). Returns the
 * state before the play and after it, with Ice Wall the one target.
 */
function touchUpsPlayed(): { before: GameState; s: GameState } {
  let s = newGame({
    hq: ["ice-wall", "touch-ups"],
    grip: ["sure-gamble", "corroder"],
  });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  const before = snapshot(s);
  s = play(s, "touch-ups-1");
  expect(s.pendingChoice?.chooser).toBe("corp");
  const target = s.pendingChoice?.options.find((o) =>
    o.id.includes("ice-wall-1"),
  );
  expect(target).toBeDefined();
  s = act(s, { type: "choose_option", optionId: target!.id });
  return { before, s };
}

describe("Touch-ups: the Corp chooses the card type (CR 1.14.5)", () => {
  it("places 2 advancement counters on Ice Wall, then the Corp, not the Runner, chooses among the Runner's card types (CR 1.14.5, 1.16.1)", () => {
    const { before, s } = touchUpsPlayed();
    expect(iceWallCounters(s)).toBe(2);
    expectStateDelta(before, s, {
      "corp.credits": -2,
      "corp.clicks": -2,
    });
    expect(s.pendingChoice?.chooser).toBe("corp");
    const named = (s.pendingChoice?.options ?? [])
      .map((o) => typeNamed(o.label))
      .filter((t): t is string => t !== undefined);
    expect(anyOrder(named)).toEqual(anyOrder([...TYPES]));
  });

  it("the type the Corp chooses decides the cards offered: choosing event offers only Sure Gamble, and the Corp's pick goes to the stack (CR 1.14.5)", () => {
    let { s } = touchUpsPlayed();
    const event = s.pendingChoice?.options.find(
      (o) => typeNamed(o.label) === "event",
    );
    expect(event).toBeDefined();
    s = act(s, { type: "choose_option", optionId: event!.id });
    expect(s.pendingChoice?.chooser).toBe("corp");
    const grip = s.runner.hand;
    const cards = (s.pendingChoice?.options ?? []).filter((o) =>
      grip.some((id) => o.id.includes(id)),
    );
    expect(cards.map((o) => o.id)).toEqual([
      expect.stringContaining("sure-gamble-1"),
    ]);
    s = act(s, { type: "choose_option", optionId: cards[0]!.id });
    while (s.pendingChoice) {
      // Nothing more to pick: the only event is chosen.
      const done = s.pendingChoice.options.find(
        (o) => !o.id.includes("sure-gamble-1"),
      );
      expect(done).toBeDefined();
      s = act(s, { type: "choose_option", optionId: done!.id });
    }
    expect(s.runner.hand).not.toContain("sure-gamble-1");
    expect(s.runner.deck).toContain("sure-gamble-1");
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(["runner-program-1", "corroder-1"]),
    );
  });
});
