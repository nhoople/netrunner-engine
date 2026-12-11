/**
 * Secure and Protect installs the ice it finds in R&D as a normal Corp
 * install, limited to central servers and 3 credits cheaper. Expected
 * values come from the rules and the printed text only:
 *
 * - Secure and Protect (play cost 1): "As an additional cost to play this
 *   operation, spend [click]. Search R&D for 1 piece of ice and reveal it.
 *   ... Install that ice protecting a central server, paying 3[credit] less."
 * - CR 8.7.1: a search looks for "cards matching the criteria of the search".
 * - CR 1.16.6b: the install cost of ice is "a number of credits equal to the
 *   number of pieces of ice already protecting the server".
 * - CR 1.16.2a: lower the cost by each effect that lowers it, then "if the
 *   value determined by this process is less than 0, set the value to 0."
 * - CR 8.5.2: "Corp cards are installed facedown, unrezzed". CR 8.5.2d: ice
 *   goes "to the outermost position protecting the destination server".
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  play,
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
 * Turn 1: four Ice Walls protecting HQ (three on turn 1, the fourth on
 * turn 2), then Secure and Protect is played with the last two clicks of
 * turn 2. R&D holds Enigma. Returns the state before the play.
 */
function fourIceOnHq(): GameState {
  let s = newGame({
    hq: ["secure-and-protect", "ice-wall", "ice-wall", "ice-wall", "ice-wall"],
    rd: [
      "hedge-fund",
      "hedge-fund",
      "enigma",
      "melange-mining-corp",
      "project-atlas",
    ],
  });
  // The credits to install four ice (0 + 1 + 2 + 3) are not under test.
  s.corp.credits = 20;
  for (const n of [1, 2, 3]) {
    s = corpInstall(s, `ice-wall-${n}`, { ice: "hq" });
  }
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, "ice-wall-4", { ice: "hq" });
  expect(s.servers.hq!.ice).toHaveLength(4);
  expect(s.corp.clicks).toBe(2);
  return s;
}

describe("Secure and Protect installs the ice it finds protecting a central server, paying 3 less (CR 8.5.2a, 1.16.2a)", () => {
  it("offers only the ice in R&D, and only central servers as its destination, not a remote or a new remote (CR 8.7.1, 8.5.2a)", () => {
    let s = newGame({
      hq: ["secure-and-protect", "pad-campaign"],
      rd: ["hedge-fund", "enigma", "melange-mining-corp", "project-atlas"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = play(s, "secure-and-protect-1");
    expect(
      offeredCards(s, [
        "enigma-1",
        "melange-mining-corp-1",
        "project-atlas-1",
        "hedge-fund-2",
      ]),
    ).toEqual(["enigma-1"]);
    s = pick(s, "enigma-1");
    expect(destinations(s)).toEqual(anyOrder(["hq", "rd", "archives"]));
  });

  it("protecting HQ, already protected by 4 ice, the install costs 4 − 3 = 1; with the play cost the Corp pays 2 (CR 1.16.6b, 1.16.2a)", () => {
    const start = fourIceOnHq();
    const before = snapshot(start);
    let s = play(start, "secure-and-protect-1");
    s = pick(s, "enigma-1");
    s = pick(s, "install-dest:hq");
    expectStateDelta(before, s, { "corp.credits": -2 });
    expect(s.servers.hq!.ice[0]).toBe("enigma-1");
    expect(s.cards["enigma-1"]!.faceup).toBe(false);
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
  });

  it("protecting R&D, with no ice, the install cost 0 − 3 stays 0; the Corp pays only the play cost (CR 1.16.2a)", () => {
    const start = fourIceOnHq();
    const before = snapshot(start);
    let s = play(start, "secure-and-protect-1");
    s = pick(s, "enigma-1");
    s = pick(s, "install-dest:rd");
    expectStateDelta(before, s, { "corp.credits": -1 });
    expect(s.servers.rd!.ice).toEqual(["enigma-1"]);
    expect(s.cards["enigma-1"]!.faceup).toBe(false);
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
  });
});
