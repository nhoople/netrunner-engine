/**
 * Scavenge and Spec Work: "As an additional cost to play this event, trash
 * 1 installed program", written from the CR and the printed text alone.
 *
 * Scavenge (play cost 0): "As an additional cost to play this event, trash
 * 1 installed program. Install 1 program from your grip or heap, paying
 * X[credit] less. X is equal to the install cost of the program you
 * trashed."
 * Spec Work (play cost 1): "As an additional cost to play this event,
 * trash 1 installed program. Gain 4[credit] and draw 2 cards."
 * Install costs: Corroder 2, Datasucker 1, Gordian Blade 4.
 *
 * - CR 1.16.10: "A player must pay all additional costs along with any
 *   regular costs in order to initiate an effect." With no installed
 *   program the event cannot be played (CR 1.16.1).
 * - CR 1.15.2b: the Runner, who pays, picks among valid cards only.
 * - CR 1.19.1: trashing moves a card to its owner's discard pile.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import { act, endTurn, newGame, runnerInstall } from "../../helpers/game.js";

/**
 * Runner turn 1 with `programs` installed, Gordian Blade and `event` in the
 * grip, at `credits` credits.
 */
function board(
  event: string,
  programs: readonly string[],
  credits: number,
): GameState {
  let s = newGame({ grip: [...programs, "gordian-blade", event] });
  s = endTurn(s);
  // Credits for the installs, then `credits` to play with: how the Runner
  // got them is not under test.
  s.runner.credits = 10;
  for (const p of programs) s = runnerInstall(s, `${p}-1`);
  s.runner.credits = credits;
  return s;
}

const zoneOf = (s: GameState, id: string) => s.cards[id]!.zone;

/** The programs the open choice's options name, of `ids`. */
const named = (s: GameState, ids: readonly string[]) =>
  ids.filter((id) => s.pendingChoice?.options.some((o) => o.id.includes(id)));

function choose(s: GameState, match: (id: string) => boolean): GameState {
  const option = s.pendingChoice?.options.find((o) => match(o.id));
  if (!option) {
    throw new Error(
      `no such option: ${s.pendingChoice?.options.map((o) => o.id).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: option.id });
}

describe("Scavenge: trash 1 installed program as an additional cost, then install a program X less (CR 1.16.10, 1.15.2b)", () => {
  it("Corroder and Datasucker installed, 2 credits: the Runner is offered both, trashes Corroder, and installs Gordian Blade from the grip for 4 - 2 = 2, ending at 0 credits", () => {
    let s = act(board("scavenge", ["corroder", "datasucker"], 2), {
      type: "play_event",
      cardId: "scavenge-1",
    });
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice!.options).toHaveLength(2);
    expect(anyOrder(named(s, ["corroder-1", "datasucker-1"]))).toEqual(
      anyOrder(["corroder-1", "datasucker-1"]),
    );
    s = choose(s, (id) => id.includes("corroder-1"));
    expect(zoneOf(s, "corroder-1")).toBe("runner:heap");

    expect(s.pendingChoice?.chooser).toBe("runner");
    s = choose(s, (id) => id.includes("gordian-blade-1"));
    // CR 8.5.6c: before installing a program the Runner may trash installed
    // programs; they trash none.
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = choose(s, (id) => !id.includes("datasucker-1"));
    expect(s.pendingChoice).toBeNull();
    expect(zoneOf(s, "gordian-blade-1")).toBe("runner:installed");
    expect(zoneOf(s, "corroder-1")).toBe("runner:heap");
    expect(zoneOf(s, "datasucker-1")).toBe("runner:installed");
    expect(s.runner.credits).toBe(0);
  });

  it("only Datasucker installed, 3 credits: it is trashed with no choice, and Gordian Blade costs 4 - 1 = 3", () => {
    let s = act(board("scavenge", ["datasucker"], 3), {
      type: "play_event",
      cardId: "scavenge-1",
    });
    // Datasucker is in the heap before any choice is made: the first
    // choice open is already the program to install.
    expect(zoneOf(s, "datasucker-1")).toBe("runner:heap");
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = choose(s, (id) => id.includes("gordian-blade-1"));
    expect(s.pendingChoice).toBeNull();
    expect(zoneOf(s, "gordian-blade-1")).toBe("runner:installed");
    expect(s.runner.credits).toBe(0);
  });

  it.skip("control: with no installed program Scavenge cannot be played (CR 1.16.1, 1.16.10; filed, area 11)", () => {
    const s = board("scavenge", [], 5);
    expect(s.timingKey).toBe("runner.takeAction");
    expect(
      legalActions(s).some(
        (a) => a.type === "play_event" && a.cardId === "scavenge-1",
      ),
    ).toBe(false);
    expect(
      applyAction(s, { type: "play_event", cardId: "scavenge-1" }).ok,
    ).toBe(false);
    expect(s.runner.hand).toContain("scavenge-1");
  });
});

describe("Spec Work: trash 1 installed program as an additional cost, then gain 4 and draw 2 (CR 1.16.10, 1.15.2b)", () => {
  it("Corroder and Datasucker installed, 5 credits: the Runner is offered both, trashes Datasucker, gains 4 (5 - 1 + 4 = 8) and draws 2; Corroder stays", () => {
    const before = board("spec-work", ["corroder", "datasucker"], 5);
    const grip = before.runner.hand.length;
    let s = act(before, { type: "play_event", cardId: "spec-work-1" });
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice!.options).toHaveLength(2);
    expect(anyOrder(named(s, ["corroder-1", "datasucker-1"]))).toEqual(
      anyOrder(["corroder-1", "datasucker-1"]),
    );
    s = choose(s, (id) => id.includes("datasucker-1"));
    expect(s.pendingChoice).toBeNull();
    expect(zoneOf(s, "datasucker-1")).toBe("runner:heap");
    expect(zoneOf(s, "corroder-1")).toBe("runner:installed");
    expect(s.runner.credits).toBe(8);
    expect(s.runner.hand).toHaveLength(grip - 1 + 2);
  });

  it("control: with no installed program Spec Work cannot be played", () => {
    const s = board("spec-work", [], 5);
    expect(
      legalActions(s).some(
        (a) => a.type === "play_event" && a.cardId === "spec-work-1",
      ),
    ).toBe(false);
    expect(
      applyAction(s, { type: "play_event", cardId: "spec-work-1" }).ok,
    ).toBe(false);
  });
});
