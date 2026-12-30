/**
 * Blanked Turing, Hortum, Semak-samun, The Cleaners, Net Quarantine,
 * Genetics Pavilion and Power Tap do nothing (CR 9.12.1d). Each test sets
 * the game up by legal actions (tests/helpers/game.ts), fires the card's
 * real trigger with the card as printed and then blanked
 * (`unblankedThenBlanked`), and checks what a player sees: whether a break
 * is legal, cards trashed by damage, tags, credits, cards drawn.
 */
import { runnerLink } from "../../src/state/keywordsAndCredits/link.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Crypsis: "1[credit]: +1 strength." */
const pumpCrypsis = {
  type: "use_paid_ability",
  cardId: "crypsis-1",
  abilityId: "crypsis-pump",
} as const;

/** Pump Crypsis `times` times during the encounter. */
function pump(s: GameState, times: number): GameState {
  for (let i = 0; i < times; i++) s = act(s, pumpCrypsis);
  return s;
}

/** Crypsis (an AI icebreaker: "1[credit]: Break 1 subroutine.") may break a subroutine now. */
const crypsisMayBreak = (s: GameState) =>
  legalActions(s).some(
    (a) => a.type === "break_subroutine" && a.breakerId === "crypsis-1",
  );

/** Both players pass the encounter: the ice's subroutines resolve (CR 6.9.3). */
function passEncounter(s: GameState): GameState {
  for (let i = 0; i < 10 && s.run?.phase === "encounter_ice"; i++) {
    const result = applyAction(s, { type: "pass_window" });
    if (!result.ok) throw new Error(result.error);
    s = result.state;
  }
  return s;
}

/**
 * The Runner encounters `iceId` on HQ with Crypsis installed. Crypsis costs
 * 5; the credits each player has are not what these tests are about, so
 * both are set.
 */
function encounterWithCrypsis(s: GameState, iceId: string): () => GameState {
  return () => {
    let x = structuredClone(s);
    x = runnerInstall(x, "crypsis-1");
    x.runner.credits = 10;
    x.corp.credits = 10;
    return startRun(x, "hq", "encounter_ice", 0, { rez: [iceId] });
  };
}

describe("blanked ice break restrictions (CR 9.12.1d)", () => {
  it("Turing: the Runner cannot use an AI program to break its subroutine, and can once Turing is blank (CR 9.12.1d)", () => {
    let s = newGame({ hq: ["turing"], grip: ["crypsis"] });
    s = corpInstall(s, "turing-1", { ice: "hq" });
    s = endTurn(s);
    const { unblanked, blanked } = unblankedThenBlanked(
      encounterWithCrypsis(s, "turing-1"),
      "turing-1",
      // Turing has strength 2 protecting HQ.
      (x) => pump(x, 2),
    );
    expect(crypsisMayBreak(unblanked.after)).toBe(false);
    expect(crypsisMayBreak(blanked.after)).toBe(true);
  });

  it("Hortum: with 3 hosted advancement counters the Runner cannot break its subroutines with an AI program, and can once Hortum is blank (CR 9.12.1d)", () => {
    let s = newGame({ hq: ["hortum"], grip: ["crypsis"] });
    s = corpInstall(s, "hortum-1", { ice: "hq" });
    // "You can advance this ice."
    s = advance(s, "hortum-1");
    s = advance(s, "hortum-1");
    s = toCorpAction(endTurn(s));
    s = advance(s, "hortum-1");
    expect(s.cards["hortum-1"]!.advancementCounters).toBe(3);
    s = endTurn(s);
    const { unblanked, blanked } = unblankedThenBlanked(
      encounterWithCrypsis(s, "hortum-1"),
      "hortum-1",
      // Hortum has strength 4.
      (x) => pump(x, 4),
    );
    expect(crypsisMayBreak(unblanked.after)).toBe(false);
    expect(crypsisMayBreak(blanked.after)).toBe(true);
  });

  it("Semak-samun: the Runner cannot break its subroutine except with a fracter, and can with an AI program once Semak-samun is blank (CR 9.12.1d)", () => {
    let s = newGame({ hq: ["semak-samun"], grip: ["crypsis"] });
    s = corpInstall(s, "semak-samun-1", { ice: "hq" });
    s = endTurn(s);
    const { unblanked, blanked } = unblankedThenBlanked(
      encounterWithCrypsis(s, "semak-samun-1"),
      "semak-samun-1",
      // Semak-samun has strength 3; Crypsis is not a fracter.
      (x) => pump(x, 3),
    );
    expect(crypsisMayBreak(unblanked.after)).toBe(false);
    expect(crypsisMayBreak(blanked.after)).toBe(true);
  });
});

