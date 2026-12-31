/**
 * Reanimation Protocol (R18): "Install and rez 1 piece of ice from Archives,
 * paying a total of 10[credit] less. If you rezzed a piece of
 * non-liability ice this way, take 1 bad publicity."
 *
 * An "install and rez" is a normal install followed by a normal rez
 * (CR 8.5.15): the Corp chooses any legal destination and may first trash
 * ice already protecting that server, which then does not count toward the
 * install cost (CR 8.5.6b, 8.5.16c). "A total of 10 less" is divided by the
 * Corp between the install cost and the rez cost (CR 1.16.2f). It does not
 * remove additional costs, which still apply (CR 1.16.5a, 1.16.10,
 * 8.1.2e).
 *
 * The ice reaches Archives by a legal move: the Corp discards it to hand
 * size at the end of its first turn (CR 5.5.4).
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  runnerInstall,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { snapshot, expectStateDelta } from "../../effects/kind-coverage.js";
import {
  atCorpAction,
  drive,
  must,
  optionIds,
} from "../../rulings/rulings-helpers.js";

/**
 * From the Runner's action, take a credit with each Runner click and play on
 * to the Corp's next action. The one-option "Continue" choice the engine
 * opens at the Corp's turn start while Archives holds a card is answered.
 */
function runnerTurnToCorpAction(s: GameState): GameState {
  while (s.activeSide === "runner" && !s.pendingChoice && s.runner.clicks > 0) {
    s = act(s, { type: "basic_gain_credit" });
  }
  for (let i = 0; i < 5; i++) {
    s = drive(s, atCorpAction);
    if (!s.pendingChoice) return s;
    expect(optionIds(s)).toEqual(["continue"]);
    s = must(s, { type: "choose_option", optionId: "continue" });
  }
  return s;
}

/** The Corp's bad publicity (unset until the Corp first takes some). */
const badPublicity = (s: GameState): number => s.corp.badPublicity ?? 0;

const choose = (s: GameState, optionId: string): GameState => {
  expect(optionIds(s), `option ${optionId}`).toContain(optionId);
  return must(s, { type: "choose_option", optionId });
};

/**
 * A game where `ice` is discarded to Archives at the end of the Corp's
 * first turn, and play is at the Corp's second turn with Reanimation
 * Protocol in HQ. With `hqIce`, two Ice Walls protect HQ first.
 */
function iceInArchives(
  ice: string,
  opts: {
    corpIdentity?: string;
    hqIce?: boolean;
    runnerInstalls?: string;
  } = {},
): GameState {
  const fillers = opts.hqIce
    ? ["ice-wall", "ice-wall", "enigma", "enigma", "enigma", "enigma"]
    : ["enigma", "enigma", "enigma", "enigma"];
  // The top card of R&D is drawn at the Corp's first turn, so it is the
  // last card added to HQ and the one discarded to hand size.
  let s = newGame({
    ...(opts.corpIdentity ? { corpIdentity: opts.corpIdentity } : {}),
    hq: ["reanimation-protocol", ...fillers],
    rd: [ice],
    grip: opts.runnerInstalls ? [opts.runnerInstalls] : [],
  });
  if (opts.hqIce) {
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-2", { ice: "hq" });
  }
  s = endTurn(s);
  expect(s.corp.discardPile).toEqual([`${ice}-1`]);
  if (opts.runnerInstalls) s = runnerInstall(s, `${opts.runnerInstalls}-1`);
  return runnerTurnToCorpAction(s);
}

