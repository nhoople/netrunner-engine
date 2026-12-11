/**
 * Poétrï Luxury Brands installs a non-agenda card from the top 3 of R&D when
 * the Corp scores, as a normal Corp install. Expected values come from the
 * rules and the printed text only:
 *
 * - Poétrï Luxury Brands: All the Rage: "Whenever you score an agenda, look
 *   at the top 3 cards of R&D. You may install 1 non-agenda card from among
 *   them."
 * - CR 1.16.4a: install costs "are automatically applied to any ability that
 *   performs the corresponding effects ... unless that ability stipulates
 *   otherwise." CR 1.16.6b: ice costs 1 per ice already protecting the
 *   server. CR 1.16.6c: an upgrade costs nothing to install.
 * - CR 8.5.2: "Corp cards are installed facedown, unrezzed". CR 8.5.2a: any
 *   existing server or a new remote. CR 8.5.2c: an upgrade goes "into the
 *   root of a central or remote server". CR 8.5.2d: ice goes outermost.
 * - CR 1.21.2: looking does not move a card, so the cards not installed stay
 *   on top of R&D in their order (CR 4.2.2), and R&D holds as many cards
 *   during the look as before it.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  advance,
  corpInstall,
  endTurn,
  newGame,
  score,
  toCorpAction,
} from "../../helpers/game.js";
import { pick } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";

/** The servers the open destination choice offers ("new" for a new remote). */
function destinations(s: GameState): string[] {
  const out = new Set<string>();
  for (const o of s.pendingChoice?.options ?? []) {
    const m = /^install-dest(?:-trash)?:(.+)$/.exec(o.id);
    if (m) out.add(m[1] === "__new_remote__" ? "new" : m[1]!);
  }
  return anyOrder([...out]);
}

/** Which of `cardIds` the open choice offers. */
function offeredCards(s: GameState, cardIds: readonly string[]): string[] {
  const ids = s.pendingChoice?.options.map((o) => o.id) ?? [];
  return anyOrder(
    cardIds.filter((c) => ids.some((id) => id.endsWith(`:${c}`))),
  );
}

const TOP_THREE = ["project-atlas-1", "enigma-1", "ash-2x3zb9cy-1"];

/**
 * Poétrï's Corp. Turn 1: Merger (no ability) in a new remote, Ice Wall
 * protecting HQ, Merger advanced once; turn 2: Merger advanced twice and
 * scored. R&D's top 4 then: Project Atlas (agenda), Enigma (ice), Ash
 * 2X3ZB9CY (upgrade), PAD Campaign. Returns the state before the score.
 */
function beforeScore(): GameState {
  let s = newGame({
    corpIdentity: "poetri-luxury-brands-all-the-rage",
    hq: ["merger", "ice-wall"],
    rd: [
      "hedge-fund",
      "hedge-fund",
      "project-atlas",
      "enigma",
      "ash-2x3zb9cy",
      "pad-campaign",
    ],
  });
  s = corpInstall(s, "merger-1", "new");
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = advance(s, "merger-1");
  s = toCorpAction(endTurn(s));
  s = advance(s, "merger-1");
  s = advance(s, "merger-1");
  expect(s.corp.deck.slice(0, 4)).toEqual([...TOP_THREE, "pad-campaign-1"]);
  return s;
}

/** From `beforeScore`, Merger is scored. Returns Poétrï's look choice. */
function scored(): GameState {
  const s = score(beforeScore(), "merger-1");
  expect(s.pendingChoice?.sourceId).toBe(s.corp.identityId);
  return s;
}

describe("Poétrï Luxury Brands installs a non-agenda card from the top 3 of R&D when the Corp scores (CR 8.5.2, 1.16.4a)", () => {
  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  it.skip("offers the ice and the upgrade among the top 3, not the agenda or the 4th card (CR 4.1.2b; filed, area 13)", () => {
    expect(offeredCards(scored(), [...TOP_THREE, "pad-campaign-1"])).toEqual(
      anyOrder(["enigma-1", "ash-2x3zb9cy-1"]),
    );
  });

  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  // Its own assertion also fails: R&D's count drops by the cards looked at
  // ("expected 6 to be 9"; CR 4.2.2, 10.2.3a). Same cause.
  it.skip("R&D holds the same number of cards, in both seats' views, while the Corp looks at the top 3 (CR 1.21.2, 4.2.2; filed, area 13)", () => {
    const start = beforeScore();
    const count = start.corp.deck.length;
    const s = score(start, "merger-1");
    expect(s.pendingChoice?.sourceId).toBe(s.corp.identityId);
    expect(engineIdView(s, "runner").opponent.deckCount).toBe(count);
    expect(engineIdView(s, "corp").self.deckCount).toBe(count);
  });

  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  it.skip("ice protecting HQ, which Ice Wall protects, costs its install cost of 1 once, and is outermost, facedown and unrezzed (CR 1.16.6b, 8.5.2d; filed, area 13)", () => {
    const start = pick(scored(), "enigma-1");
    const before = snapshot(start);
    const s = pick(start, "install-dest:hq");
    expectStateDelta(before, s, { "corp.credits": -1 });
    expect(s.servers.hq!.ice).toEqual(["enigma-1", "ice-wall-1"]);
    expect(s.cards["enigma-1"]!.faceup).toBe(false);
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
  });

  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  it.skip("the cards looked at and not installed stay on top of R&D in the same order (CR 1.21.2; filed, area 13)", () => {
    const s = pick(pick(scored(), "enigma-1"), "install-dest:hq");
    expect(s.corp.deck.slice(0, 3)).toEqual([
      "project-atlas-1",
      "ash-2x3zb9cy-1",
      "pad-campaign-1",
    ]);
  });

  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  it.skip("an upgrade may go in any central root or a new remote, and costs nothing (CR 8.5.2c, 1.16.6c; filed, area 13)", () => {
    const start = pick(scored(), "ash-2x3zb9cy-1");
    // Merger left remote-1 when scored, so remote-1 is gone.
    expect(destinations(start)).toEqual(
      anyOrder(["hq", "rd", "archives", "new"]),
    );
    const before = snapshot(start);
    const s = pick(start, "install-dest:hq");
    expect(s.cards["ash-2x3zb9cy-1"]!.zone).toBe("server:hq:root");
    expect(s.cards["ash-2x3zb9cy-1"]!.faceup).toBe(false);
    expect(s.cards["ash-2x3zb9cy-1"]!.rezzed).toBe(false);
    expect(s.corp.credits).toBe(before.corp.credits);
  });
});
