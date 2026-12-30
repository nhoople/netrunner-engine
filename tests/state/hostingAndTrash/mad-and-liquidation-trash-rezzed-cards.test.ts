/**
 * Mutually Assured Destruction and Liquidation: the Corp trashes any number
 * of its rezzed cards, and the reward counts the cards trashed. Written
 * from the CR and the printed text alone.
 *
 * Mutually Assured Destruction: "As an additional cost to play this
 * operation, spend [click][click]. Trash any number of your rezzed cards.
 * Give the Runner 1 tag for each card trashed this way."
 * Liquidation: "As an additional cost to play this operation, spend
 * [click]. Trash any number of your rezzed cards and gain 3[credit] for
 * each card trashed."
 *
 * - CR 9.12.2a: "If an effect acts on a set of cards for a single purpose,
 *   then the effect acts on all of those cards together simultaneously."
 * - CR 1.15.2b: only valid targets may be chosen: an unrezzed card is not
 *   one of "your rezzed cards".
 * - CR 1.19.1: trashed cards go to Archives.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  serverOf,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

function cardOf(s: GameState, optionId: string): string | undefined {
  return Object.keys(s.cards).find(
    (id) => optionId === id || optionId.endsWith(`:${id}`),
  );
}

function offeredCards(s: GameState): string[] {
  return (s.pendingChoice?.options ?? [])
    .map((o) => cardOf(s, o.id))
    .filter((id): id is string => id !== undefined);
}

function pickCard(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find(
    (o) => cardOf(s, o.id) === cardId,
  );
  expect(option, `an option naming ${cardId}`).toBeDefined();
  return act(s, { type: "choose_option", optionId: option!.id });
}

/** Stop choosing: the one option naming no card. */
function stop(s: GameState): GameState {
  const others = (s.pendingChoice?.options ?? []).filter(
    (o) => cardOf(s, o.id) === undefined,
  );
  expect(others).toHaveLength(1);
  return act(s, { type: "choose_option", optionId: others[0]!.id });
}

/**
 * Corp turn 1: PAD Campaign installed and rezzed, Ice Wall protecting HQ,
 * Adonis Campaign installed unrezzed. Runner turn 1: the Runner runs HQ and
 * the Corp rezzes Ice Wall on approach. Corp turn 2, at its first action.
 */
