/**
 * An ability with X in its cost is paid with X already chosen, all of it at
 * once, before anything the ability does. Written from the CR and the printed
 * text alone.
 *
 * - CR 1.16.2c: "Before a player pays such a cost, they choose and announce a
 *   positive integer or 0 to be the value for X."
 * - CR 9.5.7b: "Pay the trigger cost. The ability and its source are
 *   considered used."; the ability's first instruction comes after
 *   (9.5.7c-e).
 * - Political Operative: "[trash], X[credit]: Trash 1 rezzed card with trash
 *   cost equal to X."
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  abilityCost,
  effectWithChosenX,
} from "../../../src/state/keywordsAndCredits/costs.js";
import {
  corpInstall,
  newGame,
  passRun,
  rez,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { step } from "../../helpers/walk.js";

/** The use of an installed card's one paid ability, or undefined when it is not listed. */
const abilityOf = (s: GameState, cardId: string) =>
  legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );

const zoneOf = (s: GameState, id: string) => s.cards[id]!.zone;

/**
 * Every state reached from `s` by answering the open choice in every way,
 * and the choices after it, each with the state it came from.
 */
function everyAnswer(s: GameState): { from: GameState; to: GameState }[] {
  return (s.pendingChoice?.options ?? []).flatMap((o) => {
    const to = step(s, { type: "choose_option", optionId: o.id });
    return [{ from: s, to }, ...everyAnswer(to)];
  });
}

