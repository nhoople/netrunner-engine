/**
 * A paid ability whose cost begins with [click] is an action (CR 5.2.1): its
 * player takes it at their own take-action step, never in a paid ability
 * window (CR 5.2.2, 9.5.2). Any other paid ability is used in a paid ability
 * window, never as an action (CR 9.2.7b). Both the list of legal actions
 * (`explainAction`) and the engine (`applyAction`) refuse, with the same
 * reason and rules.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  explainAction,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  extraDifferentActionRefusal,
  takeExtraDifferentAction,
} from "../../../src/state/turnAndActions/corpActionHooks.js";
import { CR } from "../../../src/timing/labels.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  takeListed,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const IS_ACTION =
  "A paid ability whose cost begins with a click is an action (CR 5.2.1).";
const ACTION_RULES = [CR.actionPhase, CR.basicActions];
const PAID_RULES = [CR.paidAbility, CR.triggerPaidAbilities];

/** The engine's refusal of `action`, or null when it takes it. */
function refusal(s: GameState, action: Action) {
  const r = applyAction(s, action);
  return r.ok ? null : { error: r.error, cites: r.cites };
}

/** What the legal-action list says about `action`. */
function explained(s: GameState, action: Action) {
  const e = explainAction(s, action);
  return { legal: e.legal, reason: e.legal ? null : e.reason, cites: e.cites };
}

function use(cardId: string, abilityId: string): Action {
  return { type: "use_paid_ability", cardId, abilityId };
}

const CONTACTS = use("professional-contacts-1", "pro-contacts");
const PAD_TAP = "pad-tap-1";
const MELANGE = "melange-mining-corp-1";

/**
 * Melange Mining Corp. rezzed, Professional Contacts and PAD Tap installed;
 * the Runner's action.
 */
function runnerTurn(): GameState {
  let s = newGame({
    hq: ["melange-mining-corp"],
    grip: ["professional-contacts", "pad-tap"],
  });
  s = rez(corpInstall(s, MELANGE, "new"), MELANGE);
  s = toRunnerAction(s);
  s.runner.credits = 10;
  s = runnerInstall(s, "professional-contacts-1");
  return toRunnerAction(runnerInstall(s, PAD_TAP));
}

/** The paid ability window after an action (CR 5.7.1, 5.6.1). */
function actionWindow(s: GameState): GameState {
  s = act(s, { type: "basic_gain_credit" });
  expect(s.timingKey).toBe(`${s.activeSide}.actionPaw`);
  return s;
}

function abilityOf(s: GameState, cardId: string): string {
  return s.cards[cardId]!.paidAbilities![0]!.id;
}

describe("a card's [click] ability (CR 5.2.1)", () => {
  it("is refused in the Runner's paid ability window, and taken at their action", () => {
    const s = runnerTurn();
    expect(refusal(s, CONTACTS)).toBeNull();
    const paw = actionWindow(s);
    expect(refusal(paw, CONTACTS)).toEqual({
      error: IS_ACTION,
      cites: ACTION_RULES,
    });
    expect(explained(paw, CONTACTS)).toEqual({
      legal: false,
      reason: IS_ACTION,
      cites: ACTION_RULES,
    });
    // The Corp's own [click] ability is no more an ability of this window.
    expect(refusal(paw, use(MELANGE, abilityOf(paw, MELANGE)))).toEqual({
      error: IS_ACTION,
      cites: ACTION_RULES,
    });
  });

  it("is refused in the Corp's paid ability window, and taken at their action", () => {
    const s = toCorpAction(endTurn(runnerTurn()));
    s.corp.credits = 10;
    const tap = use(PAD_TAP, abilityOf(s, PAD_TAP));
    expect(refusal(s, tap)).toBeNull();
    const paw = actionWindow(s);
    expect(refusal(paw, tap)).toEqual({
      error: IS_ACTION,
      cites: ACTION_RULES,
    });
    const melange = use(MELANGE, abilityOf(paw, MELANGE));
    expect(refusal(paw, melange)).toEqual({
      error: IS_ACTION,
      cites: ACTION_RULES,
    });
    expect(explained(paw, melange)).toEqual({
      legal: false,
      reason: IS_ACTION,
      cites: ACTION_RULES,
    });
  });

  it("is refused at the other player's action (CR 5.2.2)", () => {
    const mine = runnerTurn();
    mine.corp.credits = 10;
    expect(refusal(mine, use(PAD_TAP, abilityOf(mine, PAD_TAP)))).toEqual({
      error: "No paid-ability window open.",
      cites: PAID_RULES,
    });
    const theirs = toCorpAction(endTurn(mine));
    expect(refusal(theirs, CONTACTS)).toEqual({
      error: "No paid-ability window open.",
      cites: PAID_RULES,
    });
  });
});