function corpTurn2(corpIdentity?: string): GameState {
  let s = newGame({
    ...(corpIdentity ? { corpIdentity } : {}),
    hq: [
      "pad-campaign",
      "ice-wall",
      "adonis-campaign",
      "mutually-assured-destruction",
      "liquidation",
    ],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = rez(s, "pad-campaign-1");
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "adonis-campaign-1", "new");
  s = startRun(endTurn(s), "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  s = passRun(s);
  s = toCorpAction(endTurn(s));
  expect(s.cards["pad-campaign-1"]?.rezzed).toBe(true);
  expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
  expect(s.cards["adonis-campaign-1"]?.rezzed).toBe(false);
  expect(s.corp.clicks).toBe(3);
  // Credits for Mutually Assured Destruction's 4: how the Corp got them is
  // not what this test is about.
  s.corp.credits = 10;
  return s;
}

describe("Mutually Assured Destruction and Liquidation trash any number of the Corp's rezzed cards (CR 9.12.2a)", () => {
  it("MAD: offered exactly PAD Campaign and Ice Wall, never unrezzed Adonis; trashing both gives the Runner 2 tags (CR 9.12.2a, 1.15.2b, 1.19.1)", () => {
    const ready = corpTurn2();
    const adonisServer = serverOf(ready, "adonis-campaign-1");
    const before = snapshot(ready);
    let s = play(ready, "mutually-assured-destruction-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(offeredCards(s))).toEqual(
      anyOrder(["pad-campaign-1", "ice-wall-1"]),
    );
    expect(s.pendingChoice?.options).toHaveLength(3);
    s = pickCard(s, "pad-campaign-1");
    expect(offeredCards(s)).toEqual(["ice-wall-1"]);
    s = pickCard(s, "ice-wall-1");
    if (s.pendingChoice) {
      expect(offeredCards(s)).toEqual([]);
      s = stop(s);
    }
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder([
        "pad-campaign-1",
        "ice-wall-1",
        "mutually-assured-destruction-1",
      ]),
    );
    expect(s.servers.hq!.ice).toEqual([]);
    expect(s.cards["adonis-campaign-1"]?.zone).toBe(
      `server:${adonisServer}:root`,
    );
    expectStateDelta(before, s, {
      "runner.tags": 2,
      "corp.clicks": -3,
      "corp.credits": -4,
    });
  });

  it("MAD: the cards are chosen first and trashed together, then the Runner is given both tags at once (CR 9.12.2a, 9.12.2b, 9.11.3)", () => {
    const ready = corpTurn2();
    putCard(ready, "decoy", "runner:installed", { id: "decoy-1" });
    let s = play(ready, "mutually-assured-destruction-1");
    s = pickCard(s, "pad-campaign-1");
    // Nothing is trashed, and no tag given, until every card is chosen.
    expect(s.cards["pad-campaign-1"]?.rezzed).toBe(true);
    expect(s.pendingTags).toBeNull();
    s = pickCard(s, "ice-wall-1");
    if (s.pendingChoice) s = stop(s);
    expect(s.cards["pad-campaign-1"]?.zone).toBe("corp:archives");
    expect(s.cards["ice-wall-1"]?.zone).toBe("corp:archives");
    expect(s.pendingTags?.remaining).toBe(2);
  });

  it("MAD: its two sentences are two instructions, so Ob's ability met by the trash is asked before the tag is given (CR 9.11.2)", () => {
    const ready = corpTurn2("ob-superheavy-logistics-extract-export-excel");
    let s = play(ready, "mutually-assured-destruction-1");
    s = stop(pickCard(s, "pad-campaign-1"));
    expect(s.cards["pad-campaign-1"]?.zone).toBe("corp:archives");
    expect(s.pendingChoice?.sourceId).toBe(s.corp.identityId);
    expect(s.runner.tags).toBe(0);
    s = declineOffer(s);
    expect(s.runner.tags).toBe(1);
  });

  it("control: MAD stopping at once trashes nothing and gives no tag", () => {
    const ready = corpTurn2();
    const s = stop(play(ready, "mutually-assured-destruction-1"));
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.tags).toBe(ready.runner.tags);
    expect(s.corp.discardPile).toEqual(["mutually-assured-destruction-1"]);
    expect(s.cards["pad-campaign-1"]?.rezzed).toBe(true);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
  });

  it("Liquidation: trashing PAD Campaign and Ice Wall gains 6 for the two cards (CR 9.12.2a, 1.19.1)", () => {
    const ready = corpTurn2();
    const before = snapshot(ready);
    let s = play(ready, "liquidation-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(offeredCards(s))).toEqual(
      anyOrder(["pad-campaign-1", "ice-wall-1"]),
    );
    expect(s.pendingChoice?.options).toHaveLength(3);
    s = pickCard(s, "ice-wall-1");
    expect(offeredCards(s)).toEqual(["pad-campaign-1"]);
    s = pickCard(s, "pad-campaign-1");
    if (s.pendingChoice) {
      expect(offeredCards(s)).toEqual([]);
      s = stop(s);
    }
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder(["pad-campaign-1", "ice-wall-1", "liquidation-1"]),
    );
    // Play cost 1, then 3 for each of the 2 cards trashed.
    expectStateDelta(before, s, { "corp.credits": 5, "corp.clicks": -2 });
    expect(s.runner.tags).toBe(ready.runner.tags);
  });

  it("control: Liquidation stopping at once trashes nothing and gains 0", () => {
    const ready = corpTurn2();
    const before = snapshot(ready);
    const s = stop(play(ready, "liquidation-1"));
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.discardPile).toEqual(["liquidation-1"]);
    expect(s.cards["pad-campaign-1"]?.rezzed).toBe(true);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
    expectStateDelta(before, s, { "corp.credits": -1, "corp.clicks": -2 });
  });
});
