/**
 * Drivers for the cases of `area-15.json` about one card's own words: Hippo,
 * Khusyuk, Long-Term Investment and Qianju PT. A driver builds the position,
 * plays the listed steps and reports. It does not say what should happen.
 *
 * The batch's own keys used here:
 * - `legal(<step>)`: whether the engine lists and accepts that step's move.
 * - `setAside`: the most cards the Runner saw set aside at once while
 *   Khusyuk resolved.
 * - `accessed`: the titles accessed while Khusyuk resolved, in order.
 * - `corp.rd`: the number of cards in R&D.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import type { GameState } from "../../src/index.js";
import { optionIds } from "../rulings/rulings-helpers.js";
import { setZone } from "../helpers/setup.js";
import { engineIdView } from "../helpers/seatView.js";
import { walk } from "../helpers/walk.js";
import {
  attempt,
  breakWith,
  inEncounter,
  legal,
  option,
  playStep,
  use,
} from "./area-15-credits.drivers.js";
import {
  accessedAfter,
  accessMark,
  atAction,
  drive,
  go,
  idle,
  legalAction,
  playRun,
  pump,
  run,
  runnerTurnBegins,
} from "./driving.js";
import type { Driver } from "./driving.js";
import { Board, offered } from "./harness.js";
import type { Report } from "./harness.js";

/**
 * Ice Wall, alone on HQ, is encountered by a Runner on 5 credits with Hippo
 * and `breaker`, raised `pumps` times; then its subroutine is broken. The
 * break is applied alone, so the state after it is read with the abilities it
 * made pending still waiting.
 */
function breakIceWall(r: Report, breaker: string, pumps: number): GameState {
  const b = new Board(r, "runner", 5 + pumps);
  const ice = b.ice("ice-wall", "hq");
  b.rig("hippo");
  const breakerId = b.rig(breaker);
  const s = pump(walk(run(b.s, "hq"), inEncounter(ice)), breakerId, pumps);
  return r.snap("break", attempt(s, breakWith(breakerId)));
}

const hippoCorroder: Driver = (r) => {
  const s = breakIceWall(r, "corroder", 0);
  playStep(r, "hippo", s, option(s, /hippo/i));
};

const hippoAnkusa =
  (pay: boolean): Driver =>
  (r) => {
    let s = breakIceWall(r, "ankusa", 1);
    s = playStep(r, "ankusa", s, option(s, /ankusa/i));
    playStep(r, "hippo", s, option(s, pay ? /hippo/i : /decline/i));
  };

const khusyuk =
  (cost: number): Driver =>
  (r) => {
    const b = new Board(r, "runner", 5);
    b.rig("corroder");
    setZone(b.s, "corp:rd", []);
    b.rd(...Array.from({ length: 10 }, () => "hedge-fund"));
    const [event] = b.grip("khusyuk");
    let s = walk(
      playRun(b.s, event!, "rd"),
      (x) => !x.run || !!option(x, /install cost/i),
    );
    const mark = accessMark(s);
    const choosing = option(s, new RegExp(`install cost ${cost}$`, "i"));
    s = playStep(r, "choose", s, choosing);
    let setAside = 0;
    const record = (x: GameState): void => {
      const seen = engineIdView(x, "runner").setAside.length;
      setAside = Math.max(setAside, seen);
    };
    // A cost that could not be chosen leaves the choice open.
    if (choosing) {
      const answer = (x: GameState) => optionIds(x)[0];
      s = r.snap("choose", walk(s, idle, { answer, record }));
    }
    r.fact("setAside", setAside, "choose");
    r.fact("accessed", accessedAfter(s, mark), "choose");
    r.fact("corp.rd", s.corp.deck.length, "choose");
  };

/** The Corp's first action window, with `hosted` credits on a rezzed copy. */
function longTermInvestment(r: Report, hosted: number) {
  const b = new Board(r, "corp", 5);
  const [id] = b.remote("long-term-investment", true);
  b.loaded(id, "hostedCredits", hosted);
  return { id, s: b.s };
}

const tooFew: Driver = (r) => {
  const { id, s } = longTermInvestment(r, 6);
  playStep(r, "use", s, offered(s, "use_paid_ability", id)[0]);
};

const takeThree: Driver = (r) => {
  const { id, s: start } = longTermInvestment(r, 8);
  const using = use(id, "lti-take");
  let s = attempt(start, using);
  const three = option(s, /^take 3\b/i);
  r.fact("legal(take)", legal(start, using) && !!three, "take");
  if (three) s = attempt(s, three);
  s = r.snap("take", drive(s, atAction));
  playStep(r, "again", s, offered(s, "use_paid_ability", id)[0]);
};

const qianjuTwoLots: Driver = (r) => {
  const b = new Board(r, "runner", 0);
  b.rig("qianju-pt");
  const [siphon, mercs] = b.grip("account-siphon", "jarogniew-mercs");
  let s = runnerTurnBegins(b.s, ["accept"]);
  s = go(playRun(s, siphon!, "hq"), idle, ["Account Siphon", "siphon:5"]);
  r.snap("siphon", s);
  const install = legalAction(s, "basic_install", mercs!);
  r.snap("mercs", install ? go(attempt(s, install), idle) : s);
};

export const drivers: Record<string, Driver> = {
  "1.16.11a-hippo-corroder": hippoCorroder,
  "1.12.2-hippo-ankusa#a": hippoAnkusa(true),
  "1.12.2-hippo-ankusa#b": hippoAnkusa(false),
  "1.15.2b-khusyuk-cost-nothing-has#a": khusyuk(5),
  "1.15.2b-khusyuk-cost-nothing-has#b": khusyuk(2),
  "9.4.2-long-term-investment#a": tooFew,
  "9.4.2-long-term-investment#b": takeThree,
  "9.9.5a-qianju-two-lots": qianjuTwoLots,
};
