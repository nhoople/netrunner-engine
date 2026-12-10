/**
 * EMP Device's limit counts every rez of ice in the run, however it is
 * rezzed (area 7, rez; TL-backfill-1 B3, written from the rules and printed
 * text alone).
 *
 * EMP Device: "[trash]: The Corp cannot rez more than 1 piece of ice for
 * the remainder of this run. Use this ability only during a run."
 *
 * CR 8.1.2: "To rez an unrezzed card is to turn it faceup." CR 8.1.2b:
 * "Card abilities can direct or allow the Corp to rez cards at other
 * times." CR 8.1.2a: "The paid ability window at step 6.9.2b of a run
 * allows the Corp to rez ice." A rez in the approach window and a rez by a
 * card ability are both rezzes of ice, so each counts toward the 1; once 1
 * piece of ice is rezzed, a second cannot be, by any means (CR 1.2.2: "If a
 * rule or ability directs something to happen, but another effect states
 * that it cannot happen, the "cannot" ability takes precedence.").
 *
 * Surat City Grid: "Whenever you rez another card in the root of or
 * protecting this server, you may rez 1 card, paying 2[credit] less."
 * Formicary: "Whenever the Runner approaches a server, you may rez this
 * ice. If you do, move this ice to the innermost position protecting the
 * approached server. The Runner moves to this ice and encounters it."
 * Inside Job: "Run any server. The first time you encounter a piece of ice
 * during that run, bypass it." (so the Runner gets past the first rezzed
 * ice without breaking it).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { startRunAt } from "../../helpers/setup.js";

const EMP = "emp-device-1";
const SURAT = "surat-city-grid-1";
const ASH = "ash-2x3zb9cy-1";
const INNER = "ice-wall-1";
const OUTER = "ice-wall-2";
const FORMICARY = "formicary-1";
const INSIDE_JOB = "inside-job-1";

type Find = (legal: readonly Action[], at: GameState) => Action | undefined;

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * Walk the run in progress, passing every window and continuing, until
 * `find` picks a listed action, and return there without taking it.
 * Returns the state walked to when the run ends or a choice opens first.
 */
function walkUntil(s: GameState, find: Find): GameState {
  for (let i = 0; i < 40 && s.run && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    if (find(legal, s)) return s;
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) return s;
    s = step(s, next);
  }
  return s;
}

/** As `walkUntil`, then take the action `find` picks, if it picked one. */
function walkAndTake(s: GameState, find: Find): GameState {
  s = walkUntil(s, find);
  const wanted = find(legalActions(s), s);
  return wanted ? step(s, wanted) : s;
}

const useEmp: Action = {
  type: "use_paid_ability",
  cardId: EMP,
  abilityId: "emp-device-limit-rez",
};

const rezIce =
  (cardId: string): Find =>
  (legal) =>
    legal.find((a) => a.type === "rez_ice" && a.cardId === cardId);

/** The Corp picks `cardId` in Surat City Grid's open choice, if offered. */
function suratPick(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(cardId));
  return option ? step(s, { type: "choose_option", optionId: option.id }) : s;
}

/**
 * Remote 1: Surat City Grid rezzed and Ash 2X3ZB9CY unrezzed in its root,
 * protected by two unrezzed Ice Walls (`OUTER` outermost, `INNER`
 * innermost). The Runner has EMP Device installed and starts a run on
 * Remote 1, using EMP Device as the run begins when `withEmp`; the run is
 * walked to the window where the Corp may rez the outer Ice Wall as the
 * Runner approaches it (CR 6.9.2b).
 */
function suratBoard(withEmp: boolean): GameState {
  let s = newGame({
    hq: ["surat-city-grid", "ice-wall", "ice-wall", "ash-2x3zb9cy"],
    grip: ["emp-device"],
  });
  s = corpInstall(s, SURAT, "new");
  const remote = serverOf(s, SURAT);
  s = rez(s, SURAT);
  s = corpInstall(s, INNER, { ice: remote });
  s = toCorpAction(endTurn(s));
  // The Corp's credit pool: enough for every rez and install here; how it
  // got there is not what this test is about.
  s.corp.credits = 20;
  s = corpInstall(s, OUTER, { ice: remote });
  s = corpInstall(s, ASH, { root: remote });
  s = toRunnerAction(s);
  s = runnerInstall(s, EMP);
  s = toRunnerAction(s);
  s = startRunAt(s, remote, "initiation", 0);
  if (withEmp) s = step(s, useEmp);
  s = walkUntil(s, rezIce(OUTER));
  expect(
    rezIce(OUTER)(legalActions(s), s),
    "rez of Ice Wall offered",
  ).toBeDefined();
  return s;
}

