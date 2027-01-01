/**
 * Second reader, FX-prevention-windows: one driver per case in
 * `fx-prevention-windows.json`. Interrupt windows and traces: who is asked,
 * in what order, and that they may decline. A driver builds the position by
 * legal moves (tests/helpers/game.ts), sets only the credit pools, plays the
 * listed steps and reports. It does not say what should happen.
 *
 * `chooser(step)` is the player the legal list names for the step's move,
 * which is who a match host offers it to. `legal(step)` is whether that move
 * is listed.
 *
 * The batch's own keys (each explained in its `why`):
 * - `exposed(Snare!)`: whether the Runner was shown Snare! (CR 1.21.4).
 * - `runner.coreDamage`: the Runner's core damage counters.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { queryLegality } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { ServerId } from "../../src/state/types/servers.js";
import type { Side } from "../../src/state/types/shared.js";
import {
  act,
  corpInstall,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { accessFromHq } from "../helpers/setup.js";
import { walk } from "../helpers/walk.js";
import type { Driver } from "./driving.js";
import { atAction, drive, raw, revealed } from "./driving.js";
import type { Report } from "./harness.js";

type Move = (a: Action) => boolean;

/** Sure Gambles for a grip of `n` cards: the game builder adds one of its own. */
const GAMBLES = (n: number): string[] =>
  Array<string>(n - 1).fill("sure-gamble");

/** The card the Corp drew for the turn (CR 5.6.2). */
const DRAWN = "corp-asset-1";

const uses =
  (cardId: string, part = ""): Move =>
  (a) =>
    (a.type === "use_paid_ability" &&
      a.cardId === cardId &&
      a.abilityId.includes(part)) ||
    (a.type === "trigger_pending_trash_interrupt" && a.cardId === cardId);
const option =
  (part: string): Move =>
  (a) =>
    a.type === "choose_option" && a.optionId.includes(part);
/** Passing in an interrupt window: the imminent instruction goes on. */
const pass: Move = (a) =>
  a.type === "pass_window" || a.type.startsWith("accept_");
const corpSpends =
  (n: number): Move =>
  (a) =>
    a.type === "boost_trace" && a.credits === n;
const runnerSpends =
  (n: number): Move =>
  (a) =>
    a.type === "spend_link" && a.amount === n;

/** Start a run at the Runner's next action. */
const run = (s: GameState, server: string): GameState =>
  act(s, { type: "basic_run", serverId: server as ServerId });

const find = (s: GameState, move: Move) =>
  queryLegality(s).legal.find((e) => move(e.action));
const legal = (r: Report, s: GameState, step: string, move: Move): void =>
  r.fact(`legal(${step})`, find(s, move) !== undefined);
const chooser = (r: Report, s: GameState, step: string, move: Move): void =>
  r.fact(`chooser(${step})`, find(s, move)?.actor ?? "nobody");
const make = (s: GameState, move: Move): GameState => {
  const entry = find(s, move);
  if (!entry) {
    const listed = queryLegality(s).legal.map((e) => JSON.stringify(e.action));
    throw new Error(`not listed at ${s.timingKey}: ${listed.join(" ")}`);
  }
  return raw(s, entry.action);
};
/** Pass for as long as an interrupt window asks (a second window too). */
const passAll = (s: GameState): GameState => {
  for (let i = 0; i < 8 && !s.pendingChoice && !atAction(s); i++) {
    const asked =
      s.pendingDamage ||
      s.pendingTags ||
      s.pendingExpose ||
      s.pendingTrashPrevent ||
      s.pendingEndTheRun;
    if (!asked) break;
    s = make(s, pass);
  }
  return s;
};
const finish = (s: GameState): GameState => {
  for (let i = 0; i < 20 && !atAction(s); i++) {
    s = passAll(s);
    s = drive(s, (x) => atAction(x) || Boolean(x.pendingDamage));
  }
  return s;
};
const core = (r: Report, s: GameState): void =>
  r.fact("runner.coreDamage", s.runner.coreDamage ?? 0);

const FF = "feedback-filter-1";
const FF_NET = uses(FF, "net");
const FF_CORE = uses(FF, "core");

