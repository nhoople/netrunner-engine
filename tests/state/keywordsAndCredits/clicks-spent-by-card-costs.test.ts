/**
 * A click spent on any cost is a spent click (CR 1.11.3, 1.16.1).
 *
 * The trigger cost of a paid ability, an additional cost to steal or to play,
 * and a click a card says the Runner may spend each spend a click exactly as a
 * basic action does. A lost click is not a spent one (CR 1.11.3b), but a card
 * that names "loses or spends" sees both. A cost is paid as a whole, a
 * checkpoint follows, and what the payment set off resolves before what was
 * paid for (CR 1.16.3, 1.16.10b, 1.16.10c, 10.3.2, 10.3.4).
 *
 * The cards that watch clicks here are Sundew, the priority events, Always Be
 * Running, Seidr Laboratories: Destiny Defined, Heinlein Grid, Jeeves Model
 * Bioroids and Zed 1.0. The players' credits are set directly where a test
 * needs more than the game gives by then: how they got them is not what these
 * tests are about.
 */
import { describe, expect, it } from "vitest";
import { applyAction, CR, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { expectStateDelta } from "../../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  rez,
  runToAccess,
  runnerInstall,
  serverOf,
  startRun,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { accessFromHq, putCard, setZone } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";

const SEIDR = "seidr-laboratories-destiny-defined";
const HEDGE = "hedge-fund-1";
const SUNDEW = "sundew-1";
const OPUS: Action = {
  type: "use_paid_ability",
  cardId: "magnum-opus-1",
  abilityId: "magnum-opus-gain",
};
const EARLY_BIRD: Action = {
  type: "play_event",
  cardId: "early-bird-1",
  serverId: "archives",
};
const TYRS_HAND: Action = {
  type: "use_paid_ability",
  cardId: "tyrs-hand-1",
  abilityId: "tyrs-hand-prevent",
};
const GAIN: Action = { type: "basic_gain_credit" };

/**
 * Whether the player may take `action` now: "yes" when `legalActions` lists
 * it and `applyAction` takes it, "no" when neither, else what disagrees.
 */
function allowed(s: GameState, action: Action): string {
  const listed = legalActions(s).some(
    (a) =>
      a.type === action.type &&
      Object.entries(action).every(
        ([k, v]) => (a as unknown as Record<string, unknown>)[k] === v,
      ),
  );
  const taken = applyAction(structuredClone(s), action).ok;
  if (listed && taken) return "yes";
  if (!listed && !taken) return "no";
  return listed ? "listed, but refused" : "not listed, but taken";
}

/** Walk the run until a choice opens or the run ends, the Corp rezzing `ice`. */
const toChoice = (s: GameState, ...ice: string[]) =>
  walk(s, (x) => !!x.pendingChoice || !x.run, { rez: ice });

/** Pick one option by its id, and nothing after it. */
const pickOnly = (s: GameState, optionId: string) =>
  takeListed(s, { type: "choose_option", optionId }).state;

/**
 * The Runner's second turn, at its beginning or their first action, with
 * `rig` installed on their first turn and Sundew rezzed in a remote.
 */
function secondTurn(o: {
  rig: readonly string[];
  grip?: readonly string[];
  hq?: readonly string[];
  /** Ice protecting HQ. */
  ice?: string;
  stopAt: "turn begins" | "action";
  /** What else is on the board from the Runner's first turn on. */
  also?: (s: GameState) => void;
}): GameState {
  const ice = o.ice ? [o.ice] : [];
  let s = newGame({
    hq: ["sundew", ...ice, ...(o.hq ?? [])],
    grip: [...o.rig, ...(o.grip ?? [])],
  });
  s.corp.credits = 20;
  s = rez(corpInstall(s, SUNDEW, "new"), SUNDEW);
  if (o.ice) s = corpInstall(s, `${o.ice}-1`, { ice: "hq" });
  s = toRunnerAction(s);
  s.runner.credits = 20;
  for (const defId of o.rig) s = runnerInstall(s, `${defId}-1`);
  o.also?.(s);
  s =
    o.stopAt === "turn begins"
      ? toTurnBeginChoice(s, "runner")
      : toRunnerAction(endTurn(s));
  expect(s.runner.clicks, "no click used yet this turn").toBe(4);
  expect(s.cards[SUNDEW]!.rezzed, "Sundew is rezzed").toBe(true);
  return s;
}

/**
 * The Runner's turn begins with Alarm Clock's run on HQ: a run no click was
 * spent to start, stopped at Alarm Clock's offer to spend 2 clicks to bypass.
 */
function alarmClockAtIce(
  ice: "ice-wall" | "eli-1-0" | "heimdall-2-0" | "turing",
  rig: readonly string[] = [],
  also?: (s: GameState) => void,
): GameState {
  let s = secondTurn({
    rig: ["alarm-clock", ...rig],
    grip: ["early-bird"],
    ice,
    stopAt: "turn begins",
    also,
  });
  s = takeOffer(s);
  s = walk(
    s,
    (x) => !x.run || x.run.phase === "encounter_ice" || !!x.pendingChoice,
    { rez: [`${ice}-1`] },
  );
  expect(s.run?.phase).toBe("encounter_ice");
  expect(s.runner.clicks, "the run cost no click").toBe(4);
  return s;
}

/** Alarm Clock's run on HQ, the Runner accessing Ikawah Project there. */
function alarmClockAtIkawah(rig: readonly string[] = []): GameState {
  let s = secondTurn({
    rig: ["alarm-clock", ...rig],
    grip: ["early-bird"],
    hq: ["ikawah-project"],
    stopAt: "turn begins",
  });
  s = walk(takeOffer(s), (x) => !x.run || !!x.run.breaching);
  s = accessFromHq(s, "ikawah-project-1");
  expect(s.runner.clicks, "the run cost no click").toBe(4);
  return s;
}

const STEAL_IKAWAH: Action = {
  type: "steal_agenda",
  cardId: "ikawah-project-1",
};

describe("Sundew: the first click the Runner spends each turn gains the Corp 2 credits, whatever it is spent on (CR 1.11.3, 1.16.1)", () => {
  it("the first click spent on Magnum Opus's ability gains 2, and a second click nothing more (CR 1.16.1)", () => {
    const start = secondTurn({ rig: ["magnum-opus"], stopAt: "action" });
    const first = act(start, OPUS);
    expect(first.corp.credits - start.corp.credits, "first click").toBe(2);
    expectStateDelta(start, first, {
      "runner.clicks": -1,
      "runner.credits": 2,
      "corp.credits": 2,
    });
    const second = act(first, OPUS);
    expectStateDelta(first, second, {
      "runner.clicks": -1,
      "runner.credits": 2,
    });
    expect(second.corp.credits - first.corp.credits, "second click").toBe(0);
  });

  it("Charlatan's own action that runs Sundew's server gains the Corp 2 and then costs it 2 (CR 1.16.1)", () => {
    const start = secondTurn({ rig: ["charlatan"], stopAt: "action" });
    const server = serverOf(start, SUNDEW);
    const used = act(
      start,
      legalActions(start).find(
        (a) => a.type === "use_paid_ability" && a.cardId === "charlatan-1",
      )!,
    );
    const runOn = (id: string) => {
      const option = used.pendingChoice!.options.find((o) =>
        o.id.endsWith(id),
      )!;
      return pickOnly(used, option.id);
    };
    expect(runOn(server).corp.credits - start.corp.credits).toBe(0);
    expect(runOn("archives").corp.credits - start.corp.credits).toBe(2);
  });

  it("control: the first click spent on the basic action gains 2, and Magnum Opus after it nothing more (CR 1.11.3)", () => {
    const start = secondTurn({ rig: ["magnum-opus"], stopAt: "action" });
    const first = act(start, GAIN);
    expectStateDelta(start, first, { "corp.credits": 2 });
    const second = act(first, OPUS);
    expect(second.corp.credits - first.corp.credits, "second click").toBe(0);
  });

  it("the 2 clicks spent to bypass with Alarm Clock are the first spent: 2 credits once, and nothing for the next action (CR 1.16.1, 1.16.11)", () => {
    const start = alarmClockAtIce("ice-wall");
    const paid = takeOffer(start, "bypass-clicks");
    expect(paid.runner.clicks - start.runner.clicks).toBe(-2);
    expect(paid.corp.credits - start.corp.credits, "the bypass").toBe(2);
    const next = act(toRunnerAction(paid), GAIN);
    expect(next.corp.credits - paid.corp.credits, "the next click").toBe(0);
  });

  it("the click of Ikawah Project's additional cost to steal is the first spent (CR 1.16.10b)", () => {
    const start = alarmClockAtIkawah();
    const stolen = act(start, STEAL_IKAWAH);
    expectStateDelta(start, stolen, {
      "runner.clicks": -1,
      "runner.credits": -2,
      "runner.scoreArea": { from: [], to: ["ikawah-project-1"] },
    });
    expect(stolen.corp.credits - start.corp.credits).toBe(2);
  });

  it("the event Comet lets the Runner play after the first is part of the same action, so its run on Sundew's server costs the Corp 2 credits (CR 1.2.1, 5.2.2b)", () => {
    const start = secondTurn({
      rig: ["comet"],
      grip: ["easy-mark", "dirty-laundry"],
      stopAt: "action",
    });
    const first = play(start, "easy-mark-1");
    expect(first.corp.credits - start.corp.credits, "the click").toBe(2);
    const second = act(
      takeOffer(first, "Play another event without spending a click"),
      {
        type: "play_event",
        cardId: "dirty-laundry-1",
        serverId: serverOf(first, SUNDEW),
      },
    );
    expect(second.runner.clicks).toBe(first.runner.clicks);
    expect(second.corp.credits - first.corp.credits, "the run").toBe(-2);
  });

  /** At Doppelgänger's offer, as a run ends, to run on Sundew's server. */
  const toDoppelganger = (s: GameState): GameState => {
    const again = `run:${serverOf(s, SUNDEW)}`;
    const at = walk(
      s,
      (x) => !x.run || !!x.pendingChoice?.options.some((o) => o.id === again),
    );
    expect(at.pendingChoice?.options.map((o) => o.id)).toContain(again);
    return at;
  };

  it("clicks spent to bypass with Alarm Clock take no action, so a second run on Sundew's server costs the Corp nothing (CR 1.2.1)", () => {
    let s = secondTurn({
      rig: ["alarm-clock", "doppelganger"],
      ice: "ice-wall",
      stopAt: "turn begins",
    });
    s = walk(takeOffer(s), (x) => !x.run || !!x.pendingChoice, {
      rez: ["ice-wall-1"],
    });
    const credits = s.corp.credits;
    s = toDoppelganger(takeOffer(s, "bypass-clicks"));
    expect(s.corp.credits - credits, "the bypass").toBe(2);
    const after = takeOffer(s, `run:${serverOf(s, SUNDEW)}`);
    expect(after.run?.attackedServerId).toBe(serverOf(s, SUNDEW));
    expect(after.corp.credits - s.corp.credits, "the second run").toBe(0);
  });

  it("a click spent to steal inside the first action does not end that action: its second run, on Sundew's server, costs the Corp 2 (CR 1.2.1, 1.16.10b)", () => {
    let s = secondTurn({
      rig: ["doppelganger"],
      hq: ["ikawah-project"],
      stopAt: "action",
    });
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => !x.run || !!x.run.breaching);
    s = act(accessFromHq(s, "ikawah-project-1"), STEAL_IKAWAH);
    expect(s.runner.clicks, "the run and the steal").toBe(2);
    s = toDoppelganger(s);
    const after = takeOffer(s, `run:${serverOf(s, SUNDEW)}`);
    expect(after.corp.credits - s.corp.credits).toBe(-2);
  });

  it("with Enhanced Login Protocol's additional click, the run on Sundew's server still costs the Corp 2 (CR 1.16.10b)", () => {
    const start = secondTurn({
      rig: [],
      stopAt: "action",
      also: (s) => {
        putCard(s, "enhanced-login-protocol", "corp:play-area");
      },
    });
    const after = act(start, {
      type: "basic_run",
      serverId: serverOf(start, SUNDEW),
    });
    expect(after.runner.clicks - start.runner.clicks).toBe(-2);
    expect(after.corp.credits - start.corp.credits, "2 gained, 2 paid").toBe(0);
  });

  it("a click lost to Qianju PT gains nothing, and the first click spent after it gains 2 (CR 1.11.3b)", () => {
    const start = secondTurn({
      rig: ["qianju-pt", "magnum-opus"],
      stopAt: "turn begins",
    });
    const lost = toRunnerAction(takeOffer(start));
    expect(lost.runner.clicks - start.runner.clicks).toBe(-1);
    expect(lost.corp.credits - start.corp.credits, "the lost click").toBe(0);
    const spent = act(lost, GAIN);
    expect(spent.corp.credits - lost.corp.credits, "the spent click").toBe(2);
  });
});

