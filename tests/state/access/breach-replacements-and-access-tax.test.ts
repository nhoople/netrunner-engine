/**
 * Choices the Runner makes about a card in a breach before it is accessed
 * (CR 7.3, 7.3.4, 7.3.6, 1.16.10).
 *
 * - CR 7.3.4: "During a breach, the Runner is presented with the current
 *   candidates. They choose 1 of those cards and access it."
 * - CR 7.3.6, example: Archives Interface applies "a replacement effect,
 *   removing the chosen candidate from the game instead of accessing it";
 *   with Immolation Script, "they apply the replacement effect ... to trash
 *   a rezzed copy of the chosen ice instead of accessing the candidate
 *   copy. No card was actually accessed, so the Runner can proceed to
 *   choose another candidate."
 * - CR 1.16.10: "A player must pay all additional costs along with any
 *   regular costs in order to initiate an effect"; 1.16.10a: a player forced
 *   to carry out an effect "may decline to pay the additional cost".
 *
 * Cards: Archives Interface ("Whenever you would access a card in Archives,
 * you may instead remove it from the game. Use this ability only once each
 * time you breach Archives."); Heliamphora ("Whenever you would access a
 * card in Archives, you may host it faceup on this program instead. (It is
 * not installed.) Use this ability only once each time you breach
 * Archives."); Immolation Script ("Run Archives. If successful, whenever
 * you would access a faceup piece of ice in Archives this run, you may
 * instead trash 1 rezzed copy of that ice. Use this ability only once this
 * run."); Gagarin Deep Space: Expanding the Horizon ("As an additional cost
 * to access a card in the root of a remote server, the Runner must pay
 * 1[credit].").
 *
 * Archives gets its cards the way a game puts them there: an operation the
 * Corp plays (faceup) and cards the Corp discards to hand size at the end of
 * its turn (facedown, CR 5.5.2a; turned faceup when Archives is breached,
 * CR 7.3.2). Every game is set up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HEDGE_FUND = "hedge-fund-1";
const AGENDA = "hostile-takeover-1";

function take(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * Test-local: walk the run on without jacking out (passing windows,
 * continuing, answering the Success Phase's "breach") until the breach
 * offers an access.
 */
function toAccess(s: GameState): GameState {
  for (let i = 0; i < 40; i++) {
    const legal = legalActions(s);
    if (legal.some((a) => a.type === "access_card")) return s;
    const next =
      legal.find(
        (a) => a.type === "choose_option" && a.optionId === "breach",
      ) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`toAccess: stuck at ${s.timingKey}`);
    s = take(s, next);
  }
  throw new Error("toAccess: no access offered");
}

const accessOffered = (s: GameState, cardId: string) =>
  legalActions(s).some((a) => a.type === "access_card" && a.cardId === cardId);

/** The ids of the open choice's options, which must be the Runner's. */
function runnerOptions(s: GameState): string[] {
  expect(s.pendingChoice?.chooser).toBe("runner");
  return s.pendingChoice?.options.map((o) => o.id) ?? [];
}

/** Choose the open choice's option whose id starts with `prefix`. */
function chooseStarting(s: GameState, prefix: string): GameState {
  const id = runnerOptions(s).find((o) => o.startsWith(prefix));
  if (!id) throw new Error(`no option starting ${prefix}`);
  return take(s, { type: "choose_option", optionId: id });
}

/**
 * Archives holds Hedge Fund (played, faceup) and Hostile Takeover
 * (discarded to hand size, facedown). The Runner installs `program` and
 * runs Archives. Returns the state at the breach's first access.
 */
function archivesBreachWith(program: string): GameState {
  let s = newGame({
    hq: [
      "hedge-fund",
      ...Array<string>(5).fill("pad-campaign"),
      "hostile-takeover",
    ],
    grip: [program],
  });
  s = play(s, HEDGE_FUND);
  s = corpInstall(s, "corp-asset-1", "new");
  // Seven cards in HQ: the Corp discards the one it got last, Hostile Takeover.
  s = endTurn(s);
  expect([...s.corp.discardPile].sort()).toEqual([AGENDA, HEDGE_FUND].sort());
  s = runnerInstall(s, `${program}-1`);
  s = toRunnerAction(s);
  s = act(s, { type: "basic_run", serverId: "archives" });
  s = toAccess(s);
  expect(accessOffered(s, HEDGE_FUND)).toBe(true);
  expect(accessOffered(s, AGENDA)).toBe(true);
  return s;
}

