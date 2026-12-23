/**
 * Bypass from a run event (TL-backfill-6), written from the rules and the
 * printed text alone.
 *
 * Always Have a Backup Plan: "Run any server. When that run ends, if it was
 * unsuccessful, you may run the attacked server again, ignoring any
 * additional costs to run. During the second run, whenever you encounter
 * the last piece of ice you encountered during the first run, bypass it."
 *
 * Inside Job: "Run any server. The first time you encounter a piece of ice
 * during that run, bypass it."
 *
 * Bypassing aborts the encounter and the Runner passes the ice (CR 6.5.8a).
 * The encounter begins, and conditions about encountering the ice are met,
 * at CR 6.9.3a. Guard prints "Guard cannot be bypassed."
 *
 * Each test plays the game by legal actions (tests/helpers/game.ts) and
 * checks what a seat sees: whether the Runner stole the agenda on top of
 * R&D (the run reached the breach) and whether Cell Portal, which derezzes
 * itself when its subroutine resolves, is still rezzed.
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
  runnerInstall,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

interface WalkOptions {
  /** Ice the Corp rezzes the first time it may (as the Runner approaches it). */
  rez?: readonly string[];
  /** Option ids to take when a choice opens, the first one listed wins. */
  answers?: readonly string[];
  /** Ice whose subroutines the Runner breaks, and with which breaker. */
  breakWith?: Readonly<Record<string, string>>;
}

/**
 * Walk the run in progress to its end (a run an event started, which
 * `startRun` does not walk): the Corp rezzes the ice in `rez` once each,
 * the Runner breaks what `breakWith` names and otherwise passes, never
 * jacks out, accesses what the breach offers and steals an agenda. A choice
 * is answered with the first of `answers` it lists, and throws otherwise.
 */
function walkRun(s: GameState, options: WalkOptions = {}): GameState {
  const rezzed = new Set<string>();
  for (let step = 0; step < 200; step++) {
    if (!s.run && !s.pendingChoice) return s;
    if (s.pendingChoice) {
      const ids = s.pendingChoice.options.map((o) => o.id);
      const answer = (options.answers ?? []).find((id) => ids.includes(id));
      if (!answer) {
        throw new Error(`walkRun: unexpected choice (${ids.join(", ")})`);
      }
      s = act(s, { type: "choose_option", optionId: answer });
      continue;
    }
    const legal = legalActions(s);
    const breaker = options.breakWith?.[s.run?.encounter?.iceId ?? ""];
    const of = (type: Action["type"]) => legal.find((a) => a.type === type);
    const next =
      legal.find(
        (a) =>
          a.type === "rez_ice" &&
          (options.rez ?? []).includes(a.cardId) &&
          !rezzed.has(a.cardId),
      ) ??
      legal.find(
        (a) => a.type === "break_subroutine" && a.breakerId === breaker,
      ) ??
      of("steal_agenda") ??
      of("access_card") ??
      of("finish_access") ??
      of("finish_breach") ??
      of("continue_run") ??
      of("pass_window");
    if (!next) {
      throw new Error(`walkRun: no step at ${s.timingKey}`);
    }
    if (next.type === "rez_ice") rezzed.add(next.cardId);
    s = act(s, next);
  }
  throw new Error("walkRun: the run did not end");
}

/**
 * The Runner's agenda points, as the Runner sees them: Hostile Takeover
 * ("1" agenda point) stolen from R&D gives 1.
 */
const stolen = (s: GameState) => getPublicView(s, "runner").self.scorePoints;

/**
 * Whether the ice protecting R&D at `position` (0 is outermost) is rezzed,
 * as the Runner sees it.
 */
const rezzedOnRd = (s: GameState, position: number) =>
  getPublicView(s, "runner").servers.find((server) => server.id === "rd")?.ice[
    position
  ]?.rezzed;

