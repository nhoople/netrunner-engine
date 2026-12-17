/**
 * Engram Flush: the card type the Corp chooses on encounter limits which
 * revealed grip card the Corp may trash (written from the rules and the
 * printed text alone).
 *
 * Engram Flush: "When the Runner encounters this ice, choose a card type.
 * For the remainder of the encounter, whenever you reveal the grip with a
 * subroutine on this ice, you may trash 1 revealed card of the chosen
 * type." Subroutines: "Reveal the grip." "Reveal the grip."
 *
 * CR 1.14.5: "Unless otherwise noted, the controller of an ability carries
 * out its effects and makes any choices required": the Corp chooses the
 * type and whether to trash. CR 9.8.1: "A subroutine is an ability
 * beginning with the {sub} symbol." CR 1.21.3: "To reveal a card is to
 * show its front face to all players". CR 2.15.2: a card's type "can be
 * identity, agenda, asset, ice, operation, upgrade, event, hardware,
 * program, or resource".
 *
 * The grip is exactly Corroder (a program) and Sure Gamble (an event); no
 * icebreaker is installed, so no subroutine is broken.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { act, corpInstall, newGame, startRun } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";

const GRIP = ["corroder-1", "sure-gamble-1"];

/**
 * The Corp installs Engram Flush protecting HQ on turn 1; the Runner runs
 * HQ on turn 1 and the Corp rezzes it on approach (rez cost 2 of the
 * Corp's credits), to the encounter, where the card-type choice opens.
 */
function toTypeChoice(): GameState {
  let s = newGame({
    hq: ["engram-flush"],
    grip: ["corroder", "sure-gamble"],
  });
  // The grip is exactly the two cards the case needs: the default card the
  // new game deals the Runner leaves the game.
  setZone(s, "runner:grip", GRIP);
  s = corpInstall(s, "engram-flush-1", { ice: "hq" });
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["engram-flush-1"] });
  expect(s.cards["engram-flush-1"]?.rezzed).toBe(true);
  expect(s.runner.installed).toEqual([]);
  return s;
}

/** Pass the encounter's window: no subroutine is broken, so they resolve. */
function letSubroutinesResolve(s: GameState): GameState {
  return act(s, { type: "pass_window" });
}

function engramReveals(s: GameState, seat: "corp" | "runner") {
  return engineIdView(s, seat).reveals.filter(
    (r) => r.sourceTitle === "Engram Flush",
  );
}

describe("Engram Flush: the Corp may trash only a revealed card of the type it chose (Engram Flush, CR 1.14.5, 9.8.1, 1.21.3)", () => {
  it("the Corp chooses program: the grip is revealed and the Corp is offered Corroder or declining, not Sure Gamble; trashing Corroder puts it in the heap", () => {
    let s = toTypeChoice();

    // The Corp, not the Runner, chooses a card type, Runner types among them.
    const choice = engineIdView(s, "corp").pendingChoice;
    expect(choice?.chooser).toBe("corp");
    expect(choice?.options.map((o) => o.id)).toEqual(
      expect.arrayContaining([
        "enc-type:event",
        "enc-type:hardware",
        "enc-type:program",
        "enc-type:resource",
      ]),
    );
    s = act(s, { type: "choose_option", optionId: "enc-type:program" });
    expect(s.runner.hand).toEqual(GRIP);

    // The first subroutine reveals the grip to both players.
    s = letSubroutinesResolve(s);
    for (const seat of ["corp", "runner"] as const) {
      const reveals = engramReveals(s, seat);
      expect(reveals).toHaveLength(1);
      expect(reveals[0]?.by).toBe("runner");
      expect(anyOrder(reveals[0]?.cards.map((c) => c.title) ?? [])).toEqual(
        anyOrder(["Corroder", "Sure Gamble"]),
      );
    }

    // The Corp may trash Corroder or decline; Sure Gamble is not offered.
    expect(engineIdView(s, "corp").pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["decline-trash", "trash-grip:corroder-1"]),
    );

    s = act(s, { type: "choose_option", optionId: "trash-grip:corroder-1" });
    expect(s.runner.discardPile).toEqual(["corroder-1"]);
    expect(s.runner.hand).toEqual(["sure-gamble-1"]);

    // The second subroutine reveals Sure Gamble alone: no program to trash.
    expect(s.pendingChoice).toBeNull();
    const reveals = engramReveals(s, "corp");
    expect(reveals).toHaveLength(2);
    expect(reveals[1]?.cards.map((c) => c.title)).toEqual(["Sure Gamble"]);
    expect(s.runner.hand).toEqual(["sure-gamble-1"]);
  });

  it("control: the Corp chooses hardware: the grip is revealed and the Corp is offered nothing to trash; the grip is unchanged", () => {
    let s = toTypeChoice();
    s = act(s, { type: "choose_option", optionId: "enc-type:hardware" });

    s = letSubroutinesResolve(s);
    // Both subroutines resolve with no choice opened, and the encounter ends.
    expect(s.pendingChoice).toBeNull();
    expect(s.run?.phase).not.toBe("encounter_ice");
    for (const seat of ["corp", "runner"] as const) {
      const reveals = engramReveals(s, seat);
      expect(reveals).toHaveLength(2);
      for (const reveal of reveals) {
        expect(anyOrder(reveal.cards.map((c) => c.title))).toEqual(
          anyOrder(["Corroder", "Sure Gamble"]),
        );
      }
    }
    expect(s.runner.hand).toEqual(GRIP);
    expect(s.runner.discardPile).toEqual([]);
  });
});
