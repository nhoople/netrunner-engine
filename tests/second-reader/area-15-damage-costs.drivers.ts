/**
 * Drivers for the cases of `area-15.json` where a cost is damage: a card that
 * would have to prevent it, and one that may (CR 1.16.1a, 1.16.1b). A driver
 * builds the position, plays the listed steps and reports. It does not say
 * what should happen.
 *
 * The batch's own keys used here:
 * - `legal(<step>)`: whether the engine lists and accepts that step's move.
 * - `chooser(<step>)`: the player whose choice that step is.
 * - `runner.maxHandSize`: the Runner's maximum hand size, as they see it.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { getPublicView } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { play } from "../helpers/game.js";
import {
  attempt,
  legal,
  option,
  steal,
  use,
} from "./area-15-credits.drivers.js";
import {
  accessedAfter,
  accessMark,
  atEncounter,
  drive,
  idle,
  playRun,
  raw,
  run,
  stackOf,
  through,
  toAccessOf,
  what,
} from "./driving.js";
import type { Driver } from "./driving.js";
import { Board } from "./harness.js";
import type { Report } from "./harness.js";

const FILLER = "sure-gamble";
const gambles = (n: number): string[] =>
  Array.from({ length: n }, () => FILLER);

const handSize = (r: Report, label: string, s: GameState): void =>
  r.fact(
    "runner.maxHandSize",
    getPublicView(s, "runner").self.maxHandSize,
    label,
  );

/** The Runner's option to suffer the damage, if the open choice has one. */
const suffering = (s: GameState): Action | undefined => option(s, /suffer/i);

/** Report whether the Runner may suffer the damage, and do it if they may. */
function suffer(r: Report, s: GameState): GameState {
  const move = suffering(s);
  r.fact("legal(suffer)", !!move && legal(s, move), "suffer");
  r.fact("chooser(suffer)", s.pendingChoice?.chooser ?? null, "suffer");
  if (move) return attempt(s, move);
  const end = option(s, /end the run/i);
  return end ? raw(s, end) : s;
}

/** The ice on HQ is encountered, by The Noble Path or by a basic run. */
function toHqIce(b: Board, ice: string, noble: boolean, grip: number) {
  b.ice(ice, "hq");
  const path = noble ? b.grip("the-noble-path")[0] : undefined;
  b.grip(...gambles(grip));
  const s = path ? playRun(b.s, path, "hq") : run(b.s, "hq");
  return through(s, atEncounter, []);
}

const obokata =
  (noble: boolean): Driver =>
  (r) => {
    const b = new Board(r, "runner", 5);
    const [agenda, server] = b.remote("obokata-protocol");
    const path = noble ? b.grip("the-noble-path")[0] : undefined;
    b.grip(...gambles(5));
    const mark = accessMark(b.s);
    let s = path ? playRun(b.s, path, server) : run(b.s, server);
    s = r.snap(noble ? "play" : "run", toAccessOf(s, agenda));
    if (s.run?.accessingCardId !== agenda) {
      throw new Error(`the agenda is not being accessed: ${what(s)}`);
    }
    r.fact("accessed", accessedAfter(s, mark), "play");
    const move = steal(agenda);
    r.fact("legal(steal)", legal(s, move), "steal");
    s = drive(attempt(s, move), idle);
    r.snap("steal", s);
    r.snap("end", s);
  };

const semak =
  (noble: boolean): Driver =>
  (r) => {
    const b = new Board(r, "runner", 5);
    let s = toHqIce(b, "semak-samun", noble, noble ? 3 : 5);
    r.snap(noble ? "play" : "run", s);
    s = drive(raw(s, { type: "pass_window" }), (x) => !x.run);
    r.snap("suffer", suffer(r, s));
  };

/** Fairchild is encountered and its first three subroutines are paid for. */
function fairchildToLast(r: Report, b: Board, noble: boolean): GameState {
  const thing = b.rig("same-old-thing");
  let s = toHqIce(b, "fairchild", noble, 3);
  r.snap(noble ? "play" : "run", s);
  s = drive(raw(s, { type: "pass_window" }), (x) => !x.run);
  // With more than one installed card, the Runner also picks which.
  const picking: Action = { type: "choose_trash_program", cardId: thing };
  const stop = (x: GameState): boolean => !x.run || legal(x, picking);
  for (const wanted of [/pay 4/i, /pay 4/i, /trash/i]) {
    const pay = option(s, wanted);
    if (!pay) throw new Error(`no option ${wanted}: ${what(s)}`);
    // A last subroutine with nothing to choose ends the run with this payment.
    r.snapFor("subs-1-3", "run.active", s);
    s = drive(raw(s, pay), stop);
    if (s.run && legal(s, picking)) {
      s = drive(raw(s, picking), (x) => !x.run);
    }
  }
  if (s.cards[thing]?.zone !== "runner:heap") {
    throw new Error(`Same Old Thing was not trashed: ${what(s)}`);
  }
  return r.snap("subs-1-3", s);
}

