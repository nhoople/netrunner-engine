/**
 * Drivers for the whole-cost cases of `area-15.json`: a cost is offered only
 * when all of it can be paid, and is paid whole or not at all (CR 1.16). A
 * driver builds the position, plays the listed steps and reports. It does not
 * say what should happen.
 *
 * The batch's own keys used here:
 * - `legal(<step>)`: whether the engine lists and accepts that step's move.
 * - `runner.stack`: the number of cards in the stack.
 * - `exposed(<title>)`: whether the Runner was shown that card.
 * - `chooser(pay)`: the player whose choice the payment is.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { getPublicView } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  corpInstall,
  declineOffer,
  newGame,
  play,
  rez,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";
import { walk } from "../helpers/walk.js";
import {
  attempt,
  legal,
  names,
  option,
  playStep,
  steal,
  trash,
  use,
  withNumbers,
} from "./area-15-credits.drivers.js";
import {
  accessedAfter,
  accessMark,
  drive,
  idle,
  raw,
  run,
  stackOf,
  toAccessOf,
  what,
} from "./driving.js";
import type { Driver } from "./driving.js";
import { accessCard, Board, offered } from "./harness.js";
import type { Report } from "./harness.js";

const DANIELA = "daniela-jorge-inacio";

const stackSize = (r: Report, label: string, s: GameState): void =>
  r.fact("runner.stack", s.runner.deck.length, label);

/** Play on until the game is idle, a choice opens, or a card may be accessed. */
const settle = (s: GameState): GameState =>
  drive(s, (x) => idle(x) || offered(x, "access_card").length > 0);

/** The Runner accesses `cardId` in the root of `server`. */
function access(s: GameState, server: string, cardId: string): GameState {
  s = toAccessOf(run(s, server), cardId);
  if (s.run?.accessingCardId !== cardId) {
    throw new Error(`${cardId} is not being accessed: ${what(s)}`);
  }
  return s;
}

const obokata =
  (grip: number): Driver =>
  (r) => {
    const b = new Board(r, "runner", 5);
    const [, server] = b.remote(DANIELA, true);
    const agenda = b.root("obokata-protocol", server);
    b.grip(...Array.from({ length: grip }, () => "sure-gamble"));
    stackOf(b, 10);
    let s = r.snap("access", access(b.s, server, agenda));
    const move = steal(agenda);
    r.fact("legal(steal)", legal(s, move), "steal");
    s = r.snap("steal", settle(attempt(s, move)));
    stackSize(r, "steal", s);
    r.fact("game.over", Boolean(s.done), "steal");
  };

function danielaTrash(r: Report): void {
  const b = new Board(r, "runner", 3);
  const [daniela, server] = b.remote(DANIELA, true);
  b.grip(...Array.from({ length: 5 }, () => "sure-gamble"));
  stackOf(b, 10);
  let s = r.snap("access", access(b.s, server, daniela));
  const move = trash(daniela);
  r.fact("legal(trash)", legal(s, move), "trash");
  s = r.snap("trash", settle(attempt(s, move)));
  stackSize(r, "trash", s);
}

function dormFunhouse(r: Report): void {
  const b = new Board(r, "runner", 5);
  b.s.runner.clicks = 4;
  const dorm = b.rig("dorm-computer");
  b.card(dorm).powerCounters = 4;
  b.ice("funhouse", "hq");
  let s = raw(b.s, use(dorm, "dorm-computer-run"));
  const server = option(s, /run:hq/);
  if (server) s = raw(s, server);
  s = r.snap("run", s);
  s = r.snap(
    "encounter",
    walk(s, (x) => !x.run || !!x.pendingChoice),
  );
  const tag = option(s, /take 1 tag/i);
  r.fact("legal(take-tag)", !!tag && legal(s, tag), "take-tag");
  if (tag) s = attempt(s, tag);
  // Where the tag is not taken, the encounter ability ends the run.
  else if (s.pendingChoice) s = raw(s, option(s, /./)!);
  r.snap("take-tag", s);
}

const scammer =
  (credits: number): Driver =>
  (r) => {
    let s = withNumbers(
      newGame({ hq: ["pad-campaign"], runnerIdentity: "419-amoral-scammer" }),
      { corp: credits },
    );
    names(r, s, "pad-campaign-1");
    s = r.snap("install", corpInstall(s, "pad-campaign-1", "new"));
    s = r.snap("use-419", takeOffer(s));
    const pay = option(s, /^pay/i);
    r.fact("chooser(pay)", s.pendingChoice?.chooser ?? null, "pay");
    r.fact("legal(pay)", !!pay && legal(s, pay), "pay");
    const next = pay && legal(s, pay) ? pay : option(s, /^allow expose/i);
    if (next) s = attempt(s, next);
    // Before an expose the Corp may rez a card; it does not here.
    if (option(s, /^decline/i)) s = declineOffer(s);
    s = toCorpAction(s);
    r.snap("pay", s);
    const shown = getPublicView(s, "runner").reveals.flatMap((e) =>
      e.cards.map((c) => c.title),
    );
    r.fact("exposed(PAD Campaign)", shown.includes("PAD Campaign"), "pay");
  };

