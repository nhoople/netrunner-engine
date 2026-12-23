/**
 * A blanked Heinlein Grid no longer takes the Runner's credits when they
 * lose a click during a run on its server (CR 9.12.1d). The test sets the
 * game up by legal actions (tests/helpers/game.ts), has the Runner lose a
 * click to break a subroutine with Heinlein Grid as printed and then
 * blanked (`unblankedThenBlanked`), and checks the Runner's credits.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  startRun,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

describe("blanked Heinlein Grid (CR 9.12.1d)", () => {
  it("Heinlein Grid: when the Runner loses a click during a run on its server they lose all their credits, and nothing once Heinlein Grid is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["eli-1-0", "heinlein-grid"] });
        s = corpInstall(s, "eli-1-0-1", { ice: "hq" });
        s = corpInstall(s, "heinlein-grid-1", { root: "hq" });
        s = rez(s, "heinlein-grid-1");
        s = endTurn(s);
        return startRun(s, "hq", "encounter_ice", 0, { rez: ["eli-1-0-1"] });
      },
      "heinlein-grid-1",
      // Eli 1.0: "Lose [click]: Break 1 subroutine on this ice."
      (s) => act(s, { type: "break_bioroid_subroutine", subIndex: 0 }),
    );
    for (const { before, after } of [unblanked, blanked]) {
      expect(before.runner.credits).toBeGreaterThan(0);
      expect(after.runner.clicks).toBe(before.runner.clicks - 1);
    }
    expect(unblanked.after.runner.credits).toBe(0);
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });
});
