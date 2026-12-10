/**
 * Amazon Industrial Zone's rez still charges the ice's additional costs
 * (area 7, rez and derez; written from the rules and printed text alone).
 *
 * Amazon Industrial Zone: "Whenever you install a piece of ice protecting
 * this server, you may immediately rez it, lowering its rez cost by 3."
 *
 * The ability lowers the rez cost and says nothing of additional costs, so
 * they still apply. CR 8.1.2d: "Before rezzing a card, the Corp must pay
 * that card's rez cost. This includes both rezzing in a paid ability window
 * and rezzing through a card ability. Card abilities can modify or ignore
 * rez costs, but must state this explicitly." CR 8.1.2e: "the Corp pays its
 * rez cost (accounting for any modifiers or additional costs)". CR 1.16.4c:
 * if the player declines an additional cost, "the card is not installed,
 * rezzed, or played."
 *
 * - Archer: "As an additional cost to rez this ice, forfeit 1 agenda." Rez
 *   cost 4, lowered by 3 to 1. With an agenda to forfeit, the rez forfeits
 *   it; with none, Archer cannot be rezzed.
 * - Hernando Cortez: "If the Corp has at least 10[credit], as an additional
 *   cost to rez each piece of ice, the Corp must spend credits equal to the
 *   number of subroutines on that ice." Enigma: rez cost 3, lowered by 3 to
 *   0, and 2 subroutines, so the rez spends 2 credits.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const AIZ = "amazon-industrial-zone-1";
const ARCHER = "archer-1";
const ENIGMA = "enigma-1";
const TAKEOVER = "hostile-takeover-1";
const CORTEZ = "hernando-cortez-1";

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

/** Amazon Industrial Zone installed in a new remote and rezzed; returns the state and its server. */
function withZone(s: GameState) {
  s = corpInstall(s, AIZ, "new");
  s = rez(s, AIZ);
  return { s, server: serverOf(s, AIZ) };
}

/**
 * Install `iceId` protecting `server` and take Amazon Industrial Zone's
 * offer to rez it, if offered, answering any cost choice with the first option.
 */
function installAndAcceptRez(
  s: GameState,
  iceId: string,
  server: ReturnType<typeof serverOf>,
): GameState {
  s = corpInstall(s, iceId, { ice: server });
  const offer = s.pendingChoice?.options.find((o) => o.id.includes(iceId));
  if (offer) s = choose(s, offer.id);
  for (let i = 0; i < 3 && s.pendingChoice; i++) {
    s = choose(s, s.pendingChoice.options[0]!.id);
  }
  return s;
}

describe("Amazon Industrial Zone: its rez lowers the rez cost by 3 and still charges additional costs (CR 8.1.2d, 8.1.2e, 1.16.4c)", () => {
  it("Archer rezzed through Amazon Industrial Zone forfeits the scored agenda and spends 1 credit (4 lowered by 3)", () => {
    let s = newGame({
      hq: ["hostile-takeover", "amazon-industrial-zone", "archer"],
    });
    setZone(s, "corp:hq", [TAKEOVER, AIZ, ARCHER]);
    s = installAndScore(s, TAKEOVER);
    // The default Corp identity offers to add a card from Archives on a score.
    if (s.pendingChoice) s = choose(s, "decline");
    s = toCorpAction(endTurn(s));
    expect(s.corp.scoreArea).toContain(TAKEOVER);
    const zone = withZone(s);
    s = zone.s;
    const before = snapshot(s);
    s = installAndAcceptRez(s, ARCHER, zone.server);
    expect(s.cards[ARCHER]?.rezzed).toBe(true);
    expect(s.corp.scoreArea).not.toContain(TAKEOVER);
    // Archer is the first ice on the server: no install cost.
    expectStateDelta(before, s, { "corp.credits": -1 });
  });

  it("with no agenda to forfeit, Archer installed protecting the server cannot be rezzed by Amazon Industrial Zone (CR 1.16.4c)", () => {
    let s = newGame({ hq: ["amazon-industrial-zone", "archer"] });
    setZone(s, "corp:hq", [AIZ, ARCHER]);
    const zone = withZone(s);
    s = zone.s;
    // Credits enough for any rez cost: only the forfeit is missing.
    s.corp.credits = 10;
    expect(s.corp.scoreArea).toEqual([]);
    s = installAndAcceptRez(s, ARCHER, zone.server);
    expect(s.cards[ARCHER]?.zone).toBe(`server:${zone.server}:ice`);
    expect(s.cards[ARCHER]?.rezzed).toBe(false);
    expect(s.corp.credits).toBe(10);
  });

  it("with Hernando Cortez installed and the Corp at 12 credits, Enigma rezzed through Amazon Industrial Zone spends 2 credits (0 rez cost plus 2 subroutines)", () => {
    let s = newGame({
      hq: ["amazon-industrial-zone", "enigma"],
      grip: ["hernando-cortez"],
    });
    setZone(s, "corp:hq", [AIZ, ENIGMA]);
    const zone = withZone(s);
    s = endTurn(zone.s);
    s = runnerInstall(s, CORTEZ);
    s = toCorpAction(endTurn(s));
    // The Corp's pool at 10 or more, so Cortez applies: how it got there is not under test.
    s.corp.credits = 12;
    const before = snapshot(s);
    s = installAndAcceptRez(s, ENIGMA, zone.server);
    expect(s.cards[ENIGMA]?.rezzed).toBe(true);
    // Enigma is the first ice on the server: no install cost.
    expectStateDelta(before, s, { "corp.credits": -2 });
  });
});