describe("Always Have a Backup Plan bypasses the last ice of the first run at every encounter in the second run (CR 6.5.8a, 1.2.1)", () => {
  /**
   * R&D is protected by Ice Wall (outermost) and Cell Portal (innermost),
   * with Hostile Takeover on top of R&D. In the first run Ice Wall, the
   * only ice encountered, ends the run. In the second run Cell Portal's
   * subroutine moves the Runner back to the outermost position (CR 6.2.8b),
   * so the Runner encounters Ice Wall a second time.
   */
  function backupPlanBoard(): GameState {
    let s = newGame({
      hq: ["cell-portal", "ice-wall"],
      // Hedge Fund is the Corp's mandatory draw; Hostile Takeover stays on top.
      rd: ["hedge-fund", "hostile-takeover"],
      grip: ["always-have-a-backup-plan"],
    });
    s = corpInstall(s, "cell-portal-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    // Rez money for Ice Wall (1) and Cell Portal (5); how the Corp came by
    // it is not what this test is about.
    s.corp.credits = 10;
    s = endTurn(s);
    return act(s, {
      type: "play_event",
      cardId: "always-have-a-backup-plan-1",
      serverId: "rd",
    });
  }

  it("the first run ends at Ice Wall, the last ice it encountered, and steals nothing (control)", () => {
    let s = backupPlanBoard();
    s = walkRun(s, { rez: ["ice-wall-1"], answers: ["decline-backup"] });
    expect(stolen(s)).toBe(0);
    expect(rezzedOnRd(s, 0)).toBe(true);
  });

  it("in the second run Ice Wall is bypassed both times it is encountered, Cell Portal is encountered, and the Runner reaches R&D (CR 6.5.8a, 6.2.8b)", () => {
    let s = backupPlanBoard();
    s = walkRun(s, {
      rez: ["ice-wall-1", "cell-portal-1"],
      // Run again; at Cell Portal's "They may jack out", go on.
      answers: ["backup-rerun", "continue"],
    });
    // Cell Portal is not bypassed: its subroutine resolved ("Derez this ice").
    expect(rezzedOnRd(s, 1)).toBe(false);
    // Ice Wall's "End the run" never resolved: the run reached the breach.
    expect(stolen(s)).toBe(1);
  });
});

describe("Inside Job's bypass is not carried to a later ice when the first ice encountered cannot be bypassed (CR 6.9.3a)", () => {
  /**
   * R&D is protected by `outer` (outermost) and Ice Wall (innermost), with
   * Hostile Takeover on top of R&D. The Runner has Mimic to break Guard
   * ("Interface → 1[credit]: Break 1 sentry subroutine.", strength 3;
   * Guard is a strength 2 sentry).
   */
  function insideJobBoard(outer: string | null): GameState {
    let s = newGame({
      hq: ["ice-wall", ...(outer ? [outer] : [])],
      rd: ["hedge-fund", "hostile-takeover"],
      grip: ["inside-job", "mimic"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    if (outer) s = corpInstall(s, `${outer}-1`, { ice: "rd" });
    // Rez money for Guard (4) and Ice Wall (1).
    s.corp.credits = 10;
    s = endTurn(s);
    // Money for Mimic (3), Inside Job (2) and a break (1).
    s.runner.credits = 10;
    s = runnerInstall(s, "mimic-1");
    return act(s, {
      type: "play_event",
      cardId: "inside-job-1",
      serverId: "rd",
    });
  }

  it("with Ice Wall the first ice encountered, Inside Job bypasses it and the Runner steals the agenda (control)", () => {
    let s = insideJobBoard(null);
    s = walkRun(s, { rez: ["ice-wall-1"] });
    expect(stolen(s)).toBe(1);
  });

  it("Guard, which cannot be bypassed, is the first ice encountered; Ice Wall after it is encountered and ends the run", () => {
    let s = insideJobBoard("guard");
    const before = snapshot(s);
    s = walkRun(s, {
      rez: ["guard-1", "ice-wall-1"],
      breakWith: { "guard-1": "mimic-1" },
    });
    // Ice Wall was the second ice encountered, not the first: its
    // "End the run" resolved and the run never reached R&D.
    expect(stolen(s)).toBe(0);
    // The Runner got past Guard: Mimic broke its subroutine for 1 credit,
    // and the Corp rezzed Ice Wall as the Runner approached it.
    expectStateDelta(before, s, { "runner.credits": -1 });
    expect(rezzedOnRd(s, 1)).toBe(true);
  });
});