describe("Priority events: playable only while no other click was spent this turn (CR 1.11.4)", () => {
  it("Early Bird cannot be played after a click spent on Magnum Opus's ability (CR 1.11.4, 1.16.1)", () => {
    const start = secondTurn({
      rig: ["magnum-opus"],
      grip: ["early-bird"],
      stopAt: "action",
    });
    expect(allowed(start, EARLY_BIRD), "as the first click").toBe("yes");
    const after = toRunnerAction(act(start, OPUS));
    expect(after.runner.clicks).toBe(3);
    expect(allowed(after, EARLY_BIRD), "after Magnum Opus").toBe("no");
  });

  it("control: Early Bird cannot be played after a click spent on a basic action (CR 1.11.4)", () => {
    const start = secondTurn({
      rig: ["magnum-opus"],
      grip: ["early-bird"],
      stopAt: "action",
    });
    const after = toRunnerAction(act(start, GAIN));
    expect(allowed(after, EARLY_BIRD)).toBe("no");
  });

  it("Early Bird can be played after a click lost to Qianju PT as the turn began (CR 1.11.4, 1.11.3b)", () => {
    const start = secondTurn({
      rig: ["qianju-pt"],
      grip: ["early-bird"],
      stopAt: "turn begins",
    });
    const lost = toRunnerAction(takeOffer(start));
    expect(lost.runner.clicks).toBe(3);
    expect(allowed(lost, EARLY_BIRD)).toBe("yes");
    // The event alone: the run it starts is still in progress.
    const played = takeListed(lost, EARLY_BIRD).state;
    // One click to play it, and the one it gains.
    expect(played.runner.clicks).toBe(3);
    expect(played.run?.attackedServerId).toBe("archives");
  });

  it("Early Bird cannot be played after 2 clicks spent to bypass with Alarm Clock as the turn began (CR 1.11.4, 1.16.11)", () => {
    const s = toRunnerAction(
      takeOffer(alarmClockAtIce("ice-wall"), "bypass-clicks"),
    );
    expect(s.runner.clicks).toBe(2);
    expect(allowed(s, EARLY_BIRD)).toBe("no");
  });

  it("Early Bird cannot be played after a click spent to steal Ikawah Project in Alarm Clock's run (CR 1.11.4, 1.16.10b)", () => {
    const s = toRunnerAction(act(alarmClockAtIkawah(), STEAL_IKAWAH));
    expect(s.runner.clicks).toBe(3);
    expect(allowed(s, EARLY_BIRD)).toBe("no");
  });

  it("control: Early Bird can be played after Alarm Clock's run when no click was spent in it (CR 1.11.4)", () => {
    const s = toRunnerAction(declineOffer(alarmClockAtIce("ice-wall")));
    expect(s.runner.clicks).toBe(4);
    expect(allowed(s, EARLY_BIRD)).toBe("yes");
  });

  it("Early Bird can be played after a click lost to break Eli 1.0 in Alarm Clock's run (CR 1.11.4, 1.11.3b)", () => {
    let s = declineOffer(alarmClockAtIce("eli-1-0"));
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(3);
    expect(allowed(s, EARLY_BIRD)).toBe("yes");
  });

  it("Early Bird can be played after Mason Bellamy takes a click as the encounter in Alarm Clock's run ends (CR 1.11.4, 1.11.3b)", () => {
    let s = declineOffer(
      alarmClockAtIce("ice-wall", ["corroder"], (b) => {
        putCard(b, "mason-bellamy", "server:hq:root").rezzed = true;
      }),
    );
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    expect(s.runner.clicks, "nothing lost before it ends").toBe(4);
    s = toRunnerAction(s);
    expect(s.runner.clicks, "Mason Bellamy's click").toBe(3);
    expect(allowed(s, EARLY_BIRD)).toBe("yes");
  });

  it("Early Bird can be played after a click lost to Globalsec Security Clearance as the turn began (CR 1.11.4, 1.11.3b)", () => {
    const start = secondTurn({
      rig: [],
      grip: ["early-bird"],
      stopAt: "turn begins",
      also: (b) =>
        void putCard(b, "globalsec-security-clearance", "runner:installed"),
    });
    const lost = toRunnerAction(takeOffer(start));
    expect(lost.runner.clicks).toBe(3);
    expect(lost.corp.credits, "Sundew sees no spent click").toBe(
      start.corp.credits,
    );
    expect(allowed(lost, EARLY_BIRD)).toBe("yes");
  });
});

