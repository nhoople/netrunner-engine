/**
 * Blanked Friday Chip and Progenitor do nothing (CR 9.12.1d). Each test
 * sets the game up by legal actions (tests/helpers/game.ts), fires the
 * card's real trigger with the card as printed and then blanked
 * (`unblankedThenBlanked`), and checks the virus counters a player sees.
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
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

describe("blanked virus counter abilities (CR 9.12.1d)", () => {
  it("Friday Chip: trashing a Corp card places 1 virus counter on it, and nothing once Friday Chip is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["pad-campaign"], grip: ["friday-chip"] });
        s = corpInstall(s, "pad-campaign-1", "new");
        s = endTurn(s);
        s = runnerInstall(s, "friday-chip-1");
        // PAD Campaign's trash cost is 4; the Runner's credits are not what
        // this test is about.
        s.runner.credits = 10;
        return s;
      },
      "friday-chip-1",
      // The Runner accesses PAD Campaign and pays to trash it.
      (s) => {
        s = startRun(s, serverOf(s, "pad-campaign-1"), "breach", null);
        s = act(s, { type: "access_card", cardId: "pad-campaign-1" });
        return act(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
      },
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.corp.discardPile).toContain("pad-campaign-1");
    }
    expect(unblanked.after.cards["friday-chip-1"]!.virusCounters).toBe(1);
    expect(blanked.after.cards["friday-chip-1"]!.virusCounters ?? 0).toBe(0);
  });

  it("Progenitor: a purge leaves 1 virus counter on its hosted program, and removes them all once Progenitor is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ grip: ["progenitor", "imp"] });
        s = endTurn(s);
        s = runnerInstall(s, "progenitor-1");
        // "You can install virus programs onto this program." Imp: "When
        // you install this program, place 2 virus counters on it."
        s = act(s, {
          type: "basic_install",
          cardId: "imp-1",
          destination: { kind: "host_card", hostId: "progenitor-1" },
        });
        expect(s.cards["imp-1"]!.hostId).toBe("progenitor-1");
        expect(s.cards["imp-1"]!.virusCounters).toBe(2);
        return toCorpAction(endTurn(s));
      },
      "progenitor-1",
      // The Corp's basic action: "[click][click][click]: Purge virus counters."
      (s) => act(s, { type: "basic_purge_virus" }),
    );
    expect(unblanked.after.cards["imp-1"]!.virusCounters).toBe(1);
    expect(blanked.after.cards["imp-1"]!.virusCounters ?? 0).toBe(0);
  });
});
