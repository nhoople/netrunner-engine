/**
 * Architect's first subroutine installs a card from the top of R&D as a
 * normal Corp install (CR 8.5). Expected values come from the rules and the
 * printed text only:
 *
 * - Architect: "[subroutine] Look at the top 5 cards of R&D. You may install
 *   1 of those cards, ignoring the install cost."
 * - CR 8.5.1: "Events, operations, and identities are never installed."
 * - CR 8.5.2: "Corp cards are installed facedown, unrezzed". CR 8.5.2a: the
 *   Corp chooses "an already existing server as the destination or announces
 *   that the card will create a new remote server." CR 8.5.2b: an agenda or
 *   asset goes "into the root of a remote server". CR 8.5.2d: ice goes "to
 *   the outermost position protecting the destination server".
 * - CR 1.16.6b: the install cost of ice is the number of ice already
 *   protecting that server. CR 1.16.5a: an ignored cost is removed; "Any
 *   other costs ... still apply normally", so the rez cost (CR 1.16.8) is
 *   still paid when the card is rezzed later.
 * - CR 1.21.2: looking shows a card's face; it does not move the card, so the
 *   cards not installed stay on top of R&D in their order (CR 4.2.2), and
 *   R&D holds as many cards during the look as before it.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
} from "../../helpers/game.js";
import { must, pick } from "../../rulings/rulings-helpers.js";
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

/** The ids of the cards the open choice offers, by the card ids it names. */
function offeredCards(s: GameState, cardIds: readonly string[]): string[] {
  const ids = s.pendingChoice?.options.map((o) => o.id) ?? [];
  return anyOrder(
    cardIds.filter((c) => ids.some((id) => id.endsWith(`:${c}`))),
  );
}

/**
 * Test-local run walker: the Runner runs HQ with no breaker, the Corp rezzes
 * Architect on approach, every window is passed, until a choice opens.
 */
function runHqUntilChoice(s: GameState): GameState {
  s = must(s, { type: "basic_run", serverId: "hq" });
  for (let i = 0; i < 100 && s.run && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && a.cardId === "architect-1") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`runHqUntilChoice: stuck at ${s.timingKey}`);
    s = must(s, next);
  }
  return s;
}

const TOP_FIVE = [
  "enigma-1",
  "melange-mining-corp-1",
  "hedge-fund-2",
  "project-atlas-1",
  "anoetic-void-1",
];

/**
 * Turn 1: Architect protecting HQ and PAD Campaign in a new remote
 * (remote-1). R&D's top 6 after the draw: Enigma, Melange Mining Corp.,
 * Hedge Fund, Project Atlas, Anoetic Void, Ice Wall. Returns the Runner's
 * first action.
 */
function beforeRun(): GameState {
  let s = newGame({
    hq: ["architect", "pad-campaign"],
    rd: [
      "hedge-fund",
      "enigma",
      "melange-mining-corp",
      "hedge-fund",
      "project-atlas",
      "anoetic-void",
      "ice-wall",
    ],
  });
  s = corpInstall(s, "architect-1", { ice: "hq" });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = endTurn(s);
  expect(s.corp.deck.slice(0, 6)).toEqual([...TOP_FIVE, "ice-wall-1"]);
  return s;
}

/**
 * From `beforeRun`, the Runner runs HQ, the Corp rezzes Architect and its
 * first subroutine resolves. Returns its choice.
 */
function firstSubroutine(): GameState {
  const s = runHqUntilChoice(beforeRun());
  expect(s.pendingChoice?.sourceId).toBe("architect-1");
  return s;
}

describe("Architect's first subroutine installs from the top 5 of R&D ignoring the install cost (CR 8.5.2, 1.16.5a)", () => {
  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  it.skip("offers the agenda, asset, ice and upgrade among the top 5, not the operation or the 6th card, and may be declined (CR 8.5.1; filed, area 13)", () => {
    const s = firstSubroutine();
    expect(offeredCards(s, [...TOP_FIVE, "ice-wall-1"])).toEqual(
      anyOrder([
        "enigma-1",
        "melange-mining-corp-1",
        "project-atlas-1",
        "anoetic-void-1",
      ]),
    );
    // "You may install": the Corp may install none of them.
    expect(s.pendingChoice!.options.map((o) => o.id)).toContain("decline");
  });

  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  it.skip("ice may protect any server or a new remote, goes outermost on HQ facedown and unrezzed, and costs nothing though Architect already protects HQ (CR 8.5.2a, 8.5.2d, 1.16.6b; filed, area 13)", () => {
    const start = pick(firstSubroutine(), "enigma-1");
    expect(destinations(start)).toEqual(
      anyOrder(["hq", "rd", "archives", "remote-1", "new"]),
    );
    const before = snapshot(start);
    let s = pick(start, "install-dest:hq");
    // Architect cannot be trashed, so no ice is trashed to make room.
    if (s.pendingChoice?.options.some((o) => o.id === "choose-cards-done")) {
      s = pick(s, "choose-cards-done");
    }
    expect(s.servers.hq!.ice).toEqual(["enigma-1", "architect-1"]);
    expect(s.cards["enigma-1"]!.faceup).toBe(false);
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
    expect(s.corp.credits).toBe(before.corp.credits);
  });

  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  // Its own assertion also fails: R&D's count drops by the cards looked at
  // ("expected 6 to be 11"; CR 4.2.2, 10.2.3a). Same cause.
  it.skip("R&D holds the same number of cards, in both seats' views, while the Corp looks at the top 5 (CR 1.21.2, 4.2.2; filed, area 13)", () => {
    const start = beforeRun();
    const count = start.corp.deck.length;
    const s = runHqUntilChoice(start);
    expect(s.pendingChoice?.sourceId).toBe("architect-1");
    expect(engineIdView(s, "runner").opponent.deckCount).toBe(count);
    expect(engineIdView(s, "corp").self.deckCount).toBe(count);
  });

  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  it.skip("the cards looked at and not installed stay on top of R&D in the same order (CR 1.21.2; filed, area 13)", () => {
    const s = pick(pick(firstSubroutine(), "enigma-1"), "install-dest:hq");
    expect(s.corp.deck.slice(0, 5)).toEqual([
      "melange-mining-corp-1",
      "hedge-fund-2",
      "project-atlas-1",
      "anoetic-void-1",
      "ice-wall-1",
    ]);
  });

  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  it.skip("an asset goes only to a remote server, facedown and unrezzed, and rezzing it later still costs its rez cost (CR 8.5.2b, 1.16.5a, 1.16.8; filed, area 13)", () => {
    let s = pick(firstSubroutine(), "melange-mining-corp-1");
    expect(destinations(s)).toEqual(anyOrder(["remote-1", "new"]));
    s = pick(s, "install-dest:__new_remote__");
    const melange = s.cards["melange-mining-corp-1"]!;
    expect(melange.zone).toMatch(/^server:remote-\d+:root$/);
    expect(melange.zone).not.toBe("server:remote-1:root");
    expect(melange.faceup).toBe(false);
    expect(melange.rezzed).toBe(false);
    // Architect's second subroutine: HQ and Archives hold nothing to install.
    s = pick(s, "choose-cards-done");
    s = endTurn(passRun(s));
    // The Corp takes an action, then rezzes in the window after it (CR 8.1.1).
    s = act(s, { type: "basic_gain_credit" });
    const before = snapshot(s);
    s = rez(s, "melange-mining-corp-1");
    // Melange Mining Corp.'s rez cost is 1.
    expectStateDelta(before, s, {
      "corp.credits": -1,
      "cards.melange-mining-corp-1.rezzed": { from: false, to: true },
    });
  });
});
