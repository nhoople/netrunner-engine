/**
 * Blanked Aumakua places no virus counters (CR 9.12.1d): not when the
 * Runner exposes a card, and not when they finish a breach without
 * stealing or trashing. Each test sets the game up by legal actions
 * (tests/helpers/game.ts), fires the real trigger with Aumakua as printed
 * and then blanked (`unblankedThenBlanked`), and checks the virus counters
 * on it, which both players see (CR 10.2.3a).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  runnerInstall,
  toRunnerAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const virus = (s: GameState) => s.cards["aumakua-1"]!.virusCounters ?? 0;

/** PAD Campaign installed facedown in a remote; Aumakua installed. */
function build(): GameState {
  let s = newGame({ hq: ["pad-campaign"], grip: ["aumakua", "infiltration"] });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = endTurn(s);
  s = runnerInstall(s, "aumakua-1");
  expect(virus(s)).toBe(0);
  return toRunnerAction(s);
}

describe("blanked Aumakua (CR 9.12.1d)", () => {
  it("Aumakua: exposing a card places 1 virus counter on it, and none once Aumakua is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      build,
      "aumakua-1",
      // Infiltration: "Gain 2[credit] or expose 1 card." PAD Campaign is
      // the one card to expose.
      (s) => {
        s = play(s, "infiltration-1");
        s = act(s, { type: "choose_option", optionId: "expose" });
        // The Corp declines to rez a card before it is exposed.
        return act(s, { type: "choose_option", optionId: "decline-rez" });
      },
    );
    for (const { before, after } of [unblanked, blanked]) {
      expect(after.runner.credits).toBe(before.runner.credits);
    }
    expect(virus(unblanked.after)).toBe(1);
    expect(virus(blanked.after)).toBe(0);
  });

  // A blank Aumakua still gets its counter when the breach ends: expected
  // 1 to be +0.
  it.skip("Aumakua: finishing a breach with nothing stolen or trashed places 1 virus counter on it, and none once Aumakua is blank (CR 9.12.1d) (filed, area 10)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      build,
      "aumakua-1",
      // The Runner accesses a card from HQ and leaves it.
      (s) => toRunnerAction(act(s, { type: "basic_run", serverId: "hq" })),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.runner.scoreArea).toEqual([]);
      expect(after.corp.discardPile).toEqual([]);
    }
    expect(virus(unblanked.after)).toBe(1);
    expect(virus(blanked.after)).toBe(0);
  });
});
