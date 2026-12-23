/**
 * Breaking subroutines (TL-backfill-6), written from the rules and the
 * printed text alone: the strength an interface ability needs, the limits
 * ice and assets put on breaking, and how long they last.
 *
 * - CR 3.9.5g: "The Runner can only use an interface ability on an
 *   icebreaker if the icebreaker has strength greater than or equal to the
 *   strength of the encountered ice." CR 9.3.6c says the same of the
 *   "interface" flag.
 * - CR 9.10.1: a lingering effect remains active only for the duration
 *   its instruction specifies.
 * - CR 9.4.1: a static ability affects the game "as long as it is active".
 * - CR 1.2.1: card text wins over the rules on a direct contradiction.
 *
 * Each test plays the game by legal actions (tests/helpers/game.ts) and
 * checks what the Runner may do (`legalActions`) or what it cost them.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * Break abilities the engine lists as a paid ability on the icebreaker
 * rather than as a `break_subroutine` (the ability ids are the card data's).
 */
const BREAK_ABILITY: Readonly<Record<string, string>> = {
  "curupira-1": "curupira-break",
  "slap-vandal-1": "slap-break-host",
};

/** The breaks of `breakerId` the Runner may take now, by subroutine index. */
const breaksBy = (s: GameState, breakerId: string): number[] =>
  legalActions(s).flatMap((a) =>
    a.type === "break_subroutine" && a.breakerId === breakerId
      ? [a.subIndex]
      : [],
  );

/** Whether `breakerId` may break any subroutine of the encountered ice now. */
const canBreak = (s: GameState, breakerId: string) =>
  breaksBy(s, breakerId).length > 0 ||
  legalActions(s).some(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === breakerId &&
      a.abilityId === BREAK_ABILITY[breakerId],
  );

/**
 * Use the icebreaker's strength ability (the card data's ability id is
 * `<title>-pump`), which `act` throws on when it is not listed.
 */
const pump = (s: GameState, cardId: string) =>
  act(s, {
    type: "use_paid_ability",
    cardId,
    abilityId: `${cardId.replace(/-\d+$/, "")}-pump`,
  });

/** Break subroutine `subIndex` of the encountered ice with `breakerId`. */
const breakSub = (s: GameState, breakerId: string, subIndex: number) =>
  act(s, { type: "break_subroutine", breakerId, subIndex });

/**
 * `ice` protecting `server`, and the Runner at their first action with
 * `grip` installed. Credits are set for rez and install costs: how the
 * players came by them is not what these tests are about.
 */
function board(
  ice: readonly string[],
  server: "hq" | "rd",
  grip: readonly string[],
  extraGrip: readonly string[] = [],
): GameState {
  let s = newGame({ hq: [...ice], grip: [...grip, ...extraGrip] });
  // Installed innermost first: the last one listed is outermost.
  for (const card of ice) s = corpInstall(s, `${card}-1`, { ice: server });
  s.corp.credits = 20;
  s = endTurn(s);
  s.runner.credits = 20;
  for (const card of grip) s = runnerInstall(s, `${card}-1`);
  return s;
}

interface StepOptions {
  /** Ice the Corp rezzes the first time it may. */
  rez?: readonly string[];
  /** Option ids to answer choices with, each used once, in this order. */
  answers?: string[];
  /** The installed card the Runner trashes when an effect makes them choose one. */
  runnerTrashes?: string;
}

/**
 * Walk the run in progress passively until `stop` holds: the Corp rezzes
 * the ice in `rez` once each, the Runner passes and does not jack out, and
 * each choice takes the first of `answers` it lists (which is used up).
 * Throws when a choice opens with none of them, or the run ends first.
 */
function walkUntil(
  s: GameState,
  stop: (s: GameState) => boolean,
  options: StepOptions = {},
): GameState {
  const rezzed = new Set<string>();
  const answers = [...(options.answers ?? [])];
  for (let step = 0; step < 200; step++) {
    if (stop(s)) return s;
    if (!s.run) throw new Error("walkUntil: the run ended first");
    if (s.pendingChoice) {
      const ids = s.pendingChoice.options.map((o) => o.id);
      const at = answers.findIndex((id) => ids.includes(id));
      if (at < 0) {
        throw new Error(`walkUntil: unexpected choice (${ids.join(", ")})`);
      }
      const [answer] = answers.splice(at, 1);
      s = act(s, { type: "choose_option", optionId: answer! });
      continue;
    }
    const legal = legalActions(s);
    const of = (type: Action["type"]) => legal.find((a) => a.type === type);
    const next =
      legal.find(
        (a) =>
          a.type === "rez_ice" &&
          (options.rez ?? []).includes(a.cardId) &&
          !rezzed.has(a.cardId),
      ) ??
      legal.find(
        (a) =>
          a.type === "choose_trash_program" &&
          a.cardId === options.runnerTrashes,
      ) ??
      of("continue_run") ??
      of("pass_window");
    if (!next) throw new Error(`walkUntil: no step at ${s.timingKey}`);
    if (next.type === "rez_ice") rezzed.add(next.cardId);
    s = act(s, next);
  }
  throw new Error("walkUntil: the stop was not reached");
}

