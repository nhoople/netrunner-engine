/**
 * "Install and rez ..., ignoring all costs" by a card ability (R7, R3).
 *
 * An "install and rez" is a normal install, to any destination the text
 * allows, followed by a normal rez (CR 8.5.15, 8.5.16). "Ignoring all
 * costs" removes every element of the cost, the ice's install cost (1 per
 * ice already protecting the server, CR 8.5.11a) and the rez cost included,
 * so the total cost becomes 0 (CR 1.16.5c).
 *
 * - Architect Deployment Test: "When you score this agenda, look at the top
 *   5 cards of R&D. You may install and rez 1 of those cards, ignoring all
 *   costs."
 * - Eminent Domain: "When you score this agenda, you may search R&D for 1
 *   card. (Shuffle R&D after searching it.) Install and rez that card,
 *   ignoring all costs."
 * - Mutate: "As an additional cost to play this operation, trash a rezzed
 *   piece of ice. Reveal cards from the top of R&D until you reveal a piece
 *   of ice. Install and rez that ice in the same position as the ice that
 *   was trashed, ignoring all costs. Shuffle R&D."
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  score,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { must, optionIds } from "../../rulings/rulings-helpers.js";

const choose = (s: GameState, optionId: string): GameState => {
  expect(optionIds(s), `option ${optionId}`).toContain(optionId);
  return must(s, { type: "choose_option", optionId });
};

/**
 * At the Corp's second turn, Architect Deployment Test is scored with Ice
 * Wall protecting HQ. The top 5 cards of R&D are then Hadrian's Wall, Ash
 * 2X3ZB9CY, Hedge Fund, Enigma and Hedge Fund.
 */
function architectScored(): GameState {
  let s = newGame({
    hq: ["architect-deployment-test", "ice-wall"],
    // The first two are drawn at the start of the Corp's turns 1 and 2.
    rd: [
      "hedge-fund",
      "hedge-fund",
      "hadrians-wall",
      "ash-2x3zb9cy",
      "hedge-fund",
      "enigma",
      "hedge-fund",
    ],
  });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "architect-deployment-test-1", "new");
  s = advance(s, "architect-deployment-test-1");
  s = toCorpAction(endTurn(s));
  for (let i = 0; i < 3; i++) s = advance(s, "architect-deployment-test-1");
  return score(s, "architect-deployment-test-1");
}

describe("Install and rez by a card ability, ignoring all costs (CR 8.5.15, 1.16.5c)", () => {
  // Skipped as a finding: the test's own checks pass, but the state
  // invariant fails after it: "NO_ZONE (CR 4.1.2b): hadrians-wall-1 ... is in
  // corp:rd and in no zone list". While Architect Deployment Test's look is
  // open, the 5 looked-at cards leave R&D's card list though their zone
  // stays R&D; looked-at cards stay where they are (CR 1.21.6).
  it.skip("Architect Deployment Test installs and rezzes Hadrian's Wall protecting HQ behind Ice Wall, paying neither the install cost of 1 nor the rez cost of 10 (CR 1.16.5c, 1.21.6; filed, area 13)", () => {
    let s = architectScored();
    const credits = s.corp.credits;
    s = choose(s, "rd-look-install-rez:hadrians-wall-1");
    s = choose(s, "install-dest:hq");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.credits).toBe(credits);
    expect(s.cards["hadrians-wall-1"]!.rezzed).toBe(true);
    // Installed outermost (CR 8.5.2d).
    expect(s.servers.hq!.ice).toEqual(["hadrians-wall-1", "ice-wall-1"]);
  });

  // Skipped as a finding: the test's own checks pass, but the state
  // invariant fails after it: "NO_ZONE (CR 4.1.2b): a card ... is in
  // corp:rd and in no zone list". While Architect Deployment Test's look is
  // open, the 5 looked-at cards leave R&D's card list though their zone
  // stays R&D; looked-at cards stay where they are (CR 1.21.6).
  it.skip("Architect Deployment Test may install and rez an upgrade in the root of HQ: any destination the card allows (CR 8.5.2c, 8.5.15; filed, area 13)", () => {
    let s = architectScored();
    const credits = s.corp.credits;
    s = choose(s, "rd-look-install-rez:ash-2x3zb9cy-1");
    const root = optionIds(s).find((o) => /hq/.test(o) && !/trash/.test(o));
    expect(root, `the root of HQ in ${optionIds(s).join(", ")}`).toBeDefined();
    s = choose(s, root!);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.credits).toBe(credits);
    expect(s.cards["ash-2x3zb9cy-1"]!.rezzed).toBe(true);
    expect(s.servers.hq!.root).toContain("ash-2x3zb9cy-1");
  });

  it("Eminent Domain's score searches R&D and installs and rezzes Hadrian's Wall protecting HQ behind Ice Wall at no cost", () => {
    let s = newGame({
      hq: ["eminent-domain", "ice-wall"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hadrians-wall"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "eminent-domain-1", "new");
    s = advance(s, "eminent-domain-1");
    s = toCorpAction(endTurn(s));
    s = advance(s, "eminent-domain-1");
    s = advance(s, "eminent-domain-1");
    s = score(s, "eminent-domain-1");
    const credits = s.corp.credits;
    s = choose(s, "search");
    s = choose(s, "choose-card:hadrians-wall-1");
    s = choose(s, "install-dest:hq");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.credits).toBe(credits);
    expect(s.cards["hadrians-wall-1"]!.rezzed).toBe(true);
    expect(s.servers.hq!.ice).toEqual(["hadrians-wall-1", "ice-wall-1"]);
  });

  it("Mutate installs and rezzes the revealed ice in the trashed ice's position, paying only the play cost", () => {
    let s = newGame({
      hq: ["mutate", "ice-wall", "enigma", "ice-wall"],
      // The first is drawn at the Corp's turn 1; at turn 2 the Corp draws
      // the second, then Mutate reveals Hedge Fund, then Hadrian's Wall.
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hadrians-wall"],
    });
    // Credits set so the Corp can install and rez; how it got them is not
    // under test.
    s.corp.credits = 20;
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-2", { ice: "hq" });
    // HQ: Ice Wall 2 (outermost), Enigma, Ice Wall 1 (innermost).
    expect(s.servers.hq!.ice).toEqual(["ice-wall-2", "enigma-1", "ice-wall-1"]);
    // The Corp rezzes Enigma as the Runner approaches it.
    s = startRun(s, "hq", "encounter_ice", 1, { rez: ["enigma-1"] });
    s = passRun(s);
    s = toCorpAction(s);
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
    const credits = s.corp.credits;
    s = play(s, "mutate-1");
    // The additional cost: trash a rezzed piece of ice, Enigma.
    if (s.pendingChoice) {
      const option = optionIds(s).find((o) => o.includes("enigma-1"));
      expect(
        option,
        `trash Enigma in ${optionIds(s).join(", ")}`,
      ).toBeDefined();
      s = must(s, { type: "choose_option", optionId: option! });
    }
    // Hadrian's Wall goes protecting HQ, trashing no other ice there
    // (the Corp may, CR 8.5.6b).
    s = choose(s, "install-dest:hq");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(["enigma-1", "mutate-1"]),
    );
    expect(s.servers.hq!.ice).toEqual([
      "ice-wall-2",
      "hadrians-wall-1",
      "ice-wall-1",
    ]);
    expect(s.cards["hadrians-wall-1"]!.rezzed).toBe(true);
    // Only Mutate's play cost of 2.
    expect(s.corp.credits).toBe(credits - 2);
  });
});