const shattered =
  (credits: number): Driver =>
  (r) => {
    const b = new Board(r, "runner", 5);
    b.s.corp.credits = credits;
    const [card, server] = b.remote("shattered-remains");
    b.card(card).advancementCounters = 1;
    b.rig("clone-chip");
    const s = r.snap("access", toAccessOf(run(b.s, server), card));
    playStep(r, "pay", s, option(s, /^pay/i));
  };

function twoSnares(r: Report): void {
  const b = new Board(r, "runner", 5);
  setZone(b.s, "corp:hq", []);
  b.hq("snare", "snare");
  b.s.corp.credits = 4;
  b.rig("hq-interface");
  b.grip(...Array.from({ length: 7 }, () => "sure-gamble"));
  const next = (s: GameState): GameState =>
    raw(s, offered(s, "access_card")[0]!);
  const toAccess = (s: GameState): GameState =>
    drive(s, (x) => offered(x, "access_card").length > 0);

  let s = toAccess(run(b.s, "hq"));
  const mark = accessMark(s);
  s = r.snap("access-1", next(s));
  s = playStep(r, "pay-1", s, option(s, /^pay 4/i));
  s = r.snap("access-2", next(toAccess(raw(s, { type: "finish_access" }))));
  s = playStep(r, "pay-2", s, option(s, /^pay 4/i));
  r.fact("accessed", accessedAfter(s, mark), "pay-2");
}

const isolation =
  (otherResource: boolean): Driver =>
  (r) => {
    const b = new Board(r, "runner", 3);
    b.s.runner.clicks = 2;
    const sot = b.rig("same-old-thing");
    if (otherResource) b.card(b.rig("daily-casts")).hostedCredits = 6;
    const [event] = b.heap("isolation");
    let s = b.s;
    const using = use(sot, "sot-play");
    r.fact("legal(use)", legal(s, using), "play");
    s = r.snap("use", attempt(s, using));
    const pick = option(s, new RegExp(`${event}|Isolation`));
    r.fact("legal(play)", !!pick && legal(s, pick), "play");
    if (pick) s = attempt(s, pick);
    const cost = option(s, /Daily Casts/);
    if (cost) s = raw(s, cost);
    r.snap("play", s);
  };

const mutate =
  (rezzedIce: boolean): Driver =>
  (r) => {
    const b = new Board(r, "corp", 10);
    setZone(b.s, "corp:hq", []);
    b.s.corp.clicks = 3;
    b.s.runner.tags = 1;
    const [subcontract] = b.hq("subcontract", "mutate");
    if (rezzedIce) {
      b.ice("ice-wall", "hq");
      b.rd("enigma");
    }
    let s = b.s;
    const playing: Action = {
      type: "play_operation",
      cardId: subcontract!,
    };
    r.fact("legal(subcontract)", legal(s, playing), "resolve");
    s = r.snap("subcontract", attempt(s, playing));
    const pick = option(s, /Mutate/);
    r.fact("legal(mutate)", !!pick && legal(s, pick), "resolve");
    if (pick) s = attempt(s, pick);
    s = r.snap("mutate", s);
    // Which ice to trash and where the found ice goes have one answer here.
    for (let i = 0; i < 6 && s.pendingChoice; i++) {
      s = raw(
        s,
        option(s, /Ice Wall/) ??
          option(s, /done|decline|stop|no more|finish/i) ??
          option(s, /./)!,
      );
    }
    r.snap("resolve", s);
  };

function plutus(r: Report): void {
  let s = newGame({
    hq: ["plutus", "hedge-fund", "beanstalk-royalties", "celebrity-gift"],
    rd: Array<string>(4).fill("ice-wall"),
  });
  setZone(s, "corp:hq", [
    "plutus-1",
    "hedge-fund-1",
    "beanstalk-royalties-1",
    "celebrity-gift-1",
  ]);
  names(r, s, "plutus-1", "hedge-fund-1");
  s = corpInstall(s, "plutus-1", "new");
  // Plutus's rez cost puts the three transactions faceup in Archives.
  s = toRunnerAction(takeOffer(rez(s, "plutus-1")));
  s = toTurnBeginChoice(withNumbers(s, { corp: 4 }), "corp");
  s = r.snap("turn-begins", s);
  playStep(r, "play", s, option(s, /Hedge Fund/));
}

