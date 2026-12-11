/**
 * TL-backfill-6: an ability that moves the Runner during a run (CR 6.2.8).
 * Written from the CR and the printed text only.
 *
 * - CR 6.2.8a: "If an ability instructs the Runner to move to a piece of ice
 *   in a different position, the Runner's position becomes the position
 *   corresponding to that ice, and the server that ice protects becomes the
 *   attacked server. The current timing step becomes step 6.9.2, the
 *   Approach Ice Phase, or step 6.9.3, the Encounter Ice Phase, according to
 *   whether the Runner was directed to approach or encounter the ice."
 * - CR 6.2.8b: "If an ability instructs the Runner to move to "the outermost
 *   position" of a server, that server becomes the attacked server. If there
 *   is any ice protecting that server, the Runner's position becomes the
 *   position of the outermost such piece of ice, and the current timing step
 *   becomes step 6.9.2, the Approach Ice Phase. If there is no ice, the
 *   Runner ceases to have a position, and the current timing step becomes
 *   step 6.9.4, the Movement Phase."
 * - CR 6.1.3d: "Any time the current timing step of the run is moved to a
 *   different phase of the run ... no more steps in the previously-active
 *   phase are carried out."
 * - CR 6.2.8c: "If an ability instructs the Runner to move to a position
 *   during the Success Phase, during the Run Ends Phase, or while there is no
 *   run in progress, instead the Runner does nothing." CR 6.2.5d, example:
 *   "The Corp uses Ganked! to force the Runner to encounter Cell Portal in
 *   the middle of breaching a server. Since the run is already successful,
 *   resolving Cell Portal's subroutine will have no meaningful effect except
 *   to derez Cell Portal."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameEvent, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

interface Walked {
  state: GameState;
  events: GameEvent[];
}

/**
 * Walk the run on with legal actions, collecting each step's events, until
 * `stop` holds. Every priority window is passed and the Runner does not jack
 * out at the jack-out step. An open choice is answered with the option whose
 * id `answer` returns; a choice it does not answer throws. (Local: no shared
 * helper walks a run past a card's choice while keeping its events.)
 */
function walk(
  s: GameState,
  stop: (s: GameState) => boolean,
  answer: (ids: string[]) => string | undefined = () => undefined,
  prefer: (legal: readonly Action[]) => Action | undefined = () => undefined,
): Walked {
  const events: GameEvent[] = [];
  for (let i = 0; i < 200; i++) {
    if (stop(s)) return { state: s, events };
    let action: Action | undefined;
    if (s.pendingChoice) {
      const ids = s.pendingChoice.options.map((o) => o.id);
      const id = answer(ids);
      if (!id) {
        throw new Error(`walk: unanswered choice at ${s.timingKey}: ${ids}`);
      }
      action = { type: "choose_option", optionId: id };
    } else {
      const legal = legalActions(s);
      action =
        prefer(legal) ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "finish_access") ??
        legal.find((a) => a.type === "finish_breach") ??
        legal.find((a) => a.type === "pass_window");
      if (!action) {
        throw new Error(`walk: no passive step at ${s.timingKey}`);
      }
    }
    const result = applyAction(s, action);
    if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
    events.push(...result.events);
    s = result.state;
  }
  throw new Error("walk: stop not reached");
}

const ended = (s: GameState) => s.run === null;

/** The option whose id names `part`. */
const named = (part: string) => (ids: string[]) =>
  ids.find((id) => id.includes(part));

/** The Runner declines the printed "They may jack out" and goes on. */
const keepRunning = (ids: string[]) =>
  ids.find((id) => id === "continue") ?? ids.find((id) => id === "accept");

function runView(s: GameState) {
  const run = engineIdView(s, "runner").run;
  if (!run) throw new Error("no run in progress");
  return run;
}

function iceRezzed(s: GameState, iceId: string): boolean | undefined {
  for (const server of engineIdView(s, "corp").servers) {
    const ice = server.ice.find((i) => i.id === iceId);
    if (ice) return ice.rezzed;
  }
  return undefined;
}

const passed = (events: GameEvent[], ice: string) =>
  events.some((e) => e.kind === "pass_ice" && e.ice === ice);
const approached = (events: GameEvent[], ice: string) =>
  events.some((e) => e.kind === "approach_ice" && e.ice === ice);

