/**
 * Always Be Running: "The first [click] you spend each turn must be spent to
 * take the basic action to play an event or the basic action to run a server.
 * You cannot take the action to play an event this way except if you play a
 * run event." A card that says a player must do something first takes away
 * everything else the click could pay for, and nothing that spends no click
 * (CR 1.2.1, 1.11.3, 1.16.1c).
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  legalActions,
  type Action,
  type GameState,
} from "../../../src/index.js";
import { advanceCard } from "../../../src/actions/score.js";
import { canPayCost } from "../../../src/state/keywordsAndCredits/payability.js";
import { firstClickMustBlocks } from "../../../src/state/turnAndActions/firstClickMust.js";
import { spendClicks } from "../../../src/state/turnAndActions/clickHooks.js";
import {
  corpInstall,
  newGame,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

const ABR = "always-be-running";
const CAMERA = "spy-camera-1";
const WU = "kabonesa-wu-netspace-thrillseeker";

const camera = (abilityId: string): Action => ({
  type: "use_paid_ability",
  cardId: CAMERA,
  abilityId,
});
const WU_SEARCH: Action = {
  type: "use_identity_ability",
  abilityId: "kabonesa-search",
};

/** The Runner's action phase, no click spent, with Spy Camera installed. */
function firstAction(directive: boolean, runnerIdentity?: string): GameState {
  const s = toRunnerAction(
    newGame({ stack: ["corroder", "sure-gamble"], runnerIdentity }),
  );
  putCard(s, "spy-camera", "runner:installed", { id: CAMERA });
  if (directive) putCard(s, ABR, "runner:installed");
  expect(s.turn.runnerClicksSpentThisTurn ?? 0).toBe(0);
  return s;
}

describe("Always Be Running and abilities, before the first click (CR 1.11.3)", () => {
  it("control: without it, both of Spy Camera's abilities may come first (CR 1.11.3)", () => {
    const s = firstAction(false);
    expect(firstClickMustBlocks(s, camera("spy-camera-arrange"))).toBe(false);
    expect(firstClickMustBlocks(s, camera("spy-camera-rd"))).toBe(false);
  });

  it("an ability that costs a click may not come first, and one on the same card that costs none may (CR 1.11.3)", () => {
    const s = firstAction(true);
    expect(firstClickMustBlocks(s, camera("spy-camera-arrange"))).toBe(true);
    expect(firstClickMustBlocks(s, camera("spy-camera-rd"))).toBe(false);
    spendClicks(s, "runner", 1);
    expect(firstClickMustBlocks(s, camera("spy-camera-arrange"))).toBe(false);
  });

  it("it has no say about an ability the card does not have, or a card that is not there (CR 1.11.3)", () => {
    const s = firstAction(true);
    const gamble = putCard(s, "sure-gamble", "runner:grip");
    for (const action of [
      camera("no-such-ability"),
      { ...camera("spy-camera-arrange"), cardId: "no-such-card" },
      { ...camera("spy-camera-arrange"), cardId: gamble },
    ] as Action[]) {
      expect(firstClickMustBlocks(s, action)).toBe(false);
      expect(applyAction(s, action).ok).toBe(false);
    }
  });

  it("the Runner identity's click ability may not come first either (CR 1.11.3)", () => {
    const free = firstAction(false, WU);
    expect(legalActions(free)).toContainEqual(WU_SEARCH);

    const s = firstAction(true, WU);
    expect(legalActions(s)).not.toContainEqual(WU_SEARCH);
    expect(applyAction(s, WU_SEARCH).ok).toBe(false);
    spendClicks(s, "runner", 1);
    expect(legalActions(s)).toContainEqual(WU_SEARCH);
  });
});

describe("Always Be Running and costs outside an action (CR 1.16.1c)", () => {
  it("before the first click, a cost with no click can be paid on the Corp's turn and in a run, and one with a click cannot (CR 1.16.1c)", () => {
    const corpTurn = newGame({});
    const inRun = startRun(newGame({}), "hq", "movement", null);
    // As if no click had been spent: a run no click was spent on.
    inRun.turn.runnerClicksSpentThisTurn = 0;
    for (const s of [corpTurn, inRun]) {
      s.runner.clicks = 2;
      s.runner.credits = 5;
      expect(canPayCost(s, "runner", { clicks: 1 })).toBe(true);
      putCard(s, ABR, "runner:installed");
      expect(canPayCost(s, "runner", { clicks: 1 })).toBe(false);
      expect(canPayCost(s, "runner", { credits: 1 })).toBe(true);
    }
  });
});

describe("Advancing a card with no click left (CR 1.16.1)", () => {
  it("is refused, and takes no credit and places no counter (CR 1.16.1)", () => {
    const s = toCorpAction(
      corpInstall(
        newGame({ hq: ["priority-requisition"] }),
        "priority-requisition-1",
        "new",
      ),
    );
    const advance: Action = {
      type: "advance",
      cardId: "priority-requisition-1",
    };
    expect(applyAction(s, advance).ok).toBe(true);
    s.corp.clicks = 0;
    const credits = s.corp.credits;
    // Asked of the action itself, past the list of legal plays.
    expect(advanceCard(s, "priority-requisition-1").ok).toBe(false);
    expect(s.corp.credits).toBe(credits);
    expect(s.cards["priority-requisition-1"]!.advancementCounters ?? 0).toBe(0);
  });
});
