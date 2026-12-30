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
 * - `trashCost(<title>)`: that card's trash cost as the engine works it out.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { getPublicView, runnerTrashCostForCard } from "../../src/index.js";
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
import { createRemoteServer } from "../../src/state/install/installCorp.js";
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
const SEBASTIAO = "sebastiao-souza-pessoa-activist-organizer";
const HQ_THREE = ["hedge-fund", "ipo", "ice-wall"];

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

/** Report who is asked for Daniela's additional cost, and decline to pay it. */
function declineHer(r: Report, s: GameState): GameState {
  const no = option(s, /^do not trash/i);
  r.fact("chooser(decline)", s.pendingChoice?.chooser ?? null, "decline");
  r.fact("legal(decline)", !!no && legal(s, no), "decline");
  return no ? attempt(s, no) : s;
}

/** Daniela is accessed in a remote; the Runner has `card` and a grip. */
function accessHer(r: Report, card: string, grip: number, rezzed = true) {
  const b = new Board(r, "runner", 10);
  const cardId = b.rig(card);
  if (card === "imp") b.card(cardId).virusCounters = 2;
  const [daniela, server] = b.remote(DANIELA, rezzed);
  b.grip(...Array.from({ length: grip }, () => "sure-gamble"));
  stackOf(b, 10);
  return { cardId, daniela, s: access(b.s, server, daniela) };
}

const danielaImp =
  (grip: number, answer?: "pay" | "decline", rezzed = true): Driver =>
  (r) => {
    const { daniela, s: start } = accessHer(r, "imp", grip, rezzed);
    const using: Action = { type: "access_trash_with_virus", cardId: daniela };
    r.fact("legal(imp)", legal(start, using), "imp");
    let s = r.snap("imp", attempt(start, using));
    if (!answer) return stackSize(r, "imp", s);
    if (answer === "pay") {
      const yes = option(s, /^pay the additional cost/i);
      r.fact(
        "chooser(pay-additional)",
        s.pendingChoice?.chooser ?? null,
        "pay-additional",
      );
      if (yes) s = attempt(s, yes);
      s = r.snap("pay-additional", s);
      return stackSize(r, "pay-additional", s);
    }
    s = r.snap("decline", declineHer(r, s));
    stackSize(r, "decline", s);
    r.fact(
      "legal(basic-trash-after)",
      legal(s, trash(daniela)),
      "basic-trash-after",
    );
  };

function danielaGourmand(r: Report): void {
  const { cardId, daniela, s: start } = accessHer(r, "gourmand", 5);
  const using: Action = {
    type: "access_trash_self_non_agenda_draw",
    cardId: daniela,
    gourmandId: cardId,
  };
  r.fact("legal(gourmand)", legal(start, using), "gourmand");
  let s = r.snap("gourmand", attempt(start, using));
  s = r.snap("decline", declineHer(r, s));
  stackSize(r, "decline", s);
}

function danielaCarnivore(r: Report): void {
  const { s: start } = accessHer(r, "carnivore", 3);
  const using: Action = { type: "access_trash_from_grip" };
  r.fact("legal(carnivore)", legal(start, using), "carnivore");
  let s = attempt(start, using);
  for (let n = 0; n < 2; n++) {
    const pick = option(s, /Sure Gamble/);
    if (pick) s = raw(s, pick);
  }
  s = r.snap("carnivore", s);
  stackSize(r, "carnivore", s);
}

function danielaByAnyMeans(r: Report): void {
  const b = new Board(r, "runner", 10);
  const [daniela, server] = b.remote(DANIELA, true);
  const [event] = b.grip(
    "by-any-means",
    ...Array.from({ length: 5 }, () => "sure-gamble"),
  );
  stackOf(b, 10);
  let s = toRunnerAction(play(b.s, event));
  s.runner.credits = 10;
  s = r.snap(
    "access",
    walk(run(s, server), (x) => !x.run || !!option(x, /^do not trash/i)),
  );
  s = r.snap("decline", declineHer(r, s));
  stackSize(r, "decline", s);
  const move = trash(daniela);
  r.fact("legal(basic-trash)", legal(s, move), "decline");
  s = r.snap("basic-trash", attempt(s, move));
  stackSize(r, "basic-trash", s);
}

