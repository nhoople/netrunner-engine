/**
 * Ad Blitz installs only advertisements the Corp can rez, judging the rez
 * cost where the card goes (area 7, rez and derez; written from the rules
 * and printed text alone).
 *
 * Ad Blitz: "Install and rez (paying all costs) X advertisements from
 * Archives and/or HQ, if able."
 *
 * CR 1.2.3: "If an instruction includes the words "if able," it can only be
 * carried out fully or not at all. If any part of the instruction is not
 * possible to carry out, the entire instruction is ignored." CR 8.5.13d,
 * example: "The Corp plays Ad Blitz. Since the "install and rez" effect on
 * this card stipulates "if able", the Corp cannot choose to install cards
 * they are unable to rez". CR 1.16.4b: "If an effect directs a player to
 * install, rez, or play a card, they must pay the associated cost if able.
 * If they cannot, the card is not installed, rezzed, or played."
 *
 * The rez cost is the one the card has where it is installed (CR 8.1.2e:
 * the Corp "pays its rez cost (accounting for any modifiers ...)"). Breaker
 * Bay Grid: "The rez cost of each card in the root of this server is
 * lowered by 5." So Adonis Campaign (rez cost 4) installed in that root
 * costs 0 to rez (CR 1.16.2a: a lowered cost below 0 is 0), and a Corp with no credits left can install and rez it
 * there. Adonis Campaign: "Put 12[credit] from the bank on Adonis Campaign
 * when rezzed."
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  play,
  rez,
  serverOf,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";

const BLITZ = "ad-blitz-1";
const MARILYN = "marilyn-campaign-1";
const ADONIS = "adonis-campaign-1";
const BAY = "breaker-bay-grid-1";

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

/** The open choice's option whose id contains `part`, if any. */
const optionWith = (s: GameState, part: string) =>
  s.pendingChoice?.options.find((o) => o.id.includes(part))?.id;

/**
 * Play Ad Blitz for X = 1 and, if offered, install `cardId` with it: at the
 * destination whose id contains `where` (else the first one offered),
 * trashing nothing there.
 */
function blitzOne(s: GameState, cardId: string, where = ""): GameState {
  s = play(s, BLITZ);
  const x = optionWith(s, "play-cost-x:1");
  if (x) s = choose(s, x);
  const pick = optionWith(s, cardId);
  if (!pick) return s;
  s = choose(s, pick);
  const dest =
    s.pendingChoice?.options.find(
      (o) => o.id.startsWith("install-dest") && o.id.includes(where),
    )?.id ?? optionWith(s, "install-dest");
  if (dest) s = choose(s, dest);
  const none = optionWith(s, "choose-cards-done");
  if (none) s = choose(s, none);
  return s;
}

describe("Ad Blitz installs only advertisements it can rez, at the rez cost where they go (CR 1.2.3, 8.5.13d, 1.16.4b)", () => {
  it("with 1 credit, Marilyn Campaign (rez cost 2) cannot be rezzed, so Ad Blitz does not install it: it stays in HQ (CR 1.2.3, 8.5.13d)", () => {
    let s = newGame({ hq: ["ad-blitz", "marilyn-campaign"] });
    setZone(s, "corp:hq", [BLITZ, MARILYN]);
    // The Corp's pool: how it got there is not under test.
    s.corp.credits = 1;
    s = blitzOne(s, MARILYN);
    // Ad Blitz was played: it left HQ.
    expect(s.corp.hand).not.toContain(BLITZ);
    expect(s.cards[MARILYN]?.zone).toBe("corp:hq");
    expect(s.cards[MARILYN]?.rezzed).toBe(false);
  });

  it("control: with 10 credits, Ad Blitz installs Marilyn Campaign and rezzes it, and its 'when you rez' loads 8 credits", () => {
    let s = newGame({ hq: ["ad-blitz", "marilyn-campaign"] });
    setZone(s, "corp:hq", [BLITZ, MARILYN]);
    // The Corp's pool: how it got there is not under test.
    s.corp.credits = 10;
    s = blitzOne(s, MARILYN);
    expect(s.cards[MARILYN]?.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.cards[MARILYN]?.rezzed).toBe(true);
    expect(s.cards[MARILYN]?.hostedCredits).toBe(8);
  });

  it("with 0 credits after X, Ad Blitz installs Adonis Campaign in the root of Breaker Bay Grid's server and rezzes it for 0 (4 lowered by 5) (CR 8.1.2e)", () => {
    let s = newGame({
      hq: ["ad-blitz", "adonis-campaign", "breaker-bay-grid"],
    });
    setZone(s, "corp:hq", [BLITZ, ADONIS, BAY]);
    s = corpInstall(s, BAY, "new");
    s = rez(s, BAY);
    const bayServer = serverOf(s, BAY);
    // The Corp's pool: 1 credit pays X = 1, leaving none for a rez cost.
    s.corp.credits = 1;
    s = blitzOne(s, ADONIS, bayServer);
    expect(s.cards[ADONIS]?.zone).toBe(`server:${bayServer}:root`);
    expect(s.cards[ADONIS]?.rezzed).toBe(true);
    expect(s.cards[ADONIS]?.hostedCredits).toBe(12);
    expect(s.corp.credits).toBe(0);
  });

  it("Special Offer (rez cost 1) may go behind other ice only with a credit for the install and one for the rez (CR 1.16.4b, 8.5.13d)", () => {
    const places = (credits: number): string[] => {
      let s = newGame({ hq: ["ad-blitz", "special-offer"] });
      setZone(s, "corp:hq", [BLITZ, "special-offer-1"]);
      putCard(s, "ice-wall", "server:hq:ice", { id: "wall" });
      // The Corp's pool: 1 of it pays X = 1.
      s.corp.credits = credits;
      s = play(s, BLITZ);
      s = choose(s, "play-cost-x:1");
      s = choose(s, "choose-card:special-offer-1");
      return s.pendingChoice!.options.map((o) => o.id);
    };
    expect(places(3)).toContain("install-dest:hq");
    expect(places(2)).toContain("install-dest:rd");
    expect(places(2)).not.toContain("install-dest:hq");
  });
});