describe("EMP Device: the Corp cannot rez more than 1 piece of ice this run, however each is rezzed (CR 8.1.2, 8.1.2a, 8.1.2b, 1.2.2)", () => {
  /** The Corp rezzes the outer Ice Wall as approached, then Surat City Grid offers the inner one. */
  function rezThenSurat(withEmp: boolean): GameState {
    let s = suratBoard(withEmp);
    s = step(s, rezIce(OUTER)(legalActions(s), s)!);
    expect(s.cards[OUTER]?.rezzed, "outer Ice Wall rezzed").toBe(true);
    return suratPick(s, INNER);
  }

  it("after the Corp rezzes 1 ice in the approach window, Surat City Grid's ability does not rez a second ice", () => {
    const s = rezThenSurat(true);
    expect(s.cards[INNER]?.rezzed).toBe(false);
  });

  it("control: without EMP Device, Surat City Grid's ability rezzes the second ice", () => {
    const s = rezThenSurat(false);
    expect(s.cards[INNER]?.rezzed).toBe(true);
  });

  /**
   * The Corp rezzes Ash 2X3ZB9CY (an upgrade) as the Runner approaches the
   * outer Ice Wall; Surat City Grid's ability rezzes the inner Ice Wall.
   * Then the Corp tries to rez the outer Ice Wall in the same window.
   */
  function suratThenRez(withEmp: boolean): {
    s: GameState;
    refused: boolean;
    listed: boolean;
  } {
    let s = suratBoard(withEmp);
    const rezAsh = legalActions(s).find(
      (a) => a.type === "rez_asset" && a.cardId === ASH,
    );
    expect(rezAsh, "rez of Ash 2X3ZB9CY offered").toBeDefined();
    s = step(s, rezAsh!);
    s = suratPick(s, INNER);
    expect(
      s.cards[INNER]?.rezzed,
      "inner Ice Wall rezzed by Surat City Grid",
    ).toBe(true);
    // That rez is of another card protecting the server, so Surat City Grid
    // may trigger again: the Corp declines it (takes the option that rezzes
    // no card), so the next rez is by the Corp's rez in the window.
    const decline = s.pendingChoice?.options.find(
      (o) => !o.id.includes(OUTER) && !o.id.includes(INNER),
    );
    if (decline) s = step(s, { type: "choose_option", optionId: decline.id });
    expect(s.run?.phase, "still in the approach to the outer Ice Wall").toBe(
      "approach_ice",
    );
    const listed = rezIce(OUTER)(legalActions(s), s) !== undefined;
    const result = applyAction(s, { type: "rez_ice", cardId: OUTER });
    return {
      s: result.ok ? result.state : s,
      refused: !result.ok,
      listed,
    };
  }

  it("after Surat City Grid's ability rezzes 1 ice, the Corp cannot rez a second ice in the approach window", () => {
    const { s, listed } = suratThenRez(true);
    expect(listed).toBe(false);
    expect(s.cards[OUTER]?.rezzed).toBe(false);
  });

  it("control: without EMP Device, the Corp rezzes the second ice in the approach window", () => {
    const { s, refused } = suratThenRez(false);
    expect(refused).toBe(false);
    expect(s.cards[OUTER]?.rezzed).toBe(true);
  });

  /**
   * Remote 1 protected by one Ice Wall; Formicary protecting Remote 2. The
   * Runner plays Inside Job on Remote 1 and uses EMP Device as the run
   * begins (when `withEmp`); the Corp rezzes Ice Wall as the Runner
   * approaches it, the Runner bypasses it (Inside Job), and as the Runner
   * approaches Remote 1 the Corp uses Formicary's ability if offered.
   */
  function rezThenFormicary(withEmp: boolean): {
    s: GameState;
    credits: number;
  } {
    let s = newGame({
      hq: ["ice-wall", "formicary"],
      grip: ["emp-device", "inside-job"],
    });
    s = corpInstall(s, INNER, "new");
    const remote = serverOf(s, INNER);
    s = corpInstall(s, FORMICARY, "new");
    s = toRunnerAction(s);
    // As in suratBoard: the Corp's pool, not what this test is about.
    s.corp.credits = 20;
    s = runnerInstall(s, EMP);
    s = toRunnerAction(s);
    s = step(s, { type: "play_event", cardId: INSIDE_JOB, serverId: remote });
    if (withEmp)
      s = walkAndTake(s, (legal) => legal.find((a) => sameAction(a, useEmp)));
    s = walkAndTake(s, rezIce(INNER));
    expect(s.cards[INNER]?.rezzed, "Ice Wall rezzed").toBe(true);
    const credits = s.corp.credits;
    s = walkAndTake(s, (legal, at) =>
      at.run?.position === null
        ? legal.find(
            (a) => a.type === "use_paid_ability" && a.cardId === FORMICARY,
          )
        : undefined,
    );
    return { s, credits };
  }

  it("after the Corp rezzes 1 ice in the approach window, Formicary's ability does not rez it as the Runner approaches the server", () => {
    const { s, credits } = rezThenFormicary(true);
    expect(s.cards[FORMICARY]?.rezzed).toBe(false);
    expect(s.corp.credits).toBe(credits);
  });

  it("control: without EMP Device, Formicary's ability rezzes it, paying 2", () => {
    const { s, credits } = rezThenFormicary(false);
    expect(s.cards[FORMICARY]?.rezzed).toBe(true);
    expect(s.corp.credits).toBe(credits - 2);
  });
});

function sameAction(a: Action, b: Action): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