/** Snare! is accessed from HQ, its only card, with `card` in the rig. */
function snareAccessed(r: Report, card: string, credits: number): GameState {
  let s = newGame({ hq: ["snare"], grip: [card, ...GAMBLES(5)] });
  r.ids.set("Snare!", "snare-1");
  r.ids.set(card === "forger" ? "Forger" : "Feedback Filter", `${card}-1`);
  s = corpInstall(s, DRAWN, "new"); // HQ holds only Snare!
  s = runnerInstall(toRunnerAction(s), `${card}-1`);
  s.runner.credits = credits;
  s.corp.credits = 10;
  s = accessFromHq(startRun(s, "hq", "breach", null), "snare-1");
  r.snap("access", s);
  chooser(r, s, "snare-pay", option("pay"));
  legal(r, s, "snare-decline", option("decline"));
  return s;
}

/** Play on passively to the Snare! window that `move` could answer. */
const untilListed = (s: GameState, move: Move): GameState => {
  for (let i = 0; i < 4 && !find(s, move) && !atAction(s); i++) {
    if (!find(s, pass)) break;
    s = make(s, pass);
  }
  return s;
};

const filterUnused: Driver = (r) => {
  let s = snareAccessed(r, "feedback-filter", 6);
  s = untilListed(make(s, option("pay")), FF_NET);
  r.snap("snare-pay", s);
  legal(r, s, "ff-net", FF_NET);
  legal(r, s, "runner-pass", pass);
  chooser(r, s, "runner-pass", pass);
  s = make(s, pass);
  r.snap("runner-pass", s);
  r.snap("finish", finish(s));
};

const filterUsedOnce: Driver = (r) => {
  let s = snareAccessed(r, "feedback-filter", 6);
  s = untilListed(make(s, option("pay")), FF_NET);
  r.snap("snare-pay", s);
  chooser(r, s, "ff-net", FF_NET);
  s = make(s, FF_NET);
  r.snap("ff-net", s);
  legal(r, s, "ff-net-again", FF_NET);
  legal(r, s, "runner-pass", pass);
  chooser(r, s, "runner-pass", pass);
  s = make(s, pass);
  r.snap("runner-pass", s);
  r.snap("finish", finish(s));
};

const filterUnaffordable: Driver = (r) => {
  let s = snareAccessed(r, "feedback-filter", 2);
  s = make(s, option("pay"));
  r.snap("snare-pay", s);
  legal(r, s, "ff-net", FF_NET);
  legal(r, s, "ff-core", FF_CORE);
  r.snap("finish", finish(s));
};

const forgerUnused: Driver = (r) => {
  let s = snareAccessed(r, "forger", 6);
  s = make(s, option("pay"));
  r.snap("snare-pay", s);
  legal(r, s, "forger-prevent", uses("forger-1", "prevent"));
  legal(r, s, "runner-pass", pass);
  chooser(r, s, "runner-pass", pass);
  s = make(s, pass);
  r.snap("runner-pass", s);
  r.snap("finish", finish(s));
};

/** Infiltration is about to expose Snare!, Zaibatsu Loyalty rezzed. */
function exposeImminent(r: Report): GameState {
  let s = newGame({
    hq: ["zaibatsu-loyalty", "snare"],
    grip: ["infiltration", ...GAMBLES(4)],
  });
  r.ids.set("Zaibatsu Loyalty", "zaibatsu-loyalty-1");
  r.ids.set("Snare!", "snare-1");
  r.ids.set("Infiltration", "infiltration-1");
  s = corpInstall(s, "zaibatsu-loyalty-1", "new");
  s = rez(s, "zaibatsu-loyalty-1");
  s = toRunnerAction(corpInstall(s, "snare-1", "new"));
  s.corp.credits = 5;
  s.runner.credits = 5;
  s = play(s, "infiltration-1");
  s = make(s, option("expose"));
  if (s.pendingChoice?.options.some((o) => o.id.includes("snare-1"))) {
    s = make(s, option("snare-1"));
  }
  // The Corp is asked first whether it rezzes a card that could prevent this.
  if (s.pendingChoice) s = make(s, option("decline-rez"));
  r.snap("play", s);
  r.fact("exposed(Snare!)", revealed(s, "Snare!"), "play");
  return s;
}
const ZL_CREDIT = uses("zaibatsu-loyalty-1", "credit");
const ZL_TRASH = uses("zaibatsu-loyalty-1", "trash");

const loyaltyUnused: Driver = (r) => {
  let s = exposeImminent(r);
  legal(r, s, "zl-credit", ZL_CREDIT);
  legal(r, s, "zl-trash", ZL_TRASH);
  legal(r, s, "corp-pass", pass);
  chooser(r, s, "corp-pass", pass);
  s = make(s, pass);
  r.snap("corp-pass", s);
  s = finish(s);
  r.snap("finish", s);
  r.fact("exposed(Snare!)", revealed(s, "Snare!"), "finish");
};