function gagarin(r: Report): void {
  const b = new Board(r, "runner", 0);
  b.identity("corp", "gagarin-deep-space-expanding-the-horizon");
  const [pad, server] = b.remote("pad-campaign");
  b.card(b.rig("ghost-runner")).hostedCredits = 1;
  let s = drive(run(b.s, server), (x) => offered(x, "access_card").length > 0);
  const mark = accessMark(s);
  s = r.snap("run", accessCard(s, pad));
  s = playStep(r, "pay", s, option(s, /^pay 1/i));
  s = drive(s, (x) => accessedAfter(x, mark).length > 0);
  r.snap("access", s);
  r.fact("accessed", accessedAfter(s, mark), "access");
}

function carnivore(r: Report): void {
  const b = new Board(r, "runner", 0);
  b.rig("carnivore");
  const [pad, server] = b.remote("pad-campaign");
  b.grip("strike-fund", "sure-gamble", "sure-gamble");
  let s = r.snap("access", access(b.s, server, pad));
  const using: Action = { type: "access_trash_from_grip" };
  r.fact("legal(carnivore)", legal(s, using), "carnivore");
  s = attempt(s, using);
  for (const title of [/Strike Fund/, /Sure Gamble/]) {
    const pick = option(s, title);
    if (pick) s = raw(s, pick);
  }
  s = r.snap("carnivore", s);
  const gain = option(s, /gain 2/i);
  if (gain) s = raw(s, gain);
  r.snap("strike-fund", settle(s));
}

function sundew(r: Report): void {
  const b = new Board(r, "runner", 5);
  const [, server] = b.remote("sundew", true);
  b.s.corp.credits = 1;
  r.snap("run", run(b.s, server));
}

function valentao(r: Report): void {
  const b = new Board(r, "runner", 5);
  b.remote("broadcast-square", true);
  const ice = b.ice("valentao", "hq", false);
  b.s.corp.credits = 10;
  b.s.runner.tags = 1;
  const rezzing: Action = { type: "rez_ice", cardId: ice };
  let s = walk(run(b.s, "hq"), (x) => legal(x, rezzing));
  s = r.snap("approach", s);
  r.fact("legal(rez)", legal(s, rezzing), "rez");
  s = attempt(s, rezzing);
  const tag = option(s, /tag/i);
  if (tag) s = raw(s, tag);
  r.snap("rez", s);
}

function focusGroup(r: Report): void {
  const b = new Board(r, "corp", 8);
  setZone(b.s, "runner:grip", []);
  b.s.turn.successfulRunLastTurn = true;
  const [op] = b.hq("focus-group");
  b.grip("sure-gamble", "sure-gamble", "sure-gamble");
  let s = play(b.s, op!);
  s = r.snap("play", raw(s, option(s, /event/i)!));
  s = r.snap("choose-x", raw(s, option(s, /X=2|^2$/)!));
  playStep(r, "pay", s, option(s, /^pay 2/i));
}

export const drivers: Record<string, Driver> = {
  "1.16.10b-daniela-obokata#a": obokata(5),
  "1.16.10b-daniela-obokata#b": obokata(4),
  "1.16.10b-daniela-obokata#c": obokata(6),
  "1.16.10b-daniela-basic-trash": danielaTrash,
  "1.16.1b-dorm-computer-funhouse": dormFunhouse,
  "1.16.11b-419-expose#a": scammer(0),
  "1.16.11b-419-expose#b": scammer(1),
  "1.16.11a-shattered-remains#a": shattered(0),
  "1.16.11a-shattered-remains#b": shattered(1),
  "1.16.1-two-snares": twoSnares,
  "1.16.10b-same-old-thing-isolation#a": isolation(true),
  "1.16.10b-same-old-thing-isolation#b": isolation(false),
  "1.16.10b-subcontract-mutate#a": mutate(true),
  "1.16.10b-subcontract-mutate#b": mutate(false),
  "1.16.4b-plutus-hedge-fund": plutus,
  "1.16.10c-gagarin-ghost-runner": gagarin,
  "1.16.3-carnivore-strike-fund": carnivore,
  "1.2.4-sundew-pay#a": sundew,
  "1.16.1b-broadcast-square-valentao#b": valentao,
  "1.16.11a-focus-group-no-target": focusGroup,
};