/** Access Hostile Takeover, the other card in Archives, and steal it. */
function stealAgenda(s: GameState): GameState {
  s = take(s, { type: "access_card", cardId: AGENDA });
  expect(s.pendingChoice).toBeNull();
  s = take(s, { type: "steal_agenda", cardId: AGENDA });
  return s;
}

describe("Archives Interface replaces an access in Archives (CR 7.3.6)", () => {
  it("the Runner is offered to remove Hedge Fund from the game instead of accessing it, does so, and the breach then accesses the agenda as usual (CR 7.3.4, 7.3.6)", () => {
    let s = archivesBreachWith("archives-interface");
    s = take(s, { type: "access_card", cardId: HEDGE_FUND });
    const before = snapshot(s);
    s = chooseStarting(s, "archives-rfg:");
    expectStateDelta(before, s, {
      [`cards.${HEDGE_FUND}.zone`]: { to: "removed-from-game" },
    });
    s = stealAgenda(s);
    expect(s.runner.scoreArea).toEqual([AGENDA]);
  });

  it("control: the Runner declines, and Hedge Fund is accessed and stays in Archives", () => {
    let s = archivesBreachWith("archives-interface");
    s = take(s, { type: "access_card", cardId: HEDGE_FUND });
    s = chooseStarting(s, "archives-access:");
    s = passRun(s);
    expect(s.cards[HEDGE_FUND]!.zone).toBe("corp:archives");
  });
});

describe("Heliamphora replaces an access in Archives (CR 7.3.6)", () => {
  it("the Runner is offered to host Hedge Fund faceup on Heliamphora instead of accessing it, does so, and the breach then accesses the agenda as usual (CR 7.3.4, 7.3.6)", () => {
    let s = archivesBreachWith("heliamphora");
    s = take(s, { type: "access_card", cardId: HEDGE_FUND });
    s = chooseStarting(s, "heliamphora-host:");
    expect(s.cards[HEDGE_FUND]!.hostId).toBe("heliamphora-1");
    expect(s.cards[HEDGE_FUND]!.faceup).toBe(true);
    expect(s.corp.discardPile).not.toContain(HEDGE_FUND);
    s = stealAgenda(s);
    expect(s.runner.scoreArea).toEqual([AGENDA]);
  });

  it("control: the Runner declines, and Hedge Fund is accessed and stays in Archives", () => {
    let s = archivesBreachWith("heliamphora");
    s = take(s, { type: "access_card", cardId: HEDGE_FUND });
    s = chooseStarting(s, "heliamphora-access:");
    s = passRun(s);
    expect(s.cards[HEDGE_FUND]!.zone).toBe("corp:archives");
    expect(s.cards[HEDGE_FUND]!.hostId ?? null).toBeNull();
  });
});

const POP_UP_INSTALLED = "pop-up-window-1";
const POP_UP_DISCARDED = "pop-up-window-2";

/**
 * Turn 1: the Corp installs Pop-up Window on HQ and discards another
 * Pop-up Window and Hostile Takeover to hand size. The Runner runs HQ, the
 * Corp rezzes Pop-up Window, and the run ends on its subroutine. The Runner
 * plays Immolation Script; at the breach of Archives, they choose the
 * discarded Pop-up Window. Returns the state at Immolation Script's offer.
 */
