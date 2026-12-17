/**
 * Scapenet: when the trace succeeds, the Corp chooses 1 installed chip or
 * virtual card and it leaves the game, not for the heap; a link card that is
 * neither is not a valid target. Expected values come from the printed text
 * and the Comprehensive Rules (v26.03) alone.
 *
 * - Scapenet: "Play only if the Runner made a successful run during their
 *   last turn. Trace[7]. If successful, remove 1 installed chip or virtual
 *   card from the game."
 * - Akamatsu Mem Chip is hardware: chip. Dyson Mem Chip is hardware: chip,
 *   link. Rabbit Hole is hardware: link.
 * - CR 4.9.2: "If a card is removed from the game, it is moved from its
 *   current zone to the removed-from-game zone."
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction."
 * - CR 1.14.5: the controller of an ability makes any choices required.
 *
 * Set up by legal actions: the Runner installs the hardware (declining
 * Rabbit Hole's search) and makes a successful run on Archives; on the
 * Corp's next turn the Runner has no credits (set directly), so a Trace[7] against at most
 * 2 link succeeds, and the Corp plays Scapenet.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

const AKAMATSU = "akamatsu-mem-chip-1";
const DYSON = "dyson-mem-chip-1";
const RABBIT_HOLE = "rabbit-hole-1";
const SCAPENET = "scapenet-1";

/** The Corp's action after the Runner installed `hardware` and ran Archives. */
function afterARun(hardware: readonly string[]): GameState {
  let s = newGame({ hq: ["scapenet"], grip: hardware });
  s = endTurn(s);
  // Enough credits to install the hardware: set, not earned.
  s.runner.credits = 6;
  for (const defId of hardware) {
    s = runnerInstall(s, `${defId}-1`);
    if (s.pendingChoice?.sourceId === RABBIT_HOLE) {
      s = act(s, { type: "choose_option", optionId: "do-not-search" });
    }
  }
  s = act(s, { type: "basic_run", serverId: "archives" });
  s = passRun(s);
  s = endTurn(s);
  expect(s.timingKey).toBe("corp.takeAction");
  // No credits for the Runner to boost link with, so Trace[7] succeeds:
  // set, not spent.
  s.runner.credits = 0;
  return s;
}

describe("Scapenet removes 1 installed chip or virtual card the Corp chooses from the game (card text, CR 4.9.2, 1.15.2b)", () => {
  it("the Corp is offered exactly Akamatsu Mem Chip and Dyson Mem Chip, not Rabbit Hole; choosing Dyson Mem Chip removes it from the game, not to the heap, and the others stay", () => {
    let s = afterARun(["akamatsu-mem-chip", "dyson-mem-chip", "rabbit-hole"]);
    const before = snapshot(s);
    s = play(s, SCAPENET);
    expect(s.pendingChoice?.chooser, "the Corp chooses").toBe("corp");
    const labels = s.pendingChoice!.options.map((o) => o.label);
    expect(anyOrder(labels)).toEqual(
      anyOrder([
        "Remove Akamatsu Mem Chip from the game",
        "Remove Dyson Mem Chip from the game",
      ]),
    );
    s = act(s, {
      type: "choose_option",
      optionId: s.pendingChoice!.options.find((o) => o.label.includes("Dyson"))!
        .id,
    });
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, {
      [`cards.${DYSON}.zone`]: {
        from: "runner:installed",
        to: "removed-from-game",
      },
      "corp.credits": -1,
    });
    expect(s.runner.discardPile).toEqual([]);
    expect(s.cards[AKAMATSU]!.zone).toBe("runner:installed");
    expect(s.cards[RABBIT_HOLE]!.zone).toBe("runner:installed");
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder([AKAMATSU, RABBIT_HOLE]),
    );
  });

  it("control: with only Akamatsu Mem Chip and Rabbit Hole installed, Akamatsu Mem Chip is removed from the game with no choice offered", () => {
    let s = afterARun(["akamatsu-mem-chip", "rabbit-hole"]);
    s = play(s, SCAPENET);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards[AKAMATSU]!.zone).toBe("removed-from-game");
    expect(s.cards[RABBIT_HOLE]!.zone).toBe("runner:installed");
    expect(s.runner.discardPile).toEqual([]);
  });
});
