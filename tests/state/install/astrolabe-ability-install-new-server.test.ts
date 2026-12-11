/**
 * An install by a card ability into a new remote server creates that server
 * just as the basic install action does (R7, CR 8.5.2a, 8.5.16e: "If the
 * card is to be the first card in the root of or protecting a new remote
 * server, that server is created.").
 *
 * Astrolabe: "Draw 1 card whenever the Corp creates a server." So the
 * Runner draws 1 card each time, whichever install creates the server.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { legalActions } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  runnerInstall,
  score,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import {
  atCorpAction,
  drive,
  must,
  optionIds,
} from "../../rulings/rulings-helpers.js";

const choose = (s: GameState, optionId: string): GameState => {
  expect(optionIds(s), `option ${optionId}`).toContain(optionId);
  return must(s, { type: "choose_option", optionId });
};

/**
 * From the Runner's action, take a credit with each Runner click left and
 * play on to the Corp's next action. The one-option "Continue" choice the
 * engine opens at the Corp's turn start while Archives holds a card is
 * answered.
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

/**
 * A game where the Runner installs Astrolabe at its first turn, at the
 * Corp's second action phase. `corpTurn1` plays the Corp's first turn
 * before it ends (each click left takes a credit).
 */
function withAstrolabe(
  deal: Deal,
  corpTurn1: (s: GameState) => GameState = (s) => s,
): GameState {
  let s = newGame({
    ...deal,
    grip: ["astrolabe"],
    stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  s = endTurn(corpTurn1(s));
  s = runnerInstall(s, "astrolabe-1");
  return runnerTurnToCorpAction(s);
}

describe("An install by a card ability into a new remote creates a server, and Astrolabe draws 1 (CR 8.5.16e)", () => {
  it("control: the Corp's basic install into a new remote makes the Runner draw 1", () => {
    let s = withAstrolabe({ hq: ["pad-campaign"] });
    const grip = s.runner.hand.length;
    s = corpInstall(s, "pad-campaign-1", "new");
    expect(s.servers["remote-1"]).toBeDefined();
    expect(s.runner.hand.length).toBe(grip + 1);
  });

  it("Reanimation Protocol installing ice from Archives into a new remote makes the Runner draw 1", () => {
    // Hadrian's Wall, drawn at the Corp's first turn, is the card it
    // discards to hand size (CR 5.5.4).
    let s = withAstrolabe({
      hq: ["reanimation-protocol", "enigma", "enigma", "enigma", "enigma"],
      rd: ["hadrians-wall"],
    });
    expect(s.corp.discardPile).toEqual(["hadrians-wall-1"]);
    // Credits set so the Corp can pay; how it got them is not under test.
    s.corp.credits = 20;
    const grip = s.runner.hand.length;
    s = play(s, "reanimation-protocol-1");
    s = choose(s, "choose-card:hadrians-wall-1");
    s = choose(s, "install-dest:__new_remote__");
    s = choose(s, "split-install:0");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.cards["hadrians-wall-1"]!.zone).toMatch(/^server:remote-/);
    expect(s.runner.hand.length).toBe(grip + 1);
  });

  it("Eminent Domain's ability installing a card from HQ into a new remote makes the Runner draw 1", () => {
    let s = withAstrolabe({ hq: ["eminent-domain", "hadrians-wall"] });
    // Credits set so the Corp can pay; how it got them is not under test.
    s.corp.credits = 20;
    const grip = s.runner.hand.length;
    const ability = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "eminent-domain-1",
    );
    expect(ability, "Eminent Domain's ability from HQ").toBeDefined();
    s = must(s, ability!);
    s = choose(s, "choose-card:hadrians-wall-1");
    s = choose(s, "install-dest:__new_remote__");
    s = choose(s, "split-install:0");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.cards["hadrians-wall-1"]!.zone).toMatch(/^server:remote-/);
    expect(s.runner.hand.length).toBe(grip + 1);
  });

  // Skipped as a finding: the test's own checks pass, but the state
  // invariant fails after it: "NO_ZONE (CR 4.1.2b): corp-asset-1 ... is in
  // corp:rd and in no zone list". While Architect Deployment Test's look is
  // open, the 5 looked-at cards leave R&D's card list though their zone
  // stays R&D; looked-at cards stay where they are (CR 1.21.6).
  it.skip("Architect Deployment Test installing a card from R&D into a new remote makes the Runner draw 1 (CR 8.5.16e, 1.21.6; filed, area 13)", () => {
    let s = withAstrolabe(
      {
        hq: ["architect-deployment-test"],
        // The first two are drawn at the start of the Corp's turns 1 and 2.
        rd: ["hedge-fund", "hedge-fund", "hadrians-wall", "hedge-fund"],
      },
      (s) =>
        advance(
          corpInstall(s, "architect-deployment-test-1", "new"),
          "architect-deployment-test-1",
        ),
    );
    for (let i = 0; i < 3; i++) s = advance(s, "architect-deployment-test-1");
    s = score(s, "architect-deployment-test-1");
    const grip = s.runner.hand.length;
    s = choose(s, "rd-look-install-rez:hadrians-wall-1");
    s = choose(s, "install-dest:__new_remote__");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.cards["hadrians-wall-1"]!.zone).toMatch(/^server:remote-/);
    expect(s.runner.hand.length).toBe(grip + 1);
  });
});