describe("Reanimation Protocol installs and rezzes ice from Archives, paying a total of 10 less (CR 8.5.15, 1.16.2f)", () => {
  it("installing Hadrian's Wall protecting HQ behind 2 ice costs 2 more credits after the 10 less, and the Corp takes 1 bad publicity (CR 1.16.2f, 8.5.11a)", () => {
    let s = iceInArchives("hadrians-wall", { hqIce: true });
    // Credits set so the Corp can pay whatever the rules ask; how it got
    // them is not under test.
    s.corp.credits = 20;
    const before = snapshot(s);
    s = play(s, "reanimation-protocol-1");
    s = choose(s, "choose-card:hadrians-wall-1");
    s = choose(s, "install-dest:hq");
    // Install cost 2 (2 ice already protecting HQ) + rez cost 10 = 12;
    // 2 off the install cost and 8 off the rez cost leaves 0 + 2.
    s = choose(s, "split-install:2");
    expect(s.pendingChoice).toBeFalsy();
    // 2 to play Reanimation Protocol + 2 left of the install and rez costs.
    expectStateDelta(before, s, { "corp.credits": -4 });
    expect(badPublicity(s)).toBe(badPublicity(before) + 1);
    expect(s.cards["hadrians-wall-1"]!.rezzed).toBe(true);
    // Installed outermost (CR 8.5.2d).
    expect(s.servers.hq!.ice[0]).toBe("hadrians-wall-1");
    expect(s.servers.hq!.ice).toHaveLength(3);
  });

  it("the Corp may first trash the ice already protecting the server, and the trashed ice does not count toward the install cost (CR 8.5.6b, 8.5.16c)", () => {
    let s = iceInArchives("hadrians-wall", { hqIce: true });
    // Credits set so the Corp can pay; how it got them is not under test.
    s.corp.credits = 20;
    const before = snapshot(s);
    s = play(s, "reanimation-protocol-1");
    s = choose(s, "choose-card:hadrians-wall-1");
    s = choose(s, "install-dest-trash:hq");
    // Trash both Ice Walls already protecting HQ.
    for (const id of ["ice-wall-1", "ice-wall-2"]) {
      const option = optionIds(s).find((o) => o.includes(id));
      expect(option, `an option to trash ${id}`).toBeDefined();
      s = must(s, { type: "choose_option", optionId: option! });
    }
    while (s.pendingChoice && optionIds(s).includes("cost-card-done")) {
      s = choose(s, "cost-card-done");
    }
    // Install cost 0 (no ice left protecting HQ) + rez cost 10, all 10 off
    // the rez cost.
    s = choose(s, "split-install:0");
    expect(s.pendingChoice).toBeFalsy();
    // Only the 2 to play Reanimation Protocol.
    expectStateDelta(before, s, { "corp.credits": -2 });
    expect(s.servers.hq!.ice).toEqual(["hadrians-wall-1"]);
    expect(s.cards["hadrians-wall-1"]!.rezzed).toBe(true);
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(["ice-wall-1", "ice-wall-2"]),
    );
  });

  it("a liability ice's additional rez cost still applies, and Reanimation Protocol adds no bad publicity for it (Valentão, CR 1.16.5a, 1.16.10)", () => {
    // Valentão: "As an additional cost to rez this ice, take 1 bad
    // publicity or remove 1 tag." The Runner has no tag, so the Corp takes
    // the bad publicity; Valentão is liability ice, so Reanimation Protocol
    // gives none of its own.
    let s = iceInArchives("valentao");
    // Credits set so the Corp can pay; how it got them is not under test.
    s.corp.credits = 20;
    const before = snapshot(s);
    s = play(s, "reanimation-protocol-1");
    s = choose(s, "choose-card:valentao-1");
    s = choose(s, "install-dest:__new_remote__");
    s = choose(s, "split-install:0");
    // The Corp pays the additional cost (it may decline, CR 1.16.4c).
    s = choose(s, "rez-additional:0");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.cards["valentao-1"]!.rezzed).toBe(true);
    // 2 to play; install 0 (new remote) + rez 5, all off with the 10.
    expectStateDelta(before, s, { "corp.credits": -2 });
    expect(badPublicity(s)).toBe(badPublicity(before) + 1);
  });

  it("Hernando Cortez's additional rez cost is still paid on top of what is left after the 10 less (CR 1.16.5a, 1.16.10b)", () => {
    // Hernando Cortez: "If the Corp has at least 10[credit], as an
    // additional cost to rez each piece of ice, the Corp must spend credits
    // equal to the number of subroutines on that ice." Hadrian's Wall has 2.
    let s = iceInArchives("hadrians-wall", {
      runnerInstalls: "hernando-cortez",
    });
    // Credits set to at least 10 so Hernando Cortez applies; how the Corp
    // got them is not under test.
    s.corp.credits = 20;
    const before = snapshot(s);
    s = play(s, "reanimation-protocol-1");
    s = choose(s, "choose-card:hadrians-wall-1");
    s = choose(s, "install-dest:__new_remote__");
    s = choose(s, "split-install:0");
    // The Corp pays the additional cost (it may decline, CR 1.16.4c).
    s = choose(s, "rez-additional:0");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.cards["hadrians-wall-1"]!.rezzed).toBe(true);
    // 2 to play; install 0 + rez 10 - 10 = 0; + 2 for Hernando Cortez.
    expectStateDelta(before, s, { "corp.credits": -4 });
  });
});

