/**
 * Team Sponsorship installs a card from Archives or HQ as a normal install
 * (R33).
 *
 * Team Sponsorship: "Whenever you score an agenda, you may install a card
 * from Archives or HQ, ignoring the install cost."
 *
 * - Cards in both zones may be chosen (the printed text).
 * - The Corp chooses the destination (CR 8.5.2a); ice goes outermost
 *   (CR 8.5.2d).
 * - Only the install cost is ignored (CR 1.16.5a): ice on a server that
 *   already has ice costs 0 instead of 1 (CR 8.5.11a). The rez cost is
 *   not ignored, and the card is installed facedown and unrezzed
 *   (CR 8.5.2).
 */
import { describe, expect, it } from "vitest";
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
import { optionIds, pick } from "../../rulings/rulings-helpers.js";

const TS = "team-sponsorship-1";
const PAD = "pad-campaign-1";
const SLEEPERS = "domestic-sleepers-1";

/**
 * Turn 1: Team Sponsorship rezzed in a new remote, Ice Wall protecting
 * HQ, PAD Campaign in another new remote. Turn 2: Domestic Sleepers
 * (advancement requirement 2, no "when scored" ability) is installed in
 * PAD Campaign's root, which trashes PAD Campaign to Archives
 * (CR 8.5.6a), then advanced twice and scored. Engineering the Future's
 * first-install gain is spent on that install, so a later install gains
 * nothing from it. Returns at Team Sponsorship's choice.
 */
function scoreWithTeamSponsorship() {
  let s = newGame({
    hq: [
      "team-sponsorship",
      "ice-wall",
      "pad-campaign",
      "domestic-sleepers",
      "enigma",
    ],
    corpIdentity: "haas-bioroid-engineering-the-future",
  });
  s = corpInstall(s, TS, "new");
  s = rez(s, TS);
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, PAD, "new");
  const padServer = serverOf(s, PAD);
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, SLEEPERS, { root: padServer });
  if (s.pendingChoice) s = pick(s, PAD);
  expect(s.cards[PAD]!.zone).toBe("corp:archives");
  s = advance(s, SLEEPERS);
  s = advance(s, SLEEPERS);
  s = score(s, SLEEPERS);
  return s;
}

describe("Team Sponsorship installs a card from Archives or HQ, ignoring the install cost (CR 8.5.2, 8.5.2a, 1.16.5a)", () => {
  it("offers both the card in Archives and the cards in HQ", () => {
    const s = scoreWithTeamSponsorship();
    expect(s.corp.scoreArea).toContain(SLEEPERS);
    expect(optionIds(s)).toContain(`choose-card:${PAD}`);
    expect(optionIds(s)).toContain("choose-card:enigma-1");
  });

  it("installs ice from HQ outermost on HQ for 0 instead of 1, facedown and unrezzed (CR 8.5.2d, 8.5.11a, 1.16.5a, 8.5.2)", () => {
    let s = scoreWithTeamSponsorship();
    const credits = s.corp.credits;
    s = pick(s, "enigma-1");
    s = pick(s, "install-dest:hq");

    expect(s.servers.hq.ice).toEqual(["enigma-1", "ice-wall-1"]);
    expect(s.cards["enigma-1"]!.faceup).toBe(false);
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
    expect(s.corp.credits).toBe(credits);
  });

  it("installs the card from Archives in a new remote, unrezzed: the rez cost is not ignored (CR 8.5.2, 1.16.5a)", () => {
    let s = scoreWithTeamSponsorship();
    const credits = s.corp.credits;
    s = pick(s, PAD);
    s = pick(s, "install-dest:__new_remote__");

    const server = serverOf(s, PAD);
    expect(s.servers[server]!.root).toEqual([PAD]);
    expect(s.cards[PAD]!.rezzed).toBe(false);
    expect(s.cards[PAD]!.faceup).toBe(false);
    expect(s.corp.credits).toBe(credits);
  });
});
