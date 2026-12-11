/**
 * Beta Build: "Search your stack for 1 non-virus program. Install it,
 * ignoring all costs. (Shuffle your stack after searching it.) Run any
 * server. When that run ends, if that program has not been uninstalled, add
 * it to the top of your stack."
 *
 * - The install goes through the install procedure (CR 8.5.16): memory is
 *   not a cost (CR 3.9.3d), so a program over free memory still makes the
 *   Runner trash installed programs first (CR 8.5.6c, 3.9.3b); a program
 *   with recurring credits gets them as it becomes active (CR 1.10.5b).
 * - A search of a deck with criteria may find nothing (CR 8.7.2e).
 * - When the run ends the program goes to the top of the stack as a new
 *   object (CR 1.12.1), with nothing left on it: its credits do not go with
 *   it. A program uninstalled during the run (trashed) is not moved.
 *
 * Every run here is on Archives, which has no ice and no cards.
 *
 * Written from the rules and printed text alone (TL-backfill-3).
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { legalActions } from "../../../src/index.js";
import {
  act,
  newGame,
  passRun,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** The open choice's options, as ids. */
function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

function names(optionId: string, cardId: string): boolean {
  return (
    optionId === cardId ||
    optionId.endsWith(`:${cardId}`) ||
    optionId.endsWith(`-${cardId}`)
  );
}

