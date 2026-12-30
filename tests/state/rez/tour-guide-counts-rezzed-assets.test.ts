/**
 * Tour Guide: "This ice gains '[subroutine] End the run.' for each rezzed
 * asset." The ability is static, so it applies at all times (CR 9.3.7a,
 * 9.1.9): an asset rezzed between runs gives the subroutine at once, not at
 * the next encounter.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  rez,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

describe("PAD Campaign rezzed while Tour Guide is rezzed and no run is on (CR 9.3.7a, 9.1.9)", () => {
  it("Tour Guide has no subroutine before, and 1 'End the run.' at once after", () => {
    let s = newGame({
      hq: ["tour-guide", "pad-campaign"],
      rd: Array<string>(10).fill("hedge-fund"),
    });
    s = corpInstall(s, "tour-guide-1", { ice: "rd" });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = passRun(
      startRun(s, "rd", "encounter_ice", 0, { rez: ["tour-guide-1"] }),
    );
    // The window after an action, where the Corp may rez (CR 5.6.2a).
    s = act(toCorpAction(s), { type: "basic_gain_credit" });
    const texts = (at: typeof s) =>
      (at.cards["tour-guide-1"]!.subroutines ?? []).map((sub) => sub.text);
    expect(texts(s)).toEqual([]);
    expect(texts(rez(s, "pad-campaign-1"))).toEqual(["End the run."]);
  });
});