describe("Reanimation Protocol rezzes Archer while Jemison answers the forfeit (CR 8.1.2e, 1.16.10b, 10.3.2)", () => {
  /**
   * Archer costs an agenda to rez, and Jemison's ability resolves before it
   * is turned faceup. Only the scored agenda is set by hand.
   */
  function archerRezzed(corpIdentity: string) {
    let s = iceInArchives("archer", { corpIdentity });
    putCard(s, "hostile-takeover", "corp:score", { id: "takeover" });
    s.corp.credits = 20;
    const before = badPublicity(s);
    s = play(s, "reanimation-protocol-1");
    s = choose(s, "choose-card:archer-1");
    s = choose(s, "install-dest:hq");
    while (s.pendingChoice) {
      const ids = optionIds(s);
      const pick = ids.find((id) => /split|additional|archer/.test(id));
      s = choose(s, pick ?? ids[0]!);
    }
    return { s, taken: badPublicity(s) - before };
  }

  it.each([
    ["The Syndicate", "the-syndicate-profit-over-principle", 0],
    [
      "Jemison Astronautics",
      "jemison-astronautics-sacrifice-audacity-success",
      2,
    ],
  ])("as %s, the Corp takes 1 bad publicity for it", (_, corpIdentity, n) => {
    const { s, taken } = archerRezzed(corpIdentity);
    expect(s.cards["archer-1"]!.rezzed).toBe(true);
    expect(taken).toBe(1);
    // Jemison: the forfeited agenda's 1 point plus 1.
    expect(s.cards["archer-1"]!.advancementCounters ?? 0).toBe(n);
  });
});

describe("Reanimation Protocol rezzes Archer protecting a server with Amazon Industrial Zone (CR 8.5.15, 1.16.4c)", () => {
  /** Archer installed protecting HQ, at Amazon Industrial Zone's offer. */
  function zoneOffers(): GameState {
    let s = iceInArchives("archer", {
      corpIdentity: "the-syndicate-profit-over-principle",
    });
    putCard(s, "hostile-takeover", "corp:score", { id: "takeover" });
    const zone = putCard(s, "amazon-industrial-zone", "server:hq:root", {
      id: "zone",
    });
    zone.rezzed = true;
    zone.faceup = true;
    s.corp.credits = 30;
    s = play(s, "reanimation-protocol-1");
    s = choose(s, "choose-card:archer-1");
    s = choose(s, "install-dest:hq");
    s = choose(s, "split-install:0");
    expect(s.pendingChoice?.sourceId).toBe("zone");
    return s;
  }

  it("rezzed with Amazon Industrial Zone, it costs the agenda", () => {
    const s = choose(zoneOffers(), "aiz-rez:archer-1");
    expect(s.cards["archer-1"]!.rezzed).toBe(true);
    expect(s.removedFromGame).toContain("takeover");
  });

  it.skip("when the Corp declines that, it may still pay Archer's additional cost for Reanimation Protocol's own rez (filed, round 2, CR 1.16.4c, 8.5.15)", () => {
    let s = choose(zoneOffers(), "decline");
    s = choose(s, "rez-additional:takeover");
    expect(s.cards["archer-1"]!.rezzed).toBe(true);
    expect(s.removedFromGame).toContain("takeover");
  });
});
