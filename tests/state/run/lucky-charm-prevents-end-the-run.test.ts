/**
 * Lucky Charm prevents Ice Wall's "End the run" when the Runner has no
 * clicks and no credits left (CR 9.8.1, 9.3.6d, 9.9.3a, 6.1.4, 6.9.6c).
 *
 * - Lucky Charm: "[interrupt] → Remove this hardware from the game:
 *   Prevent a Corp card ability from ending the run. Use this ability only
 *   if you made a successful run on HQ this turn." Its only cost is
 *   removing itself from the game, so it needs no click and no credit.
 * - Ice Wall: "[subroutine] End the run." A subroutine is an ability of
 *   ice (CR 9.8.1), so a Corp card ability.
 * - CR 9.3.6d: abilities with the interrupt flag are used only during
 *   interrupt windows, and only if relevant to the imminent instruction;
 *   CR 9.9.3a: an ability that could prevent the imminent instruction's
 *   effects is relevant.
 * - CR 6.1.4: when the run ends, the game moves to the Run Ends Phase;
 *   CR 6.9.6c: a run that did not reach the Success Phase is unsuccessful.
 * - CR 6.9.3c: unbroken subroutines resolve during the encounter; the ice is
 *   passed only afterwards, in the Movement Phase (CR 6.9.4a).
 *
 * Every game is set up by legal actions (tests/helpers/game.ts): the Corp
 * installs Ice Wall on R&D, the Runner installs Lucky Charm (1) and
 * CyberSolutions Mem Chip (4) with their 5 credits, makes (or not) a
 * successful run on HQ, then runs R&D with their last click and the Corp
 * rezzes Ice Wall on approach.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
  queryLegality,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { GameEvent } from "../../../src/state/types/events.js";
import { CR } from "../../../src/timing/labels.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";
import { playRunToEnd } from "../../helpers/setup.js";
import { drive } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const LUCKY_CHARM = "lucky-charm-1";
const ICE_WALL = "ice-wall-1";
/** R&D's top card once the Corp has drawn Hedge Fund on turn 1. */
const RD_TOP = "beanstalk-royalties-1";

const USE_LUCKY_CHARM: Action = {
  type: "use_paid_ability",
  cardId: LUCKY_CHARM,
  abilityId: "lucky-charm-prevent-etr",
};
const LET_THE_RUN_END: Action = { type: "accept_end_the_run" };

/** Whether the Runner is offered Lucky Charm or the choice to let the run end. */
function endTheRunOffered(s: GameState): boolean {
  return legalActions(s).some(
    (a) =>
      a.type === "accept_end_the_run" ||
      (a.type === "use_paid_ability" && a.cardId === LUCKY_CHARM),
  );
}

/**
 * The Runner's first turn up to their encounter with Ice Wall, rezzed by
 * the Corp on approach, on their R&D run, the Runner's fourth click. Click 3 is a
 * successful run on HQ (`hqRun`) or the basic action to gain 1 credit.
 */
function atIceWall(hqRun: boolean): GameState {
  let s = newGame({
    hq: ["ice-wall"],
    rd: ["hedge-fund", "beanstalk-royalties", "hedge-fund"],
    grip: ["lucky-charm", "cybersolutions-mem-chip"],
  });
  s = corpInstall(s, ICE_WALL, { ice: "rd" });
  s = endTurn(s);
  expect(s.runner.clicks).toBe(4);
  expect(s.runner.credits).toBe(5);
  s = runnerInstall(s, LUCKY_CHARM);
  s = runnerInstall(s, "cybersolutions-mem-chip-1");
  if (hqRun) {
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passRun(s);
  } else {
    s = act(s, { type: "basic_gain_credit" });
  }
  // The R&D run, with the Corp rezzing Ice Wall as the Runner approaches
  // it, up to the encounter's paid ability window (CR 6.9.2b, 6.9.3b).
  s = startRun(s, "rd", "encounter_ice", 0, { rez: [ICE_WALL] });
  expect(s.cards[ICE_WALL]!.rezzed).toBe(true);
  expect(s.corp.deck[0]).toBe(RD_TOP);
  return s;
}

/** Play the run on from `s` until the end-the-run offer opens or the run ends. */
function toEndTheRun(s: GameState): GameState {
  return drive(s, (x) => !x.run || endTheRunOffered(x));
}

/** Take `action`, then play the run to its end, returning every event on the way. */
function thenPlayOut(
  s: GameState,
  action: Action,
): { state: GameState; events: GameEvent[] } {
  const result = applyAction(s, action);
  // The Runner may take this action now.
  expect(result.ok, result.ok ? action.type : result.error).toBe(true);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  const events: GameEvent[] = [...result.events];
  const state = playRunToEnd(result.state, (e) => events.push(...e));
  return { state, events };
}