function danielaOperative(r: Report): void {
  const b = new Board(r, "runner", 10);
  const operative = b.rig("political-operative");
  b.remote(DANIELA, true);
  b.grip(...Array.from({ length: 5 }, () => "sure-gamble"));
  stackOf(b, 10);
  // To the paid ability window after an action.
  const start = raw(b.s, { type: "basic_gain_credit" });
  start.runner.credits = 10;
  const using = use(operative, "political-operative-trash");
  r.fact("legal(operative)", legal(start, using), "operative");
  let s = attempt(start, using);
  // X is her trash cost.
  const target = option(s, /X = 2/);
  if (target) s = attempt(s, target);
  s = r.snap("operative", s);
  s = r.snap("decline", declineHer(r, s));
  stackSize(r, "decline", s);
}

/** Political Operative with X = 4 beside a rezzed PAD Campaign. */
const operativeX =
  (credits: number, protocol = false) =>
  (r: Report): void => {
    const b = new Board(r, "runner", 10);
    const operative = b.rig("political-operative");
    const [pad] = b.remote("pad-campaign", true);
    if (protocol) b.remote("encryption-protocol", true);
    // To the paid ability window after an action.
    const start = raw(b.s, { type: "basic_gain_credit" });
    start.runner.credits = credits;
    const step = credits === 4 && !protocol ? "pay" : "use";
    if (protocol) {
      r.fact(
        "trashCost(PAD Campaign)",
        runnerTrashCostForCard(start, pad),
        step,
      );
    }
    const asked = attempt(start, use(operative, "political-operative-trash"));
    const x = option(asked, /X = 4/);
    // The case asks for X = 4 and PAD Campaign trashed. An X that matches no
    // rezzed card may still be named (CR 1.16.2c), and trashes nothing.
    const trashesPad = !!x && (step === "pay" || !!option(asked, /X = 4.*PAD/));
    r.fact(`legal(${step})`, trashesPad, step);
    if (!x || !trashesPad) {
      r.snap(step, start);
      return;
    }
    const s = r.snap(step, raw(asked, x));
    const target = option(s, /PAD Campaign/);
    r.snap("trash", target ? attempt(s, target) : s);
    const atOnce =
      "PAD Campaign is the only match, so it is trashed in the step that pays the cost";
    r.cannotObserve("zone(PAD Campaign)", atOnce);
    r.cannotObserve("rezzed(PAD Campaign)", atOnce);
  };

function danielaApocalypse(r: Report): void {
  const b = new Board(r, "runner", 10);
  b.remote(DANIELA, true);
  b.remote("pad-campaign");
  b.ice("ice-wall", "hq", false);
  const [event] = b.grip(
    "apocalypse",
    ...Array.from({ length: 5 }, () => "sure-gamble"),
  );
  stackOf(b, 10);
  b.s.turn.successfulHqRunThisTurn = true;
  b.s.turn.successfulRdRunThisTurn = true;
  b.s.turn.successfulArchivesRunThisTurn = true;
  let s = r.snap("apocalypse", play(b.s, event));
  s = r.snap("decline", declineHer(r, s));
  stackSize(r, "decline", s);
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
    if (otherResource) b.loaded(b.rig("daily-casts"), "hostedCredits", 6);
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
  b.loaded(b.rig("ghost-runner"), "hostedCredits", 1);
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
  s = r.snap("approach-ice", s);
  r.fact("legal(rez)", legal(s, rezzing), "rez");
  s = attempt(s, rezzing);
  const tag = option(s, /tag/i);
  if (tag) s = raw(s, tag);
  r.snap("rez", s);
}

const socialEngineering =
  (xanadu: boolean): Driver =>
  (r) => {
    const b = new Board(r, "runner", 5);
    b.s.corp.credits = 10;
    if (xanadu) b.rig("xanadu");
    const ice = b.ice("ice-wall", "hq", false);
    const [event] = b.grip("social-engineering");
    let s = raw(play(b.s, event!), {
      type: "choose_option",
      optionId: `soc:${ice}`,
    });
    s = r.snap("play", s);
    const rezzing: Action = { type: "rez_ice", cardId: ice };
    s = walk(run(toRunnerAction(s), "hq"), (x) => legal(x, rezzing));
    r.snap("rez", attempt(s, rezzing));
  };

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

/**
 * The Corp trashes Manuel Lattes de Moura with the basic action, picking HQ
 * cards in the order Hedge Fund, IPO, Ice Wall.
 */
const trashManuel =
  (identity: string, threat: boolean, hq: string[]): Driver =>
  (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("runner", identity);
    if (threat) b.scored("corp", "government-contracts");
    const held = b.hq(...hq);
    const manuel = b.rig("manuel-lattes-de-moura");
    b.s.runner.tags = 1;
    const action: Action = { type: "basic_trash_resource", cardId: manuel };
    r.fact("legal(trash)", legal(b.s, action), "trash");
    let s = attempt(b.s, action);
    for (const id of held) {
      const pick = option(s, new RegExp(`^cost-card:${id}$`));
      if (pick) s = raw(s, pick);
    }
    r.snap("trash", s);
  };

