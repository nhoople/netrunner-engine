/**
 * Arella Salvatore installs a card from HQ as a normal install (R33).
 *
 * Arella Salvatore: "Whenever an agenda is scored from this server, you
 * may install a card from HQ, ignoring all costs, and place 1 advancement
 * token on it."
 *
 * - The Corp chooses any destination the card may have (CR 8.5.2a); ice
 *   goes outermost (CR 8.5.2d).
 * - "Ignoring all costs" makes the install cost 0 (CR 1.16.5c): ice on a
 *   server that already has ice costs 0 instead of 1 (CR 8.5.11a).
 * - The card is installed facedown and unrezzed (CR 8.5.2), and gets 1
 *   advancement counter (the printed text).
 * - The install meets "whenever you install" conditions (CR 8.5.16f):
 *   Haas-Bioroid: Engineering the Future, "The first time you install a
 *   card each turn, gain 1[credit]."
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  score,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { optionIds, pick } from "../../rulings/rulings-helpers.js";

const ARELLA = "arella-salvatore-1";
const SLEEPERS = "domestic-sleepers-1";
const ENIGMA = "enigma-1";

/** The servers a destination choice offers, each once ("__new_remote__" for a new one). */
function offeredServers(s: GameState): string[] {
  const ids = optionIds(s).filter((id) => id.startsWith("install-dest"));
  return anyOrder([...new Set(ids.map((id) => id.split(":")[1]!))]);
}

/**
 * Turn 1: Domestic Sleepers (advancement requirement 2, no "when scored"
 * ability) in a new remote, Arella Salvatore in its root and rezzed, Ice
 * Wall protecting HQ. Turn 2: Domestic Sleepers advanced twice and scored
 * from Arella's server. Returns at Arella's choice.
 */
function scoreFromArellasServer(corpIdentity?: string) {
  let s = newGame({
    hq: ["domestic-sleepers", "arella-salvatore", "ice-wall", "enigma"],
    ...(corpIdentity ? { corpIdentity } : {}),
  });
  s = corpInstall(s, SLEEPERS, "new");
  const server = serverOf(s, SLEEPERS);
  s = corpInstall(s, ARELLA, { root: server });
  s = rez(s, ARELLA);
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = toCorpAction(endTurn(s));
  s = advance(s, SLEEPERS);
  s = advance(s, SLEEPERS);
  s = score(s, SLEEPERS);
  return { s, server };
}

describe("Arella Salvatore installs a card from HQ, ignoring all costs, with 1 advancement counter (CR 8.5.2, 8.5.2a, 1.16.5c)", () => {
  it("offers every server, existing or new, for a piece of ice (CR 8.5.2a)", () => {
    const setup = scoreFromArellasServer();
    let s = setup.s;
    const { server } = setup;
    expect(s.corp.scoreArea).toContain(SLEEPERS);
    s = pick(s, ENIGMA);
    expect(offeredServers(s)).toEqual(
      anyOrder(["__new_remote__", "hq", "rd", "archives", server]),
    );
  });

  it("installs ice outermost on HQ for 0 instead of 1, facedown, unrezzed, with 1 advancement counter (CR 8.5.2d, 8.5.11a, 1.16.5c, 8.5.2)", () => {
    let { s } = scoreFromArellasServer();
    const credits = s.corp.credits;
    s = pick(s, ENIGMA);
    s = pick(s, "install-dest:hq");
    s = toCorpAction(s);

    expect(s.servers.hq.ice).toEqual([ENIGMA, "ice-wall-1"]);
    expect(s.cards[ENIGMA]!.faceup).toBe(false);
    expect(s.cards[ENIGMA]!.rezzed).toBe(false);
    expect(s.cards[ENIGMA]!.advancementCounters).toBe(1);
    expect(s.corp.credits).toBe(credits);
  });

  it("as the first install of the turn, gains 1 from Engineering the Future (CR 8.5.16f)", () => {
    let { s } = scoreFromArellasServer("haas-bioroid-engineering-the-future");
    const credits = s.corp.credits;
    s = pick(s, ENIGMA);
    s = pick(s, "install-dest:hq");
    // Back to the Corp's last click: the gain resolves once Arella's
    // ability is done (CR 10.3.1).
    s = toCorpAction(s);

    expect(s.servers.hq.ice).toEqual([ENIGMA, "ice-wall-1"]);
    expect(s.corp.credits).toBe(credits + 1);
  });
});
