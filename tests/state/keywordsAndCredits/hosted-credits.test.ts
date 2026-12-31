import { describe, expect, it, beforeAll } from "vitest";
import {
  applyIntent,
  assertPinnedTag,
  crDataPresent,
  instantiateCard,
  loadCardCatalog,
  queryLegality,
  setupEmptyRemoteWithIce,
} from "../../../src/index.js";
import { loadCounters } from "../../../src/state/keywordsAndCredits/loadAndEmpty.js";
import {
  creditsOnSource,
  removeCreditsFromSource,
} from "../../../src/state/keywordsAndCredits/hostedCredits.js";
import type { GameState } from "../../../src/state/types/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  assertPinnedTag("v26.03");
  loadCardCatalog(true);
});

function installRunnerCard(
  state: GameState,
  defId: string,
  id: string,
): GameState {
  const card = instantiateCard(defId, id, "runner:grip");
  const next = structuredClone(state);
  next.cards[id] = card;
  next.runner.hand.push(id);
  next.runner.credits = 10;
  next.runner.clicks = 4;
  const installed = applyIntent(next, {
    type: "basic_install",
    cardId: id,
    destination: { kind: "installed" },
  });
  if (!installed.ok) throw new Error(installed.error);
  const ready = installed.state;
  ready.timingKey = "runner.takeAction";
  ready.activeSide = "runner";
  return ready;
}

function offersTake(state: GameState, abilityId: string): boolean {
  return queryLegality(state).legal.some(
    (entry) =>
      entry.action.type === "use_paid_ability" &&
      entry.action.abilityId === abilityId,
  );
}

describe("hosted credits", () => {
  it("offers a take from an empty card, which gains nothing and does not trash it (CR 9.5.2a, 1.2.4)", () => {
    let s = installRunnerCard(
      setupEmptyRemoteWithIce(),
      "zona-sul-shipping",
      "zona-1",
    );
    expect(s.cards["zona-1"].hostedCredits).toBeUndefined();
    // The ability's only condition is its cost: nothing asks for credits to
    // take, or for the ability to change anything.
    expect(offersTake(s, "zona-take")).toBe(true);
    const empty = applyIntent(s, {
      type: "use_paid_ability",
      cardId: "zona-1",
      abilityId: "zona-take",
    });
    if (!empty.ok) throw new Error(empty.error);
    expect(empty.state.runner.credits).toBe(s.runner.credits);
    expect(empty.state.runner.clicks).toBe(s.runner.clicks - 1);
    expect(empty.state.runner.installed).toContain("zona-1");

    s.cards["zona-1"].hostedCredits = 1;
    s.timingKey = "runner.takeAction";
    expect(offersTake(s, "zona-take")).toBe(true);
    const last = applyIntent(s, {
      type: "use_paid_ability",
      cardId: "zona-1",
      abilityId: "zona-take",
    });
    if (!last.ok) throw new Error(last.error);
    s = last.state;
    expect(s.cards["zona-1"].hostedCredits).toBe(0);
    expect(s.runner.installed).toContain("zona-1");
  });

  it("trashes a card flagged to trash when a take empties it", () => {
    const s = installRunnerCard(
      setupEmptyRemoteWithIce(),
      "zona-sul-shipping",
      "zona-1",
    );
    s.cards["zona-1"].trashWhenHostedCreditsEmpty = true;
    loadCounters(s, s.cards["zona-1"], "hostedCredits", 1);
    const last = applyIntent(s, {
      type: "use_paid_ability",
      cardId: "zona-1",
      abilityId: "zona-take",
    });
    if (!last.ok) throw new Error(last.error);
    expect(last.state.runner.installed).not.toContain("zona-1");
    expect(last.state.runner.discardPile).toContain("zona-1");
  });

  it("still allows a place-then-take ability from an empty card", () => {
    const s = installRunnerCard(
      setupEmptyRemoteWithIce(),
      "pennyshaver",
      "penny-1",
    );
    expect(s.cards["penny-1"].hostedCredits).toBeUndefined();
    const before = s.runner.credits;
    const paid = applyIntent(s, {
      type: "use_paid_ability",
      cardId: "penny-1",
      abilityId: "pennyshaver-take",
    });
    if (!paid.ok) throw new Error(paid.error);
    expect(paid.state.runner.credits).toBe(before + 1);
    expect(paid.state.runner.installed).toContain("penny-1");
    expect(paid.state.cards["penny-1"].hostedCredits).toBe(0);
  });

  it("credits a [trash] cost set aside are taken from there, and the rest stay set aside (CR 9.5.5)", () => {
    const s = installRunnerCard(
      setupEmptyRemoteWithIce(),
      "pennyshaver",
      "penny-1",
    );
    s.resolvingSetAsideCredits = { sourceId: "penny-1", count: 3 };
    expect(removeCreditsFromSource(s, "penny-1", 2)).toBe(2);
    expect(s.resolvingSetAsideCredits.count).toBe(1);
    expect(creditsOnSource(s, "penny-1")).toBe(1);
    expect(s.cards["penny-1"].hostedCredits).toBeUndefined();
    expect(removeCreditsFromSource(s, "penny-1", 2)).toBe(1);
    expect(creditsOnSource(s, "penny-1")).toBe(0);
  });
});
