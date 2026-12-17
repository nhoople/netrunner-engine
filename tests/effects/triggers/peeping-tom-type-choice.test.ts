/**
 * Peeping Tom: the Corp chooses a card type, written from the CR and the
 * printed text alone.
 *
 * Peeping Tom: "When the Runner encounters this ice, choose a card type,
 * then reveal all cards in the grip. For the remainder of this run, this
 * ice gains "[subroutine] End the run unless the Runner takes 1 tag." for
 * each revealed card of the chosen type."
 *
 * - CR 1.14.5: "Unless otherwise noted, the controller of an ability
 *   carries out its effects and makes any choices required." Peeping Tom
 *   is the Corp's ice and "choose a card type" names no player, so the
 *   Corp chooses.
 * - The Runner's card types are event, hardware, program and resource
 *   (the four the grip can hold besides an identity, which is never in
 *   the grip).
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  startRun,
} from "../../helpers/game.js";

const TYPES = ["event", "hardware", "program", "resource"] as const;

/**
 * Corp turn 1: Peeping Tom protecting HQ. Runner turn 1: the grip holds 1
 * event (Sure Gamble), 2 hardware (Akamatsu Mem Chip, Dyson Mem Chip) and
 * 3 programs (the Runner's starting program, Corroder, Gordian Blade), no
 * resource; the Runner runs HQ, the Corp rezzes Peeping Tom on approach
 * and the Runner encounters it.
 */
function encountering(): GameState {
  let s = newGame({
    hq: ["peeping-tom"],
    grip: [
      "sure-gamble",
      "akamatsu-mem-chip",
      "dyson-mem-chip",
      "corroder",
      "gordian-blade",
    ],
  });
  s = corpInstall(s, "peeping-tom-1", { ice: "hq" });
  s = endTurn(s);
  const types = s.runner.hand.map((id) => s.cards[id]!.type).sort();
  expect(types).toEqual([
    "event",
    "hardware",
    "hardware",
    "program",
    "program",
    "program",
  ]);
  return startRun(s, "hq", "encounter_ice", 0, { rez: ["peeping-tom-1"] });
}

/** The option naming `type`. */
function typeOption(s: GameState, type: string): string {
  const option = s.pendingChoice?.options.find((o) =>
    new RegExp(`\\b${type}\\b`, "i").test(o.label),
  );
  expect(option, `an option for ${type}`).toBeDefined();
  return option!.id;
}

/**
 * Let the encounter go on without breaking: at each "End the run unless
 * the Runner takes 1 tag" the Runner takes the tag. Returns the state once
 * the Runner is past the ice (or the run ends) and how many times the
 * Runner was asked.
 */
function takeTagForEach(s: GameState): { s: GameState; asked: number } {
  let asked = 0;
  for (let step = 0; step < 40; step++) {
    if (!s.run || s.run.phase !== "encounter_ice") return { s, asked };
    if (s.pendingChoice) {
      expect(s.pendingChoice.chooser).toBe("runner");
      const tag = s.pendingChoice.options.find((o) => /tag/i.test(o.label));
      expect(tag, "the option to take 1 tag").toBeDefined();
      asked++;
      s = act(s, { type: "choose_option", optionId: tag!.id });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "accept_tags") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    expect(next, `a passive step at ${s.timingKey}`).toBeDefined();
    s = act(s, next!);
  }
  throw new Error("the encounter did not end");
}

describe("Peeping Tom: the Corp chooses the card type (CR 1.14.5)", () => {
  it("on encounter the Corp, not the Runner, chooses among exactly event, hardware, program and resource (CR 1.14.5)", () => {
    const s = encountering();
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options).toHaveLength(4);
    const named = (s.pendingChoice?.options ?? []).map((o) =>
      TYPES.find((t) => new RegExp(`\\b${t}\\b`, "i").test(o.label)),
    );
    expect(anyOrder(named as string[])).toEqual(anyOrder([...TYPES]));
  });

  const expected: Record<(typeof TYPES)[number], number> = {
    event: 1,
    hardware: 2,
    program: 3,
    resource: 0,
  };
  for (const type of TYPES) {
    const n = expected[type];
    it(`choosing ${type} gives Peeping Tom ${n} "End the run unless the Runner takes 1 tag" subroutine(s): taking a tag for each leaves the Runner with ${n} tag(s) and the run going on (CR 1.14.5)`, () => {
      let s = encountering();
      s = act(s, { type: "choose_option", optionId: typeOption(s, type) });
      expect(s.cards["peeping-tom-1"]!.subroutines ?? []).toHaveLength(n);
      const after = takeTagForEach(s);
      expect(after.asked).toBe(n);
      expect(after.s.runner.tags).toBe(n);
      expect(after.s.run).not.toBeNull();
    });
  }
});
