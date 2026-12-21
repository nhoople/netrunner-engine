/**
 * Searches with more than one criterion: which cards a player may find
 * (CR 8.7.2, 8.7.2e) and the shuffle after (CR 8.7.3).
 *
 * CR 8.7.2: "While a player is searching, they may find an appropriate
 * number of cards matching any criteria of the search by taking them from
 * the zone being searched". CR 8.7.2e: "If a player is searching a deck for
 * one or more cards with specified criteria, they may choose to fail to find
 * anything, even if one or more cards matching the criteria exist in that
 * deck." CR 8.7.3: "Once a search through a deck is complete, whether or not
 * any cards are found, the deck must be immediately reshuffled".
 *
 * Tocsin: "Search R&D for up to 1 barrier and up to 1 sentry and reveal
 * them. (Shuffle R&D after searching it.) Add those cards to HQ." An ice
 * that is both a barrier and a sentry (Rainbow: sentry, code gate, barrier)
 * matches either criterion, so it may be found as the barrier or as the
 * sentry, leaving the other slot for a second ice.
 *
 * Asmund Pudlat: "When you install this resource, search your stack for up
 * to 2 virus or weapon cards with different names. Host those cards faceup
 * on this resource. ... When your turn begins, you may add 1 hosted card to
 * your grip. If there are no more hosted cards, trash this resource."
 *
 * Each test asks whether some sequence of the searching player's choices
 * reaches the outcome the rules allow, without assuming the order the
 * engine asks them in.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import type { Side } from "../../../src/state/types/shared.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

/**
 * Every state reachable by `side` answering its open choices, one option at
 * a time, until no choice of `side` is open.
 */
function outcomes(s: GameState, side: Side, depth = 0): GameState[] {
  const choice = s.pendingChoice;
  if (!choice || choice.chooser !== side || depth > 6) return [s];
  return choice.options.flatMap((o) =>
    outcomes(
      act(s, { type: "choose_option", optionId: o.id }),
      side,
      depth + 1,
    ),
  );
}

describe("Tocsin: an ice that is both a barrier and a sentry fills either slot (CR 8.7.2, 8.7.2e, 8.7.3)", () => {
  /** Tocsin in HQ, R&D holding exactly `rd`, and Tocsin's ability used. */
  function useTocsin(rd: readonly string[]): {
    before: GameState;
    after: GameState;
  } {
    const before = newGame({
      hq: ["tocsin"],
      rd: ["hedge-fund", "rainbow", "hunter", "wall-of-static", "enigma"],
    });
    // The top R&D card was drawn in the Corp's mandatory draw (CR 5.6.2).
    setZone(before, "corp:rd", rd);
    const after = act(before, {
      type: "use_paid_ability",
      cardId: "tocsin-1",
      abilityId: "tocsin-search",
    });
    return { before, after };
  }

  it("with Rainbow (barrier and sentry) and Hunter (sentry) in R&D, the Corp can add both to HQ, and R&D is shuffled (CR 8.7.2, 8.7.3)", () => {
    const { before, after } = useTocsin(["rainbow-1", "enigma-1", "hunter-1"]);
    const both = outcomes(after, "corp").find(
      (s) =>
        s.corp.hand.includes("rainbow-1") && s.corp.hand.includes("hunter-1"),
    );
    expect(
      both,
      "some choice of the Corp's ends with Rainbow and Hunter in HQ",
    ).toBeDefined();
    expect(both!.corp.deck).toEqual(["enigma-1"]);
    expect((both!.rdShuffles ?? 0) - (before.rdShuffles ?? 0)).toBe(1);
  });

  it("with Rainbow (barrier and sentry) and Wall of Static (barrier) in R&D, the Corp can add both to HQ, and R&D is shuffled (CR 8.7.2, 8.7.3)", () => {
    const { before, after } = useTocsin([
      "rainbow-1",
      "enigma-1",
      "wall-of-static-1",
    ]);
    const both = outcomes(after, "corp").find(
      (s) =>
        s.corp.hand.includes("rainbow-1") &&
        s.corp.hand.includes("wall-of-static-1"),
    );
    expect(
      both,
      "some choice of the Corp's ends with Rainbow and Wall of Static in HQ",
    ).toBeDefined();
    expect(both!.corp.deck).toEqual(["enigma-1"]);
    expect((both!.rdShuffles ?? 0) - (before.rdShuffles ?? 0)).toBe(1);
  });
});

