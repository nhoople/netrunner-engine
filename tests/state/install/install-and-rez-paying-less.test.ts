/**
 * "Install and rez" by a card ability with a cost change (R7, R3).
 *
 * An "install and rez" is a normal install followed by a normal rez
 * (CR 8.5.15). The install cost of ice is 1 credit per ice already
 * protecting the server (CR 8.5.11a). "Paying a total of N less" lets the
 * Corp divide N between the install cost and the rez cost (CR 1.16.2f);
 * "ignoring its rez cost" removes only the rez cost (CR 1.16.5a).
 *
 * - Eminent Domain: "[click], 1[credit], reveal and trash this agenda from
 *   HQ: Install and rez 1 card from HQ, paying a total of 5[credit] less."
 * - Tucana: "Whenever an agenda is scored or stolen from the root of this
 *   server, you may search R&D for 1 piece of ice. (Shuffle R&D after
 *   searching it.) Install and rez that ice, paying a total of 3[credit]
 *   less."
 * - Remote Enforcement: "When you score Remote Enforcement, you may search
 *   R&D for a piece of ice, install it protecting a remote server (paying
 *   its install cost), and rez it, ignoring its rez cost, then shuffle R&D."
 *
 * The Corp's identity is NBN: Making News, whose only ability is credits
 * for traces, so no identity ability answers a score.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { legalActions } from "../../../src/index.js";
import {
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  score,
  toCorpAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { must, optionIds } from "../../rulings/rulings-helpers.js";

const IDENTITY = "nbn-making-news";

const choose = (s: GameState, optionId: string): GameState => {
  expect(optionIds(s), `option ${optionId}`).toContain(optionId);
  return must(s, { type: "choose_option", optionId });
};

const game = (deal: Deal): GameState =>
  newGame({ corpIdentity: IDENTITY, ...deal });

/** The Corp's bad publicity (unset until the Corp first takes some). */
const badPublicity = (s: GameState): number => s.corp.badPublicity ?? 0;

/**
 * A game at the Corp's second turn with Tucana rezzed in the root of the
 * remote that holds `agenda`, Ice Wall protecting HQ, and Hadrian's Wall in
 * R&D. The agenda is then advanced to its requirement, ready to score.
 * With `tucana` false, Tucana stays in HQ.
 */
function tucanaReady(agenda: string, tucana = true): GameState {
  let s = game({
    hq: ["tucana", agenda, "ice-wall"],
    rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hadrians-wall"],
  });
  s = corpInstall(s, `${agenda}-1`, "new");
  if (tucana) s = corpInstall(s, "tucana-1", { root: "remote-1" });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  if (tucana) s = rez(s, "tucana-1");
  s = toCorpAction(endTurn(s));
  const id = `${agenda}-1`;
  while (
    (s.cards[id]!.advancementCounters ?? 0) <
    (s.cards[id]!.advancementRequirement ?? 0)
  ) {
    // Credits set so the Corp can advance; how it got them is not under
    // test.
    s.corp.credits = Math.max(s.corp.credits, 20);
    s = s.corp.clicks > 0 ? advance(s, id) : toCorpAction(endTurn(s));
  }
  return s;
}

/** Answer Tucana: search R&D, install Hadrian's Wall protecting HQ. */
function tucanaInstallsHadrian(s: GameState): GameState {
  s = choose(s, "search");
  s = choose(s, "choose-card:hadrians-wall-1");
  s = choose(s, "install-dest:hq");
  // Install cost 1 (Ice Wall protects HQ) + rez cost 10 = 11; 1 off the
  // install cost and 2 off the rez cost leaves 0 + 8.
  return choose(s, "split-install:1");
}