/**
 * The Corp installs one card at Diwan's server with the basic action,
 * trashing nothing first; Enigma protects that server already.
 */
const installAtDiwan =
  (credits: number, eden: boolean, title: "ice-wall" | "pad-campaign") =>
  (r: Report): void => {
    const b = new Board(r, "corp", credits);
    b.identity("corp", "nbn-making-news");
    if (eden) b.scored("corp", "eden-fragment");
    const server = title === "ice-wall" ? "hq" : createRemoteServer(b.s).id;
    b.ice("enigma", server);
    const diwan = b.rig("diwan");
    b.s.cards[diwan]!.chosenServerId = server;
    const [cardId] = b.hq(title);
    const action: Action = {
      type: "basic_install",
      cardId: cardId!,
      destination: {
        kind: title === "ice-wall" ? "protect" : "remote_root",
        serverId: server,
      },
    };
    r.fact("legal(install)", legal(b.s, action), "install");
    r.snap("install", settle(attempt(b.s, action)));
  };

/**
 * The Runner's action, 10 credits, `clicks` left, with a card in the root of
 * Archives that adds a cost to run it. Each `check` is only looked up in the
 * legal actions; `take` is looked up and taken.
 */
const runOnArchives =
  (
    upgrade: "hired-help" | "ruhr-valley",
    clicks: number,
    agenda: boolean,
    check: readonly RunWay[],
    take?: RunWay,
  ) =>
  (r: Report): void => {
    const b = new Board(r, "runner", 10);
    b.root(upgrade, "archives", true);
    const sneakdoor = b.rig("sneakdoor-beta");
    const [laundry] = b.grip("dirty-laundry");
    if (agenda) b.scored("runner", "hostile-takeover");
    b.s.runner.clicks = clicks;
    const ways: Record<RunWay, Action> = {
      "basic-archives": { type: "basic_run", serverId: "archives" },
      "basic-rd": { type: "basic_run", serverId: "rd" },
      "dirty-laundry": {
        type: "play_event",
        cardId: laundry!,
        serverId: "archives",
      },
      "dirty-laundry-archives": {
        type: "play_event",
        cardId: laundry!,
        serverId: "archives",
      },
      sneakdoor: {
        type: "use_paid_ability",
        cardId: sneakdoor,
        abilityId: "sneakdoor-run",
        serverId: "archives",
      },
    };
    for (const way of check) {
      r.fact(`legal(${way})`, legal(b.s, ways[way]), way);
    }
    if (!take) return;
    r.fact(`legal(${take})`, legal(b.s, ways[take]), take);
    r.snap(take, attempt(b.s, ways[take]));
  };

/** Put a Corp current in play. */
function activeCurrent(b: Board, defId: string): void {
  const [current] = b.hq(defId);
  setZone(b.s, "corp:play-area", [current!]);
  b.card(current!).faceup = true;
}

/** The first run of the turn, with every cost to run that server on it. */
const firstRun =
  (
    label: string,
    serverId: "archives" | "hq" | "rd",
    on: {
      clicks: number;
      credits: number;
      current?: string;
      corp?: string;
      runner?: string;
      ruhr?: boolean;
      rig?: string;
      event?: string;
    },
  ) =>
  (r: Report): void => {
    const b = new Board(r, "runner", on.credits);
    if (on.corp) b.identity("corp", on.corp);
    if (on.runner) b.identity("runner", on.runner);
    if (on.ruhr) b.root("ruhr-valley", "archives", true);
    if (on.rig) b.rig(on.rig);
    if (on.current) {
      activeCurrent(b, on.current);
    }
    const action: Action = on.event
      ? { type: "play_event", cardId: b.grip(on.event)[0]!, serverId }
      : { type: "basic_run", serverId };
    b.s.runner.clicks = on.clicks;
    r.fact(`legal(${label})`, legal(b.s, action), label);
    const after = attempt(b.s, action);
    r.snap(label, after);
    reportRunServer(r, label, after);
  };
const earthStation = "earth-station-sea-headquarters";

const SERVER_NAMES: Record<string, string> = {
  archives: "Archives",
  hq: "HQ",
  rd: "R&D",
};
const reportRunServer = (r: Report, label: string, s: GameState): void => {
  if (!s.run) return;
  r.fact("run.server", SERVER_NAMES[s.run.attackedServerId], label);
};

