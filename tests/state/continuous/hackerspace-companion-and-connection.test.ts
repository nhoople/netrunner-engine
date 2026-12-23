/**
 * Hackerspace gives +2 maximum hand size only while it hosts both a
 * companion and a connection (CR 5.5.3a, card text).
 *
 * - Hackerspace: "You can install unique companion resources and unique
 *   connection resources onto this resource. Each resource installed this
 *   way costs 1[credit] less to install. While this resource has a hosted
 *   companion and a hosted connection, you get +2 maximum hand size."
 * - Mystic Maemi: a unique companion resource, install cost 1.
 * - Kati Jones: a unique connection resource, install cost 2.
 *
 * Set up by legal actions only, on the Runner's first turn with 5 credits.
 * The hand size is read after Mystic Maemi goes onto Hackerspace, the last
 * install in each case.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, endTurn, newGame, runnerInstall } from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HACKERSPACE = "hackerspace-1";

function runnerTurnOne(): GameState {
  const s = endTurn(
    newGame({ grip: ["hackerspace", "mystic-maemi", "kati-jones"] }),
  );
  expect(s.runner.credits).toBe(5);
  return s;
}

/** The Runner installs `cardId` from the grip onto Hackerspace. */
function installOnHackerspace(s: GameState, cardId: string): GameState {
  return act(s, {
    type: "basic_install",
    cardId,
    destination: { kind: "host_card", hostId: HACKERSPACE },
  });
}

function maxHandSize(s: GameState): number {
  const seen = getPublicView(s, "runner").self.maxHandSize;
  expect(getPublicView(s, "corp").opponent.maxHandSize).toBe(seen);
  return seen;
}

describe("Hackerspace needs a hosted companion and a hosted connection (CR 5.5.3a)", () => {
  it("Kati Jones and Mystic Maemi both hosted on Hackerspace: each costs 1 less, maximum hand size 7 (5 + 2) (CR 5.5.3a)", () => {
    let s = runnerTurnOne();
    s = runnerInstall(s, HACKERSPACE);
    expect(s.runner.credits).toBe(3);
    s = installOnHackerspace(s, "kati-jones-1");
    expect(s.runner.credits).toBe(2);
    s = installOnHackerspace(s, "mystic-maemi-1");
    expect(s.runner.credits).toBe(2);

    for (const id of ["kati-jones-1", "mystic-maemi-1"]) {
      expect(s.cards[id]!.zone).toBe("runner:installed");
      expect(s.cards[id]!.hostId).toBe(HACKERSPACE);
    }
    expect(maxHandSize(s)).toBe(7);
  });

  it("control: Kati Jones installed in the rig, not hosted, and Mystic Maemi hosted: maximum hand size 5 (CR 5.5.3a)", () => {
    let s = runnerTurnOne();
    s = runnerInstall(s, "kati-jones-1");
    expect(s.runner.credits).toBe(3);
    s = runnerInstall(s, HACKERSPACE);
    expect(s.runner.credits).toBe(1);
    s = installOnHackerspace(s, "mystic-maemi-1");
    expect(s.runner.credits).toBe(1);

    expect(s.cards["kati-jones-1"]!.zone).toBe("runner:installed");
    expect(s.cards["kati-jones-1"]!.hostId ?? null).toBeNull();
    expect(s.cards["mystic-maemi-1"]!.hostId).toBe(HACKERSPACE);
    expect(maxHandSize(s)).toBe(5);
  });
});
