/**
 * Blanked Grimoire places no virus counter on an installed virus program
 * (CR 9.12.1d). The test sets the game up by legal actions
 * (tests/helpers/game.ts), installs a virus program with Grimoire as
 * printed and then blanked (`unblankedThenBlanked`), and checks the virus
 * counters on it.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../src/index.js";
import { endTurn, newGame, runnerInstall } from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

describe("blanked Grimoire virus install (CR 9.12.1d)", () => {
  it("Grimoire: installing a virus program places 1 virus counter on it, and nothing once Grimoire is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        const s = endTurn(newGame({ grip: ["grimoire", "datasucker"] }));
        return runnerInstall(s, "grimoire-1");
      },
      "grimoire-1",
      // Datasucker is a virus program with no install trigger of its own.
      (s) => runnerInstall(s, "datasucker-1"),
    );
    expect(unblanked.after.cards["datasucker-1"]!.virusCounters ?? 0).toBe(1);
    expect(blanked.after.cards["datasucker-1"]!.virusCounters ?? 0).toBe(0);
  });
});