describe("An ability that moves the Runner during an encounter ends the encounter: the Runner does not pass that ice (CR 6.2.8b, 6.1.3d)", () => {
  it("Cell Portal moves the Runner to the outermost ice of the attacked server, which they approach; they do not pass Cell Portal (CR 6.2.8b)", () => {
    let s = newGame({ hq: ["cell-portal", "ice-wall"] });
    // Credits to rez Cell Portal: how the Corp got them is not under test.
    s.corp.credits = 20;
    // Cell Portal first, so Ice Wall is the outermost ice of HQ.
    s = corpInstall(s, "cell-portal-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s = startRun(s, "hq", "encounter_ice", 1, { rez: ["cell-portal-1"] });

    // Nothing is broken: the subroutine resolves. "They may jack out": no.
    const after = walk(
      s,
      (x) => x.run?.phase === "approach_ice" || ended(x),
      keepRunning,
    );

    const run = runView(after.state);
    expect(run.attackedServerId).toBe("hq");
    expect(run.position).toBe(0);
    expect(run.phase).toBe("approach_ice");
    expect(run.encounter).toBeNull();
    expect(approached(after.events, "ice-wall-1")).toBe(true);
    expect(passed(after.events, "cell-portal-1")).toBe(false);
    // "Derez this ice."
    expect(iceRezzed(after.state, "cell-portal-1")).toBe(false);
  });

  it("Susanoo-no-Mikoto on HQ moves the Runner to the outermost ice of Archives, which they approach; they do not pass Susanoo-no-Mikoto (CR 6.2.8b)", () => {
    let s = newGame({ hq: ["susanoo-no-mikoto", "enigma", "ice-wall"] });
    // Credits to rez Susanoo-no-Mikoto: not under test.
    s.corp.credits = 30;
    s = corpInstall(s, "susanoo-no-mikoto-1", { ice: "hq" });
    // Enigma first, so Ice Wall is the outermost ice of Archives.
    s = corpInstall(s, "enigma-1", { ice: "archives" });
    s = corpInstall(s, "ice-wall-1", { ice: "archives" });
    s = startRun(s, "hq", "encounter_ice", 0, {
      rez: ["susanoo-no-mikoto-1"],
    });

    const after = walk(
      s,
      (x) => x.run?.phase === "approach_ice" || ended(x),
      keepRunning,
    );

    const run = runView(after.state);
    expect(run.attackedServerId).toBe("archives");
    expect(run.position).toBe(0);
    expect(run.phase).toBe("approach_ice");
    expect(approached(after.events, "ice-wall-1")).toBe(true);
    expect(approached(after.events, "enigma-1")).toBe(false);
    expect(passed(after.events, "susanoo-no-mikoto-1")).toBe(false);
  });

  it("(control) Susanoo-no-Mikoto on Archives moves nothing, since the attacked server is Archives: the Runner passes it (CR 6.9.4a)", () => {
    let s = newGame({ hq: ["susanoo-no-mikoto"] });
    // Credits to rez Susanoo-no-Mikoto: not under test.
    s.corp.credits = 30;
    s = corpInstall(s, "susanoo-no-mikoto-1", { ice: "archives" });
    s = startRun(s, "archives", "encounter_ice", 0, {
      rez: ["susanoo-no-mikoto-1"],
    });

    const after = walk(
      s,
      (x) => x.run?.phase === "movement" || ended(x),
      keepRunning,
    );

    expect(passed(after.events, "susanoo-no-mikoto-1")).toBe(true);
    expect(runView(after.state).attackedServerId).toBe("archives");
  });

  it("Proprionegation used while the Runner encounters Ice Wall on HQ: Ice Wall's subroutine does not resolve, and the run goes on at Archives, which has no ice, to a successful run there (CR 6.2.8b, 6.1.3d)", () => {
    let s = newGame({ hq: ["proprionegation", "ice-wall"] });
    // Credits to advance and rez: not under test.
    s.corp.credits = 20;
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = installAndScore(s, "proprionegation-1");
    // The Corp identity's own score ability, not under test.
    s = act(s, { type: "choose_option", optionId: "decline" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });

    const used = walk(
      s,
      (x) => x.run?.attackedServerId === "archives" || ended(x),
      () => undefined,
      (legal) =>
        legal.find(
          (a) =>
            a.type === "use_paid_ability" && a.cardId === "proprionegation-1",
        ),
    );
    const run = runView(used.state);
    expect(run.attackedServerId).toBe("archives");
    expect(run.position).toBeNull();

    const rest = walk(used.state, ended, named("breach"));
    const events = [...used.events, ...rest.events];
    expect(passed(events, "ice-wall-1")).toBe(false);
    expect(
      events.some(
        (e) => e.kind === "approach_server" && e.server === "archives",
      ),
    ).toBe(true);
    expect(events.filter((e) => e.kind === "end_run")).toEqual([
      { kind: "end_run", server: "archives", outcome: "successful" },
    ]);
  });

  it("(control) Without Proprionegation, Ice Wall's subroutine ends the run on HQ (CR 6.9.3c)", () => {
    let s = newGame({ hq: ["proprionegation", "ice-wall"] });
    // Credits to advance and rez: not under test.
    s.corp.credits = 20;
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = installAndScore(s, "proprionegation-1");
    s = act(s, { type: "choose_option", optionId: "decline" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });

    const after = walk(s, ended);

    expect(after.events.filter((e) => e.kind === "end_run")).toEqual([
      { kind: "end_run", server: "hq", outcome: "unsuccessful" },
    ]);
  });
});

describe("Slipstream moves the Runner to a piece of ice and they approach it, so the Corp may rez it before any encounter (CR 6.2.8a, 6.9.2b)", () => {
  it("after passing rezzed ice on HQ, the Runner moves to Ice Wall protecting R&D in the same position and approaches it, with the Corp's rez window open", () => {
    let s = newGame({
      hq: ["universal-connectivity-fee", "ice-wall"],
      grip: ["slipstream"],
    });
    // Credits to rez: not under test.
    s.corp.credits = 30;
    s = corpInstall(s, "universal-connectivity-fee-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "slipstream-1");
    s = startRun(s, "hq", "encounter_ice", 0, {
      rez: ["universal-connectivity-fee-1"],
    });

    // Pass Universal Connectivity Fee (its subroutine resolves); trash
    // Slipstream, choose Ice Wall, do not jack out. Stop once the Runner
    // is at R&D, before any rez.
    const moved = walk(
      s,
      (x) => (x.run?.attackedServerId === "rd" && !x.pendingChoice) || ended(x),
      (ids) => named("ice-wall-1")(ids) ?? keepRunning(ids),
    );
    let run = runView(moved.state);
    expect(run.attackedServerId).toBe("rd");
    expect(run.position).toBe(0);

    // Play on to the point where the Corp may rez Ice Wall, without
    // passing it by.
    const window = walk(
      moved.state,
      (x) =>
        ended(x) ||
        x.run?.phase !== "approach_ice" ||
        legalActions(x).some(
          (a) => a.type === "rez_ice" && a.cardId === "ice-wall-1",
        ),
    );
    run = runView(window.state);
    expect(run.phase).toBe("approach_ice");
    expect(run.attackedServerId).toBe("rd");
    expect(approached([...moved.events, ...window.events], "ice-wall-1")).toBe(
      true,
    );
    expect(
      [...moved.events, ...window.events].some(
        (e) => e.kind === "encounter_ice" && e.ice === "ice-wall-1",
      ),
    ).toBe(false);
    expect(
      legalActions(window.state).some(
        (a) => a.type === "rez_ice" && a.cardId === "ice-wall-1",
      ),
    ).toBe(true);

    // Rezzed at that approach, it is then encountered (CR 6.9.2c).
    const rezzed = rez(window.state, "ice-wall-1");
    const after = walk(
      rezzed,
      (x) => x.run?.phase === "encounter_ice" || ended(x),
    );
    expect(
      after.events.some(
        (e) => e.kind === "encounter_ice" && e.ice === "ice-wall-1",
      ),
    ).toBe(true);
  });
});

describe("A move during the Success Phase does nothing (CR 6.2.8c, 6.2.5d)", () => {
  it("Cell Portal encountered through Ganked! during the breach does not move the Runner: the run stays successful on its server and Cell Portal is derezzed", () => {
    let s = newGame({ hq: ["ganked", "cell-portal"], grip: ["gordian-blade"] });
    // Credits to rez and to break: not under test.
    s.corp.credits = 20;
    s = corpInstall(s, "ganked-1", "new");
    const remote = serverOf(s, "ganked-1");
    s = rez(s, "ganked-1");
    s = corpInstall(s, "cell-portal-1", { ice: remote });
    s = toRunnerAction(s);
    s.runner.credits = 30;
    s = runnerInstall(s, "gordian-blade-1");
    s = startRun(s, remote, "encounter_ice", 0, { rez: ["cell-portal-1"] });

    // Gordian Blade: +1 strength five times (2 to 7), then break the
    // subroutine, so the Runner gets past Cell Portal to the breach.
    for (let i = 0; i < 5; i++) {
      s = act(s, {
        type: "use_paid_ability",
        cardId: "gordian-blade-1",
        abilityId: "gordian-pump",
      });
    }
    s = act(s, {
      type: "break_subroutine",
      breakerId: "gordian-blade-1",
      subIndex: 0,
    });

    // Play to the access of Ganked!, where the Corp may trash it.
    const atGanked = walk(s, (x) => !!x.pendingChoice || ended(x));
    expect(atGanked.state.run?.successful).toBe(true);

    // The Corp trashes Ganked! and the Runner encounters Cell Portal; the
    // Runner breaks nothing this time, so its subroutine resolves.
    const after = walk(atGanked.state, ended, (ids) =>
      ids.includes("trash-encounter")
        ? "trash-encounter"
        : (named("cell-portal-1")(ids) ?? keepRunning(ids)),
    );

    expect(
      after.events.some(
        (e) => e.kind === "encounter_ice" && e.ice === "cell-portal-1",
      ),
    ).toBe(true);
    expect(after.events.filter((e) => e.kind === "move_runner")).toEqual([]);
    expect(after.events.filter((e) => e.kind === "approach_ice")).toEqual([]);
    expect(after.events.filter((e) => e.kind === "end_run")).toEqual([
      { kind: "end_run", server: remote, outcome: "successful" },
    ]);
    expect(iceRezzed(after.state, "cell-portal-1")).toBe(false);
  });
});