const fairchild =
  (noble: boolean): Driver =>
  (r) => {
    const b = new Board(r, "runner", 8);
    const s = suffer(r, fairchildToLast(r, b, noble));
    r.snap("suffer", s);
    handSize(r, "suffer", s);
  };

/** Leverage is played after a run on HQ this turn, and the Corp answers. */
function leverage(r: Report, installed: string, corpTakes: boolean) {
  const b = new Board(r, "runner", 6);
  const cardId = b.rig(installed);
  if (installed === "light-the-fire") b.remote("pad-campaign");
  const [event] = b.grip("leverage", ...gambles(3));
  stackOf(b, 5);
  b.s.runner.clicks = 2;
  b.s.turn.successfulHqRunThisTurn = true;
  b.s.turn.successfulRunServersThisTurn = ["hq"];
  let s = play(b.s, event!);
  r.fact("chooser(leverage)", s.pendingChoice?.chooser ?? null, "leverage");
  const answer = option(s, corpTakes ? /^take/i : /^(do not|decline|don)/i);
  if (!answer) throw new Error(`no answer to Leverage: ${what(s)}`);
  s = r.snap("leverage", drive(raw(s, answer), idle));
  return { cardId, s };
}

const leverageZer0 =
  (corpTakes: boolean): Driver =>
  (r) => {
    const { cardId, s } = leverage(r, "zer0", corpTakes);
    const move = use(cardId, "zer0");
    r.fact("legal(zer0)", legal(s, move), "zer0");
    r.snap("zer0", attempt(s, move));
  };

function leverageFire(r: Report): void {
  const { cardId, s: start } = leverage(r, "light-the-fire", false);
  const move = use(cardId, "ltf-run");
  r.fact("legal(light-the-fire)", legal(start, move), "light-the-fire");
  const s = r.snap("light-the-fire", attempt(start, move));
  handSize(r, "light-the-fire", s);
}

function calderaObokata(r: Report): void {
  const b = new Board(r, "runner", 6);
  const caldera = b.rig("caldera");
  const [agenda, server] = b.remote("obokata-protocol");
  b.grip(...gambles(5));
  let s = r.snap("run", toAccessOf(run(b.s, server), agenda));
  s = attempt(s, steal(agenda));
  r.fact(
    "legal(caldera)",
    legal(s, use(caldera, "caldera-prevent")),
    "caldera",
  );
  r.snap("steal", drive(s, idle));
}

function filterZer0(r: Report): void {
  const b = new Board(r, "runner", 6);
  const filter = b.rig("feedback-filter");
  const zer0 = b.rig("zer0");
  b.grip(...gambles(3));
  stackOf(b, 5);
  const s = attempt(b.s, use(zer0, "zer0"));
  r.fact(
    "legal(feedback-filter)",
    legal(s, use(filter, "ff-net")),
    "feedback-filter",
  );
  r.snap("zer0", drive(s, idle));
}

function filterFairchild(r: Report): void {
  const b = new Board(r, "runner", 11);
  const filter = b.rig("feedback-filter");
  const start = fairchildToLast(r, b, false);
  const move = suffering(start);
  if (!move) throw new Error(`no damage to suffer: ${what(start)}`);
  const s = attempt(start, move);
  r.fact(
    "legal(feedback-filter)",
    legal(s, use(filter, "ff-core")),
    "feedback-filter",
  );
  r.snap("suffer", s);
  handSize(r, "suffer", s);
}

export const drivers: Record<string, Driver> = {
  "1.16.1b-noble-path-obokata#a": obokata(true),
  "1.16.1b-noble-path-obokata#b": obokata(false),
  "1.16.1b-noble-path-semak-samun#a": semak(true),
  "1.16.1b-noble-path-semak-samun#b": semak(false),
  "1.16.1b-noble-path-fairchild#a": fairchild(true),
  "1.16.1b-noble-path-fairchild#b": fairchild(false),
  "1.16.1b-leverage-zer0#a": leverageZer0(false),
  "1.16.1b-leverage-zer0#b": leverageZer0(true),
  "1.16.1b-leverage-light-the-fire": leverageFire,
  "1.16.1a-caldera-obokata": calderaObokata,
  "1.16.1a-feedback-filter-zer0": filterZer0,
  "1.16.1a-feedback-filter-fairchild": filterFairchild,
};
