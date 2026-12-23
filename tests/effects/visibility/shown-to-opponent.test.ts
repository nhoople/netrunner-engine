/**
 * A choice shown to the chooser's opponent is shown to that player only.
 * Chronos Protocol: Selective Mind-mapping: the Corp looks at the grip and
 * picks the card to trash, so both players read the options. A spectator
 * sees neither hand (CR 1.21.2, 10.2.2a): the grip cards stay hidden from
 * them, labels included.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  evalEffect,
  getPublicView,
  instantiateCard,
} from "../../../src/index.js";
import type { GameState } from "../../../src/state/types/game.js";
import { setZone } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run `npm run fetch-cr` before tests.");
  if (!cardsDataPresent()) throw new Error("Run `npm run fetch-cards`.");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Chronos Protocol's first net damage of the turn, with 3 cards in the grip. */
function chronosPick(): GameState {
  const s = createInitialState();
  s.cards[s.corp.identityId]!.corpChoosesFirstNetDamageCardEachTurn = true;
  s.cards["g1"] = instantiateCard("sure-gamble", "g1", "runner:grip");
  s.cards["g2"] = instantiateCard("corroder", "g2", "runner:grip");
  s.cards["g3"] = instantiateCard("dirty-laundry", "g3", "runner:grip");
  setZone(s, "runner:grip", ["g1", "g2", "g3"]);
  const dealt = evalEffect(
    { state: s, sourceId: s.corp.identityId },
    { op: "do", action: { kind: "net_damage", amount: 1 } },
  );
  expect(dealt.ok).toBe(true);
  expect(s.pendingChoice?.chooser).toBe("corp");
  expect(s.pendingChoice?.shownToOpponent).toBe(true);
  return s;
}

const TITLES = ["Sure Gamble", "Corroder", "Dirty Laundry"];

describe("a choice shown to the opponent is not shown to a spectator (CR 1.21.2, 10.2.2a)", () => {
  it("the Corp and the Runner read the grip cards in Chronos Protocol's pick", () => {
    const s = chronosPick();
    for (const seat of ["corp", "runner"] as const) {
      const labels = getPublicView(s, seat).pendingChoice!.options.map(
        (option) => option.label,
      );
      for (const title of TITLES) {
        expect(labels.some((label) => label.includes(title))).toBe(true);
      }
    }
  });

  it("a spectator sees the Corp is choosing, but no grip card", () => {
    const s = chronosPick();
    const view = getPublicView(s, "spectator");
    expect(view.pendingChoice?.chooser).toBe("corp");
    const wire = JSON.stringify(view.pendingChoice);
    for (const title of TITLES) expect(wire).not.toContain(title);
    for (const id of ["g1", "g2", "g3"]) {
      expect(wire).not.toContain(`chronos:${id}`);
    }
  });
});