describe("a paid ability outside its window (CR 9.5.2)", () => {
  it("names the window and the rules", () => {
    let s = newGame({ hq: ["anoetic-void"] });
    s = corpInstall(s, "anoetic-void-1", "new");
    s = rez(s, "anoetic-void-1");
    expect(s.timingKey).toBe("corp.actionPaw");
    expect(refusal(s, use("anoetic-void-1", "etr"))).toEqual({
      error: "Ability not usable in corp_action_paw.",
      cites: PAID_RULES,
    });
  });
});

describe("an identity's ability (CR 5.2.1, 9.2.7b)", () => {
  const OMAR = "omar-keung-conspiracy-theorist";

  it("with a [click] cost is refused in a paid ability window", () => {
    const s = toRunnerAction(newGame({ runnerIdentity: OMAR }));
    const id = s.cards[s.runner.identityId]!;
    const ability: Action = {
      type: "use_identity_ability",
      abilityId: id.paidAbilities![0]!.id,
    };
    const paw = actionWindow(s);
    expect(refusal(paw, ability)).toEqual({
      error: IS_ACTION,
      cites: ACTION_RULES,
    });
    expect(explained(paw, ability)).toEqual({
      legal: false,
      reason: IS_ACTION,
      cites: ACTION_RULES,
    });
  });

  it("without one is refused, and not offered, as an action", () => {
    const s = newGame({
      corpIdentity: "aginfusion-new-miracles-for-a-new-world",
    });
    const ability: Action = {
      type: "use_identity_ability",
      abilityId: "aginfusion-redirect",
    };
    const reason = "This identity ability is used in a paid ability window.";
    expect(s.timingKey).toBe("corp.takeAction");
    expect(refusal(s, ability)).toEqual({
      error: reason,
      cites: [CR.identityAbility],
    });
    expect(explained(s, ability)).toEqual({
      legal: false,
      reason,
      cites: [CR.identityAbility],
    });
    expect(legalActions(s)).not.toContainEqual(ability);
  });
});

describe("MirrorMorph's different action (CR 5.2.5b)", () => {
  it("is not spent, or refused, by an ability that is not an action", () => {
    let s = newGame({ hq: ["anoetic-void"] });
    s = corpInstall(s, "anoetic-void-1", "new");
    s = rez(s, "anoetic-void-1");
    s = toCorpAction(act(s, { type: "pass_window" }));
    const etr = use("anoetic-void-1", "etr");
    // The offer, as MirrorMorph's ability leaves it: the question is only
    // which intents count as the Corp's action.
    s.turn.extraDifferentAction = {
      sourceId: s.corp.identityId,
      differentFrom: ["use_paid_ability:anoetic-void-1:etr"],
    };
    expect(extraDifferentActionRefusal(s, etr)).toBeNull();
    expect(takeExtraDifferentAction(s, etr)).toBeNull();
    expect(s.turn.extraDifferentAction).not.toBeNull();
  });
});