describe("Adjusted Chronotype: the first click lost each turn comes back, unless a paid ability's trigger cost took it (CR 1.11.3b)", () => {
  it("a click lost to Qianju PT as the turn begins is gained back (CR 1.11.3b)", () => {
    const start = secondTurn({
      rig: ["qianju-pt", "adjusted-chronotype"],
      stopAt: "turn begins",
    });
    const s = toRunnerAction(takeOffer(start));
    expect(s.runner.clicks).toBe(4);
    expect(s.runner.tagsPreventedNextTime, "Qianju PT waits").toBe(1);
  });

  it("clicks spent to bypass with Alarm Clock are not lost, so none comes back (CR 1.11.3b, 1.16.11)", () => {
    const start = alarmClockAtIce("ice-wall", ["adjusted-chronotype"]);
    const s = toRunnerAction(takeOffer(start, "bypass-clicks"));
    expect(s.runner.clicks).toBe(2);
  });

  it("a click spent to bypass the second ice with S-Dobrado is not lost, so it does not come back (CR 1.11.3b)", () => {
    let s = newGame({
      hq: ["ice-wall", "enigma"],
      grip: ["adjusted-chronotype", "s-dobrado"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    // Threat 4: how the Corp scored these does not matter here.
    for (const id of ["atlas-a", "atlas-b"]) {
      putCard(s, "project-atlas", "corp:score", { id });
    }
    s.corp.credits = 20;
    s = runnerInstall(toRunnerAction(s), "adjusted-chronotype-1");
    s = act(s, { type: "play_event", cardId: "s-dobrado-1", serverId: "hq" });
    s = walk(s, (x) => !x.run || x.pendingChoice?.sourceId === "s-dobrado-1", {
      rez: ["enigma-1", "ice-wall-1"],
    });
    const paid = takeOffer(s, "bypass-click");
    expect(paid.runner.clicks - s.runner.clicks).toBe(-1);
  });

  it("clicks spent on Manegarm Skunkworks's cost to approach are not lost, so none comes back (CR 1.11.3b)", () => {
    const grid = "manegarm-skunkworks-1";
    let s = newGame({
      hq: ["manegarm-skunkworks"],
      grip: ["adjusted-chronotype"],
    });
    s = rez(corpInstall(s, grid, { root: "hq" }), grid);
    s = runnerInstall(toRunnerAction(s), "adjusted-chronotype-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => !x.run || x.pendingChoice?.sourceId === grid);
    expect(s.pendingChoice!.chooser).toBe("runner");
    const paid = takeOffer(s, "pay-clicks");
    expect(paid.runner.clicks - s.runner.clicks).toBe(-2);
    expect(paid.run, "the run goes on").not.toBeNull();
  });

  it("a click lost as the trigger cost to break Eli 1.0 does not come back (CR 1.11.3b)", () => {
    let s = declineOffer(alarmClockAtIce("eli-1-0", ["adjusted-chronotype"]));
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    expect(toRunnerAction(s).runner.clicks).toBe(3);
  });

  it("nor does the click lost to Markus 1.0's own paid ability (CR 1.11.3b)", () => {
    let s = newGame({ hq: ["markus-1-0"], grip: ["adjusted-chronotype"] });
    s = corpInstall(s, "markus-1-0-1", { ice: "hq" });
    s = runnerInstall(toRunnerAction(s), "adjusted-chronotype-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["markus-1-0-1"] });
    const useMarkus = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "markus-1-0-1",
    )!;
    let after = act(s, useMarkus);
    if (after.pendingChoice) {
      after = pickOnly(after, after.pendingChoice.options[0]!.id);
    }
    expect(after.runner.clicks - s.runner.clicks).toBe(-1);
  });

  it("nor do the 2 clicks lost as the trigger cost to break 2 of Heimdall 2.0's subroutines (CR 1.11.3b)", () => {
    const at = declineOffer(
      alarmClockAtIce("heimdall-2-0", ["adjusted-chronotype"]),
    );
    const s = act(at, {
      type: "break_bioroid_subroutines",
      subIndexes: [0, 1],
    });
    expect(s.runner.clicks).toBe(2);
  });
});

describe("Always Be Running: the first click spent each turn must take the basic action to run or to play a run event (CR 1.11.3, 1.16.1c)", () => {
  /** The Runner's first action of a turn with Always Be Running and Magnum Opus installed. */
  const atFirstAction = () =>
    secondTurn({
      rig: ["always-be-running", "magnum-opus"],
      grip: ["early-bird", "sure-gamble"],
      stopAt: "action",
    });
  const SURE_GAMBLE: Action = { type: "play_event", cardId: "sure-gamble-1" };
  const RUN: Action = { type: "basic_run", serverId: "archives" };

  it("the first click cannot be spent on Magnum Opus's ability (CR 1.16.1c)", () => {
    expect(allowed(atFirstAction(), OPUS)).toBe("no");
  });

  it("the refusal says why and names the rule (CR 1.16.1c)", () => {
    const refused = applyAction(atFirstAction(), GAIN);
    if (refused.ok) throw new Error("taken");
    expect(refused.error).toBe(
      "The first click must be spent to make a run or play a run event.",
    );
    expect(refused.cites).toEqual([CR.mustNotForceAdditionalCost]);
  });

  it("control: the first click may take the basic run action or play a run event, and no other basic action (CR 1.16.1c)", () => {
    const s = atFirstAction();
    expect(allowed(s, RUN), "run").toBe("yes");
    expect(allowed(s, EARLY_BIRD), "play a run event").toBe("yes");
    expect(allowed(s, SURE_GAMBLE), "play another event").toBe("no");
    expect(allowed(s, GAIN), "gain a credit").toBe("no");
    expect(allowed(s, { type: "basic_draw" }), "draw").toBe("no");
  });

  it("after a run, the second click may be spent on Magnum Opus's ability or any other action (CR 1.11.3)", () => {
    const s = toRunnerAction(passRun(act(atFirstAction(), RUN)));
    expect(s.runner.clicks).toBe(3);
    expect(allowed(s, OPUS), "Magnum Opus").toBe("yes");
    expect(allowed(s, SURE_GAMBLE), "play an event").toBe("yes");
    expect(allowed(s, GAIN), "gain a credit").toBe("yes");
  });

  it("the first clicks cannot be spent to bypass with Alarm Clock (CR 1.16.1c)", () => {
    const s = alarmClockAtIce("ice-wall", ["always-be-running"]);
    const ids = s.pendingChoice?.options.map((o) => o.id) ?? [];
    expect(ids).not.toContain("bypass-clicks");
  });

  it("the first click cannot be spent to steal Ikawah Project in Alarm Clock's run (CR 1.16.1c, 1.16.10b)", () => {
    const s = alarmClockAtIkawah(["always-be-running"]);
    expect(allowed(s, STEAL_IKAWAH)).toBe("no");
  });

  it("control: without Always Be Running, it can be (CR 1.16.10b)", () => {
    expect(allowed(alarmClockAtIkawah(), STEAL_IKAWAH)).toBe("yes");
  });

  it("control: after a basic run's click, a click may be spent to steal Ikawah Project (CR 1.16.10b)", () => {
    let s = secondTurn({
      rig: ["always-be-running"],
      hq: ["ikawah-project"],
      stopAt: "action",
    });
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => !x.run || !!x.run.breaching);
    s = accessFromHq(s, "ikawah-project-1");
    expect(allowed(s, STEAL_IKAWAH)).toBe("yes");
  });

  /** Turing's subroutine resolves in Alarm Clock's run: what the Runner may answer. */
  const atTuring = (rig: readonly string[]) => {
    let s = alarmClockAtIce("turing", rig);
    if (s.pendingChoice) s = declineOffer(s);
    s = walk(s, (x) => !x.run || !!x.pendingChoice);
    return s.run ? s.pendingChoice?.options.map((o) => o.id) : "run ended";
  };

  it("the first clicks cannot be spent on Turing's subroutine in Alarm Clock's run: the run ends (CR 1.16.1c, 1.16.11b)", () => {
    expect(atTuring(["always-be-running"])).not.toContain("unless-pay");
  });

  /** Alarm Clock's run on HQ, with Strongbox rezzed in its root and an agenda accessed. */
  function atStrongbox(rig: readonly string[] = []): GameState {
    let s = secondTurn({
      rig: ["alarm-clock", ...rig],
      hq: ["hostile-takeover"],
      stopAt: "turn begins",
      also: (x) => {
        const box = putCard(x, "strongbox", "server:hq:root", {
          id: "strongbox-1",
        });
        box.rezzed = true;
        box.faceup = true;
      },
    });
    s = walk(takeOffer(s), (x) => !x.run || !!x.run.breaching);
    s = accessFromHq(s, "hostile-takeover-1");
    expect(s.runner.clicks, "the run cost no click").toBe(4);
    return s;
  }
  const STEAL_BESIDE_STRONGBOX: Action = {
    type: "steal_agenda",
    cardId: "hostile-takeover-1",
  };

  it("the first click cannot be spent on Strongbox's additional cost to steal in Alarm Clock's run (CR 1.16.1c, 1.16.10b)", () => {
    expect(
      allowed(atStrongbox(["always-be-running"]), STEAL_BESIDE_STRONGBOX),
    ).toBe("no");
  });

  it("control: without Always Be Running, it can be (CR 1.16.10)", () => {
    const s = atStrongbox();
    expect(allowed(s, STEAL_BESIDE_STRONGBOX)).toBe("yes");
    expect(act(s, STEAL_BESIDE_STRONGBOX).runner.clicks).toBe(3);
  });

  it("control: without Always Be Running, they can be (CR 1.16.11b)", () => {
    expect(atTuring([])).toContain("unless-pay");
  });

  it("control: without Always Be Running, Alarm Clock's bypass is offered (CR 1.16.11)", () => {
    const ids = alarmClockAtIce("ice-wall").pendingChoice?.options.map(
      (o) => o.id,
    );
    expect(ids).toContain("bypass-clicks");
  });
});

/** Seidr Laboratories asks the Corp for a card in Archives now. */
function expectSeidrOffer(s: GameState, when: string): void {
  expect(
    s.pendingChoice && {
      chooser: s.pendingChoice.chooser,
      source: s.cards[s.pendingChoice.sourceId!]?.defId,
    },
    when,
  ).toEqual({ chooser: "corp", source: SEIDR });
}

/** The Corp takes Seidr Laboratories' offer: Hedge Fund goes on top of R&D. */
function addHedgeFund(s: GameState): GameState {
  expect(s.cards[HEDGE]!.zone).toBe("corp:archives");
  const after = takeOffer(s, "Hedge Fund");
  expect(after.corp.deck[0], "the top of R&D").toBe(HEDGE);
  return after;
}

describe("Seidr Laboratories: the first click lost or spent in a run offers a card from Archives, whatever it paid for (CR 1.11.3b, 1.16.1)", () => {
  /** The Corp has played Hedge Fund, so it is in Archives. */
  function seidrGame(hq: readonly string[], grip: readonly string[] = []) {
    const s = newGame({
      hq: ["hedge-fund", ...hq],
      grip,
      corpIdentity: SEIDR,
    });
    // Only the cards dealt, not the Runner's default card.
    setZone(
      s,
      "runner:grip",
      s.runner.hand.filter((id) => id !== "runner-program-1"),
    );
    return play(s, HEDGE);
  }

  it("(a) the click to steal Ikawah Project: the offer opens once the click and 2 credits are paid, before the agenda is stolen (CR 1.16.10b, 1.16.10c)", () => {
    let s = seidrGame(["ikawah-project"]);
    s = corpInstall(s, "ikawah-project-1", "new");
    s = runToAccess(s, serverOf(s, "ikawah-project-1"), "ikawah-project-1");
    const { before, state } = takeListed(s, STEAL_IKAWAH);
    expectStateDelta(before, state, {
      "runner.clicks": -1,
      "runner.credits": -2,
    });
    expectSeidrOffer(state, "after paying to steal");
    expect(state.runner.scoreArea, "not stolen yet").toEqual([]);
    const after = addHedgeFund(state);
    expect(after.runner.scoreArea).toEqual(["ikawah-project-1"]);
  });

  it("(b) the click for Strongbox to steal an agenda: the offer opens before the agenda is stolen (CR 1.16.10c)", () => {
    const agenda = "global-food-initiative-1";
    let s = seidrGame(["global-food-initiative", "strongbox"]);
    s = corpInstall(s, agenda, "new");
    const server = serverOf(s, agenda);
    s = rez(corpInstall(s, "strongbox-1", { root: server }), "strongbox-1");
    s = runToAccess(s, server, agenda);
    const { before, state } = takeListed(s, {
      type: "steal_agenda",
      cardId: agenda,
    });
    expectStateDelta(before, state, { "runner.clicks": -1 });
    expectSeidrOffer(state, "after paying to steal");
    expect(state.runner.scoreArea, "not stolen yet").toEqual([]);
    expect(addHedgeFund(state).runner.scoreArea).toEqual([agenda]);
  });

  it("control: stealing an agenda with no click to pay offers nothing (CR 1.17.3d)", () => {
    const agenda = "global-food-initiative-1";
    let s = seidrGame(["global-food-initiative"]);
    s = corpInstall(s, agenda, "new");
    s = runToAccess(s, serverOf(s, agenda), agenda);
    const { before, state } = takeListed(s, {
      type: "steal_agenda",
      cardId: agenda,
    });
    expectStateDelta(before, state, {
      "runner.scoreArea": { from: [], to: [agenda] },
    });
    expect(state.pendingChoice ?? null).toBeNull();
    expect(state.cards[HEDGE]!.zone).toBe("corp:archives");
  });

  it("(c) a click lost to break Eli 1.0's subroutine: the offer opens, and a second click lost offers nothing (CR 1.11.3b, 1.16.3)", () => {
    let s = seidrGame(["eli-1-0"]);
    s = corpInstall(s, "eli-1-0-1", { ice: "hq" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["eli-1-0-1"] });
    const { before, state } = takeListed(s, {
      type: "break_bioroid_subroutine",
      subIndex: 0,
    });
    expectStateDelta(before, state, { "runner.clicks": -1 });
    expectSeidrOffer(state, "after losing the click");
    const after = addHedgeFund(state);
    const again = takeListed(after, {
      type: "break_bioroid_subroutine",
      subIndex: 1,
    });
    expectStateDelta(again.before, again.state, { "runner.clicks": -1 });
    expect(again.state.pendingChoice ?? null, "the second click").toBeNull();
  });

  it("(c) with Tyr's Hand facedown in that server: the Corp answers the offer, then may still rez Tyr's Hand and prevent the break (CR 1.16.3, 9.2.9c)", () => {
    let s = seidrGame(["eli-1-0", "tyrs-hand"]);
    s = corpInstall(s, "eli-1-0-1", { ice: "hq" });
    s = corpInstall(s, "tyrs-hand-1", { root: "hq" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["eli-1-0-1"] });
    s = takeListed(s, {
      type: "break_bioroid_subroutine",
      subIndex: 0,
    }).state;
    expectSeidrOffer(s, "after losing the click");
    expect(allowed(s, { type: "pass_window" }), "the offer comes first").toBe(
      "no",
    );
    s = addHedgeFund(s);
    expect(s.pendingSubroutineBreak?.iceId, "the break waits").toBe(
      "eli-1-0-1",
    );
    // The Runner has priority first, and passes (CR 9.2.9c).
    s = takeListed(s, { type: "pass_window" }).state;
    s = takeListed(s, { type: "rez_asset", cardId: "tyrs-hand-1" }).state;
    while (allowed(s, TYRS_HAND) !== "yes") {
      s = takeListed(s, { type: "pass_window" }).state;
    }
    s = takeListed(s, TYRS_HAND).state;
    expect(s.pendingSubroutineBreak ?? null).toBeNull();
    expect(s.run?.encounter?.broken, "nothing was broken").toEqual([
      false,
      false,
    ]);
    expect(s.cards["tyrs-hand-1"]!.zone).toBe("corp:archives");
    expect(s.runner.clicks, "the click stays lost").toBe(2);
  });

  /** Wanton Destruction's successful run on HQ, at its offer. */
  function atWanton(): GameState {
    let s = seidrGame(["ice-wall", "ice-wall"], ["wanton-destruction"]);
    s = toRunnerAction(s);
    s = act(s, {
      type: "play_event",
      cardId: "wanton-destruction-1",
      serverId: "hq",
    });
    s = toChoice(s);
    expect(s.pendingChoice?.sourceId).toBe("wanton-destruction-1");
    expect(s.corp.hand.length).toBeGreaterThanOrEqual(3);
    return s;
  }

  it("(d) 2 clicks spent on Wanton Destruction: the offer opens once both are paid, before the Corp trashes from HQ, and only once (CR 1.16.11, 10.3.4)", () => {
    const s = atWanton();
    const paid = pickOnly(s, "wanton:2");
    expectStateDelta(s, paid, { "runner.clicks": -2 });
    expectSeidrOffer(paid, "after paying the clicks");
    expect(paid.corp.hand, "nothing trashed yet").toEqual(s.corp.hand);
    const after = addHedgeFund(paid);
    expect(after.corp.hand.length - s.corp.hand.length).toBe(-2);
    const end = toChoice(after);
    expect(end.run, "no other offer before the run ends").toBeNull();
  });

  it("control: Wanton Destruction with no click spent offers nothing (CR 1.16.11a)", () => {
    const s = atWanton();
    const declined = pickOnly(s, "wanton-decline");
    expect(declined.runner.clicks).toBe(s.runner.clicks);
    const end = walk(declined, (x) => !x.run);
    expect(end.cards[HEDGE]!.zone).toBe("corp:archives");
  });

  it("(e) the click for Jeitinho after bypassing ice at threat 3: the offer opens before Jeitinho is installed (CR 1.16.11a, 10.3.4)", () => {
    const s = atJeitinho({ corpIdentity: SEIDR });
    const paid = pickOnly(s, "install-from-heap");
    expect(paid.runner.clicks - s.runner.clicks).toBe(-1);
    expectSeidrOffer(paid, "after paying the click");
    expect(paid.cards["jeitinho-1"]!.zone, "not yet").toBe("runner:heap");
    const after = addHedgeFund(paid);
    expect(after.cards["jeitinho-1"]!.zone).toBe("runner:installed");
  });

  it("control: declining Jeitinho's click offers nothing (CR 1.16.11a)", () => {
    const s = atJeitinho({ corpIdentity: SEIDR });
    const declined = pickOnly(s, "decline");
    expect(declined.runner.clicks).toBe(s.runner.clicks);
    expect(declined.pendingChoice ?? null).toBeNull();
    expect(declined.cards[HEDGE]!.zone).toBe("corp:archives");
  });

  it("3 clicks spent for Turing's subroutine: the offer opens once, and the run goes on (CR 1.16.11b, 10.3.4)", () => {
    let s = seidrGame(["turing"]);
    s = corpInstall(s, "turing-1", { ice: "hq" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["turing-1"] });
    s = toChoice(s);
    const paid = pickOnly(s, "unless-pay");
    expectStateDelta(s, paid, { "runner.clicks": -3 });
    expectSeidrOffer(paid, "after paying the clicks");
    expect(addHedgeFund(paid).run, "the run goes on").not.toBeNull();
  });
});

/**
 * Inside Job has bypassed Enigma on R&D with 3 agenda points in the Corp's
 * score area (threat 3), Jeitinho in the heap from the discard to hand size,
 * and Jeitinho's offer open. `grid` puts a rezzed Heinlein Grid in that root.
 */
function atJeitinho(o: { corpIdentity?: string; grid?: ServerId }): GameState {
  let s = newGame({
    hq: [
      "hedge-fund",
      "global-food-initiative",
      "enigma",
      ...(o.grid ? ["heinlein-grid"] : []),
    ],
    corpIdentity: o.corpIdentity ?? "the-syndicate-profit-over-principle",
    // With the default card, a hand of 5 and Jeitinho, the last, discarded.
    grip: [
      "inside-job",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "jeitinho",
    ],
  });
  s.corp.credits = 40;
  s = play(s, HEDGE);
  s = corpInstall(s, "enigma-1", { ice: "rd" });
  if (o.grid) {
    s = corpInstall(s, "heinlein-grid-1", { root: o.grid });
    s = rez(s, "heinlein-grid-1");
  }
  s = toRunnerAction(
    installAndScore(toCorpAction(endTurn(s)), "global-food-initiative-1"),
  );
  expect(s.cards["jeitinho-1"]!.zone).toBe("runner:heap");
  s.runner.credits = 10;
  s = act(s, { type: "play_event", cardId: "inside-job-1", serverId: "rd" });
  s = toChoice(s, "enigma-1");
  expect(s.pendingChoice?.sourceId).toBe("jeitinho-1");
  expect(s.runner.credits, "after Inside Job").toBe(8);
  return s;
}

describe("Heinlein Grid: any click lost or spent in a run on its server takes the Runner's credits (CR 1.11.3b, 1.16.1)", () => {
  const GRID = "heinlein-grid-1";

  /** Wanton Destruction's offer on HQ, with Heinlein Grid in `root`'s root. */
  function atWanton(root: ServerId): GameState {
    let s = newGame({
      hq: ["heinlein-grid", "ice-wall", "ice-wall"],
      grip: ["wanton-destruction"],
    });
    setZone(s, "runner:grip", ["wanton-destruction-1"]);
    s = rez(corpInstall(s, GRID, { root }), GRID);
    s = toRunnerAction(s);
    s.runner.credits = 10;
    s = act(s, {
      type: "play_event",
      cardId: "wanton-destruction-1",
      serverId: "hq",
    });
    s = toChoice(s);
    expect(s.pendingChoice?.sourceId).toBe("wanton-destruction-1");
    expect(s.runner.credits).toBe(9);
    return s;
  }

  it("(a) clicks spent on Wanton Destruction in a run on HQ take all 9 credits (CR 1.16.11, 10.3.4)", () => {
    const s = atWanton("hq");
    const after = takeOffer(s, "wanton:2");
    expect(after.runner.clicks - s.runner.clicks).toBe(-2);
    expect(after.corp.hand.length - s.corp.hand.length).toBe(-2);
    expect(after.runner.credits).toBe(0);
  });

  it("control: with Heinlein Grid in the root of Archives, Wanton Destruction's clicks take none (CR 1.16.11)", () => {
    const s = atWanton("archives");
    const after = takeOffer(s, "wanton:2");
    expectStateDelta(s, after, {
      "runner.clicks": -2,
      "corp.hand.length": -2,
    });
    expect(after.runner.credits).toBe(9);
  });

  it("(b) the click spent for Jeitinho in a run on R&D takes all 8 credits (CR 1.16.11a, 10.3.4)", () => {
    const s = atJeitinho({ grid: "rd" });
    const after = takeOffer(s, "install-from-heap");
    expect(after.runner.clicks - s.runner.clicks).toBe(-1);
    expect(after.runner.credits).toBe(0);
  });

  it("(b) the credits are gone before Jeitinho's install cost is paid, so it stays in the heap (CR 1.16.4b, 10.3.2, 10.3.4)", () => {
    const s = atJeitinho({ grid: "rd" });
    const after = takeOffer(s, "install-from-heap");
    expect(after.runner.clicks - s.runner.clicks).toBe(-1);
    expect(after.cards["jeitinho-1"]!.zone).toBe("runner:heap");
  });

  it("control: with Heinlein Grid in the root of HQ, the click installs Jeitinho for 1 credit (CR 1.16.6)", () => {
    const s = atJeitinho({ grid: "hq" });
    const after = takeOffer(s, "install-from-heap");
    expectStateDelta(s, after, {
      "runner.clicks": -1,
      "runner.credits": -1,
      "cards.jeitinho-1.zone": { from: "runner:heap", to: "runner:installed" },
    });
  });

  /** An encounter with `ice` on HQ, Heinlein Grid in HQ's root. */
  function atIce(ice: string): GameState {
    let s = newGame({ hq: ["heinlein-grid", ice] });
    s.corp.credits = 20;
    s = rez(corpInstall(s, GRID, { root: "hq" }), GRID);
    s = toRunnerAction(corpInstall(s, `${ice}-1`, { ice: "hq" }));
    s.runner.credits = 10;
    return startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
  }

  it("a click lost to break Eli 1.0's subroutine takes all 10 credits (CR 1.11.3b)", () => {
    const s = atIce("eli-1-0");
    const after = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    expectStateDelta(s, after, {
      "runner.clicks": -1,
      "runner.credits": -10,
    });
  });

  it("clicks spent for Turing's subroutine take all 10 credits (CR 1.16.11b)", () => {
    const s = toChoice(atIce("turing"));
    const after = takeOffer(s, "unless-pay");
    expect(after.runner.clicks - s.runner.clicks).toBe(-3);
    expect(after.runner.credits).toBe(0);
  });

  it("the click and 2 credits paid for Thule Subsea's ability in a run on its server take the other credits too (CR 1.16.11b, 10.3.4)", () => {
    const agenda = "global-food-initiative-1";
    let s = newGame({
      hq: ["heinlein-grid", "global-food-initiative"],
      corpIdentity: "thule-subsea-safety-below",
    });
    s = corpInstall(s, agenda, "new");
    const server = serverOf(s, agenda);
    s = toRunnerAction(rez(corpInstall(s, GRID, { root: server }), GRID));
    s.runner.credits = 10;
    s = act(runToAccess(s, server, agenda), {
      type: "steal_agenda",
      cardId: agenda,
    });
    expect(s.runner.credits, "the steal is free").toBe(10);
    const pay: Action = { type: "choose_option", optionId: "unless-pay" };
    expect(allowed(s, pay), "pay the click and 2 credits at once").toBe("yes");
    const after = act(s, pay);
    expectStateDelta(s, after, { "runner.clicks": -1, "runner.credits": -10 });
    expect(after.runner.coreDamage).toBe(s.runner.coreDamage);
  });

  it("with 2 credits left, the Runner pays them and the click for Thule Subsea's ability, though Heinlein Grid takes all credits for a spent click (CR 1.16.10b, 10.3.4)", () => {
    const agenda = "global-food-initiative-1";
    let s = newGame({
      hq: ["heinlein-grid", "global-food-initiative"],
      corpIdentity: "thule-subsea-safety-below",
    });
    s = corpInstall(s, agenda, "new");
    const server = serverOf(s, agenda);
    s = toRunnerAction(rez(corpInstall(s, GRID, { root: server }), GRID));
    s.runner.credits = 2;
    s = act(runToAccess(s, server, agenda), {
      type: "steal_agenda",
      cardId: agenda,
    });
    const after = takeOffer(s, "unless-pay");
    expectStateDelta(s, after, { "runner.clicks": -1, "runner.credits": -2 });
    expect(after.runner.coreDamage).toBe(s.runner.coreDamage);
  });
});

describe("Jeeves Model Bioroids: an additional click to play an operation is spent on that action (CR 1.16.4d)", () => {
  /** The Corp's turn with Jeeves rezzed, 3 clicks, and both operations in HQ. */
  function withJeeves(): GameState {
    let s = newGame({
      hq: [
        "jeeves-model-bioroids",
        "melange-mining-corp",
        "ultraviolet-clearance",
        "blue-level-clearance",
      ],
      // Enough for the clearances' draws.
      rd: Array.from({ length: 8 }, () => "hedge-fund"),
    });
    s.corp.credits = 20;
    s = corpInstall(s, "jeeves-model-bioroids-1", "new");
    s = rez(s, "jeeves-model-bioroids-1");
    s = corpInstall(s, "melange-mining-corp-1", "new");
    s = rez(s, "melange-mining-corp-1");
    s = toCorpAction(endTurn(s));
    expect(s.corp.clicks).toBe(3);
    return s;
  }

  it("Ultraviolet Clearance's click to play and 2 additional clicks are 3 on one action: the Corp gains a click (CR 1.16.4d)", () => {
    const s = act(withJeeves(), {
      type: "play_operation",
      cardId: "ultraviolet-clearance-1",
    });
    expect(declineOffer(s).corp.clicks).toBe(1);
  });

  it("Melange Mining Corp.'s ability spends 3 clicks on one action: the Corp gains a click (CR 1.16.1)", () => {
    const s = withJeeves();
    const melange = legalActions(s).find(
      (a) => "cardId" in a && a.cardId === "melange-mining-corp-1",
    )!;
    expect(act(s, melange).corp.clicks).toBe(1);
  });

  it("control: Blue Level Clearance's 2 clicks and 1 for a credit gain none (CR 1.16.4d)", () => {
    const s = play(withJeeves(), "blue-level-clearance-1");
    expect(s.corp.clicks).toBe(1);
    expect(act(s, GAIN).corp.clicks).toBe(0);
  });
});

describe("Zed 1.0: clicks lost to Always Be Running to break its subroutine count as lost to break (CR 1.11.3b, 1.16.1)", () => {
  /** An encounter with Zed 1.0 on HQ, Always Be Running installed this turn. */
  function atZed(): GameState {
    let s = newGame({ hq: ["zed-1-0"], grip: ["always-be-running"] });
    s = corpInstall(s, "zed-1-0-1", { ice: "hq" });
    s = runnerInstall(toRunnerAction(s), "always-be-running-1");
    return startRun(s, "hq", "encounter_ice", 0, { rez: ["zed-1-0-1"] });
  }

  it("the subroutine left unbroken does 1 core damage (CR 1.16.1)", () => {
    const s = atZed();
    const ability = legalActions(s).find(
      (a) =>
        a.type === "use_paid_ability" && a.cardId === "always-be-running-1",
    )!;
    let after = act(s, ability);
    if (after.pendingChoice) {
      after = act(after, {
        type: "choose_option",
        optionId: after.pendingChoice.options[0]!.id,
      });
    }
    expect(after.runner.clicks - s.runner.clicks).toBe(-2);
    after = passRun(after);
    expect(after.runner.coreDamage - s.runner.coreDamage).toBe(1);
  });

  it("control: with 1 click lost to Zed 1.0's own ability, the subroutine left unbroken does 1 core damage (CR 1.11.3b)", () => {
    const s = atZed();
    const after = passRun(
      act(s, { type: "break_bioroid_subroutine", subIndex: 0 }),
    );
    expect(after.runner.coreDamage - s.runner.coreDamage).toBe(1);
  });

  it("control: with nothing broken, neither subroutine does damage (CR 1.11.3b)", () => {
    const s = atZed();
    expect(passRun(s).runner.coreDamage).toBe(s.runner.coreDamage);
  });

  it("credits paid to break Negotiator's subroutine are not a lost click, so Zed 1.0 behind it does no damage (CR 1.11.3b)", () => {
    let s = newGame({ hq: ["zed-1-0", "negotiator"] });
    s = corpInstall(s, "zed-1-0-1", { ice: "hq" });
    s = corpInstall(s, "negotiator-1", { ice: "hq" });
    s.corp.credits = 20;
    s = startRun(toRunnerAction(s), "hq", "encounter_ice", 0, {
      rez: ["negotiator-1"],
    });
    const useNegotiator = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "negotiator-1",
    )!;
    let after = act(s, useNegotiator);
    if (after.pendingChoice) {
      after = pickOnly(after, after.pendingChoice.options[0]!.id);
    }
    expect(after.runner.credits - s.runner.credits).toBe(-2);
    after = walk(after, (x) => !x.run, { rez: ["zed-1-0-1"] });
    expect(after.cards["zed-1-0-1"]!.rezzed, "Zed 1.0 was met").toBe(true);
    expect(after.runner.coreDamage).toBe(s.runner.coreDamage);
  });
});
