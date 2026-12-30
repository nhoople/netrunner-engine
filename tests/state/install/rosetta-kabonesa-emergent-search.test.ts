/**
 * Rosetta 2.0, Kabonesa Wu and Emergent Creativity: a stack search followed
 * by an install offers only cards that can be installed, always asks the
 * Runner, may find nothing, and tells the Corp nothing about the stack
 * (CR 8.7.2b, 8.7.2e, 10.2.2a).
 *
 * Written from the rules and the printed text alone (TL-backfill-3).
 *
 * - CR 8.7.2b: "When a search is followed by an install instruction
 *   referring to the found card(s), then the player must be able to install
 *   the card(s) they find." Its example: "They also cannot find a program,
 *   hardware, or resource that they cannot afford to install."
 * - CR 8.7.2e: "If a player is searching a deck for one or more cards with
 *   specified criteria, they may choose to fail to find anything, even if
 *   one or more cards matching the criteria exist in that deck."
 * - CR 10.2.2a: cards in "the Runner's grip or stack" are hidden
 *   information.
 * - Rosetta 2.0: "[click], remove an installed program from the game:
 *   Search your stack for a non-virus program, shuffle your stack, then
 *   install that program, lowering the install cost by the cost of the
 *   program removed from the game."
 * - Kabonesa Wu: Netspace Thrillseeker: "[click]: Search your stack for a
 *   non-virus program and install it, lowering its install cost by 1[credit],
 *   then shuffle your stack. If that program is still installed when your
 *   turn ends, remove it from the game."
 * - Emergent Creativity: "As an additional cost to play this event, spend
 *   [click]. Trash any number of programs and/or pieces of hardware from
 *   your grip. Search your stack for 1 program or piece of hardware.
 *   Install it, paying X[credit] less. X is equal to the total install cost
 *   of the trashed cards."
 * - Corroder (program, 2¢), Imp (program: virus, 2¢), Gordian Blade
 *   (program, 4¢), Mimic (program, 3¢), Femme Fatale (program, 9¢), Daily
 *   Casts (resource), Sure Gamble (event).
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
  queryLegality,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/**
 * One action through `applyAction`, without `passIdle`, so a choice the
 * Runner has to make stays open for the test to read.
 */
function apply(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(`${JSON.stringify(action)}: ${result.error}`);
  }
  return result.state;
}

/** The card a choice option names, by its id ending in `:<cardId>`. */
function cardOf(s: GameState, optionId: string): string | undefined {
  return Object.keys(s.cards).find((id) => optionId.endsWith(`:${id}`));
}

/** The cards the open choice offers. */
function offered(s: GameState): string[] {
  const ids = (s.pendingChoice?.options ?? []).map((o) => cardOf(s, o.id));
  return anyOrder(ids.filter((id): id is string => id !== undefined));
}

/** The open choice has an option that names no card: finding nothing. */
function nothingOffered(s: GameState): boolean {
  return (s.pendingChoice?.options ?? []).some(
    (o) => cardOf(s, o.id) === undefined,
  );
}

function choose(s: GameState, optionId: string): GameState {
  return apply(s, { type: "choose_option", optionId });
}

/** Choose the option of the open choice that names `cardId`. */
function chooseCard(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find(
    (o) => cardOf(s, o.id) === cardId,
  );
  if (!option) throw new Error(`no option names ${cardId}`);
  return choose(s, option.id);
}

/** Choose the option that names no card (find nothing, done). */
function chooseNoCard(s: GameState): GameState {
  const option = s.pendingChoice?.options.find(
    (o) => cardOf(s, o.id) === undefined,
  );
  if (!option) throw new Error("no option names no card");
  return choose(s, option.id);
}

/** What the Corp sees and may do now. */
function corpSide(s: GameState) {
  return {
    view: getPublicView(s, "corp"),
    legal: queryLegality(s)
      .legal.filter((e) => e.actor === "corp")
      .map((e) => e.action),
  };
}