describe("Asmund Pudlat: the Runner hosts up to 2 virus or weapon cards with different names (CR 8.7.2, 8.7.2e, 8.7.3, 9.1.8)", () => {
  /** The ids of the cards hosted on Asmund Pudlat, sorted. */
  const hostedOnAsmund = (s: GameState) =>
    Object.values(s.cards)
      .filter((c) => c.hostId === "asmund-pudlat-1")
      .map((c) => c.id)
      .sort();

  /** Asmund Pudlat installed from the grip with the stack holding exactly `stack`. */
  function installAsmund(stack: readonly string[]): GameState {
    let s = newGame({
      grip: ["asmund-pudlat"],
      stack: ["laser-pointer", "poison-vial", "datasucker", "sure-gamble"],
    });
    setZone(s, "runner:stack", stack);
    s = toRunnerAction(s);
    return runnerInstall(s, "asmund-pudlat-1");
  }

  it("with a virus (Datasucker) and a weapon (Laser Pointer) in the stack, the Runner can host one of each (CR 8.7.2)", () => {
    const ends = outcomes(
      installAsmund(["laser-pointer-1", "sure-gamble-1", "datasucker-1"]),
      "runner",
    );
    const both = ends.find(
      (s) =>
        hostedOnAsmund(s).join() === ["datasucker-1", "laser-pointer-1"].join(),
    );
    expect(
      both,
      "some choice of the Runner's hosts Datasucker and Laser Pointer",
    ).toBeDefined();
    expect(both!.runner.deck).toEqual(["sure-gamble-1"]);
  });

  it("with two weapons with different names (Laser Pointer, Poison Vial) in the stack, the Runner can host both (CR 8.7.2)", () => {
    const ends = outcomes(
      installAsmund(["laser-pointer-1", "sure-gamble-1", "poison-vial-1"]),
      "runner",
    );
    const both = ends.find(
      (s) =>
        hostedOnAsmund(s).join() ===
        ["laser-pointer-1", "poison-vial-1"].join(),
    );
    expect(
      both,
      "some choice of the Runner's hosts Laser Pointer and Poison Vial",
    ).toBeDefined();
    expect(both!.runner.deck).toEqual(["sure-gamble-1"]);
  });

  it("with two eligible cards in the stack, the Runner can find and host only one (CR 8.7.2e)", () => {
    const ends = outcomes(
      installAsmund(["laser-pointer-1", "sure-gamble-1", "poison-vial-1"]),
      "runner",
    );
    const one = ends.find(
      (s) => hostedOnAsmund(s).join() === ["poison-vial-1"].join(),
    );
    expect(
      one,
      "some choice of the Runner's hosts Poison Vial alone",
    ).toBeDefined();
    expect([...one!.runner.deck].sort()).toEqual(
      ["laser-pointer-1", "sure-gamble-1"].sort(),
    );
  });

  it("when the Runner finds nothing, nothing is hosted and Asmund Pudlat is trashed when the Runner's next turn begins (CR 8.7.2e)", () => {
    const ends = outcomes(
      installAsmund(["laser-pointer-1", "sure-gamble-1", "poison-vial-1"]),
      "runner",
    );
    const none = ends.find((s) => hostedOnAsmund(s).length === 0);
    expect(
      none,
      "some choice of the Runner's finds nothing (CR 8.7.2e)",
    ).toBeDefined();
    expect(none!.runner.installed).toContain("asmund-pudlat-1");
    expect(none!.runner.deck).toHaveLength(3);

    // The Runner's turn ends, the Corp's turn passes, and the Runner's
    // next turn begins with nothing hosted on Asmund Pudlat.
    const next = endTurn(endTurn(none!));
    expect(next.activeSide).toBe("runner");
    expect(next.runner.installed).not.toContain("asmund-pudlat-1");
    expect(next.runner.discardPile).toContain("asmund-pudlat-1");
  });
});
