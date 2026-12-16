/**
 * TL-rulings batch g1 (gap-finder run G1, CR 1.4 to 1.7): identities that
 * change setup, written from the rules and printed text alone.
 *
 * - Valencia Estevez: The Angel of Cayambe: "The Corp starts the game with
 *   1 bad publicity." (CR 1.6.1a)
 * - GRNDL: Power Unleashed: "You start the game with 10[credit] and 1 bad
 *   publicity." Card text wins over CR 1.6.4's five credits (CR 1.2.1).
 * - Jinteki Biotech: Life Imagined: "Before taking your first turn, you may
 *   switch this identity with any copy of Jinteki Biotech. [click][click]
 *   [click]: Flip this identity." (CR 1.5.2a, 1.6.7a)
 * - Adam: Compulsive Hacker: "You start the game with 3 different directive
 *   cards installed" (CR 1.5.3a, 1.5.3b).
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
  setupGame,
} from "../../../src/index.js";
import type { Action, GameState, SetupCard } from "../../../src/index.js";
import { act } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

/** 3 copies of each card, ids `<prefix>-<n>`: a deck of real cards (CR 1.4.3). */
function deck(prefix: string, defIds: readonly string[]): SetupCard[] {
  const cards: SetupCard[] = [];
  for (const defId of defIds) {
    for (let copy = 0; copy < 3; copy++) {
      cards.push({ id: `${prefix}-${cards.length}`, defId });
    }
  }
  return cards;
}

const CORP_CARDS = [
  "hedge-fund",
  "ice-wall",
  "enigma",
  "pad-campaign",
  "hostile-takeover",
  "tithe",
  "palisade",
  "nico-campaign",
  "regolith-mining-license",
  "offworld-office",
  "government-subsidy",
  "manegarm-skunkworks",
  "rashida-jaheem",
  "superconducting-hub",
  "send-a-message",
];

const RUNNER_CARDS = [
  "sure-gamble",
  "creative-commission",
  "overclock",
  "mayfly",
  "carmen",
  "tranquilizer",
  "red-team",
  "vrcation",
  "docklands-pass",
  "pennyshaver",
  "leech",
  "unity",
  "telework-contract",
  "jailbreak",
  "marjanah",
];

/** A game set up from two 45-card decks (CR 1.6), at the Corp's mulligan. */
function setup(
  corpIdentity: string,
  runnerIdentity: string,
  directives?: readonly SetupCard[],
): GameState {
  return setupGame({
    corp: { identityId: corpIdentity, cards: deck("c", CORP_CARDS) },
    runner: {
      identityId: runnerIdentity,
      cards: deck("r", RUNNER_CARDS),
      ...(directives ? { directives } : {}),
    },
    random: () => 0.5,
  });
}

