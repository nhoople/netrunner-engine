/**
 * TL-rulings batch G6: run initiation, approach and the attacked server
 * (CR 6.1, 6.3, 6.4), written from the rules and the printed text alone.
 *
 * Each test names its situation (G6-1 to G6-13) from the gap-finder run on
 * CR 6.1, 6.3 and 6.4. Every board is reached by legal actions from
 * `newGame`; where a player's pool (credits, bad publicity) is set directly,
 * a comment says so.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { GameEvent } from "../../../src/state/types/events.js";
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
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { settle } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** Whether `legalActions` lists `action`: the same type and the same named card. */
function listed(s: GameState, action: Action): boolean {
  return legalActions(s).some(
    (a) =>
      a.type === action.type &&
      (!("cardId" in action) ||
        ("cardId" in a && a.cardId === action.cardId)) &&
      (!("serverId" in action) ||
        ("serverId" in a && a.serverId === action.serverId)),
  );
}

/** The move is neither listed nor accepted by `applyAction`. */
function expectRefused(s: GameState, action: Action): void {
  expect(
    listed(s, action),
    `${JSON.stringify(action)} is listed at ${s.timingKey}`,
  ).toBe(false);
  expect(
    applyAction(s, action).ok,
    `${JSON.stringify(action)} is accepted at ${s.timingKey}`,
  ).toBe(false);
}

/** Apply a listed action, collecting its events into `seen`. */
function step(s: GameState, action: Action, seen?: GameEvent[]): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  seen?.push(...result.events);
  return result.state;
}

/**
 * Walk the run passively (continue, pass) until `stop` holds. Throws when a
 * choice opens, the run ends or no passive step is listed first.
 */