describe("Juli Moreira Lee: the first action on an installed resource each turn", () => {
  const JULI = "juli-moreira-lee-1";

  function juli(...others: string[]): GameState {
    let s = newGame({ grip: ["juli-moreira-lee", ...others] });
    s = toRunnerAction(s);
    s.runner.credits = 20;
    s.runner.clicks = 6;
    s = runnerInstall(s, JULI);
    for (const card of others) s = runnerInstall(s, `${card}-1`);
    return toRunnerAction(s);
  }

  it("is not met by a [click] ability on a program", () => {
    let s = juli("magnum-opus");
    const clicks = s.runner.clicks;
    s = act(s, use("magnum-opus-1", abilityOf(s, "magnum-opus-1")));
    expect(s.cards[JULI]!.powerCounters).toBe(4);
    expect(s.runner.clicks).toBe(clicks - 1);
  });

  it("is met by a resource's action, once", () => {
    let s = juli("professional-contacts");
    const clicks = s.runner.clicks;
    s = act(s, CONTACTS);
    expect(s.cards[JULI]!.powerCounters).toBe(3);
    expect(s.runner.clicks).toBe(clicks);
    s = act(toRunnerAction(s), CONTACTS);
    expect(s.cards[JULI]!.powerCounters).toBe(3);
    expect(s.runner.clicks).toBe(clicks - 1);
  });

  it("the turn goes on to the paid ability window after an action that asks something (CR 5.7.1)", () => {
    let s = juli("oracle-may");
    s = act(s, use("oracle-may-1", "oracle-may"));
    while (s.pendingChoice) {
      s = act(s, {
        type: "choose_option",
        optionId: s.pendingChoice.options[0]!.id,
      });
    }
    expect(s.timingKey).toBe("runner.actionPaw");
    expect(s.cards[JULI]!.powerCounters).toBe(3);
  });
});

describe("the approach to a server (CR 6.9.4g)", () => {
  /** Anoetic Void alone in a remote; Light the Fire! installed. */
  function table(rezzed = true): GameState {
    let s = newGame({
      hq: ["anoetic-void", "hedge-fund", "hedge-fund"],
      grip: ["light-the-fire"],
    });
    s = corpInstall(s, "anoetic-void-1", "new");
    if (rezzed) s = rez(s, "anoetic-void-1");
    s = toRunnerAction(s);
    s.runner.credits = 10;
    return toRunnerAction(runnerInstall(s, "light-the-fire-1"));
  }

  /** The timing steps the run stops at while every window is passed. */
  function stops(s: GameState): string[] {
    const seen: string[] = [];
    for (let i = 0; i < 50 && s.run && !s.pendingChoice; i++) {
      seen.push(s.timingKey);
      const next = legalActions(s).find(
        (a) => a.type === "continue_run" || a.type === "pass_window",
      );
      if (!next) break;
      // One pass at a time: `act` would pass on for a player with nothing to use.
      s = takeListed(s, next).state;
    }
    return seen;
  }

  it("stops for a rezzed Anoetic Void", () => {
    const s = table();
    expect(
      stops(
        act(s, { type: "basic_run", serverId: serverOf(s, "anoetic-void-1") }),
      ),
    ).toContain("run.approachServerPaw");
  });

  it("does not stop for one that is not rezzed (CR 9.1.8)", () => {
    const s = table(false);
    expect(
      stops(
        act(s, { type: "basic_run", serverId: serverOf(s, "anoetic-void-1") }),
      ),
    ).not.toContain("run.approachServerPaw");
  });

  it("does not stop for one Light the Fire! has blanked (CR 9.1.8)", () => {
    const s = table();
    const run = act(s, {
      ...use("light-the-fire-1", abilityOf(s, "light-the-fire-1")),
      serverId: serverOf(s, "anoetic-void-1"),
    } as Action);
    expect(run.run).not.toBeNull();
    expect(stops(run)).not.toContain("run.approachServerPaw");
  });
});

describe("the Corp's basic action to trash a resource (CR 5.6.2f)", () => {
  it("is refused for a card that is not an installed resource", () => {
    let s = newGame({ grip: ["corroder"] });
    s = toRunnerAction(s);
    s = runnerInstall(s, "corroder-1");
    s = toCorpAction(endTurn(s));
    s.runner.tags = 1;
    for (const cardId of ["corroder-1", "no-such-card"]) {
      expect(refusal(s, { type: "basic_trash_resource", cardId })).toEqual({
        error: "Not an installed Runner resource.",
        cites: [CR.corpBasicTrashResource],
      });
    }
  });
});