/** Take a listed action and return the new state. */
function step(s: GameState, action: Action): GameState {
  expect(legalActions(s)).toContainEqual(action);
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * The Corp takes a mulligan and the Runner keeps (CR 1.6.6a): the state
 * right after both mulligan decisions, before the Corp's first turn
 * (CR 1.6.7).
 */
function afterMulligans(s: GameState): GameState {
  s = step(s, { type: "mulligan" });
  return step(s, { type: "keep_starting_hand" });
}

describe("Valencia Estevez: the Corp starts the game with 1 bad publicity (CR 1.6.1a)", () => {
  // TL-rulings finding: after setup and both mulligans the Corp has 0 bad
  // publicity, not the 1 Valencia's setup ability gives, CR 1.6.1a.
  // Owner: area 16 (CR 1.6) is closed; filed to area 15, which owns bad
  // publicity (CR 10.6).
  it.skip("G1-1: after setup and both mulligans, before its first turn, the Corp has 1 bad publicity, 5 credits and 5 cards (CR 1.6.1a, 1.6.4, 1.6.6; filed, area 15)", () => {
    const s = afterMulligans(
      setup(
        "haas-bioroid-precision-design",
        "valencia-estevez-the-angel-of-cayambe",
      ),
    );
    const corp = getPublicView(s, "corp").self;
    // Before the first turn: no click gained yet (CR 1.6.7, 5.6.1).
    expect(corp.clicks).toBe(0);
    expect(corp.credits).toBe(5);
    expect(corp.handCount).toBe(5);
    // Bad publicity is a number in the Corp's pool; the seat view does not
    // carry it, so the state is read.
    expect(s.corp.badPublicity ?? 0).toBe(1);
  });

  it("G1-1 control: against a Runner identity without that ability the Corp starts with 0 bad publicity, 5 credits and 5 cards (CR 1.6.4, 1.6.6)", () => {
    const s = afterMulligans(
      setup("haas-bioroid-precision-design", "the-catalyst-convention-breaker"),
    );
    const corp = getPublicView(s, "corp").self;
    expect(corp.clicks).toBe(0);
    expect(corp.credits).toBe(5);
    expect(corp.handCount).toBe(5);
    expect(s.corp.badPublicity ?? 0).toBe(0);
  });
});

describe("GRNDL: Power Unleashed starts the game with 10 credits and 1 bad publicity (CR 1.6.4, 1.2.1)", () => {
  // TL-rulings finding: GRNDL starts with 15 credits (CR 1.6.4's 5 plus 10),
  // not the 10 its printed text sets; card text wins, CR 1.2.1, 1.6.4.
  // Owner: area 16 (CR 1.6) is closed; filed to area 15, which owns credits.
  it.skip("G1-2: after setup and both mulligans, before its first turn, the Corp has exactly 10 credits and 1 bad publicity (CR 1.6.4, 1.2.1; filed, area 15)", () => {
    const s = afterMulligans(
      setup("grndl-power-unleashed", "the-catalyst-convention-breaker"),
    );
    const corp = getPublicView(s, "corp").self;
    expect(corp.clicks).toBe(0);
    expect(corp.credits).toBe(10);
    expect(getPublicView(s, "runner").opponent.credits).toBe(10);
    expect(s.corp.badPublicity ?? 0).toBe(1);
  });
});

describe("GRNDL: Power Unleashed against Valencia Estevez (CR 1.6.1a, 1.6.2)", () => {
  // Open question, no ruling: GRNDL says "You start the game with ... 1 bad
  // publicity" and Valencia says "The Corp starts the game with 1 bad
  // publicity". Does the Corp start with 1 bad publicity (both set the same
  // starting value) or 2 (each gives 1)? CR 1.6.1a and 1.6.2 order setup
  // abilities but do not say whether these two add up. Not picked here.
  // Filed to area 15 (bad publicity, CR 10.6) since area 16 is closed.
  it.skip("G1-3 (unclear): does the Corp start with 1 bad publicity or 2? (CR 1.6.1a, 1.6.2; filed, area 15)", () => {
    // No reading is asserted until the question has an answer. Unskipping
    // it before then fails, so it cannot pass while checking nothing.
    throw new Error("open question: write the answer's assertions first");
  });
});

/** Whether Jinteki Biotech's copy choice is listed now. */
function biotechChoiceOpen(s: GameState): boolean {
  return legalActions(s).some(
    (a) => a.type === "choose_option" && a.optionId.startsWith("jb-face:"),
  );
}

/**
 * From the Corp's mulligan: both players keep, then each window is passed
 * until Jinteki Biotech's copy choice is listed.
 */
function toBiotechChoice(): GameState {
  let s = setup(
    "jinteki-biotech-life-imagined",
    "the-catalyst-convention-breaker",
  );
  s = step(s, { type: "keep_starting_hand" });
  s = step(s, { type: "keep_starting_hand" });
  for (let i = 0; i < 20 && !biotechChoiceOpen(s); i++) {
    s = step(s, { type: "pass_window" });
  }
  expect(biotechChoiceOpen(s), "the copy choice opens").toBe(true);
  return s;
}

describe("Jinteki Biotech: the copy is chosen before the Corp's first turn, and the flip uses that copy (CR 1.5.2a, 1.6.7a)", () => {
  // TL-rulings finding: the copy choice opens when the Corp's first turn
  // begins, after the Corp has gained its 3 clicks, not before the first
  // turn is taken, CR 1.6.7a. Owner: area 16 (CR 1.5, 1.6) is closed; filed
  // to area 11, which owns the turn's begin steps (CR 5.6.1).
  // Open question, not asserted: whether the Runner may see which copy was
  // chosen. CR 1.5.2a does not say the choice is secret or open.
  it.skip("G1-4: the copy choice comes after both mulligans and before the Corp's first turn begins: 0 clicks and no mandatory draw yet (CR 1.5.2a, 1.6.7a; filed, area 11)", () => {
    const s = toBiotechChoice();
    const corp = getPublicView(s, "corp").self;
    expect(corp.clicks).toBe(0);
    expect(corp.handCount).toBe(5);
  });

  // TL-rulings question: the second reader also left this open. No rule or
  // ruling says whether Jinteki Biotech's copy choice is secret or open.
  it.skip("G1-4 (unclear): may the Runner see which copy Jinteki Biotech chose? (CR 1.5.2a; filed, area 11)", () => {
    // No reading is asserted until the question has an answer. Unskipping
    // it before then fails, so it cannot pass while checking nothing.
    throw new Error("open question: write the answer's assertions first");
  });

  /**
   * The game with the copy `face` chosen, at the Corp's first action, then
   * the Corp's [click][click][click] flip and its resolution.
   */
  function flipWith(face: string): { before: GameState; after: GameState } {
    let s = toBiotechChoice();
    s = step(s, { type: "choose_option", optionId: `jb-face:${face}` });
    for (let i = 0; i < 20 && s.timingKey !== "corp.takeAction"; i++) {
      s = step(s, { type: "pass_window" });
    }
    const before = s;
    s = act(s, {
      type: "use_identity_ability",
      abilityId: "jinteki-biotech-flip",
    });
    for (const option of s.pendingChoice?.options ?? []) {
      s = act(s, { type: "choose_option", optionId: option.id });
    }
    return { before, after: s };
  }

  it("G1-4: with The Brewery chosen, the [click][click][click] flip does 2 net damage: 2 cards leave the grip for the heap", () => {
    const { before, after } = flipWith("brewery");
    const runner = getPublicView(after, "runner").self;
    expect(runner.handCount).toBe(
      getPublicView(before, "runner").self.handCount - 2,
    );
    expect(runner.discardPile).toHaveLength(
      getPublicView(before, "runner").self.discardPile.length + 2,
    );
    expect(getPublicView(after, "corp").self.clicks).toBe(0);
  });

  it("G1-4 control: with another copy chosen, the same flip does no net damage", () => {
    const { before, after } = flipWith("warehouse");
    expect(getPublicView(after, "runner").self.handCount).toBe(
      getPublicView(before, "runner").self.handCount,
    );
    expect(getPublicView(after, "corp").self.clicks).toBe(0);
  });
});

const ALWAYS_BE_RUNNING = { id: "dir-1", defId: "always-be-running" };
const SAFETY_FIRST = { id: "dir-2", defId: "safety-first" };
const NEUTRALIZE_ALL_THREATS = { id: "dir-3", defId: "neutralize-all-threats" };

describe("Adam: Compulsive Hacker must bring 3 differently named directives (CR 1.5.3a, 1.5.3b)", () => {
  // TL-rulings finding: setup accepts Adam with 2 directives, and with a
  // non-directive card (Sure Gamble) as the third, and installs them,
  // CR 1.5.3a. Owner: area 16 (CR 1.5) is closed and no open area owns
  // setup; filed to cut C's cleanup.
  it.skip("G1-13: setup with only 2 differently named directives is refused (CR 1.5.3a; filed, cut C)", () => {
    expect(() =>
      setup("haas-bioroid-precision-design", "adam-compulsive-hacker", [
        ALWAYS_BE_RUNNING,
        SAFETY_FIRST,
      ]),
    ).toThrow();
  });

  // TL-rulings finding: as above, CR 1.5.3a; filed to cut C.
  it.skip("G1-13: setup with 3 cards, one of them not a directive (Sure Gamble), is refused (CR 1.5.3a; filed, cut C)", () => {
    expect(() =>
      setup("haas-bioroid-precision-design", "adam-compulsive-hacker", [
        ALWAYS_BE_RUNNING,
        SAFETY_FIRST,
        { id: "dir-x", defId: "sure-gamble" },
      ]),
    ).toThrow();
  });

  it("G1-13 control: with 3 differently named directives, setup goes on and they start installed (CR 1.5.3b)", () => {
    const s = setup("haas-bioroid-precision-design", "adam-compulsive-hacker", [
      ALWAYS_BE_RUNNING,
      SAFETY_FIRST,
      NEUTRALIZE_ALL_THREATS,
    ]);
    expect(engineIdView(s, "runner").self.installed).toEqual(
      expect.arrayContaining(["dir-1", "dir-2", "dir-3"]),
    );
  });
});
