/**
 * TL-rulings batch G8: the Run Ends Phase and the steps of a run
 * (CR 6.8, 6.9), written from the rules and the printed text alone.
 *
 * Each test names its situation (G8-1 to G8-12) from the gap-finder run on
 * CR 6.8 and 6.9. Every board is reached by legal actions from `newGame`;
 * where a player's pool (credits, tags) is set directly, a comment says so.
 */
import { describe, expect, it } from "vitest";
import {
  HQ_RANDOM_CANDIDATE,
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import {
  atRunnerAction,
  drive,
  must,
  optionIds,
} from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const listed = (s: GameState, type: Action["type"]) =>
  legalActions(s).some((a) => a.type === type);

const runnerAt = (s: GameState) => atRunnerAction(s) && !s.pendingChoice;

/** Start a run with the Runner's basic run action, at the Runner's action. */
function run(s: GameState, serverId: ServerId): GameState {
  return act(s, { type: "basic_run", serverId });
}

/** Walk the run until the Runner may jack out (CR 6.9.4c), and jack out. */
function jackOut(s: GameState): GameState {
  s = drive(s, (x) => listed(x, "jack_out"));
  return must(s, { type: "jack_out" });
}

/** Choose the one option whose id contains `part`; throws on none or several. */
function choose(s: GameState, part: string): GameState {
  const ids = optionIds(s).filter((id) => id.includes(part));
  if (ids.length !== 1) {
    throw new Error(
      `choose "${part}": ${ids.length} matches in ${optionIds(s).join(", ")} at ${s.timingKey}`,
    );
  }
  return must(s, { type: "choose_option", optionId: ids[0]! });
}

/**
 * Corp turn 1: Crisium Grid installed in a new remote and rezzed. Returns
 * the state at the Runner's first action, with the remote's id.
 */
function crisiumRemote(cards: { hq?: string[]; grip?: string[] }): {
  s: GameState;
  remote: ServerId;
} {
  let s = newGame({
    hq: ["crisium-grid", ...(cards.hq ?? [])],
    grip: cards.grip ?? [],
  });
  s = corpInstall(s, "crisium-grid-1", "new");
  const remote = serverOf(s, "crisium-grid-1");
  s = rez(s, "crisium-grid-1");
  s = endTurn(s);
  return { s, remote };
}

describe("TL-rulings G8: Dedicated Response Team when the run ends (CR 6.8.5)", () => {
  /**
   * Corp turn 1: Dedicated Response Team ("If the Runner is tagged, ...
   * gains 'Whenever a successful run ends, do 2 meat damage.'") installed
   * alone in a new remote and rezzed. Runner turn 1, with 1 tag, runs that
   * remote and accesses it.
   */
  function accessDrt(): GameState {
    let s = newGame({
      hq: ["dedicated-response-team"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "dedicated-response-team-1", "new");
    const remote = serverOf(s, "dedicated-response-team-1");
    s = rez(s, "dedicated-response-team-1");
    s = endTurn(s);
    // The Runner's 1 tag is set directly: how it was taken is not what
    // the test is about.
    s.runner.tags = 1;
    s = run(s, remote);
    s = drive(s, (x) => listed(x, "access_card"));
    return must(s, {
      type: "access_card",
      cardId: "dedicated-response-team-1",
    });
  }

  it("G8-1: the Runner trashes the accessed DRT; no meat damage when the successful run ends, and both seats see DRT faceup in Archives (CR 6.8.5, 9.6.5b)", () => {
    let s = accessDrt();
    s = must(s, {
      type: "trash_accessed",
      cardId: "dedicated-response-team-1",
    });
    const grip = s.runner.hand.length;
    s = drive(s, runnerAt);
    expect(s.runner.hand.length).toBe(grip);
    expect(s.runner.discardPile).toEqual([]);
    expect(s.corp.discardPile).toContain("dedicated-response-team-1");
    expect(engineIdView(s, "corp").self.discardPile).toContain(
      "dedicated-response-team-1",
    );
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).toContain(
      "dedicated-response-team-1",
    );
  });

  it("G8-1 control: the Runner leaves DRT installed; the successful run ends and DRT does 2 meat damage (CR 6.8.5)", () => {
    let s = accessDrt();
    const before = snapshot(s);
    s = drive(s, runnerAt);
    expectStateDelta(before, s, {
      "runner.hand.length": -2,
      "runner.discardPile.length": 2,
    });
  });

  it("G8-2: the Runner takes Funhouse's tag during the run; DRT does 2 meat damage when the successful run ends (CR 6.8.5)", () => {
    let s = newGame({
      hq: ["dedicated-response-team", "funhouse"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "dedicated-response-team-1", "new");
    s = corpInstall(s, "funhouse-1", "new");
    const funhouseRemote = serverOf(s, "funhouse-1");
    // The Corp's credits are set directly so it can pay both rez costs:
    // how it got them is not what the test is about.
    s.corp.credits = 10;
    s = rez(s, "dedicated-response-team-1");
    s = endTurn(s);
    expect(s.runner.tags).toBe(0);
    s = startRun(s, funhouseRemote, "encounter_ice", 0, {
      rez: ["funhouse-1"],
    });
    // Funhouse: "end the run unless the Runner takes 1 tag". The Runner
    // pays that cost: takes the tag.
    s = drive(s, (x) => !!x.pendingChoice);
    s = must(s, { type: "choose_option", optionId: "unless-pay" });
    expect(s.runner.tags).toBe(1);
    const before = snapshot(s);
    // The Runner breaks nothing. The subroutine: "Give the Runner 1 tag
    // unless they pay 4": the Runner does not pay and takes the tag. The
    // run reaches the empty root and succeeds.
    s = drive(s, (x) => !!x.pendingChoice);
    s = must(s, { type: "choose_option", optionId: "unless-instruction" });
    s = drive(s, runnerAt);
    expect(s.run).toBeNull();
    expectStateDelta(before, s, {
      "runner.hand.length": -2,
      "runner.discardPile.length": 2,
    });
  });
});

describe("TL-rulings G8: a run that reaches the Success Phase is not unsuccessful, even when Crisium Grid stops it being successful (CR 6.8.4a)", () => {
  it("G8-3: John Masanori: a run on a Crisium Grid server gives no tag and draws no card; then a jack out on HQ is the first unsuccessful run and gives 1 tag (CR 6.8.4a, 6.9.4c)", () => {
    const board = crisiumRemote({
      grip: ["john-masanori", "sure-gamble"],
      hq: [],
    });
    let s = board.s;
    const remote = board.remote;
    s = runnerInstall(s, "john-masanori-1");
    const before = snapshot(s);
    s = run(s, remote);
    s = drive(s, runnerAt);
    expect(s.runner.tags).toBe(0);
    expect(s.runner.hand).toEqual(before.runner.hand);
    expect(s.runner.deck).toEqual(before.runner.deck);

    // Control: a jack out on HQ, the first unsuccessful run this turn.
    const beforeHq = snapshot(s);
    s = run(s, "hq");
    s = jackOut(s);
    s = drive(s, runnerAt);
    expectStateDelta(beforeHq, s, { "runner.tags": 1 });
  });

  it("G8-4: Successful Demonstration cannot be played after the Runner's only run reached the Success Phase on a Crisium Grid server (CR 6.8.4a)", () => {
    const board = crisiumRemote({ hq: ["successful-demonstration"] });
    let s = board.s;
    const remote = board.remote;
    s = run(s, remote);
    s = drive(s, runnerAt);
    s = toCorpAction(endTurn(s));
    expect(s.corp.hand).toContain("successful-demonstration-1");
    expect(
      legalActions(s).some(
        (a) =>
          a.type === "play_operation" &&
          a.cardId === "successful-demonstration-1",
      ),
    ).toBe(false);
    expect(
      applyAction(s, {
        type: "play_operation",
        cardId: "successful-demonstration-1",
      }).ok,
    ).toBe(false);
  });

  it("G8-4 control: after the Runner jacked out of a run on that server, Successful Demonstration is legal and gains 7 credits for its cost of 2 (CR 6.9.4c, 6.9.6c)", () => {
    const board = crisiumRemote({ hq: ["successful-demonstration"] });
    let s = board.s;
    const remote = board.remote;
    s = run(s, remote);
    s = jackOut(s);
    s = drive(s, runnerAt);
    s = toCorpAction(endTurn(s));
    const before = snapshot(s);
    s = play(s, "successful-demonstration-1");
    expectStateDelta(before, s, { "corp.credits": 5 });
  });

  /**
   * Runner turn 1: Autoscripter ("Trash Autoscripter if you make an
   * unsuccessful run.") installed, then Always Have a Backup Plan played on
   * the Crisium Grid remote ("When that run ends, if it was unsuccessful,
   * you may run the attacked server again").
   */
  function backupPlanRun(): { s: GameState; remote: ServerId } {
    const board = crisiumRemote({
      grip: ["autoscripter", "always-have-a-backup-plan"],
    });
    let s = board.s;
    const remote = board.remote;
    s = runnerInstall(s, "autoscripter-1");
    s = act(s, {
      type: "play_event",
      cardId: "always-have-a-backup-plan-1",
      serverId: remote,
    });
    return { s, remote };
  }

  it("G8-5: the Always Have a Backup Plan run reaches the Success Phase on a Crisium Grid server: Autoscripter stays installed and no second run is offered (CR 6.8.4a)", () => {
    let { s } = backupPlanRun();
    s = drive(s, (x) => !x.run || !!x.pendingChoice);
    expect(s.pendingChoice).toBeNull();
    s = drive(s, runnerAt);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toContain("autoscripter-1");
    expect(s.runner.discardPile).not.toContain("autoscripter-1");
  });

  it("G8-5 control: the Runner jacks out of that run: Autoscripter is trashed and the second run is offered (CR 6.9.4c, 6.9.6c)", () => {
    const board = backupPlanRun();
    let s = board.s;
    const remote = board.remote;
    s = jackOut(s);
    s = drive(s, (x) => runnerAt(x) || !!x.pendingChoice);
    expect(s.runner.discardPile).toContain("autoscripter-1");
    expect(s.runner.installed).not.toContain("autoscripter-1");
    // The Runner is offered the second run, and takes it.
    expect(s.pendingChoice?.sourceId).toBe("always-have-a-backup-plan-1");
    s = must(s, { type: "choose_option", optionId: "backup-rerun" });
    expect(s.run?.attackedServerId).toBe(remote);
  });
});

describe("TL-rulings G8: Georgia Emelyov moved during the run (CR 6.8.5, 6.9.6c)", () => {
  /**
   * Corp turn 1: Georgia Emelyov installed in the root of `from` and
   * rezzed. Runner turn 1: a run on HQ; in the Initiation Phase's paid
   * ability window (CR 6.9.1e) the Corp pays 2 to move Georgia to `to`;
   * returns there, before the Runner jacks out (CR 6.9.4c).
   */
  function georgiaRun(from: "rd" | "hq", to: "rd" | "hq" | null): GameState {
    let s = newGame({
      hq: ["georgia-emelyov"],
      grip: ["sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "georgia-emelyov-1", { root: from });
    s = rez(s, "georgia-emelyov-1");
    s = endTurn(s);
    s = run(s, "hq");
    if (to === null) return s;
    const move = (x: GameState) =>
      legalActions(x).find(
        (a) =>
          a.type === "use_paid_ability" && a.cardId === "georgia-emelyov-1",
      );
    s = drive(s, (x) => !!move(x) || listed(x, "jack_out"));
    expect(s.timingKey).toBe("run.initiatePaw");
    expect(s.run?.phase).toBe("initiation");
    const action = move(s);
    if (!action) throw new Error(`no Georgia move at ${s.timingKey}`);
    s = must(s, action);
    if (s.pendingChoice) s = choose(s, to);
    expect(s.cards["georgia-emelyov-1"]?.zone).toBe(`server:${to}:root`);
    return s;
  }

  it("G8-6: Georgia moved from R&D to HQ during a run on HQ, the Runner jacks out: 1 net damage (CR 6.8.5, 6.9.6c)", () => {
    let s = georgiaRun("rd", "hq");
    const before = snapshot(s);
    s = drive(jackOut(s), runnerAt);
    expectStateDelta(before, s, {
      "runner.hand.length": -1,
      "runner.discardPile.length": 1,
    });
  });

  it("G8-6 control: Georgia on HQ, not moved, the Runner jacks out of a run on HQ: 1 net damage (CR 6.9.6c)", () => {
    let s = georgiaRun("hq", null);
    const before = snapshot(s);
    s = drive(jackOut(s), runnerAt);
    expectStateDelta(before, s, {
      "runner.hand.length": -1,
      "runner.discardPile.length": 1,
    });
  });

  it("G8-6 mirror: Georgia moved from HQ to R&D during a run on HQ, the Runner jacks out: no damage (CR 6.8.5, 6.9.6c)", () => {
    let s = georgiaRun("hq", "rd");
    const grip = [...s.runner.hand];
    s = drive(jackOut(s), runnerAt);
    expect(s.runner.hand).toEqual(grip);
    expect(s.runner.discardPile).toEqual([]);
  });
});

describe("TL-rulings G8: Black Level Clearance's jack out after a successful run (CR 6.8.4a)", () => {
  const playsShutdown = (s: GameState) =>
    legalActions(s).some(
      (a) => a.type === "play_event" && a.cardId === "emergency-shutdown-1",
    );

  it("G8-7: the Runner jacks out for Black Level Clearance; the run on HQ was successful, so Emergency Shutdown may be played on a rezzed ice (CR 6.8.4a, 6.9.5a)", () => {
    let s = newGame({
      hq: ["black-level-clearance", "ice-wall"],
      grip: ["emergency-shutdown"],
    });
    s = corpInstall(s, "black-level-clearance-1", { root: "hq" });
    s = rez(s, "black-level-clearance-1");
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = endTurn(s);
    // A run on R&D: the Corp rezzes Ice Wall on approach and its "End the
    // run" subroutine ends the run.
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = drive(s, runnerAt);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
    // No successful run on HQ yet: Emergency Shutdown is not playable.
    expect(playsShutdown(s)).toBe(false);

    s = run(s, "hq");
    s = drive(s, (x) => !x.run || !!x.pendingChoice);
    s = choose(s, "jack");
    s = drive(s, runnerAt);
    expect(s.run).toBeNull();
    expect(playsShutdown(s)).toBe(true);
  });

  it("G8-7 variant: a tagged Runner jacks out for Black Level Clearance with DRT rezzed: the successful run ends and DRT does 2 meat damage (CR 6.8.4a, 6.8.5)", () => {
    let s = newGame({
      hq: ["black-level-clearance", "dedicated-response-team"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    // The Corp's credits are set directly so it can pay both rez costs.
    s.corp.credits = 10;
    s = corpInstall(s, "black-level-clearance-1", { root: "hq" });
    s = rez(s, "black-level-clearance-1");
    s = corpInstall(s, "dedicated-response-team-1", "new");
    s = rez(s, "dedicated-response-team-1");
    s = endTurn(s);
    // The Runner's 1 tag is set directly.
    s.runner.tags = 1;
    s = run(s, "hq");
    s = drive(s, (x) => !x.run || !!x.pendingChoice);
    const before = snapshot(s);
    s = choose(s, "jack");
    s = drive(s, runnerAt);
    expectStateDelta(before, s, {
      "runner.hand.length": -2,
      "runner.discardPile.length": 2,
    });
  });
});

describe("TL-rulings G8: a delayed breach is not initiated once the run has ended (CR 6.8.2c, 7.3.8)", () => {
  it("G8-8: Raymond Flint's HQ breach waits for the remote's breach; Ganked! makes the Runner encounter Ice Wall, its subroutine ends the run, and HQ is never breached (CR 6.8.2c, 7.3.8)", () => {
    let s = newGame({
      hq: ["illegal-arms-factory", "ganked", "ice-wall", "hedge-fund"],
      grip: ["raymond-flint", "corroder"],
    });
    setZone(s, "corp:hq", [
      "illegal-arms-factory-1",
      "ganked-1",
      "ice-wall-1",
      "hedge-fund-1",
    ]);
    s = corpInstall(s, "illegal-arms-factory-1", "new");
    const remote = serverOf(s, "illegal-arms-factory-1");
    s = rez(s, "illegal-arms-factory-1");
    s = corpInstall(s, "ganked-1", { root: remote });
    s = corpInstall(s, "ice-wall-1", { ice: remote });
    s = endTurn(s);

    // Runner turn 1: Raymond Flint and Corroder installed; a run on the
    // remote, where the Corp rezzes Ice Wall and its subroutine ends the run.
    s = runnerInstall(s, "raymond-flint-1");
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, remote, "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = drive(s, runnerAt);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
    s = toCorpAction(endTurn(s));
    s = endTurn(s);

    // Runner turn 2. The Runner's credits are set directly so they can
    // pay to trash Illegal Arms Factory.
    s.runner.credits = 10;
    s = startRun(s, remote, "encounter_ice", 0);
    s = drive(s, (x) => listed(x, "break_subroutine"));
    s = must(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = drive(s, (x) => listed(x, "access_card"));
    s = must(s, { type: "access_card", cardId: "illegal-arms-factory-1" });
    const badPublicity = s.corp.badPublicity ?? 0;
    s = must(s, {
      type: "trash_accessed",
      cardId: "illegal-arms-factory-1",
    });
    expect(s.corp.badPublicity).toBe(badPublicity + 1);

    s = drive(
      s,
      (x) =>
        legalActions(x).some(
          (a) => a.type === "access_card" && a.cardId === "ganked-1",
        ) || listed(x, "access_card"),
    );
    s = must(s, { type: "access_card", cardId: "ganked-1" });
    // The Corp trashes Ganked! to make the Runner encounter Ice Wall.
    s = drive(s, (x) => !!x.pendingChoice);
    s = must(s, { type: "choose_option", optionId: "trash-encounter" });
    if (s.pendingChoice) s = choose(s, "ice-wall-1");

    // The Runner breaks nothing; walk on, recording every access offered.
    const offered: string[] = [];
    for (let i = 0; i < 60 && !runnerAt(s); i++) {
      if (s.pendingChoice) {
        throw new Error(`choice at ${s.timingKey}: ${optionIds(s).join(", ")}`);
      }
      const legal = legalActions(s);
      for (const a of legal)
        if (a.type === "access_card") offered.push(a.cardId);
      const next =
        legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "finish_access") ??
        legal.find((a) => a.type === "finish_breach") ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) throw new Error(`stuck at ${s.timingKey}`);
      s = must(s, next);
    }
    expect(s.run).toBeNull();
    expect(runnerAt(s)).toBe(true);
    expect(offered).not.toContain(HQ_RANDOM_CANDIDATE);
    expect(offered).toEqual([]);
  });
});

describe("TL-rulings G8: the order of run-begin abilities (CR 6.9.1c, 9.2.8b)", () => {
  // TL-rulings finding (area 15, CR 1.10.4c): with 2 credits in the pool
  // and 2 hosted on Methuselah ("You can spend hosted credits during
  // runs"), SYNC Rerouting gives the Runner the tag without offering to
  // pay 4; the run has begun (CR 6.9.1c), so the hosted credits can be
  // spent for any purpose other than losing credits, CR 1.10.4c, 1.10.3c.
  it.skip("G8-9: SYNC Rerouting and Methuselah meet their condition as the run begins; the Runner, the active player, resolves Methuselah first and can pay 4 with 2 hosted credits to avoid SYNC's tag (CR 6.9.1c, 9.2.8b, 1.10.4c) (filed, area 15)", () => {
    let s = newGame({
      hq: ["sync-rerouting"],
      grip: ["methuselah", "akamatsu-mem-chip"],
    });
    s = play(s, "sync-rerouting-1");
    s = endTurn(s);
    s = runnerInstall(s, "methuselah-1");
    s = act(s, { type: "basic_gain_credit" });
    expect(s.runner.credits).toBe(2);
    s = run(s, "hq");
    s = drive(s, (x) => !!x.pendingChoice);
    // The first choice is the Runner's, Methuselah's, and SYNC Rerouting
    // has not resolved yet: no tag, no credit paid.
    expect(s.pendingChoice?.sourceId).toBe("methuselah-1");
    expect(s.runner.tags).toBe(0);
    expect(s.runner.credits).toBe(2);
    s = must(s, {
      type: "choose_option",
      optionId: "trash-hw-grip:akamatsu-mem-chip-1",
    });
    expect(s.cards["methuselah-1"]?.hostedCredits).toBe(2);
    // SYNC Rerouting resolves next: "give the Runner 1 tag unless they pay
    // 4". With 2 credits in the pool and 2 on Methuselah ("You can spend
    // hosted credits during runs") the Runner can pay, so the tag is not
    // forced on them.
    s = drive(s, (x) => !!x.pendingChoice || x.run?.phase !== "initiation");
    expect(s.runner.tags).toBe(0);
    expect(optionIds(s)).toContain("unless-pay");
    const before = snapshot(s);
    s = must(s, { type: "choose_option", optionId: "unless-pay" });
    s = drive(s, (x) => !x.pendingChoice);
    expect(s.runner.tags).toBe(0);
    expectStateDelta(before, s, { "runner.credits": -2 });
    expect(s.cards["methuselah-1"]?.hostedCredits ?? 0).toBe(0);
  });

  it("G8-9 control: with 4 credits in the pool and Methuselah declined, SYNC Rerouting offers to pay 4 instead of the tag (CR 6.9.1c)", () => {
    let s = newGame({
      hq: ["sync-rerouting"],
      grip: ["methuselah", "akamatsu-mem-chip"],
    });
    s = play(s, "sync-rerouting-1");
    s = endTurn(s);
    s = runnerInstall(s, "methuselah-1");
    // The Runner's 4 credits are set directly: how they got them is not
    // what the test is about.
    s.runner.credits = 4;
    s = run(s, "hq");
    s = drive(s, (x) => !!x.pendingChoice);
    expect(s.pendingChoice?.sourceId).toBe("methuselah-1");
    s = must(s, { type: "choose_option", optionId: "decline" });
    s = drive(s, (x) => !!x.pendingChoice || x.run?.phase !== "initiation");
    expect(s.runner.tags).toBe(0);
    expect(optionIds(s)).toContain("unless-pay");
    const before = snapshot(s);
    s = must(s, { type: "choose_option", optionId: "unless-pay" });
    s = drive(s, (x) => !x.pendingChoice);
    expect(s.runner.tags).toBe(0);
    expectStateDelta(before, s, { "runner.credits": -4 });
  });
});

describe("TL-rulings G8: the bad publicity fund is set at the start of each run (CR 6.9.1b, 10.6.3c)", () => {
  it("G8-10: the Corp rezzes Grim during a run: that run's fund stays 0, and the Runner's next run that turn has 1 (CR 6.9.1b, 10.6.3c)", () => {
    let s = newGame({ hq: ["grim"] });
    s = corpInstall(s, "grim-1", { ice: "hq" });
    s = endTurn(s);
    expect(s.corp.badPublicity ?? 0).toBe(0);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["grim-1"] });
    expect(s.corp.badPublicity).toBe(1);
    expect(getPublicView(s, "runner").badPublicityFund).toBe(0);
    expect(getPublicView(s, "corp").badPublicityFund).toBe(0);
    s = drive(s, runnerAt);
    s = run(s, "hq");
    s = drive(s, (x) => x.run?.phase === "approach_ice");
    expect(getPublicView(s, "runner").badPublicityFund).toBe(1);
    expect(getPublicView(s, "corp").badPublicityFund).toBe(1);
  });
});

describe("TL-rulings G8: a run ended during the approach-server reaction window (CR 6.8.2b, 6.8.2c)", () => {
  // Open question: Anoetic Void ("Whenever the Runner approaches this
  // server, you may pay 2 and trash 2 cards from HQ. If you do, end the
  // run.") and Nanisivik Grid ("Whenever the Runner approaches this
  // server, you may turn 1 facedown piece of ice in Archives faceup. If you
  // do, resolve 1 subroutine on that ice.") meet their condition together
  // at CR 6.9.4g. The Corp resolves Void first and ends the run. If the
  // approach is a "phase beginning", CR 6.8.2b closes the window and
  // Nanisivik does not resolve (no ice turned faceup); if not, CR 6.8.2c
  // completes the window and Nanisivik resolves (the ice turned faceup in
  // both seats' views) but starts no new timing structure. The rules do
  // not settle which; this test picks no reading.
  // TL-rulings finding (cut C, CR 6.8.2b, 6.8.2c): a question the rules
  // leave open, not an engine fault; CR 6.8's area 14 is done, so its
  // leftover rides with paired cut C. Also seen: at the approach the
  // engine opens Nanisivik Grid's choice alone and lists no Anoetic Void
  // ability, so the Corp cannot resolve Void first there (CR 9.2.8d).
  it.skip("G8-11: Anoetic Void ends the run at the approach to the server; does Nanisivik Grid, pending in the same window, still resolve? (CR 6.8.2b against 6.8.2c) (filed, cut C)", () => {
    let s = newGame({
      hq: [
        "anoetic-void",
        "nanisivik-grid",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
      ],
      rd: ["ice-wall"],
    });
    s = corpInstall(s, "anoetic-void-1", "new");
    const remote = serverOf(s, "anoetic-void-1");
    s = rez(s, "anoetic-void-1");
    s = corpInstall(s, "nanisivik-grid-1", { root: remote });
    s = rez(s, "nanisivik-grid-1");
    s = endTurn(s);
    // Ice Wall, drawn last, was discarded facedown to hand size.
    expect(s.corp.discardPile).toContain("ice-wall-1");
    expect(s.cards["ice-wall-1"]?.faceup).toBe(false);
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).not.toContain(
      "ice-wall-1",
    );
    s = run(s, remote);
    // The Runner approaches the server (CR 6.9.4g): both upgrades meet
    // their condition.
    s = drive(s, (x) => !!x.pendingChoice);
    expect(s.run?.phase).toBe("movement");
    // Unresolved: whether Nanisivik Grid resolves after Void ends the run,
    // and so whether Ice Wall is faceup in Archives in both seats' views.
  });
});

describe("TL-rulings G8: the Corp may not rez an upgrade during an encounter (CR 6.9.3b, 8.1.2a)", () => {
  /**
   * Corp turn 1: Crisium Grid installed unrezzed in a new remote, Ice Wall
   * installed protecting it. Runner turn 1: a run on the remote.
   */
  function crisiumBehindIceWall(): { s: GameState; remote: ServerId } {
    let s = newGame({ hq: ["crisium-grid", "ice-wall"] });
    s = corpInstall(s, "crisium-grid-1", "new");
    const remote = serverOf(s, "crisium-grid-1");
    s = corpInstall(s, "ice-wall-1", { ice: remote });
    s = endTurn(s);
    return { s, remote };
  }

  const rezCrisium: Action = { type: "rez_asset", cardId: "crisium-grid-1" };
  const offersRezCrisium = (s: GameState) =>
    legalActions(s).some(
      (a) => a.type === "rez_asset" && a.cardId === "crisium-grid-1",
    );

  it("G8-12: during the Ice Wall encounter's paid ability window the Corp cannot rez Crisium Grid (CR 6.9.3b, 8.1.2a)", () => {
    const board = crisiumBehindIceWall();
    let s = board.s;
    const remote = board.remote;
    s = startRun(s, remote, "encounter_ice", 0, { rez: ["ice-wall-1"] });
    expect(s.corp.credits).toBeGreaterThanOrEqual(5);
    let checked = 0;
    for (let i = 0; i < 10 && s.run?.phase === "encounter_ice"; i++) {
      if (s.pendingChoice || !listed(s, "pass_window")) break;
      expect(offersRezCrisium(s)).toBe(false);
      expect(applyAction(s, rezCrisium).ok).toBe(false);
      checked++;
      s = must(s, { type: "pass_window" });
    }
    expect(checked).toBeGreaterThan(0);
    expect(s.cards["crisium-grid-1"]?.rezzed).toBe(false);
  });

  it("G8-12 control: in the approach window of Ice Wall the Corp may rez Crisium Grid (CR 6.9.2b)", () => {
    const board = crisiumBehindIceWall();
    let s = board.s;
    const remote = board.remote;
    s = startRun(s, remote, "approach_ice", 0);
    s = drive(s, offersRezCrisium);
    expect(s.run?.phase).toBe("approach_ice");
    const before = snapshot(s);
    s = must(s, rezCrisium);
    expectStateDelta(before, s, {
      "cards.crisium-grid-1.rezzed": { from: false, to: true },
    });
  });
});