/** In an encounter with `iceId`, with priority in its paid ability window. */
const encountering = (iceId: string) => (s: GameState) =>
  s.timingKey === "run.encounterPaw" &&
  s.run?.encounter?.iceId === iceId &&
  !s.pendingChoice;

describe("an icebreaker cannot break subroutines on ice stronger than it (CR 3.9.5g, 9.3.6c)", () => {
  // Curupira: "Interface → 1[credit]: Break 1 barrier subroutine.
  // 1[credit]: +1 strength." Printed strength 1. Wall of Static is a
  // strength 3 barrier.
  const curupiraAtWall = () =>
    startRun(
      board(["wall-of-static"], "hq", ["curupira"]),
      "hq",
      "encounter_ice",
      0,
      {
        rez: ["wall-of-static-1"],
      },
    );

  it("Curupira at strength 1 cannot break Wall of Static (strength 3)", () => {
    const s = curupiraAtWall();
    expect(canBreak(s, "curupira-1")).toBe(false);
  });

  it("Curupira raised to strength 3 can break Wall of Static (control)", () => {
    let s = curupiraAtWall();
    s = pump(pump(s, "curupira-1"), "curupira-1");
    expect(canBreak(s, "curupira-1")).toBe(true);
  });

  // Slap Vandal: "Install only on a piece of ice. Interface → 1[credit]:
  // Break 1 subroutine on host ice." Printed strength 6. Cell Portal has
  // strength 7, Wall of Static 3.
  function slapVandalOn(ice: "cell-portal" | "wall-of-static"): GameState {
    let s = board([ice], "hq", [], ["slap-vandal"]);
    s = act(s, {
      type: "basic_install",
      cardId: "slap-vandal-1",
      destination: { kind: "host_ice", iceId: `${ice}-1` },
    });
    return startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
  }

  it("Slap Vandal (strength 6) cannot break a subroutine on its host Cell Portal (strength 7)", () => {
    expect(canBreak(slapVandalOn("cell-portal"), "slap-vandal-1")).toBe(false);
  });

  it("Slap Vandal (strength 6) can break a subroutine on its host Wall of Static (strength 3) (control)", () => {
    expect(canBreak(slapVandalOn("wall-of-static"), "slap-vandal-1")).toBe(
      true,
    );
  });
});

describe("Hammer: in each encounter the Runner breaks at most 1 of its printed subroutines except with killers (CR 1.2.1)", () => {
  // Hammer: strength 4, three printed subroutines. Mayfly is an AI
  // icebreaker ("Interface → 1[credit]: Break 1 subroutine. 1[credit]:
  // +1 strength.", strength 1). Ninja is a killer ("Interface → 1[credit]:
  // Break 1 sentry subroutine. 3[credit]: +5 strength.", strength 0).
  function atHammer(): GameState {
    let s = startRun(
      board(["hammer"], "hq", ["mayfly", "ninja"]),
      "hq",
      "encounter_ice",
      0,
      { rez: ["hammer-1"] },
    );
    for (let i = 0; i < 3; i++) s = pump(s, "mayfly-1");
    return pump(s, "ninja-1");
  }

  it("after a killer breaks one subroutine, the non-killer may still break one (control)", () => {
    let s = atHammer();
    s = breakSub(s, "ninja-1", 0);
    expect(breaksBy(s, "mayfly-1")).toContain(1);
  });

  it("after the non-killer breaks one printed subroutine it may break no other, and the killer still may", () => {
    let s = atHammer();
    s = breakSub(s, "ninja-1", 0);
    s = breakSub(s, "mayfly-1", 1);
    expect(breaksBy(s, "mayfly-1")).toEqual([]);
    expect(breaksBy(s, "ninja-1")).toEqual([2]);
  });
});

