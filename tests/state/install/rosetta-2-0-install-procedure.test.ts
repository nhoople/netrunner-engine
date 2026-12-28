/**
 * Rosetta 2.0 (resource): "[click], remove an installed program from the
 * game: Search your stack for a non-virus program, shuffle your stack, then
 * install that program, lowering the install cost by the cost of the
 * program removed from the game."
 *
 * The found program installs through the install procedure (CR 8.5.16):
 *
 * - CR 8.5.6c: "When installing a program, the Runner may first trash any
 *   number of programs already installed. They must do so if installing the
 *   new program would exceed their memory limit."
 * - CR 3.9.3b: the Runner "must trash one or more installed programs such
 *   that the total memory cost of installed programs including the new
 *   program will not exceed their memory limit."
 * - CR 1.20.2: the starting memory limit is 4[mu].
 * - CR 8.5.16d: "Pay the appropriate install cost", here lowered by the
 *   removed program's install cost.
 *
 * Programs: Keyhole (install 4, 2[mu]), Sneakdoor Beta (install 4, 2[mu]),
 * Mantle (install 1, 1[mu]), Leviathan (install 6, 1[mu]), and the one
 * found, Battering Ram (install 5, 2[mu], not a virus). Every game is set
 * up by legal actions (tests/helpers/game.ts).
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
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const RAM = "battering-ram-1";

function ids(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

function optionNaming(s: GameState, cardId: string): string | undefined {
  return ids(s).find((id) => id.includes(cardId));
}

function chooseNaming(s: GameState, cardId: string): GameState {
  const id = optionNaming(s, cardId);
  if (!id) {
    throw new Error(`no option naming ${cardId}: ${ids(s).join(", ")}`);
  }
  return act(s, { type: "choose_option", optionId: id });
}

/**
 * Turn 1: the Runner installs Rosetta 2.0 and `programs`; at the next
 * Runner turn Battering Ram is still in the stack. The credits are set:
 * how the Runner came by them is not under test.
 */
function rosettaBoard(programs: string[]): GameState {
  let s = newGame({
    grip: ["rosetta-2-0", ...programs],
    stack: ["battering-ram"],
  });
  s = toRunnerAction(s);
  s.runner.credits = 30; // set directly
  s = runnerInstall(s, "rosetta-2-0-1");
  for (const p of programs) s = runnerInstall(s, `${p}-1`);
  return toRunnerAction(endTurn(s));
}

/** Use Rosetta 2.0, removing `removed`, and find Battering Ram. */
function rosetta(s: GameState, removed: string): GameState {
  s = act(s, {
    type: "use_paid_ability",
    cardId: "rosetta-2-0-1",
    abilityId: "rosetta-2-0-search",
  });
  // The only program there is to remove is taken without a question.
  if (optionNaming(s, removed)) s = chooseNaming(s, removed);
  return chooseNaming(s, RAM);
}

describe("Rosetta 2.0 installs the found program through the install procedure (CR 8.5.16)", () => {
  it("the install cost is lowered by the removed program's cost: Battering Ram (5) after removing Sneakdoor Beta (4) costs 1 (CR 8.5.16d)", () => {
    let s = rosettaBoard(["sneakdoor-beta"]);
    const before = snapshot(s);
    s = rosetta(s, "sneakdoor-beta-1");
    // 2[mu] free after the removal: nothing has to be trashed.
    if (ids(s).includes("choose-cards-done")) {
      s = act(s, { type: "choose_option", optionId: "choose-cards-done" });
    }
    expectStateDelta(before, s, {
      "runner.credits": -1,
      "runner.clicks": -1,
      [`cards.${RAM}.zone`]: { from: "runner:stack", to: "runner:installed" },
      "cards.sneakdoor-beta-1.zone": {
        from: "runner:installed",
        to: "removed-from-game",
      },
    });
  });

  it("a found program over free memory has the Runner trash an installed program first (CR 8.5.6c, 3.9.3b)", () => {
    // Keyhole 2 + Mantle 1 + Leviathan 1 = 4[mu]. Removing Mantle leaves
    // 3[mu] used; Battering Ram's 2[mu] would make 5.
    let s = rosettaBoard(["keyhole", "mantle", "leviathan"]);
    const before = snapshot(s);
    s = rosetta(s, "mantle-1");
    expect(optionNaming(s, "keyhole-1"), "Keyhole offered").toBeDefined();
    expect(optionNaming(s, "leviathan-1"), "Leviathan offered").toBeDefined();
    s = chooseNaming(s, "keyhole-1");
    if (ids(s).includes("choose-cards-done")) {
      s = act(s, { type: "choose_option", optionId: "choose-cards-done" });
    }
    // Battering Ram's 5 lowered by Mantle's 1.
    expectStateDelta(before, s, {
      "runner.credits": -4,
      [`cards.${RAM}.zone`]: { from: "runner:stack", to: "runner:installed" },
      "cards.keyhole-1.zone": { from: "runner:installed", to: "runner:heap" },
    });
    expect(s.cards["leviathan-1"]!.zone).toBe("runner:installed");
  });
});