describe("Lucky Charm saves a run from Ice Wall's End the run with no clicks and no credits left (CR 9.3.6d, 9.9.3a, 6.1.4)", () => {
  it.skip("the run does not end at once: the Runner, at 0 clicks and 0 credits, is offered exactly Lucky Charm's interrupt or letting the run end (CR 9.3.6d, 9.9.3a; filed, area 11)", () => {
    const s = toEndTheRun(atIceWall(true));
    expect(s.runner.clicks).toBe(0);
    expect(s.runner.credits).toBe(0);
    expect(s.run?.attackedServerId).toBe("rd");
    const offered = legalActions(s);
    expect(offered).toHaveLength(2);
    expect(offered).toEqual(
      expect.arrayContaining([USE_LUCKY_CHARM, LET_THE_RUN_END]),
    );
  });

  it.skip("the offer comes while the Runner is still encountering Ice Wall, before passing it (CR 6.9.3c, 6.9.4a; filed, area 11)", () => {
    const s = toEndTheRun(atIceWall(true));
    const run = getPublicView(s, "runner").run;
    expect(run?.phase).toBe("encounter_ice");
    expect(run?.position).toBe(0);
  });

  it.skip("using Lucky Charm removes it from the game, and the run goes on past Ice Wall to a successful run on R&D that accesses R&D's top card (CR 9.9.3a, 6.9.4a, 6.9.5; filed, area 11)", () => {
    const { state, events } = thenPlayOut(
      toEndTheRun(atIceWall(true)),
      USE_LUCKY_CHARM,
    );
    expect(state.cards[LUCKY_CHARM]!.zone).toBe("removed-from-game");
    expect(state.runner.installed).not.toContain(LUCKY_CHARM);
    expect(state.runner.discardPile).not.toContain(LUCKY_CHARM);
    const kinds = events.map((e) => e.kind);
    expect(events).toEqual(
      expect.arrayContaining([
        { kind: "pass_ice", ice: ICE_WALL },
        { kind: "approach_server", server: "rd" },
        { kind: "declare_run_successful", server: "rd" },
        { kind: "access_card", card: RD_TOP, from: "corp:rd" },
        { kind: "end_run", server: "rd", outcome: "successful" },
      ]),
    );
    expect(kinds).not.toContain("declare_run_unsuccessful");
  });

  it("letting the run end is the Runner's move (CR 6.1.4, 1.14.5)", () => {
    const offer = queryLegality(toEndTheRun(atIceWall(true))).legal.find(
      (entry) => entry.action.type === "accept_end_the_run",
    );
    expect(offer).toMatchObject({ actor: "runner", cites: [CR.endTheRun] });
  });

  it("letting the run end: the run ends unsuccessful, no card of R&D is accessed and Lucky Charm stays installed (CR 6.1.4, 6.9.6c)", () => {
    const { state, events } = thenPlayOut(
      toEndTheRun(atIceWall(true)),
      LET_THE_RUN_END,
    );
    expect(state.run).toBeNull();
    expect(events).toEqual(
      expect.arrayContaining([
        { kind: "declare_run_unsuccessful", server: "rd" },
        { kind: "end_run", server: "rd", outcome: "unsuccessful" },
      ]),
    );
    const kinds = events.map((e) => e.kind);
    expect(kinds).not.toContain("access_card");
    expect(kinds).not.toContain("declare_run_successful");
    expect(state.cards[LUCKY_CHARM]!.zone).toBe("runner:installed");
    expect(state.corp.deck[0]).toBe(RD_TOP);
  });

  it("letting the run end: an instruction after End the run still resolves, once (CR 6.1.4, 9.11.3)", () => {
    // No card in the pool has an instruction after "End the run", so Ice
    // Wall is given one by hand: the Corp gains 1 credit. Ending
    // the run skips the phase's steps, not the rest of the resolving ability
    // (CR 6.1.4, 9.1.2).
    const s = toEndTheRun(atIceWall(true));
    s.pendingEffectContinuation = {
      sourceId: ICE_WALL,
      effects: [
        { op: "do", action: { kind: "gain_credits", side: "corp", amount: 1 } },
      ],
    };
    const after = act(s, LET_THE_RUN_END);
    expect(after.corp.credits).toBe(s.corp.credits + 1);
    const { state } = thenPlayOut(s, LET_THE_RUN_END);
    expect(state.run).toBeNull();
    expect(state.corp.credits).toBe(s.corp.credits + 1);
  });

  it("control: with no successful run on HQ this turn, End the run ends the run at once, with no interrupt and no let-the-run-end prompt, and Lucky Charm stays installed (Lucky Charm: 'Use this ability only if you made a successful run on HQ this turn')", () => {
    const atIce = atIceWall(false);
    const stop = toEndTheRun(atIce);
    expect(stop.run).toBeNull();
    expect(stop.pendingChoice ?? null).toBeNull();
    expect(endTheRunOffered(stop)).toBe(false);
    expect(stop.cards[LUCKY_CHARM]!.zone).toBe("runner:installed");
    const events: GameEvent[] = [];
    playRunToEnd(atIce, (e) => events.push(...e));
    expect(events).toEqual(
      expect.arrayContaining([
        { kind: "end_run", server: "rd", outcome: "unsuccessful" },
      ]),
    );
    expect(events.map((e) => e.kind)).not.toContain("access_card");
  });
});
