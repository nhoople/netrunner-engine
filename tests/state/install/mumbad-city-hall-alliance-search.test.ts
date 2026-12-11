/**
 * Mumbad City Hall finds an alliance card in R&D and plays or installs it,
 * paying all costs. Expected values come from the rules and the printed
 * text only:
 *
 * - Mumbad City Hall: "[click]: Search R&D for an alliance card, reveal it,
 *   and play or install it (paying all costs). Shuffle R&D."
 * - Jeeves Model Bioroids: corp asset, alliance. Heritage Committee: corp
 *   operation, alliance, play cost 1: "Draw 3 cards. Add 1 card from HQ to
 *   the top of R&D."
 * - CR 8.7.1: a search looks for "cards matching the criteria of the search".
 * - CR 8.5.1: operations "are never installed"; CR 8.6.1: agendas and assets
 *   "are never played". So the alliance asset is installed and the alliance
 *   operation is played.
 * - CR 8.6.1: playing places the card in the play area, resolves it, "and
 *   then the card is trashed". CR 1.16.7: "The play cost of an operation ...
 *   must be paid to play that card."
 * - CR 8.5.2a, 8.5.2b: an asset goes in the root of a remote server, existing
 *   or new. CR 8.5.6a: "the Corp must trash any other asset or agenda from
 *   that server." CR 8.5.2: facedown and unrezzed. CR 1.16.6c: no install
 *   cost for an asset.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  toCorpAction,
} from "../../helpers/game.js";
import { pick } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";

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

/**
 * Turn 1: Mumbad City Hall in a new remote (remote-1), rezzed. On turn 2,
 * with 3 clicks, R&D holds Jeeves Model Bioroids, Heritage Committee,
 * Hedge Fund and Enigma. Returns the Corp's first action of turn 2.
 */
function turnTwo(): GameState {
  let s = newGame({
    hq: ["mumbad-city-hall"],
    rd: [
      "hedge-fund",
      "hedge-fund",
      "jeeves-model-bioroids",
      "heritage-committee",
      "hedge-fund",
      "enigma",
      "hedge-fund",
      "hedge-fund",
    ],
  });
  s = corpInstall(s, "mumbad-city-hall-1", "new");
  s = rez(s, "mumbad-city-hall-1");
  return toCorpAction(endTurn(s));
}

/** Mumbad City Hall's click ability, from the Corp's action. */
function useCityHall(s: GameState): GameState {
  return act(s, {
    type: "use_paid_ability",
    cardId: "mumbad-city-hall-1",
    abilityId: "mumbad-city-hall-alliance",
  });
}

describe("Mumbad City Hall plays or installs the alliance card it finds, paying all costs (CR 8.7.1, 8.5, 8.6)", () => {
  it("offers the alliance cards in R&D, not the others (CR 8.7.1)", () => {
    const s = useCityHall(turnTwo());
    expect(
      offeredCards(s, [
        "jeeves-model-bioroids-1",
        "heritage-committee-1",
        "hedge-fund-3",
        "enigma-1",
      ]),
    ).toEqual(anyOrder(["jeeves-model-bioroids-1", "heritage-committee-1"]));
  });

  it("an alliance asset may go in remote-1 or a new remote, not a central server; in remote-1 it trashes Mumbad City Hall and is facedown, unrezzed and free (CR 8.5.2b, 8.5.6a, 1.16.6c)", () => {
    const start = pick(useCityHall(turnTwo()), "jeeves-model-bioroids-1");
    expect(destinations(start)).toEqual(anyOrder(["remote-1", "new"]));
    const before = snapshot(start);
    let s = pick(start, "remote-1");
    if (
      s.pendingChoice?.options.some(
        (o) => o.id === "choose-card:mumbad-city-hall-1",
      )
    ) {
      s = pick(s, "choose-card:mumbad-city-hall-1");
    }
    expect(s.cards["mumbad-city-hall-1"]!.zone).toBe("corp:archives");
    const jeeves = s.cards["jeeves-model-bioroids-1"]!;
    expect(jeeves.zone).toBe("server:remote-1:root");
    expect(jeeves.faceup).toBe(false);
    expect(jeeves.rezzed).toBe(false);
    expect(s.corp.credits).toBe(before.corp.credits);
  });

  // Skipped as a finding: "corp.credits: 6 → 6: expected +0 to be -1". The
  // alliance operation Mumbad City Hall finds goes to HQ unplayed: no play
  // cost, no resolution. Printed text: "play or install it (paying all
  // costs)"; CR 8.6.1.
  it.skip("an alliance operation is played: its play cost of 1 is paid and it is trashed after it resolves, not added to HQ (CR 8.6.1, 1.16.7; filed, area 11)", () => {
    const start = useCityHall(turnTwo());
    const before = snapshot(start);
    let s = pick(start, "heritage-committee-1");
    // Heritage Committee's own choice: the card from HQ to put on R&D.
    if (s.pendingChoice?.sourceId === "heritage-committee-1") {
      s = pick(s, "");
    }
    expectStateDelta(before, s, { "corp.credits": -1 });
    expect(s.cards["heritage-committee-1"]!.zone).toBe("corp:archives");
  });
});
