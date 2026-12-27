/**
 * "End the run" during an encounter forced by an access (CR 6.1.4a,
 * 6.1.4b).
 *
 * - CR 6.1.4a: "If a run is in progress, an instruction to end the run also
 *   ends any breach and/or access taking place."
 * - CR 6.1.4b: "If an instruction to end the run resolves while there is no
 *   run in progress, but there is an encounter in progress, that encounter
 *   ends without resolving any more of its steps. ... do not resolve any
 *   other steps of the Run Ends Phase. Any breach and/or access initiated
 *   during the encounter also ends, but a breach and/or access that was
 *   already in progress when the encounter began is not ended." Its
 *   example: Ganked! accessed with no run in progress forces an encounter
 *   with Loot Box; Loot Box's first subroutine tries to end the run, which
 *   ends the encounter, and "The second subroutine on Loot Box will not
 *   resolve."
 * - Virtuoso ruling (2022-09-10): with Ganked! in HQ, an "End the run."
 *   subroutine during a breach that is not part of a run "ends the forced
 *   encounter that was in progress, but otherwise does not affect the
 *   breach. If the Runner still has cards to access, they continue doing
 *   so." Gang Sign's breach is the breach outside a run used here.
 *
 * Cards: Ganked! ("When the Runner accesses this upgrade, you may trash it
 * to choose a rezzed piece of ice protecting this server. The Runner
 * encounters that ice."); Gold Farmer (two subroutines, each "End the run
 * unless the Runner pays 3[credit]."), standing in for the example's Loot
 * Box; Pop-up Window ("End the run unless the Runner pays 1[credit].");
 * Quest Completed ("Play only if you made a
 * successful run on R&D, HQ, and Archives this turn. Access 1 installed
 * card (non-ice)."); Gang Sign ("Whenever the Corp scores an agenda, breach
 * HQ. You cannot access cards in the root of HQ during this breach.");
 * Docklands Pass ("The first time each turn you breach HQ, access 1
 * additional card.").
 *
 * Every game is set up by legal actions (tests/helpers/game.ts); one test
 * also opens a priority window by hand.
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
} from "../../../src/index.js";
import type { Action, GameState, ServerId } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const GANKED = "ganked-1";
const GOLD_FARMER = "gold-farmer-1";
const POP_UP = "pop-up-window-1";

function take(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * Test-local: pass priority windows until a choice is open or the legal
 * actions hold something other than a pass.
 */
function toDecision(s: GameState): GameState {
  for (let i = 0; i < 40; i++) {
    if (s.pendingChoice) return s;
    const legal = legalActions(s);
    if (legal.some((a) => a.type !== "pass_window")) return s;
    const pass = legal.find((a) => a.type === "pass_window");
    if (!pass) throw new Error(`toDecision: nothing legal at ${s.timingKey}`);
    s = take(s, pass);
  }
  throw new Error("toDecision: no decision reached");
}

/**
 * Test-local: walk the run on without jacking out (passing windows,
 * continuing, answering the Success Phase's "breach") until the breach
 * offers an access.
 */
function toHqAccess(s: GameState): GameState {
  for (let i = 0; i < 40; i++) {
    const legal = legalActions(s);
    if (legal.some((a) => a.type === "access_card")) return s;
    const next =
      legal.find(
        (a) => a.type === "choose_option" && a.optionId === "breach",
      ) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`toHqAccess: stuck at ${s.timingKey}`);
    s = take(s, next);
  }
  throw new Error("toHqAccess: no access offered");
}

/** Answer the open choice with `optionId`, checking which seat it is offered to. */
function answer(
  s: GameState,
  chooser: "corp" | "runner",
  optionId: string,
): GameState {
  expect(s.pendingChoice?.chooser).toBe(chooser);
  return take(s, { type: "choose_option", optionId });
}

/**
 * The Runner runs the server `iceId` protects, the Corp rezzes it on
 * approach, and the Runner declines to pay its "end the run unless"
 * subroutine: the run ends and the ice stays rezzed.
 */