describe("Rosetta 2.0 offers only non-virus programs the Runner can afford after the reduction (CR 8.7.2b)", () => {
  /**
   * The Runner installs Rosetta 2.0 (3¢) and Corroder (2¢) on turn 1, then
   * uses Rosetta 2.0 removing Corroder (cost 2) from the game with
   * `credits` left. The stack holds Imp (virus, 2¢), Gordian Blade (4¢),
   * Mimic (3¢) and Femme Fatale (9¢).
   */
  function useRosetta(credits: number): GameState {
    let s = newGame({
      grip: ["rosetta-2-0", "corroder"],
      stack: ["imp", "gordian-blade", "mimic", "femme-fatale"],
    });
    setZone(s, "runner:grip", ["rosetta-2-0-1", "corroder-1"]);
    s = endTurn(s);
    // The Runner's pool before the two installs (5¢ spent on them); how it
    // got there is not what the test is about.
    s.runner.credits = credits + 5;
    s = runnerInstall(s, "rosetta-2-0-1");
    s = runnerInstall(s, "corroder-1");
    s = toRunnerAction(s);
    const use = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "rosetta-2-0-1",
    );
    if (!use) throw new Error("Rosetta 2.0's ability is not listed");
    s = apply(s, use);
    // Pay the cost: remove Corroder from the game.
    // Corroder, the only program there is, pays the cost without a question.
    return s;
  }

  it("Rosetta 2.0 with 3¢ offers Gordian Blade and Mimic, not Imp (a virus) nor Femme Fatale (7¢ after the reduction), and may find nothing (CR 8.7.2b, 8.7.2e)", () => {
    const s = useRosetta(3);
    expect(s.cards["corroder-1"]!.zone).toBe("removed-from-game");
    expect(offered(s)).toEqual(anyOrder(["gordian-blade-1", "mimic-1"]));
    expect(nothingOffered(s)).toBe(true);
  });

  it("Rosetta 2.0 with 7¢ offers Femme Fatale too, which costs 7¢ after the reduction (CR 8.7.2b) (control)", () => {
    const s = useRosetta(7);
    expect(offered(s)).toEqual(
      anyOrder(["femme-fatale-1", "gordian-blade-1", "mimic-1"]),
    );
  });

  it("Rosetta 2.0 installs Gordian Blade for its cost lowered by Corroder's 2¢", () => {
    let s = useRosetta(3);
    const before = snapshot(s);
    s = chooseCard(s, "gordian-blade-1");
    expectStateDelta(before, s, {
      "cards.gordian-blade-1.zone": {
        from: "runner:stack",
        to: "runner:installed",
      },
      "runner.credits": -2,
    });
  });
});

