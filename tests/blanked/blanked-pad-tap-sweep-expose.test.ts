/**
 * Blanked PAD Tap, Tech Trader, Surveillance Sweep, Net Analytics and Zamba
 * do nothing (CR 9.12.1d). Each test sets the game up by legal actions
 * (tests/helpers/game.ts), fires the card's real trigger with the card as
 * printed and then blanked (`unblankedThenBlanked`), and checks what a
 * player sees: credits, cards in HQ, or whether an action is legal.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  startRun,
  toCorpAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Take `action` if it is legal now; otherwise return `s` unchanged. */
function tryAction(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  return result.ok ? result.state : s;
}

describe("blanked Runner credit triggers (CR 9.12.1d)", () => {
  it("PAD Tap: the first time the Corp gains credits through a card ability each turn the Runner may gain 1 credit, and nothing once PAD Tap is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["hedge-fund"], grip: ["pad-tap"] });
        s = endTurn(s);
        s = runnerInstall(s, "pad-tap-1");
        return toCorpAction(endTurn(s));
      },
      "pad-tap-1",
      // Hedge Fund: "Gain 9[credit]." It costs 5. The Runner takes PAD
      // Tap's offer when it is made.
      (s) =>
        tryAction(play(s, "hedge-fund-1"), {
          type: "choose_option",
          optionId: "pad-tap:gain",
        }),
    );
    for (const { before, after } of [unblanked, blanked]) {
      expect(after.corp.credits).toBe(before.corp.credits + 4);
    }
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits + 1,
    );
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });

  it("Tech Trader: using a [trash] ability gains 1 credit, and nothing once Tech Trader is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          grip: ["tech-trader", "sports-hopper"],
          stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
        });
        s = endTurn(s);
        s = runnerInstall(s, "tech-trader-1");
        return runnerInstall(s, "sports-hopper-1");
      },
      "tech-trader-1",
      // Sports Hopper: "[trash]: Draw 3 cards."
      (s) =>
        act(s, {
          type: "use_paid_ability",
          cardId: "sports-hopper-1",
          abilityId: s.cards["sports-hopper-1"]!.paidAbilities![0]!.id,
        }),
    );
    for (const { before, after } of [unblanked, blanked]) {
      expect(after.runner.discardPile).toContain("sports-hopper-1");
      expect(after.runner.hand).toHaveLength(before.runner.hand.length + 3);
    }
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits + 1,
    );
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });

  it("Zamba: when a Corp card is exposed the Runner may gain 1 credit, and nothing once Zamba is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["ice-wall"], grip: ["zamba", "infiltration"] });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = endTurn(s);
        return runnerInstall(s, "zamba-1");
      },
      "zamba-1",
      // Infiltration: "Gain 2[credit] or expose 1 card." It costs 0. Ice
      // Wall is the only installed Corp card. The Runner takes Zamba's
      // offer when it is made.
      (s) => {
        s = play(s, "infiltration-1");
        s = act(s, { type: "choose_option", optionId: "expose" });
        return tryAction(s, { type: "choose_option", optionId: "accept" });
      },
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits + 1,
    );
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });
});

describe("blanked Corp trace and tag triggers (CR 9.12.1d)", () => {
  it("Surveillance Sweep: during a run the Runner spends for a trace first, and the Corp may spend first once Surveillance Sweep is blank (CR 9.12.1d, 10.8.2)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["surveillance-sweep", "ice-wall"],
          grip: ["security-nexus"],
        });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = play(s, "surveillance-sweep-1");
        s = endTurn(s);
        // Security Nexus costs 8; the Runner's credits are not what this
        // test is about.
        s.runner.credits = 20;
        s = runnerInstall(s, "security-nexus-1");
        return startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      },
      "surveillance-sweep-1",
      // Security Nexus: "When you encounter a piece of ice, you may have the
      // Corp trace[5]."
      (s) => act(s, { type: "choose_option", optionId: "nexus-trace" }),
    );
    const corpMaySpend = (s: GameState) =>
      legalActions(s).some((a) => a.type === "boost_trace");
    const runnerMaySpend = (s: GameState) =>
      legalActions(s).some((a) => a.type === "spend_link");
    expect(runnerMaySpend(unblanked.after)).toBe(true);
    expect(corpMaySpend(unblanked.after)).toBe(false);
    expect(corpMaySpend(blanked.after)).toBe(true);
  });

  it("Net Analytics: when the Runner removes a tag the Corp may draw 1 card, and nothing once Net Analytics is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["net-analytics"] });
        s = corpInstall(s, "net-analytics-1", "new");
        s = rez(s, "net-analytics-1");
        s = endTurn(s);
        // How the Runner got the tag is not what this test is about.
        s.runner.tags = 1;
        return s;
      },
      "net-analytics-1",
      // The Runner's basic action: "[click], 2[credit]: Remove 1 tag." The
      // Corp takes Net Analytics' offer when it is made.
      (s) =>
        tryAction(act(s, { type: "basic_remove_tag" }), {
          type: "choose_option",
          optionId: "decl:analytics:net-analytics-1",
        }),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.runner.tags).toBe(0);
    }
    expect(unblanked.after.corp.hand).toHaveLength(
      unblanked.before.corp.hand.length + 1,
    );
    expect(blanked.after.corp.hand).toEqual(blanked.before.corp.hand);
  });
});