describe("Anvil: the Runner cannot break its printed subroutines only for the remainder of that encounter (CR 9.10.1)", () => {
  // Anvil: "When the Runner encounters this ice, you may trash 1 of your
  // other installed cards. If you do, the Runner cannot break this ice's
  // printed subroutines for the remainder of this encounter." Code gate,
  // strength 3. Yog.0: "Interface → 0[credit]: Break 1 code gate
  // subroutine.", strength 3. HQ is protected by Anvil (outermost) and
  // Cell Portal, whose subroutine moves the Runner to the outermost
  // position (CR 6.2.8b), so the Runner encounters Anvil again in the same
  // run. The Corp has PAD Campaign installed to trash.
  function firstAnvilEncounter(): GameState {
    let s = newGame({
      hq: ["cell-portal", "anvil", "pad-campaign"],
      grip: ["yog-0", "no-free-lunch"],
    });
    s = corpInstall(s, "cell-portal-1", { ice: "hq" });
    s = corpInstall(s, "anvil-1", { ice: "hq" });
    s = corpInstall(s, "pad-campaign-1", "new");
    // Rez money for Anvil (4) and Cell Portal (5).
    s.corp.credits = 20;
    s = endTurn(s);
    // Install money for Yog.0 (5).
    s.runner.credits = 20;
    s = runnerInstall(s, "yog-0-1");
    // A second installed card, for Anvil's "The Runner trashes 1 of their
    // installed cards."
    s = runnerInstall(s, "no-free-lunch-1");
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
    return walkUntil(s, encountering("anvil-1"), {
      rez: ["anvil-1"],
      answers: ["trash:pad-campaign-1"],
    });
  }

  it("in the encounter where the Corp trashed a card, Yog.0 cannot break Anvil (control)", () => {
    const s = firstAnvilEncounter();
    expect(canBreak(s, "yog-0-1")).toBe(false);
  });

  it("encountered again in the same run, with no card trashed, Yog.0 can break Anvil", () => {
    let s = firstAnvilEncounter();
    let anvilEncounters = 0;
    let wasEncountering = true;
    s = walkUntil(
      s,
      (x) => {
        const now = encountering("anvil-1")(x);
        if (now && !wasEncountering) anvilEncounters++;
        wasEncountering = now;
        return anvilEncounters === 1;
      },
      {
        rez: ["cell-portal-1"],
        // The Runner trashes No Free Lunch to Anvil's subroutine, goes on at
        // Cell Portal's "They may jack out", and the Corp trashes nothing
        // the second time.
        runnerTrashes: "no-free-lunch-1",
        answers: ["continue", "decline"],
      },
    );
    expect(canBreak(s, "yog-0-1")).toBe(true);
  });
});

describe("Boi-tatá's discount applies to each paid ability on it, its break too (CR 1.2.1)", () => {
  // Boi-tatá: "If you trashed any of your installed cards this turn, paid
  // abilities on this program cost 1[credit] less to use. Interface →
  // 2[credit]: Break up to 2 sentry subroutines. 3[credit]: +3 strength."
  // Strength 1. Guard is a strength 2 sentry. No Free Lunch:
  // "[trash]: Gain 3[credit]."
  function atGuard(trashNoFreeLunch: boolean): GameState {
    let s = board(["guard"], "hq", ["no-free-lunch", "boi-tata"]);
    if (trashNoFreeLunch) {
      const gain = legalActions(s).find(
        (a) =>
          a.type === "use_paid_ability" &&
          a.cardId === "no-free-lunch-1" &&
          a.abilityId === "nfl-credits",
      );
      if (!gain)
        throw new Error("No Free Lunch's credit ability is not listed");
      s = act(s, gain);
    }
    return startRun(s, "hq", "encounter_ice", 0, { rez: ["guard-1"] });
  }

  it("without a card trashed this turn, +3 strength costs 3 and the break 2 (control)", () => {
    let s = atGuard(false);
    const beforePump = snapshot(s);
    s = pump(s, "boi-tata-1");
    expectStateDelta(beforePump, s, { "runner.credits": -3 });
    const beforeBreak = snapshot(s);
    s = breakSub(s, "boi-tata-1", 0);
    expectStateDelta(beforeBreak, s, { "runner.credits": -2 });
  });

  it("after the Runner trashed No Free Lunch this turn, +3 strength costs 2 and the break 1", () => {
    let s = atGuard(true);
    const beforePump = snapshot(s);
    s = pump(s, "boi-tata-1");
    expectStateDelta(beforePump, s, { "runner.credits": -2 });
    const beforeBreak = snapshot(s);
    s = breakSub(s, "boi-tata-1", 0);
    expectStateDelta(beforeBreak, s, { "runner.credits": -1 });
  });
});