/** Choose the option of the open choice that names `cardId`. */
function choose(s: GameState, cardId: string): GameState {
  const id = optionIds(s).find((o) => names(o, cardId));
  if (!id) {
    throw new Error(
      `no option names ${cardId} at ${s.timingKey}: ${optionIds(s).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: id });
}

/** The installed cards the open choice offers to trash. */
function offeredToTrash(s: GameState): string[] {
  return s.runner.installed.filter((id) =>
    optionIds(s).some((o) => names(o, id)),
  );
}

/** The Runner trashes none of the programs they may trash (CR 8.5.6c). */
function trashNone(s: GameState): GameState {
  if (offeredToTrash(s).length === 0) return s;
  const done = optionIds(s).find((o) => o.endsWith("done"));
  return done ? act(s, { type: "choose_option", optionId: done }) : s;
}

/** A new game at the Runner's first action, with credits for the installs. */
function runnerTurn(deal: Deal): GameState {
  let s = newGame(deal);
  s = toRunnerAction(s);
  // Credits for the installs; how they got there is not under test.
  s.runner.credits = 20;
  return s;
}

function playBetaBuild(s: GameState): GameState {
  return act(s, {
    type: "play_event",
    cardId: "beta-build-1",
    serverId: "archives",
  });
}

/** Play Beta Build, find `programId`, and install it trashing nothing. */
function betaBuild(s: GameState, programId: string): GameState {
  return trashNone(choose(playBetaBuild(s), programId));
}

describe("Beta Build installs the program it finds through the install procedure (CR 8.5.16, 8.5.6c, 3.9.3b, 3.9.3d)", () => {
  function memory(full: boolean) {
    let s = runnerTurn({
      grip: full
        ? ["magnum-opus", "magnum-opus", "beta-build"]
        : ["magnum-opus", "beta-build"],
      stack: ["sure-gamble", "corroder", "sure-gamble"],
    });
    s = runnerInstall(s, "magnum-opus-1");
    if (full) s = runnerInstall(s, "magnum-opus-2");
    const before = snapshot(s);
    s = choose(playBetaBuild(s), "corroder-1");
    return { before, s };
  }

  it("Beta Build installs Corroder into a full rig once the Runner trashes the Magnum Opus they choose, ignoring its install cost (CR 8.5.6c, 3.9.3b)", () => {
    const { before, s: open } = memory(true);
    // Ignoring costs does not ignore memory: the Runner must make room.
    expect(anyOrder(offeredToTrash(open))).toEqual(
      anyOrder(["magnum-opus-1", "magnum-opus-2"]),
    );
    let s = choose(open, "magnum-opus-1");
    const done = optionIds(s).find((o) => o.endsWith("done"));
    if (done) s = act(s, { type: "choose_option", optionId: done });
    expect(s.runner.installed).toContain("corroder-1");
    expect(s.runner.installed).toContain("magnum-opus-2");
    expect(s.runner.installed).not.toContain("magnum-opus-1");
    expect(s.runner.discardPile).toContain("magnum-opus-1");
    // Beta Build's 3; Corroder's 2 is ignored.
    expectStateDelta(before, s, { "runner.credits": -3 });
  });

  it("control: with room for Corroder, Beta Build installs it and trashes nothing (CR 8.5.6c)", () => {
    const s = trashNone(memory(false).s);
    expect(s.runner.installed).toContain("corroder-1");
    expect(s.runner.installed).toContain("magnum-opus-1");
    expect(s.runner.discardPile).not.toContain("magnum-opus-1");
  });

  it("Multithreader installed by Beta Build has its 2 recurring credits on it as it becomes active (CR 1.10.5b)", () => {
    let s = runnerTurn({
      grip: ["beta-build"],
      stack: ["sure-gamble", "multithreader", "sure-gamble"],
    });
    s = betaBuild(s, "multithreader-1");
    expect(s.runner.installed).toContain("multithreader-1");
    expect(s.cards["multithreader-1"]?.recurringCredits).toBe(2);
  });
});

describe("Beta Build may find nothing (CR 8.7.2e)", () => {
  it("with a non-virus program in the stack, the Runner may find nothing: nothing is installed and the run still begins", () => {
    let s = runnerTurn({
      grip: ["beta-build"],
      stack: ["sure-gamble", "corroder", "sure-gamble"],
    });
    s = playBetaBuild(s);
    const cardOptions = optionIds(s).filter((o) =>
      s.runner.deck.some((id) => names(o, id)),
    );
    // Corroder may be found; another option finds nothing.
    expect(cardOptions.some((o) => names(o, "corroder-1"))).toBe(true);
    const nothing = optionIds(s).filter((o) => !cardOptions.includes(o));
    expect(nothing).toHaveLength(1);
    s = act(s, { type: "choose_option", optionId: nothing[0]! });
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.deck).toContain("corroder-1");
    expect(s.run?.attackedServerId).toBe("archives");
  });
});

describe("When Beta Build's run ends, the program it installed goes to the top of the stack unless it was uninstalled (CR 1.12.1)", () => {
  it("Multithreader goes to the top of the stack when the run ends, with no credits left on it (CR 1.12.1, 1.10.5b)", () => {
    let s = runnerTurn({
      grip: ["beta-build"],
      stack: ["sure-gamble", "multithreader", "sure-gamble"],
    });
    s = betaBuild(s, "multithreader-1");
    expect(s.cards["multithreader-1"]?.recurringCredits).toBe(2);
    s = passRun(s);
    expect(s.run).toBeFalsy();
    expect(s.runner.installed).not.toContain("multithreader-1");
    const top = s.cards[s.runner.deck[0]!]!;
    expect(top.title).toBe("Multithreader");
    // A new object in the stack: the credits on the installed card are gone.
    expect(top.recurringCredits ?? 0).toBe(0);
    expect(top.hostedCredits ?? 0).toBe(0);
  });

  /**
   * Self-modifying Code, found by Beta Build: during the run the Runner
   * uses its "2[credit], [trash]:" ability (when `trashIt`), which
   * uninstalls it, and finds nothing with its search.
   */
  function selfModifyingCode(trashIt: boolean): GameState {
    let s = runnerTurn({
      grip: ["beta-build"],
      stack: ["sure-gamble", "self-modifying-code", "sure-gamble"],
    });
    s = betaBuild(s, "self-modifying-code-1");
    expect(s.run).toBeTruthy();
    if (trashIt) {
      const use = legalActions(s).find(
        (a) =>
          a.type === "use_paid_ability" && a.cardId === "self-modifying-code-1",
      );
      expect(use).toBeDefined();
      s = act(s, use!);
      const nothing = optionIds(s).find(
        (o) => !s.runner.deck.some((id) => names(o, id)),
      );
      if (nothing) s = act(s, { type: "choose_option", optionId: nothing });
      expect(s.runner.discardPile).toContain("self-modifying-code-1");
    }
    s = passRun(s);
    expect(s.run).toBeFalsy();
    return s;
  }

  it("Self-modifying Code trashed during the run stays in the heap when the run ends", () => {
    const s = selfModifyingCode(true);
    expect(s.runner.discardPile).toContain("self-modifying-code-1");
    expect(s.runner.deck).not.toContain("self-modifying-code-1");
    expect(
      s.runner.deck.some((id) => s.cards[id]?.title === "Self-modifying Code"),
    ).toBe(false);
  });

  it("control: Self-modifying Code left installed goes to the top of the stack when the run ends", () => {
    const s = selfModifyingCode(false);
    expect(s.runner.installed).not.toContain("self-modifying-code-1");
    expect(s.cards[s.runner.deck[0]!]?.title).toBe("Self-modifying Code");
  });
});
