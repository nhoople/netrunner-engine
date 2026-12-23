/**
 * Bazaar (resource): "Whenever you install a piece of hardware from your
 * grip, you may install another copy of that hardware from your grip
 * (paying all costs)."
 *
 * - CR 1.16.4b: "If an effect directs a player to install, rez, or play a
 *   card, they must pay the associated cost if able. If they cannot, the
 *   card is not installed, rezzed, or played."
 * - CR 10.2.2a: "hidden information is any information about the game,
 *   game state, or cards unavailable to one or more players. This includes
 *   ... cards in the Runner's grip ..." So what the Corp sees after the
 *   first install must not depend on whether the grip holds a copy.
 *
 * Hardware: Akamatsu Mem Chip (install 1). The heap install is Reclaim's:
 * "[click], [trash], trash a card from your grip: Install a program, piece
 * of hardware, or virtual resource from your heap, paying its install
 * cost." Every game is set up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const CHIP = "akamatsu-mem-chip-1";
const COPY = "akamatsu-mem-chip-2";

function ids(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/**
 * Bazaar installed (1 credit) from `credits`, then Akamatsu Mem Chip
 * installed from the grip with the install action. `second` is the third
 * grip card. The credits are set: how the Runner came by them is not under
 * test.
 */
function installChip(second: string, credits: number): GameState {
  let s = newGame({ grip: ["bazaar", "akamatsu-mem-chip", second] });
  s = toRunnerAction(s);
  s.runner.credits = credits; // set directly
  s = runnerInstall(s, "bazaar-1");
  s = toRunnerAction(s);
  return act(s, {
    type: "basic_install",
    cardId: CHIP,
    destination: { kind: "installed" },
  });
}

describe("Bazaar offers to install another copy of hardware installed from the grip (CR 1.16.4b)", () => {
  it("installing hardware from the grip lets the Runner install a second copy from the grip, paying its cost", () => {
    let s = installChip("akamatsu-mem-chip", 3);
    const offer = ids(s).find((id) => id.includes(COPY));
    expect(offer, "the copy is offered").toBeDefined();
    const before = snapshot(s);
    s = act(s, { type: "choose_option", optionId: offer! });
    expectStateDelta(before, s, {
      "runner.credits": -1,
      [`cards.${COPY}.zone`]: { from: "runner:grip", to: "runner:installed" },
    });
  });

  it("a copy the Runner cannot pay for is not installed (CR 1.16.4b)", () => {
    // 2 credits: 1 for Bazaar, 1 for the first chip, none for the copy.
    let s = installChip("akamatsu-mem-chip", 2);
    expect(s.runner.credits).toBe(0);
    const offer = ids(s).find((id) => id.includes(COPY));
    if (offer) s = act(s, { type: "choose_option", optionId: offer });
    expect(s.cards[COPY]!.zone, "the copy stays in the grip").toBe(
      "runner:grip",
    );
    expect(s.runner.credits).toBe(0);
  });

  it("the Corp sees the same game whether or not the grip holds a copy (CR 10.2.2a)", () => {
    const withCopy = installChip("akamatsu-mem-chip", 3);
    const withoutCopy = installChip("sure-gamble", 3);
    expect(engineIdView(withCopy, "corp")).toEqual(
      engineIdView(withoutCopy, "corp"),
    );
    // Whether the game waits on the Runner is the same, too.
    expect(withCopy.timingKey).toBe(withoutCopy.timingKey);
    expect(Boolean(withCopy.pendingChoice)).toBe(
      Boolean(withoutCopy.pendingChoice),
    );
  });
});

describe("Bazaar does not offer a copy for hardware installed from the heap (CR 1.16.4b)", () => {
  /**
   * Turn 1: Bazaar and Reclaim installed; at the end of the turn the
   * Runner discards to hand size (CR 4.3.6) the card dealt last, the second
   * Akamatsu Mem Chip, so one copy is in the heap and one in the grip.
   */
  function reclaimBoard(): GameState {
    let s = newGame({
      grip: [
        "bazaar",
        "reclaim",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "akamatsu-mem-chip",
        "akamatsu-mem-chip",
      ],
    });
    s = toRunnerAction(s);
    s.runner.credits = 10; // set directly: not what the test is about
    s = runnerInstall(s, "bazaar-1");
    s = runnerInstall(s, "reclaim-1");
    s = toRunnerAction(endTurn(s));
    expect(s.cards[COPY]!.zone).toBe("runner:heap");
    expect(s.cards[CHIP]!.zone).toBe("runner:grip");
    return s;
  }

  it("Reclaim installs a chip from the heap and Bazaar does not install the copy in the grip", () => {
    let s = reclaimBoard();
    s = act(s, {
      type: "use_paid_ability",
      cardId: "reclaim-1",
      abilityId: "reclaim",
    });
    // The grip card trashed for Reclaim's cost: a Sure Gamble.
    const cost = ids(s).find((id) => id.includes("sure-gamble-1"));
    if (cost) s = act(s, { type: "choose_option", optionId: cost });
    const heapChip = ids(s).find((id) => id.includes(COPY));
    if (heapChip) s = act(s, { type: "choose_option", optionId: heapChip });
    expect(s.cards[COPY]!.zone, "the heap chip is installed").toBe(
      "runner:installed",
    );
    // Try any offer of the grip copy that opens now.
    const offer = ids(s).find((id) => id.includes(CHIP));
    if (offer) s = act(s, { type: "choose_option", optionId: offer });
    expect(s.cards[CHIP]!.zone, "the grip copy stays in the grip").toBe(
      "runner:grip",
    );
  });
});