const loyaltyPrevents: Driver = (r) => {
  let s = exposeImminent(r);
  chooser(r, s, "zl-credit", ZL_CREDIT);
  s = make(s, ZL_CREDIT);
  r.snap("zl-credit", s);
  legal(r, s, "zl-again", uses("zaibatsu-loyalty-1"));
  s = finish(s);
  r.snap("finish", s);
  r.fact("exposed(Snare!)", revealed(s, "Snare!"), "finish");
};

const constructUnused: Driver = (r) => {
  let s = newGame({
    hq: ["rototurret"],
    grip: ["sacrificial-construct", "corroder", ...GAMBLES(5)],
  });
  r.ids.set("Sacrificial Construct", "sacrificial-construct-1");
  r.ids.set("Corroder", "corroder-1");
  s = toRunnerAction(corpInstall(s, "rototurret-1", { ice: "hq" }));
  s = runnerInstall(s, "sacrificial-construct-1");
  s = runnerInstall(s, "corroder-1");
  s.corp.credits = 10;
  s = walk(run(s, "hq"), (x) => Boolean(x.pendingTrashPrevent), {
    rez: ["rototurret-1"],
  });
  r.cannotObserve(
    "chooser(target)",
    "the engine takes the only installed program without asking",
  );
  r.snap("encounter", s);
  r.snap("target", s);
  legal(r, s, "sac-prevent", uses("sacrificial-construct-1"));
  legal(r, s, "runner-pass", pass);
  chooser(r, s, "runner-pass", pass);
  s = make(s, pass);
  r.snap("runner-pass", s);
  r.snap("sub2", finish(s));
};

const charmUnused: Driver = (r) => {
  let s = newGame({
    hq: ["ice-wall", "hedge-fund"],
    grip: ["lucky-charm", ...GAMBLES(5)],
  });
  r.ids.set("Lucky Charm", "lucky-charm-1");
  s = toRunnerAction(corpInstall(s, "ice-wall-1", { ice: "rd" }));
  s = runnerInstall(s, "lucky-charm-1");
  s = finish(run(s, "hq"));
  r.snap("hq-run", s);
  s = walk(
    run(s, "rd"),
    (x) => !x.run || Boolean(x.pendingEndTheRun) || atAction(x),
    { rez: ["ice-wall-1"] },
  );
  r.snap("encounter", s);
  legal(r, s, "lucky-charm", uses("lucky-charm-1"));
  legal(r, s, "runner-pass", pass);
  chooser(r, s, "runner-pass", pass);
  r.snap("runner-pass", finish(s));
};

const hendrik =
  (rezzed: boolean): Driver =>
  (r) => {
    let s = newGame({ hq: ["mr-hendrik"], grip: GAMBLES(5) });
    s = corpInstall(s, "mr-hendrik-1", "new");
    const server = serverOf(s, "mr-hendrik-1");
    if (rezzed) s = rez(s, "mr-hendrik-1");
    s = act(toRunnerAction(s), { type: "basic_gain_credit" });
    s.corp.credits = 5;
    s.runner.credits = 5;
    s = walk(run(s, server), (x) => Boolean(find(x, option("pay"))));
    r.snap("access", s);
    chooser(r, s, "hendrik-pay", option("pay"));
    legal(r, s, "hendrik-decline", option("decline"));
    s = make(s, option("pay"));
    r.snap("hendrik-pay", s);
    legal(
      r,
      s,
      "runner-prevent",
      (a) => a.type === "prevent_damage_lose_all_clicks",
    );
    legal(r, s, "runner-decline", pass);
    chooser(r, s, "runner-decline", pass);
    s = make(s, pass);
    r.snap("runner-decline", s);
    s = finish(s);
    r.snap("finish", s);
    core(r, s);
  };

const criticDeclined: Driver = (r) => {
  let s = newGame({
    hq: ["project-atlas"],
    grip: ["film-critic", ...GAMBLES(5)],
  });
  r.ids.set("Project Atlas", "project-atlas-1");
  r.ids.set("Film Critic", "film-critic-1");
  s = corpInstall(s, DRAWN, "new"); // HQ holds only Project Atlas
  s = runnerInstall(toRunnerAction(s), "film-critic-1");
  s = accessFromHq(startRun(s, "hq", "breach", null), "project-atlas-1");
  r.snap("access", s);
  const host: Move = (a) => a.type === "access_host_agenda_on_film_critic";
  legal(r, s, "host", host);
  // Declining is stealing the agenda: the engine has no separate pass.
  const steal: Move = (a) => a.type === "steal_agenda" || pass(a);
  legal(r, s, "decline", steal);
  chooser(r, s, "decline", steal);
  legal(r, s, "leave", (a) => a.type === "finish_access");
  s = make(s, steal);
  r.snap("decline", s);
  r.snap("finish", finish(s));
};