/** Bribery on HQ beside Earth Station: which X may be announced, or play it. */
const bribery =
  (credits: number, ken: boolean, tried: number, play?: string) =>
  (r: Report): void => {
    const b = new Board(r, "runner", credits);
    b.identity("corp", earthStation);
    if (ken) b.identity("runner", "ken-express-tenma-disappeared-clone");
    const [card] = b.grip("bribery");
    const event: Action = { type: "play_event", cardId: card!, serverId: "hq" };
    const asked = attempt(b.s, event);
    const announce = (x: number) => option(asked, new RegExp(`^X = ${x}$`));
    for (let x = 0; x <= tried; x += 1) {
      const action = announce(x);
      r.fact(`legal(x-${x})`, !!action && legal(asked, action), `x-${x}`);
    }
    if (!play) return;
    const payable = Array.from({ length: credits + 2 }, (_, x) => x).filter(
      (x) => announce(x),
    );
    const highest = announce(Math.max(...payable));
    r.fact(`legal(${play})`, !!highest && legal(asked, highest), play);
    const after = r.snap(play, highest ? attempt(asked, highest) : asked);
    reportRunServer(r, play, after);
  };

/** Reprise with 1 click, adding `added` to HQ before its run on R&D. */
const reprise =
  (added: "ruhr-valley" | "pad-campaign", step: string) =>
  (r: Report): void => {
    const b = new Board(r, "runner", 2);
    b.s.turn.agendaPointsStolenThisTurn = 1;
    const cards = {
      "ruhr-valley": b.root("ruhr-valley", "rd", true),
      "pad-campaign": b.remote("pad-campaign")[0],
    };
    const [card] = b.grip("reprise");
    b.s.runner.clicks = 1;
    const event: Action = { type: "play_event", cardId: card!, serverId: "rd" };
    const asked = playStep(r, "reprise", b.s, event);
    // The engine takes the server with the play, and starts the run with the
    // answer that adds the card, so both later steps read this one state.
    const after = attempt(
      asked,
      option(asked, new RegExp(cards[added])) ?? event,
    );
    r.snap(step, after);
    r.fact("legal(run-rd)", after.run?.attackedServerId === "rd", "run-rd");
    r.snap("run-rd", after);
    reportRunServer(r, "run-rd", after);
  };

/** Always Be Running beside Enhanced Login Protocol, the first click unspent. */
const firstClickMust =
  (clicks: number, serverId: "hq" | "archives", steps: "decline" | "run") =>
  (r: Report): void => {
    const b = new Board(r, "runner", 5);
    b.rig("always-be-running");
    activeCurrent(b, "enhanced-login-protocol");
    b.s.runner.clicks = clicks;
    const asked = attempt(b.s, { type: "basic_run", serverId });
    const pay = option(asked, /and make the run/);
    if (steps === "run") {
      const after = playStep(r, "run-archives", asked, pay);
      reportRunServer(r, "run-archives", after);
      return;
    }
    r.fact("legal(pay)", !!pay && legal(asked, pay), "pay");
    const declined = playStep(r, "decline", asked, option(asked, /^Decline/));
    playStep(r, "gain-credit", declined, { type: "basic_gain_credit" });
  };

type RunWay =
  | "basic-archives"
  | "basic-rd"
  | "dirty-laundry"
  | "dirty-laundry-archives"
  | "sneakdoor";