describe("Install and rez by a card ability, paying less (CR 8.5.15, 1.16.2f, 1.16.5a)", () => {
  it("Eminent Domain from HQ installs and rezzes Hadrian's Wall protecting HQ behind Ice Wall for 1 + (11 - 5) credits and a click, and is trashed", () => {
    let s = game({ hq: ["eminent-domain", "hadrians-wall", "ice-wall"] });
    s = toCorpAction(corpInstall(s, "ice-wall-1", { ice: "hq" }));
    // Credits set so the Corp can pay; how it got them is not under test.
    s.corp.credits = 20;
    const credits = s.corp.credits;
    const clicks = s.corp.clicks;
    const ability = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "eminent-domain-1",
    );
    expect(ability, "Eminent Domain's ability from HQ").toBeDefined();
    s = must(s, ability!);
    s = choose(s, "choose-card:hadrians-wall-1");
    s = choose(s, "install-dest:hq");
    // Install cost 1 + rez cost 10 = 11; 1 off the install cost, 4 off
    // the rez cost leaves 0 + 6.
    s = choose(s, "split-install:1");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.credits).toBe(credits - 1 - 6);
    expect(s.corp.clicks).toBe(clicks - 1);
    expect(s.corp.discardPile).toContain("eminent-domain-1");
    expect(s.cards["hadrians-wall-1"]!.rezzed).toBe(true);
    expect(s.servers.hq!.ice).toEqual(["hadrians-wall-1", "ice-wall-1"]);
  });

  it("Tucana installs and rezzes Hadrian's Wall protecting HQ behind Ice Wall for 11 - 3 = 8 credits when an agenda is scored from its server", () => {
    let s = tucanaReady("private-security-force");
    const credits = s.corp.credits;
    s = score(s, "private-security-force-1");
    s = tucanaInstallsHadrian(s);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.credits).toBe(credits - 8);
    expect(s.cards["hadrians-wall-1"]!.rezzed).toBe(true);
    expect(s.servers.hq!.ice).toEqual(["hadrians-wall-1", "ice-wall-1"]);
  });

  // Skipped as a finding: scoring Hostile Takeover from Tucana's server
  // opens only Tucana's search; no order choice is offered, and Hostile
  // Takeover's mandatory "gain 7[credit] and take 1 bad publicity" never
  // resolves ("expected 11 to be 18"). Both abilities trigger on the score
  // and the Corp must resolve every mandatory one (CR 9.2.8d, 9.2.8e).
  it.skip("when Tucana and the scored agenda's own ability both trigger, both resolve: Hostile Takeover still gives 7 credits and 1 bad publicity (CR 9.2.8d, 9.2.8e; filed, area 11)", () => {
    // Hostile Takeover: "When you score this agenda, gain 7[credit] and
    // take 1 bad publicity." It is mandatory, so the Corp cannot pass it
    // (CR 9.2.8e).
    let s = tucanaReady("hostile-takeover");
    const credits = s.corp.credits;
    const bp = badPublicity(s);
    s = score(s, "hostile-takeover-1");
    // The Corp orders the pending abilities if asked (CR 9.2.8d).
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      const ids = optionIds(s);
      if (ids.includes("search")) {
        s = tucanaInstallsHadrian(s);
        continue;
      }
      const order = ids.find((id) => id.startsWith("trigger:"));
      expect(order, `a choice in ${ids.join(", ")}`).toBeDefined();
      s = must(s, { type: "choose_option", optionId: order! });
    }
    expect(s.pendingChoice).toBeFalsy();
    expect(s.cards["hadrians-wall-1"]!.rezzed).toBe(true);
    // + 7 from Hostile Takeover, - 8 for Tucana's install and rez.
    expect(s.corp.credits).toBe(credits + 7 - 8);
    expect(badPublicity(s)).toBe(bp + 1);
  });

  it("control: without Tucana, scoring Hostile Takeover gives 7 credits and 1 bad publicity", () => {
    let s = tucanaReady("hostile-takeover", false);
    const credits = s.corp.credits;
    const bp = badPublicity(s);
    s = score(s, "hostile-takeover-1");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.credits).toBe(credits + 7);
    expect(badPublicity(s)).toBe(bp + 1);
  });

  it("Remote Enforcement pays the install cost of 1 for Hadrian's Wall protecting a remote behind Ice Wall, and ignores its rez cost of 10", () => {
    let s = game({
      hq: ["remote-enforcement", "ice-wall", "pad-campaign"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hadrians-wall"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "ice-wall-1", { ice: "remote-1" });
    s = corpInstall(s, "remote-enforcement-1", "new");
    s = toCorpAction(endTurn(s));
    // Credits set so the Corp can advance; how it got them is not under test.
    s.corp.credits = 20;
    for (let i = 0; i < 3; i++) s = advance(s, "remote-enforcement-1");
    s = toCorpAction(endTurn(s));
    s = advance(s, "remote-enforcement-1");
    s = score(s, "remote-enforcement-1");
    const credits = s.corp.credits;
    s = choose(s, "accept");
    s = choose(s, "re:hadrians-wall-1");
    s = choose(s, "install-dest:remote-1");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.credits).toBe(credits - 1);
    expect(s.cards["hadrians-wall-1"]!.rezzed).toBe(true);
    expect(s.servers["remote-1"]!.ice).toEqual([
      "hadrians-wall-1",
      "ice-wall-1",
    ]);
  });
});
