/**
 * What a report of the legality agreement check
 * (`src/debug/legalityAgreement.ts`) says: the refusal text for a listed
 * move apply refuses, no card for a move that names none, a reason for a
 * move the list leaves out, and a stable text key: kind, move type, timing
 * step and card definition, separated by single spaces.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action } from "../../src/index.js";
import {
  disagreementKey,
  legalityDisagreements,
} from "../../src/debug/legalityAgreement.js";
import { newGame, toRunnerAction } from "../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
});

describe("a report's detail and key (CR 5.2.6, 5.2.7)", () => {
  // Hedge Fund is an operation: it is played, never installed (CR 5.2.6).
  const installOperation: Action = {
    type: "basic_install",
    cardId: "hedge-fund-1",
    destination: { kind: "new_remote" },
  };

  it("listed but refused: the detail is the engine's refusal text, the card Hedge Fund, the key its four parts", () => {
    const s = newGame({ hq: ["hedge-fund"] });
    expect(s.timingKey).toBe("corp.takeAction");
    const refused = applyAction(s, installOperation);
    expect(refused.ok).toBe(false);
    const error = refused.ok ? "" : refused.error;
    expect(error).not.toBe("");
    const found = legalityDisagreements(s, [
      ...legalActions(s),
      installOperation,
    ]);
    expect(found).toHaveLength(1);
    expect(found[0]).toEqual({
      code: "LISTED_REFUSED",
      action: installOperation,
      timingKey: "corp.takeAction",
      defId: "hedge-fund",
      detail: error,
    });
    expect(disagreementKey(found[0]!)).toBe(
      "LISTED_REFUSED basic_install corp.takeAction hedge-fund",
    );
  });

  it("a move naming no card, take 1 credit, reports no card and its key ends in '-'", () => {
    const s = toRunnerAction(newGame());
    const found = legalityDisagreements(s, []);
    const credit = found.filter((d) => d.action.type === "basic_gain_credit");
    expect(credit).toHaveLength(1);
    expect(credit[0]).toMatchObject({
      code: "ACCEPTED_UNLISTED",
      action: { type: "basic_gain_credit" },
      timingKey: "runner.takeAction",
      defId: null,
    });
    expect(disagreementKey(credit[0]!)).toBe(
      "ACCEPTED_UNLISTED basic_gain_credit runner.takeAction -",
    );
  });

  it("accepted but not listed: every report gives a reason, and every key is its four parts", () => {
    const s = toRunnerAction(
      newGame({ grip: ["sure-gamble", "dirty-laundry", "corroder"] }),
    );
    const found = legalityDisagreements(s, []);
    expect(found.length).toBeGreaterThan(0);
    for (const d of found) {
      expect(d.code).toBe("ACCEPTED_UNLISTED");
      expect(d.detail.trim(), JSON.stringify(d.action)).not.toBe("");
      expect(disagreementKey(d)).toBe(
        `ACCEPTED_UNLISTED ${d.action.type} runner.takeAction ${d.defId ?? "-"}`,
      );
    }
    const corroder = found.find(
      (d) =>
        d.action.type === "basic_install" && d.action.cardId === "corroder-1",
    );
    expect(corroder && disagreementKey(corroder)).toBe(
      "ACCEPTED_UNLISTED basic_install runner.takeAction corroder",
    );
  });
});