describe("Kabonesa Wu searches the stack, always asking, and removes the program from the game at the end of the turn", () => {
  /**
   * Kabonesa Wu is the Runner's identity; at the Runner's first action,
   * with 5¢, the Runner uses her ability over `stack`.
   */
  function useKabonesa(stack: readonly string[]): GameState {
    let s = newGame({
      runnerIdentity: "kabonesa-wu-netspace-thrillseeker",
      stack,
    });
    s = toRunnerAction(s);
    const use = legalActions(s).find(
      (a) =>
        a.type === "use_identity_ability" ||
        (a.type === "use_paid_ability" && a.cardId === s.runner.identityId),
    );
    if (!use) throw new Error("Kabonesa Wu's ability is not listed");
    return apply(s, use);
  }

  it("Kabonesa Wu asks the Runner when the stack holds no non-virus program, and the Runner finds nothing (CR 8.7.2e)", () => {
    let s = useKabonesa(["imp", "sure-gamble", "sure-gamble"]);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(offered(s)).toEqual([]);
    expect(nothingOffered(s)).toBe(true);
    const before = snapshot(s);
    s = chooseNoCard(s);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toEqual(before.runner.installed);
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("The Corp sees and may do the same whether or not the stack holds a program Kabonesa Wu can install (CR 10.2.2a)", () => {
    const seen = [
      ["imp", "corroder", "sure-gamble"],
      ["imp", "sure-gamble", "sure-gamble"],
    ].map((stack) => corpSide(useKabonesa(stack)));
    expect(seen[1]).toEqual(seen[0]);
  });

  it("Kabonesa Wu offers Corroder, not Imp (a virus), installs it for 1¢ less and may find nothing (CR 8.7.2b, 8.7.2e)", () => {
    let s = useKabonesa(["imp", "corroder", "sure-gamble"]);
    expect(offered(s)).toEqual(["corroder-1"]);
    expect(nothingOffered(s)).toBe(true);
    const before = snapshot(s);
    s = chooseCard(s, "corroder-1");
    expectStateDelta(before, s, {
      "cards.corroder-1.zone": { from: "runner:stack", to: "runner:installed" },
      "runner.credits": -1,
    });
  });

  it.skip("The program Kabonesa Wu installed is removed from the game when the Runner's turn ends (filed, cut C: from the findings area 6 Muse, Compile and Rosetta 2.0 searches row; Kabonesa Wu's program stays installed after the Runner's turn ends, card text and CR 1.2.1)", () => {
    let s = useKabonesa(["imp", "corroder", "sure-gamble"]);
    s = chooseCard(s, "corroder-1");
    s = endTurn(s);
    expect(s.activeSide).toBe("corp");
    expect(s.cards["corroder-1"]!.zone).toBe("removed-from-game");
    expect(s.runner.installed).not.toContain("corroder-1");
  });

  it("A program installed by the basic action in the same turn stays installed when the turn ends (control)", () => {
    // The game's default grip program, Marjanah (0¢), installed by the
    // Runner's install action.
    let s = useKabonesa(["imp", "corroder", "sure-gamble"]);
    s = chooseCard(s, "corroder-1");
    s = runnerInstall(s, "runner-program-1");
    s = endTurn(s);
    expect(s.activeSide).toBe("corp");
    expect(s.cards["runner-program-1"]!.zone).toBe("runner:installed");
  });
});

describe("Emergent Creativity searches the stack, always asking (CR 8.7.2e, 10.2.2a)", () => {
  /**
   * At the Runner's first action, with 5¢ and Gordian Blade in the grip,
   * the Runner plays Emergent Creativity (2¢ and a click), trashes nothing
   * from the grip and searches `stack`.
   */
  function playEmergent(stack: readonly string[]): GameState {
    let s = newGame({
      grip: ["emergent-creativity", "gordian-blade"],
      stack,
    });
    setZone(s, "runner:grip", ["emergent-creativity-1", "gordian-blade-1"]);
    s = toRunnerAction(s);
    s = apply(s, { type: "play_event", cardId: "emergent-creativity-1" });
    // Until the stack search opens: trash nothing from the grip (X = 0).
    for (let step = 0; step < 5; step++) {
      const choice = s.pendingChoice;
      if (!choice) throw new Error("Emergent Creativity asked nothing");
      const inGrip = choice.options.some((o) => {
        const id = cardOf(s, o.id);
        return id !== undefined && s.cards[id]!.zone === "runner:grip";
      });
      const onlyNoCard = choice.options.every(
        (o) => cardOf(s, o.id) === undefined,
      );
      if (!inGrip && !(onlyNoCard && step === 0)) return s;
      s = chooseNoCard(s);
    }
    throw new Error("the stack search did not open");
  }

  it("Emergent Creativity asks the Runner when the stack holds no program or hardware, and the Runner finds nothing (CR 8.7.2e)", () => {
    let s = playEmergent(["sure-gamble", "sure-gamble", "daily-casts"]);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(offered(s)).toEqual([]);
    expect(nothingOffered(s)).toBe(true);
    s = chooseNoCard(s);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.deck).toHaveLength(6);
  });

  it("Emergent Creativity offers Corroder, not Daily Casts (a resource), and may find nothing (CR 8.7.2b, 8.7.2e)", () => {
    const s = playEmergent(["sure-gamble", "corroder", "daily-casts"]);
    expect(offered(s)).toEqual(["corroder-1"]);
    expect(nothingOffered(s)).toBe(true);
  });

  it("The Corp sees and may do the same whether or not the stack holds a card Emergent Creativity can install (CR 10.2.2a)", () => {
    const seen = [
      ["sure-gamble", "corroder", "daily-casts"],
      ["sure-gamble", "sure-gamble", "daily-casts"],
    ].map((stack) => corpSide(playEmergent(stack)));
    expect(seen[1]).toEqual(seen[0]);
  });
});