describe("Trieste Model Bioroids stops Runner card breaks on the chosen ice only while it is active (CR 9.4.1)", () => {
  // Trieste Model Bioroids: "When you rez this asset, choose 1 rezzed piece
  // of bioroid ice. Runner card abilities cannot break subroutines on the
  // chosen ice." Eli 1.0 is a strength 4 bioroid barrier. Corroder:
  // "Interface → 1[credit]: Break 1 barrier subroutine. 1[credit]: +1
  // strength.", strength 2.
  /**
   * Eli 1.0 protects HQ and Trieste sits in a remote. The Runner's first
   * run on HQ has the Corp rez Eli 1.0, so that on the Corp's next turn
   * Trieste can be rezzed choosing it. Returns the Runner's next action.
   */
  function triesteChoosesEli(): GameState {
    let s = newGame({
      hq: ["eli-1-0", "trieste-model-bioroids"],
      grip: ["corroder"],
    });
    s = corpInstall(s, "eli-1-0-1", { ice: "hq" });
    s = corpInstall(s, "trieste-model-bioroids-1", "new");
    // Rez money for Eli 1.0 (3) and Trieste (2).
    s.corp.credits = 20;
    s = endTurn(s);
    // Install money, and money to trash Trieste (3) later.
    s.runner.credits = 20;
    s = runnerInstall(s, "corroder-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    // Eli 1.0 is rezzed and its "End the run" ends the run.
    s = walkUntil(s, (x) => !x.run, { rez: ["eli-1-0-1"] });
    s = toCorpAction(endTurn(s));
    s = act(s, { type: "basic_gain_credit" });
    s = rez(s, "trieste-model-bioroids-1");
    if (s.pendingChoice) {
      const choose = s.pendingChoice.options.find((o) =>
        o.id.includes("eli-1-0-1"),
      );
      if (!choose) throw new Error("Trieste does not offer Eli 1.0");
      s = act(s, { type: "choose_option", optionId: choose.id });
    }
    return toRunnerAction(endTurn(s));
  }

  /** Run HQ to the encounter with Eli 1.0, Corroder raised to strength 4. */
  function corroderAtEli(s: GameState): GameState {
    s = startRun(s, "hq", "encounter_ice", 0);
    return pump(pump(s, "corroder-1"), "corroder-1");
  }

  it("while Trieste is rezzed, Corroder at strength 4 cannot break Eli 1.0 (control)", () => {
    const s = corroderAtEli(triesteChoosesEli());
    expect(canBreak(s, "corroder-1")).toBe(false);
  });

  it("after the Runner trashes Trieste, Corroder at strength 4 can break Eli 1.0", () => {
    let s = triesteChoosesEli();
    const remote = serverOf(s, "trieste-model-bioroids-1");
    s = startRun(s, remote, "breach", null);
    s = act(s, { type: "access_card", cardId: "trieste-model-bioroids-1" });
    s = act(s, {
      type: "trash_accessed",
      cardId: "trieste-model-bioroids-1",
    });
    if (s.run) s = passRun(s);
    // Trieste, the one card in Archives, is there faceup.
    expect(getPublicView(s, "runner").opponent.discardPileFaceup).toHaveLength(
      1,
    );
    s = corroderAtEli(s);
    expect(canBreak(s, "corroder-1")).toBe(true);
  });
});

describe("Breach: 2[credit] gives +4 strength (CR 1.2.1)", () => {
  // Breach: "Interface → 2[credit]: Break up to 3 barrier subroutines.
  // 2[credit]: +4 strength. This program cannot interface with ice
  // protecting a remote server." Strength 2. Fire Wall is a strength 5
  // barrier, here protecting HQ.
  it("Breach cannot break Fire Wall at strength 2; one use of its strength ability costs 2 and lets it break", () => {
    let s = startRun(
      board(["fire-wall"], "hq", ["breach"]),
      "hq",
      "encounter_ice",
      0,
      { rez: ["fire-wall-1"] },
    );
    expect(canBreak(s, "breach-1")).toBe(false);
    const before = snapshot(s);
    s = pump(s, "breach-1");
    expectStateDelta(before, s, { "runner.credits": -2 });
    // Strength 2 + 4 = 6, at least Fire Wall's 5 (+2 would give only 4).
    expect(canBreak(s, "breach-1")).toBe(true);
  });
});
