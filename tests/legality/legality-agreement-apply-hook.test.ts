/**
 * The legality agreement check (`src/debug/legalityAgreement.ts`) tries
 * moves on copies of the position, so a test hook on `applyAction`
 * (`src/debug/applyHook.ts`) does not see them: the check pauses the hook
 * while it probes and puts it back after.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  cardsDataPresent,
  crDataPresent,
} from "../../src/index.js";
import { setApplyHook, type ApplyHook } from "../../src/debug/applyHook.js";
import { legalityDisagreements } from "../../src/debug/legalityAgreement.js";
import { newGame, toRunnerAction } from "../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
});

describe("the check pauses and restores the apply hook (CR 5.2.7)", () => {
  it("a hook counting applied moves sees none of the check's probes, and sees the next legal move", () => {
    const s = toRunnerAction(newGame({ grip: ["sure-gamble"] }));
    let count = 0;
    let previous: ApplyHook | null = null;
    const counting: ApplyHook = (state, action, events, before) => {
      previous?.(state, action, events, before);
      count++;
    };
    previous = setApplyHook(counting);
    try {
      legalityDisagreements(s);
      legalityDisagreements(s, []);
      expect(count).toBe(0);
      // The Runner takes 1 credit (CR 5.2.7).
      expect(applyAction(s, { type: "basic_gain_credit" }).ok).toBe(true);
      expect(count).toBe(1);
    } finally {
      expect(setApplyHook(previous)).toBe(counting);
    }
    // Removed: a move after this is not counted.
    applyAction(s, { type: "basic_gain_credit" });
    expect(count).toBe(1);
  });
});