/** Neural Katana's 3 net damage is imminent, Tori Hanzō and Filter ready. */
function katana(r: Report, turn: Side): GameState {
  let s = newGame({
    hq: [
      "neural-katana",
      "tori-hanzo",
      "an-offer-you-cant-refuse",
      "hedge-fund",
    ],
    grip: ["feedback-filter", ...GAMBLES(5)],
  });
  r.ids.set("Feedback Filter", FF);
  r.ids.set("Tori Hanzō", "tori-hanzo-1");
  s = corpInstall(s, "tori-hanzo-1", turn === "corp" ? { root: "hq" } : "new");
  const server = serverOf(s, "tori-hanzo-1");
  s = corpInstall(s, "neural-katana-1", { ice: server });
  s = rez(s, "tori-hanzo-1");
  s = runnerInstall(toRunnerAction(s), FF);
  if (turn === "corp") s = toCorpAction(s);
  // 4 more for the rez of Neural Katana, which the position has paid for.
  s.corp.credits = 14;
  s.runner.credits = 9;
  if (turn === "corp") {
    s = play(s, "an-offer-you-cant-refuse-1");
    s = make(s, option("hq"));
    const offer = structuredClone(s);
    offer.corp.credits -= 4;
    r.snap("offer", offer);
  } else s = run(s, server);
  s = walk(s, (x) => Boolean(x.pendingDamage), {
    rez: ["neural-katana-1"],
    answer: (x) =>
      x.pendingChoice?.options.find((o) => /run|accept|yes/i.test(o.id))?.id ??
      "",
  });
  r.snap("encounter", s);
  return s;
}
const TORI = uses("tori-hanzo-1");

const toriBothDecline: Driver = (r) => {
  let s = katana(r, "runner");
  legal(r, s, "corp-first", TORI);
  legal(r, s, "ff-net", FF_NET);
  legal(r, s, "ff-core", FF_CORE);
  legal(r, s, "runner-pass", pass);
  chooser(r, s, "runner-pass", pass);
  s = make(s, pass);
  r.snap("runner-pass", s);
  legal(r, s, "tori", TORI);
  legal(r, s, "corp-pass", pass);
  chooser(r, s, "corp-pass", pass);
  s = make(s, pass);
  r.snap("corp-pass", s);
  core(r, s);
};

const toriReplaces =
  (prevented: boolean): Driver =>
  (r) => {
    let s = katana(r, "runner");
    chooser(r, s, "runner-pass", pass);
    s = make(s, pass);
    r.snap("runner-pass", s);
    chooser(r, s, "tori", TORI);
    s = make(s, TORI);
    r.snap("tori", s);
    s = make(s, pass);
    r.snap("corp-pass", s);
    legal(r, s, "ff-core", FF_CORE);
    chooser(r, s, "ff-core", FF_CORE);
    legal(r, s, "ff-net", FF_NET);
    legal(r, s, "runner-pass-2", pass);
    chooser(r, s, "runner-pass-2", pass);
    if (prevented) {
      s = make(s, FF_CORE);
      if (s.pendingChoice) s = make(s, option("1"));
      r.snap("ff-core", s);
      s = passAll(s);
      r.snap("finish", s);
    } else {
      s = make(s, pass);
      r.snap("runner-pass-2", s);
    }
    core(r, s);
  };

const toriAfterFilter: Driver = (r) => {
  let s = katana(r, "runner");
  chooser(r, s, "ff-net", FF_NET);
  s = make(s, FF_NET);
  r.snap("ff-net", s);
  chooser(r, s, "runner-pass", pass);
  s = make(s, pass);
  r.snap("runner-pass", s);
  legal(r, s, "tori", TORI);
  legal(r, s, "corp-pass", pass);
  chooser(r, s, "corp-pass", pass);
  s = make(s, pass);
  r.snap("corp-pass", s);
  core(r, s);
};

const toriOnCorpTurn: Driver = (r) => {
  let s = katana(r, "corp");
  legal(r, s, "runner-first", FF_NET);
  legal(r, s, "tori", TORI);
  legal(r, s, "corp-pass", pass);
  chooser(r, s, "corp-pass", pass);
  s = make(s, pass);
  r.snap("corp-pass", s);
  legal(r, s, "ff-net", FF_NET);
  legal(r, s, "runner-pass", pass);
  chooser(r, s, "runner-pass", pass);
  s = make(s, pass);
  r.snap("runner-pass", s);
  core(r, s);
};

