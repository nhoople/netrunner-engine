/**
 * The legality agreement check (`src/debug/legalityAgreement.ts`) given a
 * listed move that makes `applyAction` throw instead of refusing it: the
 * check reports it once, as a crash, and goes on.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action } from "../../src/index.js";
import { legalityDisagreements } from "../../src/debug/legalityAgreement.js";
import { newGame } from "../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
});

describe("a malformed listed move that crashes the engine (CR 8.5)", () => {
  it("installing Ice Wall with no destination is reported once, as a crash naming Ice Wall, and not also as listed but refused", () => {
    const s = newGame({ hq: ["ice-wall"] });
    expect(s.timingKey).toBe("corp.takeAction");
    // A Corp install names where the card goes (CR 8.5); this one does not.
    const malformed = {
      type: "basic_install",
      cardId: "ice-wall-1",
    } as unknown as Action;
    let message = "";
    try {
      applyAction(s, malformed);
    } catch (e) {
      message = (e as Error).message;
    }
    // Control: apply throws on it rather than refusing it.
    expect(message).not.toBe("");
    const found = legalityDisagreements(s, [...legalActions(s), malformed]);
    expect(found).toEqual([
      {
        code: "APPLY_THREW",
        action: malformed,
        timingKey: "corp.takeAction",
        defId: "ice-wall",
        detail: message,
      },
    ]);
  });
});