function immolationOffer(): GameState {
  let s = newGame({
    hq: [
      "pop-up-window",
      ...Array<string>(5).fill("pad-campaign"),
      "pop-up-window",
      "hostile-takeover",
    ],
    grip: ["immolation-script"],
  });
  s = corpInstall(s, POP_UP_INSTALLED, { ice: "hq" });
  s = corpInstall(s, "corp-asset-1", "new");
  s = endTurn(s);
  expect([...s.corp.discardPile].sort()).toEqual(
    [AGENDA, POP_UP_DISCARDED].sort(),
  );
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [POP_UP_INSTALLED] });
  s = passRun(s);
  s = take(s, { type: "choose_option", optionId: "unless-instruction" });
  s = toRunnerAction(s);
  expect(s.cards[POP_UP_INSTALLED]!.rezzed).toBe(true);
  s = act(s, {
    type: "play_event",
    cardId: "immolation-script-1",
    serverId: "archives",
  });
  s = toAccess(s);
  s = take(s, { type: "access_card", cardId: POP_UP_DISCARDED });
  return s;
}

describe("Immolation Script replaces an access of ice in Archives (CR 7.3.6)", () => {
  it("the Runner is offered to trash the rezzed Pop-up Window instead of accessing the one in Archives, does so, and can still access the agenda (CR 7.3.6)", () => {
    let s = immolationOffer();
    const before = snapshot(s);
    s = chooseStarting(s, "immolation-replace:");
    expectStateDelta(before, s, {
      [`cards.${POP_UP_INSTALLED}.zone`]: { to: "corp:archives" },
    });
    expect(s.cards[POP_UP_DISCARDED]!.zone).toBe("corp:archives");
    s = stealAgenda(s);
    expect(s.runner.scoreArea).toEqual([AGENDA]);
  });

  it("control: the Runner declines, and the installed Pop-up Window stays installed", () => {
    let s = immolationOffer();
    s = chooseStarting(s, "immolation-access:");
    s = passRun(s);
    expect(s.cards[POP_UP_INSTALLED]!.zone).toBe("server:hq:ice");
  });
});

/**
 * Hostile Takeover alone in a remote; the Runner runs it. With
 * `gagarin` the Corp's identity is Gagarin Deep Space. Returns the state
 * once the Runner has chosen to access the agenda, and the remote's id.
 */
function accessRemoteAgenda(gagarin: boolean): {
  s: GameState;
  remote: string;
} {
  let s = newGame({
    hq: ["hostile-takeover"],
    ...(gagarin
      ? { corpIdentity: "gagarin-deep-space-expanding-the-horizon" }
      : {}),
  });
  s = corpInstall(s, AGENDA, "new");
  const remote = serverOf(s, AGENDA);
  s = endTurn(s);
  s = act(s, { type: "basic_run", serverId: remote });
  s = toAccess(s);
  return { s: take(s, { type: "access_card", cardId: AGENDA }), remote };
}

describe("Gagarin Deep Space adds a cost to access a card in a remote's root (CR 1.16.10)", () => {
  it("the Runner is asked to pay 1 credit to access the agenda; paying it, they access and steal it (CR 1.16.10)", () => {
    let { s } = accessRemoteAgenda(true);
    const before = snapshot(s);
    s = chooseStarting(s, "access-tax-pay:");
    expect(
      legalActions(s).some(
        (a) => a.type === "steal_agenda" && a.cardId === AGENDA,
      ),
    ).toBe(true);
    s = take(s, { type: "steal_agenda", cardId: AGENDA });
    expectStateDelta(before, s, {
      "runner.credits": -1,
      [`cards.${AGENDA}.zone`]: { to: "runner:score" },
    });
  });

  it("the Runner may decline the additional cost; then the agenda is not accessed and stays in the remote (CR 1.16.10a)", () => {
    const { s: start, remote } = accessRemoteAgenda(true);
    let s = start;
    const before = snapshot(s);
    s = chooseStarting(s, "access-tax-decline:");
    s = passRun(s);
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.cards[AGENDA]!.zone).toBe(`server:${remote}:root`);
  });

  it("control: with the default Corp identity there is no cost, and the steal is offered at once", () => {
    let { s } = accessRemoteAgenda(false);
    const before = snapshot(s);
    expect(s.pendingChoice).toBeNull();
    s = take(s, { type: "steal_agenda", cardId: AGENDA });
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(s.runner.scoreArea).toEqual([AGENDA]);
  });
});