const nexus =
  (corp: number, runner: number, corpHas: number, runnerHas: number): Driver =>
  (r) => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["security-nexus", ...GAMBLES(5)],
      runnerIdentity: "noise-hacker-extraordinaire", // no link of its own
    });
    s = toRunnerAction(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s.runner.credits = 8;
    s = runnerInstall(s, "security-nexus-1");
    s.corp.credits = corpHas + 1; // 1 to rez Ice Wall
    s.runner.credits = runnerHas;
    const trace = option("nexus-trace");
    s = walk(run(s, "rd"), (x) => Boolean(find(x, trace)), {
      rez: ["ice-wall-1"],
    });
    r.snap("encounter", s);
    chooser(r, s, "nexus", trace);
    s = make(s, trace);
    r.snap("nexus", s);
    legal(r, s, "runner-first", (a) => a.type === "spend_link");
    legal(r, s, "corp-spend", corpSpends(corp));
    chooser(r, s, "corp-spend", corpSpends(corp));
    s = make(s, corpSpends(corp));
    r.snap("corp-spend", s);
    legal(r, s, "runner-spend", runnerSpends(runner));
    chooser(r, s, "runner-spend", runnerSpends(runner));
    s = make(s, runnerSpends(runner));
    r.snap("runner-spend", s);
    if (s.trace) s = make(s, (a) => a.type === "resolve_trace");
    r.snap("finish", finish(s));
  };

const sweepRunnerFirst: Driver = (r) => {
  let s = newGame({
    hq: ["hunter", "surveillance-sweep"],
    grip: GAMBLES(5),
    runnerIdentity: "noise-hacker-extraordinaire",
  });
  s = corpInstall(s, "hunter-1", { ice: "rd" });
  s = toRunnerAction(play(s, "surveillance-sweep-1"));
  s.corp.credits = 6; // 1 to rez Hunter
  s.runner.credits = 5;
  s = walk(run(s, "rd"), (x) => Boolean(x.trace) || !x.run, {
    rez: ["hunter-1"],
  });
  r.snap("encounter", s);
  legal(r, s, "corp-first", (a) => a.type === "boost_trace");
  chooser(r, s, "runner-spend", runnerSpends(1));
  if (s.trace) s = make(s, runnerSpends(1));
  r.snap("runner-spend", s);
  chooser(r, s, "corp-spend", corpSpends(1));
  if (s.trace) s = make(s, corpSpends(1));
  r.snap("corp-spend", s);
  if (s.trace) s = make(s, (a) => a.type === "resolve_trace");
  r.snap("finish", finish(s));
};

export const drivers: Record<string, Driver> = {
  "9.2.9c-feedback-filter-unused": filterUnused,
  "9.2.4c-feedback-filter-used-once": filterUsedOnce,
  "1.16.1-feedback-filter-unaffordable": filterUnaffordable,
  "9.2.9c-forger-unused": forgerUnused,
  "9.2.9c-zaibatsu-loyalty-unused": loyaltyUnused,
  "9.9.5-zaibatsu-loyalty-prevents": loyaltyPrevents,
  "1.14.5-sacrificial-construct-unused": constructUnused,
  "9.2.9d-lucky-charm-unused": charmUnused,
  "9.1.8a-mr-hendrik-unrezzed": hendrik(false),
  "9.1.8a-mr-hendrik-rezzed": hendrik(true),
  "7.1.6-film-critic-declined": criticDeclined,
  "9.2.9c-tori-hanzo-feedback-filter#both-decline": toriBothDecline,
  "9.2.9c-tori-hanzo-feedback-filter#tori-replaces": toriReplaces(false),
  "9.2.9c-tori-hanzo-feedback-filter#core-prevented": toriReplaces(true),
  "9.9.4c-tori-hanzo-after-feedback-filter": toriAfterFilter,
  "9.2.1-tori-hanzo-on-corp-turn": toriOnCorpTurn,
  "10.8.2-security-nexus#corp2-runner3": nexus(2, 3, 6, 5),
  "10.8.2-security-nexus#both-zero": nexus(0, 0, 6, 5),
  "10.8.2-security-nexus#corp7-runner7": nexus(7, 7, 8, 8),
  "1.2.1-surveillance-sweep-runner-spends-first": sweepRunnerFirst,
};
