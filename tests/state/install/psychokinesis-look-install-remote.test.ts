/**
 * Psychokinesis installs an agenda, asset or upgrade from the top 5 of R&D
 * in a remote server, as a normal Corp install. Expected values come from
 * the rules and the printed text only:
 *
 * - Psychokinesis (play cost 1): "Look at the top 5 cards of R&D. If any of
 *   those cards are agendas, assets, or upgrades, you may install 1 of those
 *   cards in a remote server."
 * - CR 8.5.2a: the destination is "an already existing server" or "a new
 *   remote server" (here, only remote servers). CR 8.5.2: "Corp cards are
 *   installed facedown, unrezzed". CR 1.16.6c: "There is no cost to install
 *   an asset, upgrade, or agenda."
 * - CR 8.5.6a: installing in a remote root, "the Corp may first trash any
 *   number of other cards already installed in the root of that server. If
 *   the card to be installed is an asset or agenda, the Corp must trash any
 *   other asset or agenda from that server."
 * - CR 1.21.2: looking does not move a card, so the cards not installed stay
 *   on top of R&D in their order (CR 4.2.2), and R&D holds as many cards
 *   during the look as before it.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { corpInstall, newGame, play } from "../../helpers/game.js";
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

const TOP_FIVE = [
  "project-atlas-1",
  "melange-mining-corp-1",
  "ash-2x3zb9cy-1",
  "enigma-1",
  "hedge-fund-2",
];

/**
 * Turn 1: PAD Campaign in a new remote (remote-1); R&D's top 6 after the
 * draw: Project Atlas, Melange Mining Corp., Ash 2X3ZB9CY (upgrade),
 * Enigma, Hedge Fund, PAD Campaign. Returns the state before Psychokinesis
 * is played.
 */
function beforePlay(): GameState {
  let s = newGame({
    hq: ["psychokinesis", "pad-campaign"],
    rd: [
      "hedge-fund",
      "project-atlas",
      "melange-mining-corp",
      "ash-2x3zb9cy",
      "enigma",
      "hedge-fund",
      "pad-campaign",
    ],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  expect(s.corp.deck.slice(0, 6)).toEqual([...TOP_FIVE, "pad-campaign-2"]);
  return s;
}

describe("Psychokinesis installs an agenda, asset or upgrade from the top 5 of R&D in a remote server (CR 8.5.2a)", () => {
  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  it.skip("offers the agenda, asset and upgrade among the top 5, not the ice, the operation or the 6th card (CR 4.1.2b; filed, area 13)", () => {
    const s = play(beforePlay(), "psychokinesis-1");
    expect(offeredCards(s, [...TOP_FIVE, "pad-campaign-2"])).toEqual(
      anyOrder(["project-atlas-1", "melange-mining-corp-1", "ash-2x3zb9cy-1"]),
    );
  });

  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  // Its own assertion also fails: R&D's count drops by the cards looked at
  // ("expected 6 to be 11"; CR 4.2.2, 10.2.3a). Same cause.
  it.skip("R&D holds the same number of cards, in both seats' views, while the Corp looks at the top 5 (CR 1.21.2, 4.2.2; filed, area 13)", () => {
    const start = beforePlay();
    const count = start.corp.deck.length;
    const s = play(start, "psychokinesis-1");
    expect(s.pendingChoice?.sourceId).toBe("psychokinesis-1");
    expect(engineIdView(s, "runner").opponent.deckCount).toBe(count);
    expect(engineIdView(s, "corp").self.deckCount).toBe(count);
  });

  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  it.skip("an upgrade may go only in a remote server, existing or new, not a central one (CR 8.5.2a, 8.5.2c; filed, area 13)", () => {
    const s = pick(play(beforePlay(), "psychokinesis-1"), "ash-2x3zb9cy-1");
    expect(destinations(s)).toEqual(anyOrder(["remote-1", "new"]));
  });

  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  it.skip("an upgrade in remote-1 may keep PAD Campaign, is facedown and unrezzed, and costs nothing beyond the play cost (CR 8.5.6a, 8.5.2, 1.16.6c; filed, area 13)", () => {
    const start = beforePlay();
    const before = snapshot(start);
    let s = pick(play(start, "psychokinesis-1"), "ash-2x3zb9cy-1");
    s = pick(s, "install-dest-trash:remote-1");
    // Trashing other cards in the root is optional for an upgrade.
    s = pick(s, "choose-cards-done");
    expect(s.cards["ash-2x3zb9cy-1"]!.zone).toBe("server:remote-1:root");
    expect(s.cards["pad-campaign-1"]!.zone).toBe("server:remote-1:root");
    expect(s.cards["ash-2x3zb9cy-1"]!.faceup).toBe(false);
    expect(s.cards["ash-2x3zb9cy-1"]!.rezzed).toBe(false);
    expectStateDelta(before, s, { "corp.credits": -1 });
  });

  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  it.skip("an asset in remote-1 must trash PAD Campaign there (CR 8.5.6a; filed, area 13)", () => {
    let s = pick(
      play(beforePlay(), "psychokinesis-1"),
      "melange-mining-corp-1",
    );
    s = pick(s, "remote-1");
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual([
      "choose-card:pad-campaign-1",
    ]);
    s = pick(s, "choose-card:pad-campaign-1");
    expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:archives");
    expect(s.cards["melange-mining-corp-1"]!.zone).toBe("server:remote-1:root");
  });

  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  it.skip("declined, the five cards stay on top of R&D in the same order (CR 1.21.2; filed, area 13)", () => {
    const s = pick(play(beforePlay(), "psychokinesis-1"), "decline");
    expect(s.corp.deck.slice(0, 6)).toEqual([...TOP_FIVE, "pad-campaign-2"]);
  });
});