function walkUntil(
  s: GameState,
  stop: (s: GameState) => boolean,
  seen?: GameEvent[],
): GameState {
  for (let i = 0; i < 60; i++) {
    if (stop(s)) return s;
    if (!s.run) throw new Error(`walkUntil: the run ended at ${s.timingKey}`);
    const only = s.pendingChoice?.options;
    if (only?.length === 1 && only[0]!.id === "breach") {
      // The Runner breaches the attacked server (CR 6.9.5b).
      s = step(s, { type: "choose_option", optionId: "breach" }, seen);
      continue;
    }
    if (s.pendingChoice) {
      throw new Error(
        `walkUntil: a choice opened at ${s.timingKey} (${s.pendingChoice.options.map((o) => o.id).join(", ")})`,
      );
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `walkUntil: no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = step(s, next, seen);
  }
  throw new Error(`walkUntil: the stop was not reached (at ${s.timingKey})`);
}

/**
 * Walk to the paid ability window `key` and pass the Runner's priority there:
 * the Runner, the active player, receives priority first and the Corp after
 * the Runner passes (CR 9.2.7a). Returns the state with the Corp holding
 * priority in that window.
 */
function corpPriorityIn(
  s: GameState,
  key: string,
  at?: (s: GameState) => boolean,
): GameState {
  s = walkUntil(s, (x) => x.timingKey === key && (at?.(x) ?? true));
  s = step(s, { type: "pass_window" });
  expect(s.timingKey, "the window closed when the Runner passed").toBe(key);
  return s;
}

const run = (s: GameState, serverId: ServerId) =>
  step(s, { type: "basic_run", serverId });

describe("TL-rulings G6: when the Corp may rez ice (CR 6.4.3, 6.9.1e, 6.9.4e)", () => {
  /**
   * Corp turn 1: Enigma, then Ice Wall protecting HQ (Ice Wall outermost,
   * CR 8.5.11), and a second Enigma protecting R&D, all unrezzed. Runner
   * turn 1 runs HQ.
   */
  function hqRun(): GameState {
    let s = newGame({ hq: ["enigma", "ice-wall", "enigma"] });
    // The Corp's 10 credits are set directly so it can pay any rez cost:
    // how it got them is not what the test is about.
    s.corp.credits = 10;
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-2", { ice: "rd" });
    s = endTurn(s);
    expect(s.servers.hq.ice).toEqual(["ice-wall-1", "enigma-1"]);
    return run(s, "hq");
  }

  it("G6-1: approaching Ice Wall, the Corp cannot rez the inner Enigma or the ice protecting R&D; it can rez Ice Wall (CR 6.4.3, 6.9.2b)", () => {
    const s = corpPriorityIn(hqRun(), "run.approachPaw");
    expectRefused(s, { type: "rez_ice", cardId: "enigma-1" });
    expectRefused(s, { type: "rez_ice", cardId: "enigma-2" });
    // Control: the approached ice may be rezzed.
    expect(listed(s, { type: "rez_ice", cardId: "ice-wall-1" })).toBe(true);
    const after = step(s, { type: "rez_ice", cardId: "ice-wall-1" });
    expect(after.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(
      getPublicView(after, "runner").servers.find((v) => v.id === "hq")!.ice[0]!
        .rezzed,
    ).toBe(true);
  });

  it("G6-2: in the Initiation Phase's paid ability window the Corp cannot rez the outermost Ice Wall (CR 6.9.1e, 6.4.3)", () => {
    const s = corpPriorityIn(hqRun(), "run.initiatePaw");
    expectRefused(s, { type: "rez_ice", cardId: "ice-wall-1" });
  });

  it("G6-2 control: once the Runner approaches Ice Wall the Corp can rez it (CR 6.9.2b)", () => {
    const s = corpPriorityIn(hqRun(), "run.approachPaw");
    expect(listed(s, { type: "rez_ice", cardId: "ice-wall-1" })).toBe(true);
    expect(applyAction(s, { type: "rez_ice", cardId: "ice-wall-1" }).ok).toBe(
      true,
    );
  });

  it("G6-3: after passing Ice Wall and moving inward, the Corp cannot rez Enigma before its approach; it can once Enigma is approached (CR 6.9.4e, 6.4.3)", () => {
    let s = corpPriorityIn(
      hqRun(),
      "run.afterMovePaw",
      (x) => x.run?.position === 1,
    );
    expectRefused(s, { type: "rez_ice", cardId: "enigma-1" });
    // Control: the Corp passes; the Runner approaches Enigma.
    s = step(s, { type: "pass_window" });
    s = corpPriorityIn(s, "run.approachPaw", (x) => x.run?.position === 1);
    expect(listed(s, { type: "rez_ice", cardId: "enigma-1" })).toBe(true);
    expect(applyAction(s, { type: "rez_ice", cardId: "enigma-1" }).ok).toBe(
      true,
    );
  });
});

describe("TL-rulings G6: when the Runner may jack out (CR 6.1.5a, 6.9.4c)", () => {
  /** Corp turn 1: Ice Wall protecting HQ, unrezzed. Runner turn 1 runs HQ. */
  function hqRun(): GameState {
    let s = newGame({ hq: ["ice-wall"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    return run(s, "hq");
  }

  it("G6-4: the Runner cannot jack out in the initiation window, while approaching Ice Wall, or while encountering it (CR 6.1.5a)", () => {
    let s = hqRun();
    s = walkUntil(s, (x) => x.timingKey === "run.initiatePaw");
    expectRefused(s, { type: "jack_out" });
    s = walkUntil(s, (x) => x.timingKey === "run.approachPaw");
    expectRefused(s, { type: "jack_out" });
    s = corpPriorityIn(s, "run.approachPaw");
    s = step(s, { type: "rez_ice", cardId: "ice-wall-1" });
    s = walkUntil(s, (x) => x.run?.phase === "encounter_ice");
    expectRefused(s, { type: "jack_out" });
  });

  it("G6-4 control: after passing the unrezzed Ice Wall the Runner may jack out (CR 6.9.4c)", () => {
    let s = hqRun();
    s = walkUntil(s, (x) => listed(x, { type: "jack_out" }));
    expect(s.run?.phase).toBe("movement");
    s = step(s, { type: "jack_out" });
    expect(s.run).toBeNull();
  });
});

/** Answer the open choice with the one option whose label contains `part`. */
function chooseLabel(
  s: GameState,
  part: string,
  seen?: GameEvent[],
): GameState {
  const options = (s.pendingChoice?.options ?? []).filter((o) =>
    String(o.label).includes(part),
  );
  if (options.length !== 1) {
    throw new Error(
      `chooseLabel "${part}": ${options.length} matches in ${(s.pendingChoice?.options ?? []).map((o) => o.label).join(" | ")} at ${s.timingKey}`,
    );
  }
  return step(s, { type: "choose_option", optionId: options[0]!.id }, seen);
}

describe("TL-rulings G6: an ability that changes the attacked server (CR 6.1.2b, 6.1.2d)", () => {
  it("G6-5: Sneakdoor Beta's run on iceless Archives becomes a successful run on HQ: Gabriel Santiago gains 2 first, then Off the Grid is trashed, and the Runner breaches HQ, not Archives (CR 6.1.2b, 6.1.2d, 9.2.8b)", () => {
    let s = newGame({
      hq: ["off-the-grid"],
      grip: ["sneakdoor-beta"],
      runnerIdentity: "gabriel-santiago-consummate-professional",
    });
    // The Corp's 10 credits are set directly so it can rez Off the Grid:
    // how it got them is not what the test is about.
    s.corp.credits = 10;
    s = corpInstall(s, "off-the-grid-1", "new");
    const remote = serverOf(s, "off-the-grid-1");
    s = rez(s, "off-the-grid-1");
    s = endTurn(s);
    s = runnerInstall(s, "sneakdoor-beta-1");
    s = act(s, {
      type: "use_paid_ability",
      cardId: "sneakdoor-beta-1",
      abilityId: "sneakdoor-run",
      serverId: "archives",
    });
    expect(s.run?.attackedServerId).toBe("archives");
    const seen: GameEvent[] = [];
    s = walkUntil(s, (x) => !!x.pendingChoice, seen);
    expect(getPublicView(s, "runner").run?.attackedServerId).toBe("hq");
    // The Runner, the active player, resolves Gabriel Santiago first
    // (CR 9.2.8b); Off the Grid is still installed when it has.
    const before = snapshot(s);
    s = chooseLabel(s, "Gabriel Santiago", seen);
    expectStateDelta(before, s, { "runner.credits": 2 });
    expect(s.cards["off-the-grid-1"]!.zone).toBe(`server:${remote}:root`);
    // Then Off the Grid's ability resolves, and the Runner breaches HQ.
    s = walkUntil(
      s,
      (x) => listed(x, { type: "access_card", cardId: "hq:random-card" }),
      seen,
    );
    expect(s.corp.discardPile).toContain("off-the-grid-1");
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).toContain(
      "off-the-grid-1",
    );
    expect(
      seen.filter((e) => e.kind === "breach_server").map((e) => e.server),
    ).toEqual(["hq"]);
    // Off the Grid, faceup in Archives, is not offered: Archives is not breached.
    expect(listed(s, { type: "access_card", cardId: "off-the-grid-1" })).toBe(
      false,
    );
  });
});

describe("TL-rulings G6: Maintenance Access changes the attacked server to HQ and approaches HQ (CR 6.1.2b, 6.1.2d)", () => {
  /**
   * Corp turn 1: Ice Wall protecting Archives, Enigma protecting HQ, and
   * Manegarm Skunkworks in the root of HQ, rezzed. Runner turn 1 runs HQ and
   * the Corp rezzes Enigma, which ends the run. Corp turn 2 passes. Returns
   * the state at the Runner's turn 2 action, with Corroder in the grip.
   */
  function board(): GameState {
    let s = newGame({
      hq: ["ice-wall", "enigma", "manegarm-skunkworks"],
      grip: ["corroder", "maintenance-access"],
    });
    // The Corp's 10 credits are set directly so it can pay every rez cost:
    // how it got them is not what the test is about.
    s.corp.credits = 10;
    s = corpInstall(s, "ice-wall-1", { ice: "archives" });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "manegarm-skunkworks-1", { root: "hq" });
    s = rez(s, "manegarm-skunkworks-1");
    s = endTurn(s);
    s = run(s, "hq");
    s = corpPriorityIn(s, "run.approachPaw");
    s = step(s, { type: "rez_ice", cardId: "enigma-1" });
    s = endTurn(s);
    s = endTurn(s);
    // The Runner's 10 credits are set directly so it can pay Corroder,
    // its break and Manegarm's 5: how it got them is not what the test is
    // about.
    s.runner.credits = 10;
    return runnerInstall(s, "corroder-1");
  }

  // TL-rulings finding (cut C, CR 6.1.2d): Maintenance Access does not replace the approach to Archives: the Runner approaches Archives, the attacked server stays Archives, Manegarm Skunkworks never triggers and Archives is breached. Run flow (area 14) is closed, so it goes to cut C.
  it.skip("G6-6: after breaking Ice Wall on Archives, Manegarm Skunkworks triggers on the approach to HQ and HQ's Enigma is never approached (CR 6.1.2d) (filed, cut C)", () => {
    let s = board();
    s = act(s, {
      type: "play_event",
      cardId: "maintenance-access-1",
      serverId: "archives",
    });
    const seen: GameEvent[] = [];
    s = corpPriorityIn(s, "run.approachPaw");
    s = step(s, { type: "rez_ice", cardId: "ice-wall-1" }, seen);
    s = walkUntil(
      s,
      (x) =>
        listed(x, {
          type: "break_subroutine",
          breakerId: "corroder-1",
          subIndex: 0,
        } as Action),
      seen,
    );
    s = step(
      s,
      { type: "break_subroutine", breakerId: "corroder-1", subIndex: 0 },
      seen,
    );
    s = walkUntil(s, (x) => !!x.pendingChoice, seen);
    // The approach to Archives was replaced: the Runner approached HQ.
    expect(getPublicView(s, "runner").run?.attackedServerId).toBe("hq");
    expect(
      seen.filter((e) => e.kind === "approach_server").map((e) => e.server),
    ).toEqual(["hq"]);
    // Manegarm Skunkworks asks: spend [click][click] or pay 5, or the run ends.
    const clicks = s.runner.clicks;
    const before = snapshot(s);
    s = chooseLabel(s, "5", seen);
    expectStateDelta(before, s, { "runner.credits": -5 });
    s = walkUntil(
      s,
      (x) => listed(x, { type: "access_card", cardId: "hq:random-card" }),
      seen,
    );
    expect(s.runner.clicks).toBe(clicks);
    expect(
      seen.filter((e) => e.kind === "approach_server").map((e) => e.server),
    ).toEqual(["hq"]);
    expect(
      seen
        .filter((e) => e.kind === "approach_ice" || e.kind === "encounter_ice")
        .map((e) => e.ice),
    ).not.toContain("enigma-1");
    expect(
      seen.filter((e) => e.kind === "breach_server").map((e) => e.server),
    ).toEqual(["hq"]);
  });
});

describe("TL-rulings G6: a cost to run is paid as the server is announced, before the bad publicity fund is filled (CR 6.3.2b, 6.3.3)", () => {
  /** Earth Station: SEA Headquarters at the Runner's turn 1 action. */
  function earthStation(): GameState {
    let s = newGame({ corpIdentity: "earth-station-sea-headquarters" });
    s = toRunnerAction(endTurn(s));
    // The Corp's 2 bad publicity and the Runner's 0 credits are set
    // directly: how they got there is not what the test is about.
    s.corp.badPublicity = 2;
    s.runner.credits = 0;
    return s;
  }

  it("G6-7: with 0 credits the Runner cannot run HQ under Earth Station's 1-credit cost, though the Corp has 2 bad publicity (CR 6.3.2b, 6.3.3, 1.16.1)", () => {
    expectRefused(earthStation(), { type: "basic_run", serverId: "hq" });
  });

  it("G6-7 control: with 0 credits the Runner can run R&D, which has no additional cost (CR 6.3.2b)", () => {
    const s = earthStation();
    expect(listed(s, { type: "basic_run", serverId: "rd" })).toBe(true);
    expect(run(s, "rd").run?.attackedServerId).toBe("rd");
  });
});

describe("TL-rulings G6: an ability that meets its condition as the run begins can use the bad publicity fund (CR 6.3.4, 6.9.1c, 10.6.2)", () => {
  // TL-rulings finding (area 15, CR 10.6.2, 6.9.1b, 6.9.1c): with 2 credits in the pool and 2 in the bad publicity fund, SYNC Rerouting tags the Runner as the run begins without offering to pay 4; the fund is not counted toward the cost.
  it.skip("G6-8: SYNC Rerouting, 2 bad publicity, the Runner with 2 credits runs HQ: paying 4 is offered, and taking it spends the 2 in the pool and the 2 in the fund, with no tag (CR 6.9.1b, 6.9.1c, 10.6.2) (filed, area 15)", () => {
    let s = newGame({ hq: ["sync-rerouting"] });
    s = play(s, "sync-rerouting-1");
    s = toRunnerAction(endTurn(s));
    expect(s.corp.discardPile).not.toContain("sync-rerouting-1");
    // The Corp's 2 bad publicity and the Runner's 2 credits are set
    // directly: how they got there is not what the test is about.
    s.corp.badPublicity = 2;
    s.runner.credits = 2;
    s = run(s, "hq");
    s = walkUntil(s, (x) => !!x.pendingChoice);
    // SYNC Rerouting asks before anything else: the Runner, with 2 in the
    // pool and 2 in the fund, can pay 4.
    expect(
      s.runner.tags,
      "the Runner was tagged without being offered to pay 4",
    ).toBe(0);
    expect(getPublicView(s, "runner").badPublicityFund).toBe(2);
    const before = snapshot(s);
    s = chooseLabel(s, "4");
    expectStateDelta(before, s, { "runner.credits": -2 });
    expect(s.runner.tags).toBe(0);
    expect(getPublicView(s, "runner").badPublicityFund).toBe(0);
    expect(getPublicView(s, "corp").opponent.credits).toBe(0);
  });
});

describe("TL-rulings G6: SYNC Rerouting control", () => {
  it("G6-8 control: SYNC Rerouting, no bad publicity, the Runner with 4 credits runs HQ: paying 4 is offered, and taking it spends 4 with no tag (CR 6.9.1c)", () => {
    let s = newGame({ hq: ["sync-rerouting"] });
    s = play(s, "sync-rerouting-1");
    s = toRunnerAction(endTurn(s));
    // The Runner's 4 credits are set directly: how they got there is not
    // what the test is about.
    s.runner.credits = 4;
    s = run(s, "hq");
    s = walkUntil(s, (x) => !!x.pendingChoice);
    expect(s.runner.tags).toBe(0);
    const before = snapshot(s);
    s = chooseLabel(s, "4");
    expectStateDelta(before, s, { "runner.credits": -4 });
    expect(s.runner.tags).toBe(0);
  });
});

describe("TL-rulings G6: a reaction window on the approach closes when the run ends (CR 6.4.2, 9.2.8f, 9.2.8b)", () => {
  /**
   * Corp turn 1: Ice Wall protecting HQ, unrezzed, and Midori in the root of
   * HQ, rezzed; Enigma stays in HQ. Runner turn 1 installs Snitch and runs
   * HQ, to the first choice on the approach to Ice Wall.
   */
  function snitchApproach(): GameState {
    let s = newGame({ hq: ["ice-wall", "midori", "enigma"], grip: ["snitch"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "midori-1", { root: "hq" });
    s = rez(s, "midori-1");
    s = endTurn(s);
    s = runnerInstall(s, "snitch-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    return walkUntil(s, (x) => !!x.pendingChoice);
  }

  it("G6-9 control: the Runner declines Snitch; Midori is offered on the approach to Ice Wall (CR 6.4.2, 9.2.8b)", () => {
    let s = snitchApproach();
    s = chooseLabel(s, "Decline");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain("enigma-1");
  });

  // TL-rulings finding (cut C, CR 9.2.8f, 6.4.2): after the Runner jacks out with Snitch, Midori's pending approach ability is still offered to the Corp (swap Ice Wall with Enigma); the approach has ended, so it should lose its pending status.
  it.skip("G6-9: the Runner resolves Snitch first, exposes Ice Wall and jacks out; Midori is never offered and nothing is swapped, and both seats saw Ice Wall revealed (CR 6.4.2, 9.2.8f, 1.21.4) (filed, cut C)", () => {
    let s = snitchApproach();
    // The Runner, the active player, resolves Snitch first (CR 9.2.8b).
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = chooseLabel(s, "Expose");
    // Snitch: "You may then jack out." The Runner does.
    s = chooseLabel(s, "Jack out");
    for (const seat of ["runner", "corp"] as const) {
      expect(
        getPublicView(s, seat).reveals.flatMap((r) =>
          r.cards.map((c) => c.title),
        ),
        `${seat} saw Ice Wall exposed`,
      ).toContain("Ice Wall");
    }
    expect(
      s.pendingChoice?.options.map((o) => o.label) ?? [],
      "a choice opened after the Runner jacked out",
    ).toEqual([]);
    expect(s.run).toBeNull();
    expect(s.servers.hq.ice).toEqual(["ice-wall-1"]);
    expect(s.corp.hand).toContain("enigma-1");
    expect(s.cards["midori-1"]!.zone).toBe("server:hq:root");
  });
});

describe('TL-rulings G6: an encounter "after an approach" only follows an approach in the run\'s standard order (CR 6.1.3e)', () => {
  // TL-rulings finding (cut C, CR 6.1.3a, 6.2.8): after Formicary is rezzed and moved to HQ and the Runner is moved to it, the Runner never encounters it ("The Runner moves to this ice and encounters it"); the run goes on to success. Nasir's 6.1.3e question cannot be reached until the encounter happens.
  it.skip("G6-10: Nasir Meidan runs iceless HQ; Formicary is rezzed on the server approach, moves to HQ and is encountered; Nasir does not trigger and the Runner keeps 5 credits (CR 6.1.3e) (filed, cut C)", () => {
    let s = newGame({
      hq: ["formicary"],
      runnerIdentity: "nasir-meidan-cyber-explorer",
    });
    s = corpInstall(s, "formicary-1", { ice: "rd" });
    s = toRunnerAction(endTurn(s));
    // The Runner's 5 credits are set directly: how they got there is not
    // what the test is about.
    s.runner.credits = 5;
    const seen: GameEvent[] = [];
    s = run(s, "hq");
    const usesFormicary = (x: GameState) =>
      legalActions(x).find(
        (a) => a.type === "use_paid_ability" && a.cardId === "formicary-1",
      );
    s = walkUntil(
      s,
      (x) => x.timingKey === "run.approachServerPaw" && !!usesFormicary(x),
      seen,
    );
    // The Corp uses Formicary's ability as the Runner approaches HQ.
    s = step(s, usesFormicary(s)!, seen);
    s = walkUntil(
      s,
      (x) => x.run?.phase === "encounter_ice" || !!x.pendingChoice,
      seen,
    );
    expect(s.servers.hq.ice).toEqual(["formicary-1"]);
    // Formicary: "The Runner moves to this ice and encounters it."
    expect(
      seen.filter((e) => e.kind === "encounter_ice").map((e) => e.ice),
      "the Runner did not encounter Formicary",
    ).toEqual(["formicary-1"]);
    expect(s.runner.credits).toBe(5);
    expect(getPublicView(s, "corp").opponent.credits).toBe(5);
  });
});

describe("TL-rulings G6: Nasir Meidan control", () => {
  it("G6-10 control: Nasir Meidan runs R&D; Formicary is rezzed as the Runner approaches it and encountered; the Runner loses 5 and gains 2 (Nasir's printed text, CR 6.9.2b)", () => {
    let s = newGame({
      hq: ["formicary"],
      runnerIdentity: "nasir-meidan-cyber-explorer",
    });
    s = corpInstall(s, "formicary-1", { ice: "rd" });
    s = toRunnerAction(endTurn(s));
    // The Runner's 5 credits are set directly: how they got there is not
    // what the test is about.
    s.runner.credits = 5;
    s = run(s, "rd");
    s = corpPriorityIn(s, "run.approachPaw");
    s = step(s, { type: "rez_ice", cardId: "formicary-1" });
    s = walkUntil(
      s,
      (x) => x.run?.phase === "encounter_ice" || !!x.pendingChoice,
    );
    expect(s.runner.credits).toBe(2);
    expect(getPublicView(s, "corp").opponent.credits).toBe(2);
  });
});

/**
 * Rez Tributary on its first approach: the Runner runs `server`, passes the
 * ice outside Tributary unrezzed, and the Corp rezzes Tributary when the
 * Runner approaches it. Every choice on the way takes its first option
 * (`settle`); the run plays on to the Runner's next action.
 */
function rezTributaryOnApproach(s: GameState, server: ServerId): GameState {
  s = run(s, server);
  s = walkUntil(s, (x) =>
    listed(x, { type: "rez_ice", cardId: "tributary-1" }),
  );
  s = step(s, { type: "rez_ice", cardId: "tributary-1" });
  s = settle(s);
  expect(s.cards["tributary-1"]!.rezzed).toBe(true);
  return s;
}

describe("TL-rulings G6: ice moved before the Runner's position is set is approached and encountered (CR 6.3.5, 6.9.1c, 6.9.1d)", () => {
  it("G6-11: the Runner runs iceless Archives and the Corp moves the rezzed Tributary there as the run begins; the Runner approaches Tributary, then encounters it (CR 6.3.5, 6.9.1d, 6.9.2c)", () => {
    let s = newGame({ hq: ["tributary"] });
    // The Corp's 10 credits are set directly so it can rez Tributary: how
    // it got them is not what the test is about.
    s.corp.credits = 10;
    s = corpInstall(s, "tributary-1", { ice: "rd" });
    s = toRunnerAction(endTurn(s));
    s = rezTributaryOnApproach(s, "rd");
    s = toRunnerAction(endTurn(endTurn(s)));
    const seen: GameEvent[] = [];
    s = run(s, "archives");
    s = walkUntil(s, (x) => !!x.pendingChoice, seen);
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = chooseLabel(s, "Move", seen);
    expect(s.servers.archives.ice).toEqual(["tributary-1"]);
    s = walkUntil(
      s,
      (x) => x.run?.phase === "encounter_ice" || !!x.pendingChoice,
      seen,
    );
    const view = getPublicView(s, "runner").run;
    expect(view?.attackedServerId).toBe("archives");
    expect(view?.phase).toBe("encounter_ice");
    expect(view?.position).toBe(0);
    expect(
      seen
        .filter(
          (e) =>
            e.kind === "approach_ice" ||
            e.kind === "encounter_ice" ||
            e.kind === "approach_server",
        )
        .map((e) => `${e.kind} ${"ice" in e ? e.ice : e.server}`),
    ).toEqual(["approach_ice tributary-1", "encounter_ice tributary-1"]);
  });
});

describe("TL-rulings G6: a pending ability of ice derezzed in the same reaction window is lost (CR 9.6.10, 9.2.8b)", () => {
  /**
   * Corp turn 1: Tributary, then Ice Wall protecting HQ (Ice Wall
   * outermost). Runner turn 1 runs HQ, passes Ice Wall unrezzed, and the
   * Corp rezzes Tributary on its approach. Returns the Runner's turn 2
   * action, with Window of Opportunity in the grip.
   */
  function board(): GameState {
    let s = newGame({
      hq: ["tributary", "ice-wall"],
      grip: ["window-of-opportunity"],
    });
    // The Corp's 10 credits are set directly so it can rez Tributary: how
    // it got them is not what the test is about.
    s.corp.credits = 10;
    s = corpInstall(s, "tributary-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    s = rezTributaryOnApproach(s, "hq");
    s = toRunnerAction(endTurn(endTurn(s)));
    expect(s.servers.hq.ice).toEqual(["ice-wall-1", "tributary-1"]);
    return s;
  }

  // TL-rulings finding (cut C, CR 9.6.10, 9.2.8b): after Window of Opportunity derezzes Tributary as the run begins, the Corp is still offered Tributary's move; the derezzed ice's pending ability should be lost.
  it.skip("G6-12: Window of Opportunity on HQ derezzes Tributary as the run begins; Tributary's move is not offered, the ice order is unchanged and Tributary stays unrezzed (CR 9.6.10, 9.2.8b) (filed, cut C)", () => {
    let s = board();
    s = act(s, {
      type: "play_event",
      cardId: "window-of-opportunity-1",
      serverId: "hq",
    });
    // "You may install 1 program or piece of hardware": the Runner declines.
    if (s.pendingChoice && !s.run) s = chooseLabel(s, "Decline");
    const corpChoices: string[] = [];
    for (let i = 0; i < 6 && s.run; i++) {
      s = walkUntil(
        s,
        (x) => !!x.pendingChoice || x.run?.phase === "approach_ice",
      );
      if (!s.pendingChoice) break;
      if (s.pendingChoice.chooser === "corp") {
        corpChoices.push(
          ...s.pendingChoice.options.map((o) => String(o.label)),
        );
        break;
      }
      // The Runner derezzes Tributary with Window of Opportunity.
      const tributary = s.pendingChoice.options.find(
        (o) =>
          o.id.includes("tributary-1") || /Tributary/.test(String(o.label)),
      );
      s = tributary
        ? step(s, { type: "choose_option", optionId: tributary.id })
        : chooseLabel(s, "Window of Opportunity");
    }
    expect(
      corpChoices,
      "the Corp was offered a choice as the run began",
    ).toEqual([]);
    expect(s.servers.hq.ice).toEqual(["ice-wall-1", "tributary-1"]);
    expect(s.cards["tributary-1"]!.rezzed).toBe(false);
    expect(
      getPublicView(s, "runner").servers.find((v) => v.id === "hq")!.ice[1]!
        .rezzed,
    ).toBe(false);
    expect(s.run?.phase).toBe("approach_ice");
    expect(s.run?.position).toBe(0);
  });

  it("G6-12 control: a basic run on HQ; the Corp is offered Tributary's move as the run begins (Tributary's printed text, CR 9.2.8b)", () => {
    let s = run(board(), "hq");
    s = walkUntil(s, (x) => !!x.pendingChoice);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.sourceId).toBe("tributary-1");
    expect(s.cards["tributary-1"]!.rezzed).toBe(true);
  });
});

describe("TL-rulings G6: Code Replicator's second approach is a new approach and encounter (CR 6.1.3b, 6.1.3e)", () => {
  // TL-rulings finding (area 11, CR 6.1.3e, 6.5): Virtual Service Agent gives a tag on the first pass though the Runner broke its printed subroutine with Gordian Blade, a decoder, during that encounter (no Code Replicator needed for it). Breaking is area 11 (CR 6.5).
  it.skip("G6-13: the Runner breaks Virtual Service Agent with Gordian Blade and passes it: no tag; Code Replicator sends the Runner back, the subroutine fires and the Runner passes again: 1 tag and 1 credit lost (CR 6.1.3b, 6.1.3e) (filed, area 11)", () => {
    let s = newGame({
      hq: ["virtual-service-agent", "code-replicator"],
      grip: ["gordian-blade"],
    });
    // The Corp's 10 credits are set directly so it can pay both rez costs:
    // how it got them is not what the test is about.
    s.corp.credits = 10;
    s = corpInstall(s, "virtual-service-agent-1", { ice: "hq" });
    s = corpInstall(s, "code-replicator-1", { root: "hq" });
    s = rez(s, "code-replicator-1");
    s = toRunnerAction(endTurn(s));
    // The Runner's 10 credits are set directly so it can install Gordian
    // Blade and still pay its break and VSA's subroutine: how it got them
    // is not what the test is about.
    s.runner.credits = 10;
    s = runnerInstall(s, "gordian-blade-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = corpPriorityIn(s, "run.approachPaw");
    s = step(s, { type: "rez_ice", cardId: "virtual-service-agent-1" });
    const breakSub: Action = {
      type: "break_subroutine",
      breakerId: "gordian-blade-1",
      subIndex: 0,
    };
    s = walkUntil(s, (x) => listed(x, breakSub));
    const beforeBreak = snapshot(s);
    s = step(s, breakSub);
    // Gordian Blade's break costs 1.
    expectStateDelta(beforeBreak, s, { "runner.credits": -1 });
    // The first pass: Code Replicator asks the Corp.
    s = walkUntil(s, (x) => !!x.pendingChoice);
    expect(s.pendingChoice?.chooser).toBe("corp");
    // The Corp resolves VSA's pass ability first (the Runner broke its
    // subroutine with a decoder: no tag), then Code Replicator's.
    // The subroutine was broken: the Runner did not lose a credit to it.
    expect(s.runner.credits).toBe(beforeBreak.runner.credits - 1);
    s = chooseLabel(s, "Virtual Service Agent");
    expect(s.runner.tags, "a tag after the first pass").toBe(0);
    s = walkUntil(s, (x) => !!x.pendingChoice);
    if (s.pendingChoice?.options.some((o) => o.label === "Code Replicator")) {
      s = chooseLabel(s, "Code Replicator");
    }
    s = chooseLabel(s, "Trash Code Replicator");
    // Code Replicator: "They may jack out." The Runner goes on.
    const seen: GameEvent[] = [];
    if (s.pendingChoice) s = chooseLabel(s, "Continue", seen);
    expect(s.cards["code-replicator-1"]!.zone).toBe("corp:archives");
    const before = snapshot(s);
    s = walkUntil(
      s,
      (x) => !!x.pendingChoice || x.run?.phase === "movement",
      seen,
    );
    expect(
      seen.filter((e) => e.kind === "encounter_ice").map((e) => e.ice),
    ).toEqual(["virtual-service-agent-1"]);
    s = walkUntil(
      s,
      (x) => !!x.pendingChoice || x.run?.position === null,
      seen,
    );
    expectStateDelta(before, s, { "runner.tags": 1, "runner.credits": -1 });
    expect(getPublicView(s, "corp").opponent.tags).toBe(1);
  });
});