describe("Political Operative's cost is [trash] and X credits, paid at once (CR 1.16.1, 1.16.2c)", () => {
  const OPERATIVE = "political-operative-1";
  const PAD = "pad-campaign-1";
  const ADONIS = "adonis-campaign-1";

  /**
   * Political Operative installed after a successful run on HQ, with a rezzed
   * PAD Campaign (trash cost 4) and Adonis Campaign (3), and `also` rezzed or
   * installed by either player.
   */
  function board(
    credits: number,
    also: { corp?: string; runner?: string } = {},
  ): GameState {
    let s = newGame({
      hq: [
        "pad-campaign",
        "adonis-campaign",
        ...(also.corp ? [also.corp] : []),
      ],
      // Sure Gamble: cards to lose to the damage Skulljack does.
      grip: [
        "political-operative",
        "sure-gamble",
        "sure-gamble",
        ...(also.runner ? [also.runner] : []),
      ],
    });
    // Enough for every rez and install: how it came about does not matter.
    s.corp.credits = 20;
    for (const id of [PAD, ADONIS, ...(also.corp ? [`${also.corp}-1`] : [])]) {
      s = rez(corpInstall(s, id, "new"), id);
    }
    s = toRunnerAction(s);
    s.runner.credits = 20;
    s = passRun(startRun(s, "hq", "breach", null));
    if (also.runner) s = runnerInstall(s, `${also.runner}-1`);
    // The Runner's priority in the paid ability window after the install.
    s = runnerInstall(s, OPERATIVE);
    expect(s.timingKey).toBe("runner.actionPaw");
    s.runner.credits = credits;
    expect(zoneOf(s, OPERATIVE)).toBe("runner:installed");
    return s;
  }

  /** The ability used, or `s` itself when it is not offered. */
  function use(s: GameState): GameState {
    const ability = abilityOf(s, OPERATIVE);
    return ability ? step(s, ability) : s;
  }

  /** What each way to use the ability trashes, and the credits it costs. */
  function trashes(s: GameState): Record<string, number> {
    const used = use(s);
    const found: Record<string, number> = {};
    for (const x of [used, ...everyAnswer(used).map((a) => a.to)]) {
      for (const id of [PAD, ADONIS]) {
        if (zoneOf(x, id) === "corp:archives") {
          expect(zoneOf(x, OPERATIVE)).toBe("runner:heap");
          found[id] = s.runner.credits - x.runner.credits;
        }
      }
    }
    return found;
  }

  it("once it is in the heap no credits are left to pay or to refuse (CR 1.16.1, 1.16.2c)", () => {
    const s = board(6);
    expect(abilityOf(s, OPERATIVE)).toBeDefined();
    const used = use(s);
    for (const { from, to } of everyAnswer(used)) {
      if (zoneOf(from, OPERATIVE) === "runner:heap") {
        expect(to.runner.credits).toBe(from.runner.credits);
      }
    }
  });

  it("while the Runner still has X to choose, it is installed (CR 1.16.2c)", () => {
    const used = use(board(6));
    expect(used.pendingChoice?.chooser).toBe("runner");
    expect(used.runner.credits).toBe(6);
    expect(zoneOf(used, OPERATIVE)).toBe("runner:installed");
  });

  it("control: with 6 credits, 4 trashes PAD Campaign and 3 Adonis Campaign, their printed trash costs (CR 1.16.1)", () => {
    expect(trashes(board(6))).toEqual({ [PAD]: 4, [ADONIS]: 3 });
  });

  it("control: with 3 credits only the card that costs 3 can be trashed (CR 1.16.1)", () => {
    expect(trashes(board(3))).toEqual({ [ADONIS]: 3 });
  });

  // Encryption Protocol: "The trash cost of all installed cards is increased by 1."
  it("with Encryption Protocol rezzed, the printed 4 credits cannot trash PAD Campaign (CR 1.16.2a)", () => {
    const found = trashes(board(4, { corp: "encryption-protocol" }));
    expect(found).toEqual({ [ADONIS]: 4 });
  });

  it("with Encryption Protocol rezzed, 5 credits trash PAD Campaign, and 5 are paid (CR 1.16.2a)", () => {
    const found = trashes(board(5, { corp: "encryption-protocol" }));
    expect(found).toEqual({ [PAD]: 5, [ADONIS]: 4 });
  });

  // Skulljack: "The trash cost of each Corp card is lowered by 1."
  it("with Skulljack installed, 3 credits trash PAD Campaign, and 3 are paid (CR 1.16.2a)", () => {
    const found = trashes(board(3, { runner: "skulljack" }));
    expect(found).toEqual({ [PAD]: 3, [ADONIS]: 2 });
  });

  const answerX = (s: GameState, x: number) =>
    step(use(s), { type: "choose_option", optionId: `cost-x:${x}` });

  // "they choose and announce a positive integer or 0 to be the value for X"
  it("X may be 0: Political Operative is trashed, no credits are spent, and no card has trash cost 0 (CR 1.16.2c)", () => {
    const after = answerX(board(6), 0);
    expect(zoneOf(after, OPERATIVE)).toBe("runner:heap");
    expect(after.runner.credits).toBe(6);
    expect(after.cards[PAD]!.rezzed && after.cards[ADONIS]!.rezzed).toBe(true);
    expect(after.pendingChoice).toBeNull();
  });

  it("with X = 0, rezzed ice is left alone: it has no trash cost, which is not a trash cost of 0 (CR 1.16.2c, 1.2.4)", () => {
    const s = board(6);
    const ice = putCard(s, "ice-wall", "server:hq:ice");
    ice.rezzed = true;
    ice.faceup = true;
    const used = use(s);
    expect(used.pendingChoice!.options[0]!.label).toBe(
      "X = 0: pay 0[credit], trash nothing",
    );
    const after = answerX(s, 0);
    expect(zoneOf(after, OPERATIVE)).toBe("runner:heap");
    expect(zoneOf(after, ice.id)).toBe("server:hq:ice");
    expect(after.pendingChoice).toBeNull();
  });

  it("X may be a number no rezzed card's trash cost matches: it is paid and nothing else is trashed (CR 1.16.2c, 1.2.4)", () => {
    const after = answerX(board(6), 2);
    expect(zoneOf(after, OPERATIVE)).toBe("runner:heap");
    expect(after.runner.credits).toBe(4);
    expect(after.cards[PAD]!.rezzed && after.cards[ADONIS]!.rezzed).toBe(true);
  });

  it("X may not be more than the Runner can pay (CR 1.16.1)", () => {
    const ids = use(board(2)).pendingChoice!.options.map((o) => o.id);
    expect(ids).toEqual(["cost-x:0", "cost-x:1", "cost-x:2"]);
  });

  it("two cards with the same trash cost are both named beside their X", () => {
    const s = board(4, { corp: "marilyn-campaign" });
    const labels = use(s).pendingChoice!.options.map((o) => o.label);
    expect(labels[3]).toMatch(
      /^X = 3: pay 3\[credit\], trash (Adonis Campaign or Marilyn Campaign|Marilyn Campaign or Adonis Campaign)$/,
    );
  });

  it("with two cards of that trash cost, the Runner picks one of them by name", () => {
    let s = use(board(4, { corp: "marilyn-campaign" }));
    expect(s.pendingChoice!.prompt).toBe(
      "Choose X, paid with the rest of the cost.",
    );
    s = step(s, { type: "choose_option", optionId: "cost-x:3" });
    const options = s.pendingChoice!.options;
    expect(options.map((o) => o.label).sort()).toEqual([
      "Trash Adonis Campaign",
      "Trash Marilyn Campaign",
    ]);
    const adonis = options.find((o) => o.label === "Trash Adonis Campaign")!;
    s = step(s, { type: "choose_option", optionId: adonis.id });
    expect(zoneOf(s, ADONIS)).toBe("corp:archives");
    expect(s.cards["marilyn-campaign-1"]!.rezzed).toBe(true);
  });
});

describe("X belongs only to an ability whose cost has it (CR 1.16.2c)", () => {
  it("Same Old Thing's price is 2 clicks and its own trash, with no credits, and its effect is left as it is", () => {
    const s = newGame({ grip: ["same-old-thing"] });
    const ability = s.cards["same-old-thing-1"]!.paidAbilities![0]!;
    expect(abilityCost(ability, s)).toEqual({ clicks: 2, trashSelf: true });
    expect(effectWithChosenX(s, ability)).toBe(ability.effect);
  });
});