describe("blanked scored agendas (CR 9.12.1d)", () => {
  it("The Cleaners: the Corp's meat damage is increased by 1, and not once The Cleaners is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["the-cleaners", "scorched-earth"],
          grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
        });
        // The Corp's credits are not what this test is about.
        s.corp.credits = 20;
        s = installAndScore(s, "the-cleaners-1");
        // Haas-Bioroid: Precision Design offers a card from Archives on a
        // score; the Corp declines.
        s = act(s, { type: "choose_option", optionId: "decline" });
        s = toCorpAction(endTurn(s));
        // Scorched Earth: "Play only if the Runner is tagged." How the
        // Runner got the tag is not what this test is about.
        s.runner.tags = 1;
        expect(s.runner.hand).toHaveLength(5);
        return s;
      },
      "the-cleaners-1",
      // Scorched Earth: "Do 4 meat damage."
      (s) => play(s, "scorched-earth-1"),
    );
    // Each point of meat damage trashes a card from the grip (CR 10.4.2a).
    const trashed = ({
      before,
      after,
    }: {
      before: GameState;
      after: GameState;
    }) => after.runner.discardPile.length - before.runner.discardPile.length;
    expect(trashed(unblanked)).toBe(5);
    expect(unblanked.after.runner.hand).toHaveLength(0);
    expect(trashed(blanked)).toBe(4);
    expect(blanked.after.runner.hand).toHaveLength(1);
  });

  /**
   * The Runner has 2 link (Security Nexus and Access to Globalsec) and
   * encounters Ice Wall on HQ after the Corp scored Net Quarantine. Security
   * Nexus: "When you encounter a piece of ice, you may have the Corp
   * trace[5]. If successful, they give you 1 tag and end the run. If
   * unsuccesful, bypass the encountered ice." Install costs are not what
   * these tests are about, so the Corp's and the Runner's credits are set.
   */
  function nexusEncounterAfterNetQuarantine(): GameState {
    let s = newGame({
      hq: ["net-quarantine", "ice-wall"],
      grip: ["security-nexus", "access-to-globalsec"],
    });
    s.corp.credits = 20;
    s = installAndScore(s, "net-quarantine-1");
    s = act(s, { type: "choose_option", optionId: "decline" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 20;
    s = runnerInstall(s, "security-nexus-1");
    s = runnerInstall(s, "access-to-globalsec-1");
    expect(runnerLink(s)).toBe(2);
    return startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  }

  /** The first trace this turn: the Corp spends 0, the Runner 4 (CR 10.8.2, 10.8.3). */
  function traceSpendingFour(s: GameState): GameState {
    s = act(s, { type: "choose_option", optionId: "nexus-trace" });
    s = act(s, { type: "boost_trace", credits: 0 });
    s = act(s, { type: "spend_link", amount: 4 });
    return act(s, { type: "resolve_trace" });
  }

  it("Net Quarantine: the Runner's link counts as 0 for the first trace each turn, and counts once Net Quarantine is blank (CR 9.12.1d, 10.8.4)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      nexusEncounterAfterNetQuarantine,
      "net-quarantine-1",
      traceSpendingFour,
    );
    // Link 0 + 4 against trace strength 5: successful, 1 tag, the run ends.
    expect(unblanked.after.runner.tags).toBe(unblanked.before.runner.tags + 1);
    expect(unblanked.after.run).toBeNull();
    // Link 2 + 4 against 5: unsuccessful, the Runner bypasses Ice Wall.
    expect(blanked.after.runner.tags).toBe(blanked.before.runner.tags);
    expect(blanked.after.run).not.toBeNull();
  });

  it("Net Quarantine: the Corp gains 1 credit for every 2 the Runner spends on link, and nothing once Net Quarantine is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      nexusEncounterAfterNetQuarantine,
      "net-quarantine-1",
      traceSpendingFour,
    );
    for (const { before, after } of [unblanked, blanked]) {
      expect(after.runner.credits).toBe(before.runner.credits - 4);
    }
    expect(unblanked.after.corp.credits).toBe(
      unblanked.before.corp.credits + 2,
    );
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits);
  });
});

describe("blanked draw cap and trace credits (CR 9.12.1d)", () => {
  it("Genetics Pavilion: the Runner cannot draw more than 2 cards in their turn, and can once Genetics Pavilion is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["genetics-pavilion"],
          stack: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
        });
        s = corpInstall(s, "genetics-pavilion-1", "new");
        s = rez(s, "genetics-pavilion-1");
        return endTurn(s);
      },
      "genetics-pavilion-1",
      // The Runner takes the basic draw action three times, when legal.
      (s) => {
        for (let i = 0; i < 3; i++) {
          s = toRunnerAction(s);
          const result = applyAction(s, { type: "basic_draw" });
          if (result.ok) s = result.state;
        }
        return s;
      },
    );
    const drawn = ({
      before,
      after,
    }: {
      before: GameState;
      after: GameState;
    }) => after.runner.hand.length - before.runner.hand.length;
    expect(drawn(unblanked)).toBe(2);
    expect(drawn(blanked)).toBe(3);
  });

  it("Power Tap: the Runner gains 1 credit when a trace is initiated, and nothing once Power Tap is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["hunter"], grip: ["power-tap"] });
        s = corpInstall(s, "hunter-1", { ice: "hq" });
        s = endTurn(s);
        s = runnerInstall(s, "power-tap-1");
        return startRun(s, "hq", "encounter_ice", 0, { rez: ["hunter-1"] });
      },
      "power-tap-1",
      // Hunter: "[subroutine] Trace[3]. If successful, give the Runner 1 tag."
      passEncounter,
    );
    for (const { before, after } of [unblanked, blanked]) {
      expect(after.runner.tags).toBe(before.runner.tags + 1);
    }
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits + 1,
    );
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });
});