function rezByRun(s: GameState, server: ServerId, iceId: string): GameState {
  s = startRun(s, server, "encounter_ice", 0, { rez: [iceId] });
  s = passRun(s);
  s = answer(s, "runner", "unless-instruction");
  expect(getPublicView(s, "runner").run).toBeNull();
  expect(s.cards[iceId]!.rezzed).toBe(true);
  return s;
}

/**
 * Quest Completed accesses Ganked! in a remote protected by a rezzed Gold
 * Farmer. Turn 1: the Corp installs both; the Runner runs the remote, the
 * Corp rezzes Gold Farmer and the run ends on its first subroutine. Turn 2:
 * the Runner runs R&D, HQ and Archives and plays Quest Completed with
 * their last click, accesses Ganked!, and the Corp trashes it to make the
 * Runner encounter Gold Farmer. Returns the state at Gold Farmer's first
 * subroutine (the Runner's choice to pay 3 or let it end the run).
 */
function questCompletedIntoGoldFarmer(): GameState {
  let s = newGame({
    hq: ["gold-farmer", "ganked"],
    grip: ["quest-completed"],
  });
  s = corpInstall(s, GANKED, "new");
  const remote = serverOf(s, GANKED);
  s = corpInstall(s, GOLD_FARMER, { ice: remote });
  s = endTurn(s);
  s = rezByRun(s, remote, GOLD_FARMER);
  s = endTurn(s);
  s = endTurn(s);
  for (const server of ["rd", "hq", "archives"] as const) {
    s = act(s, { type: "basic_run", serverId: server });
    s = passRun(s);
    s = toRunnerAction(s);
  }
  s = act(s, { type: "play_event", cardId: "quest-completed-1" });
  s = answer(s, "runner", `access-installed:${GANKED}`);
  s = answer(s, "corp", "trash-encounter");
  s = toDecision(s);
  expect(s.cards[GANKED]!.zone).toBe("corp:archives");
  expect(s.pendingChoice?.sourceId).toBe(GOLD_FARMER);
  return s;
}

describe("an end the run subroutine with no run in progress ends only the encounter (CR 6.1.4b)", () => {
  it("Gold Farmer encountered through Ganked! accessed by Quest Completed: its first end the run ends the encounter, its second subroutine does not resolve, and no run is left in progress (CR 6.1.4b)", () => {
    let s = questCompletedIntoGoldFarmer();
    const before = snapshot(s);
    s = answer(s, "runner", "unless-instruction");
    s = toDecision(s);
    // The second subroutine would offer the same choice again.
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.credits).toBe(before.runner.credits);
    for (const seat of ["corp", "runner"] as const) {
      expect(getPublicView(s, seat).run).toBeNull();
    }
    // The turn goes on: the Runner's turn ends and the Corp takes theirs.
    s = toCorpAction(s);
    expect(legalActions(s).some((a) => a.type === "basic_gain_credit")).toBe(
      true,
    );
  });

  it("control: the Runner pays 3 for Gold Farmer's first subroutine, so the encounter goes on to its second subroutine (Gold Farmer's printed text)", () => {
    let s = questCompletedIntoGoldFarmer();
    const before = snapshot(s);
    s = answer(s, "runner", "unless-pay");
    s = toDecision(s);
    expectStateDelta(before, s, { "runner.credits": -3 });
    expect(s.pendingChoice?.sourceId).toBe(GOLD_FARMER);
    expect(s.pendingChoice?.chooser).toBe("runner");
  });
});

/**
 * HQ is protected by a rezzed Pop-up Window and holds Ganked! and
 * hostile-takeover-2 (and the Corp's drawn cards); Docklands Pass makes the
 * breach's random access limit 2. Ganked! is the breach's first access
 * (`accessFromHq`), the Corp trashes it to make the Runner encounter Pop-up
 * Window, and the Runner declines to pay, so its subroutine ends the run.
 * Returns the state after that subroutine.
 */
function gankedThenEndTheRun(s: GameState): GameState {
  s = accessFromHq(s, GANKED);
  s = answer(s, "corp", "trash-encounter");
  s = toDecision(s);
  expect(s.pendingChoice?.sourceId).toBe(POP_UP);
  s = answer(s, "runner", "unless-instruction");
  return toDecision(s);
}

