/**
 * "When the Runner accesses this asset while it is installed" (Urtica
 * Cipher, Mr. Hendrik, Cerebral Overwriter, Chekist Scion): an access
 * ability is active even while its card is inactive, in HQ or R&D
 * (CR 9.1.8a), so its own "while it is installed" condition is what stops
 * it. Accessing the card meets only the access condition (CR 7.2.1); the
 * card text sets the rest (CR 1.2.1). Accessed from HQ or R&D the card does
 * nothing and the breach goes on.
 * The cards carry `onAccessRequiresInstalled` from cards v1.148.3, which
 * the access step honors (slice FX-urtica). Accessed from HQ on cards
 * v1.148.2, Urtica Cipher's 2 net damage flatlined a Learn to play Runner
 * holding one card.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  applyAction,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  accessFromHq,
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.3");
});

/** The default board with no Runner card marked rezzed (CR 8.1.4f). */
function board(): GameState {
  const s = createInitialState();
  for (const card of Object.values(s.cards)) {
    if (card.side === "runner") card.rezzed = false;
  }
  return s;
}

/** The breach goes on: the Runner can finish this access, and nothing ended. */
function expectBreachGoesOn(s: GameState): void {
  expect(s.done).toBeFalsy();
  expect(s.winner ?? null).toBeNull();
  const legal = legalActions(s).map((a) => a.type);
  expect(legal).toContain("finish_access");
}

const CARDS = [
  ["Urtica Cipher", "urtica-cipher"],
  ["Mr. Hendrik", "mr-hendrik"],
  ["Cerebral Overwriter", "cerebral-overwriter"],
  ["Chekist Scion", "chekist-scion"],
] as const;

describe("access abilities that need the card installed (CR 1.2.1, 7.2.1)", () => {
  it("accessing Urtica Cipher from HQ does no damage and the breach goes on (CR 1.2.1, 7.2.1)", () => {
    const s = playToRunnerAction(board());
    const grip = [...s.runner.hand];
    const urtica = putCard(s, "urtica-cipher", "corp:hq").id;
    const breached = startRunAt(s, "hq", "breach", null);
    const from = breached.log.length;
    const after = accessFromHq(breached, urtica);
    expect(after.runner.hand).toEqual(grip);
    expect(after.runner.discardPile).toEqual(breached.runner.discardPile);
    expect(after.log.slice(from).some((l) => /net damage/.test(l))).toBe(false);
    expect(
      after.log
        .slice(from)
        .some(
          (l) => l === "Urtica Cipher onAccess skipped — requires installed.",
        ),
    ).toBe(true);
    expectBreachGoesOn(after);
  });

  it.each(CARDS)(
    "%s accessed from HQ asks nothing and changes nothing, and the breach goes on (CR 1.2.1, 7.2.1)",
    (title, defId) => {
      const s = playToRunnerAction(board());
      const card = putCard(s, defId, "corp:hq").id;
      const breached = startRunAt(s, "hq", "breach", null);
      const before = {
        grip: [...breached.runner.hand],
        tags: breached.runner.tags,
        coreDamage: breached.runner.coreDamage,
        clicks: breached.runner.clicks,
        credits: breached.corp.credits,
      };
      const from = breached.log.length;
      const after = accessFromHq(breached, card);
      expect(after.pendingChoice ?? null).toBeNull();
      expect({
        grip: after.runner.hand,
        tags: after.runner.tags,
        coreDamage: after.runner.coreDamage,
        clicks: after.runner.clicks,
        credits: after.corp.credits,
      }).toEqual(before);
      expect(after.log.slice(from)).toContain(
        `${title} onAccess skipped — requires installed.`,
      );
      expectBreachGoesOn(after);
    },
  );

  it("accessing Urtica Cipher from the top of R&D does no damage and the breach goes on (CR 1.2.1, 7.2.1)", () => {
    const s = playToRunnerAction(board());
    const grip = [...s.runner.hand];
    const urtica = putCard(s, "urtica-cipher", "corp:rd", { index: 0 }).id;
    const breached = startRunAt(s, "rd", "breach", null);
    // The top card of R&D is the candidate offered (CR 7.4.1c).
    const access = legalActions(breached).find(
      (a) => a.type === "access_card" && a.cardId === urtica,
    );
    expect(access).toBeDefined();
    const result = applyAction(breached, access!);
    if (!result.ok) throw new Error(result.error);
    expect(result.state.runner.hand).toEqual(grip);
    expect(result.state.log).toContain(
      "Urtica Cipher onAccess skipped — requires installed.",
    );
    expectBreachGoesOn(result.state);
  });
});