export const drivers: Record<string, Driver> = {
  "run-cost-to-run-hired-help-no-agenda": runOnArchives(
    "hired-help",
    3,
    false,
    ["basic-archives", "dirty-laundry-archives", "basic-rd"],
  ),
  "run-cost-to-run-hired-help-no-agenda-sneakdoor": runOnArchives(
    "hired-help",
    3,
    false,
    [],
    "sneakdoor",
  ),
  "run-cost-to-run-hired-help-sneakdoor": runOnArchives(
    "hired-help",
    3,
    true,
    ["basic-archives", "dirty-laundry-archives"],
    "sneakdoor",
  ),
  "run-cost-to-run-hired-help-dirty-laundry": runOnArchives(
    "hired-help",
    3,
    true,
    [],
    "dirty-laundry",
  ),
  "run-cost-to-run-ruhr-valley-one-click": runOnArchives(
    "ruhr-valley",
    1,
    false,
    ["basic-archives", "dirty-laundry-archives"],
  ),
  "run-cost-to-run-ruhr-valley-one-click-sneakdoor": runOnArchives(
    "ruhr-valley",
    1,
    false,
    [],
    "sneakdoor",
  ),
  "run-cost-to-run-ruhr-valley-sneakdoor": runOnArchives(
    "ruhr-valley",
    2,
    false,
    [],
    "sneakdoor",
  ),
  "6.3.2b-costs-together#a": firstRun("run-archives", "archives", {
    clicks: 2,
    credits: 5,
    current: "enhanced-login-protocol",
    ruhr: true,
  }),
  "6.3.2b-costs-together#b": firstRun("run-archives", "archives", {
    clicks: 3,
    credits: 5,
    current: "enhanced-login-protocol",
    ruhr: true,
  }),
  "6.3.2b-costs-together#c": firstRun("run-rd", "rd", {
    clicks: 2,
    credits: 5,
    current: "enhanced-login-protocol",
    ruhr: true,
  }),
  "6.3.2b-costs-together#d": firstRun("run-hq", "hq", {
    clicks: 4,
    credits: 1,
    current: "service-outage",
    corp: earthStation,
  }),
  "6.3.2b-costs-together#e": firstRun("run-hq", "hq", {
    clicks: 4,
    credits: 2,
    current: "service-outage",
    corp: earthStation,
  }),
  "6.3.2b-costs-together#f": firstRun("run-rd", "rd", {
    clicks: 4,
    credits: 1,
    current: "service-outage",
    corp: earthStation,
  }),
  "6.3.2b-costs-together#g": firstRun("dirty-laundry", "archives", {
    clicks: 1,
    credits: 5,
    ruhr: true,
    rig: "swift",
    event: "dirty-laundry",
  }),
  "6.3.2b-costs-together#h": firstRun("early-bird", "hq", {
    clicks: 4,
    credits: 1,
    corp: earthStation,
    runner: "ken-express-tenma-disappeared-clone",
    event: "early-bird",
  }),
  "6.3.2b-costs-answers#a": bribery(0, true, 0, "play-bribery"),
  "6.3.2b-costs-answers#b": bribery(2, true, 3, "play-highest"),
  "6.3.2b-costs-answers#c": bribery(2, false, 3),
  "6.3.2b-costs-answers#d": reprise("ruhr-valley", "add-ruhr"),
  "6.3.2b-costs-answers#e": reprise("pad-campaign", "add-pad"),
  "6.3.2b-costs-answers#f": firstClickMust(4, "hq", "decline"),
  "6.3.2b-costs-answers#g": firstClickMust(1, "hq", "decline"),
  "6.3.2b-costs-answers#h": firstClickMust(4, "archives", "run"),
  "1.16.5a-eden-diwan-0": installAtDiwan(0, true, "ice-wall"),
  "1.16.5a-eden-diwan-1": installAtDiwan(1, true, "ice-wall"),
  "1.16.10b-diwan-ice-1": installAtDiwan(1, false, "ice-wall"),
  "1.16.10b-diwan-root-0": installAtDiwan(0, false, "pad-campaign"),
  "1.16.10b-daniela-obokata#a": obokata(5),
  "1.16.10b-daniela-obokata#b": obokata(4),
  "1.16.10b-daniela-obokata#c": obokata(6),
  "1.16.10b-daniela-basic-trash": danielaTrash,
  "1.16.10c-daniela-imp#a": danielaImp(5, "pay"),
  "1.16.10c-daniela-imp#b": danielaImp(5, "decline"),
  "1.16.10b-daniela-imp-one-card": danielaImp(1),
  "1.16.10a-daniela-gourmand": danielaGourmand,
  "1.16.10b-daniela-carnivore": danielaCarnivore,
  "1.16.10a-daniela-by-any-means": danielaByAnyMeans,
  "1.16.10a-daniela-political-operative": danielaOperative,
  "1.16.10a-daniela-apocalypse": danielaApocalypse,
  "1.16.2c-political-operative-x#a": operativeX(4),
  "1.16.2c-political-operative-x#b": operativeX(3),
  "1.16.2c-political-operative-x#c": operativeX(4, true),
  "1.8.6-daniela-unrezzed-imp": danielaImp(5, undefined, false),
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
  "1.2.1-social-engineering#a": socialEngineering(true),
  "1.2.1-social-engineering#b": socialEngineering(false),
  "1.16.10b-sebastiao-manuel-threat": trashManuel(SEBASTIAO, true, HQ_THREE),
  "1.16.10b-sebastiao-manuel-one-card-in-hq": trashManuel(SEBASTIAO, true, [
    "hedge-fund",
  ]),
  "1.16.10-sebastiao-manuel-no-threat": trashManuel(SEBASTIAO, false, HQ_THREE),
  "1.16.10-manuel-threat-plain-identity": trashManuel(
    "the-catalyst-convention-breaker",
    true,
    HQ_THREE,
  ),
};