/**
 * The Corp scores an agenda and Gang Sign breaches HQ with no run in
 * progress. Pop-up Window is rezzed at HQ, and Docklands Pass lets the Runner
 * access a second card.
 */
function gangSignBreach(): GameState {
  let s = newGame({
    hq: ["pop-up-window", "hostile-takeover", "ganked", "hostile-takeover"],
    grip: ["gang-sign", "docklands-pass"],
  });
  s = corpInstall(s, POP_UP, { ice: "hq" });
  s = corpInstall(s, "hostile-takeover-1", "new");
  s = advance(s, "hostile-takeover-1");
  s = endTurn(s);
  s = runnerInstall(s, "gang-sign-1");
  s = runnerInstall(s, "docklands-pass-1");
  s = rezByRun(toRunnerAction(s), "hq", POP_UP);
  s = toCorpAction(endTurn(s));
  s = advance(s, "hostile-takeover-1");
  s = score(s, "hostile-takeover-1");
  // The default Corp identity offers to add a card from Archives to HQ
  // when an agenda is scored; the Corp declines.
  if (s.pendingChoice?.options.some((o) => o.id === "decline")) {
    s = answer(s, "corp", "decline");
  }
  s = toDecision(s);
  return s;
}

describe("an end the run subroutine during a breach outside a run does not end that breach (CR 6.1.4b; Virtuoso ruling)", () => {
  it("in Gang Sign's breach of HQ, Pop-up Window forced by Ganked! ends the run: the encounter ends and the Runner goes on to access hostile-takeover-2 (CR 6.1.4b)", () => {
    let s = gankedThenEndTheRun(gangSignBreach());
    // The breach goes on: a second card from HQ is offered.
    expect(
      legalActions(s).some(
        (a) => a.type === "access_card" && a.cardId === "hq:random-card",
      ),
    ).toBe(true);
    s = accessFromHq(s, "hostile-takeover-2");
    s = toDecision(s);
    s = act(s, { type: "steal_agenda", cardId: "hostile-takeover-2" });
    expect(s.runner.scoreArea).toContain("hostile-takeover-2");
  });

  it("a window that is not a paid ability window is finished first, and then the encounter ends and the breach goes on (CR 6.1.4b, 6.8.2c)", () => {
    let s = accessFromHq(gangSignBreach(), GANKED);
    s = toDecision(answer(s, "corp", "trash-encounter"));
    // Written by hand: the cards in this game leave no such window open.
    s.priorityStack.unshift({
      id: "pw-other",
      stepKey: "run.otherPending",
      nestDepth: 0,
      consecutivePasses: 0,
      priorityHolder: "corp",
      checkpointId: "",
    });
    s = answer(s, "runner", "unless-instruction");
    expect(s.priorityStack.map((w) => w.id)).toEqual(["pw-other"]);
    expect(s.timingKey).toBe("run.completeOtherPriorityWindows");
    s = toDecision(s);
    expect(s.priorityStack).toEqual([]);
    s = accessFromHq(s, "hostile-takeover-2");
    s = act(toDecision(s), {
      type: "steal_agenda",
      cardId: "hostile-takeover-2",
    });
    expect(s.runner.scoreArea).toContain("hostile-takeover-2");
  });

  it("control: in a run on HQ, the same end the run ends the run and the breach, and hostile-takeover-2 is not accessed (CR 6.1.4a)", () => {
    let s = newGame({
      hq: ["pop-up-window", "hostile-takeover", "ganked", "hostile-takeover"],
      grip: ["docklands-pass"],
    });
    s = corpInstall(s, POP_UP, { ice: "hq" });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = endTurn(s);
    s = runnerInstall(s, "docklands-pass-1");
    s = startRun(toRunnerAction(s), "hq", "encounter_ice", 0, {
      rez: [POP_UP],
    });
    s = passRun(s);
    // The Runner pays 1 to get through Pop-up Window and breach HQ.
    s = answer(s, "runner", "unless-pay");
    s = toHqAccess(s);
    s = gankedThenEndTheRun(s);
    expect(getPublicView(s, "runner").run).toBeNull();
    expect(legalActions(s).some((a) => a.type === "access_card")).toBe(false);
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.cards["hostile-takeover-2"]!.zone).toBe("corp:hq");
  });
});
