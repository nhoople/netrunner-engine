/**
 * Second reader, area 15 (credits half): one driver per case for the first 38
 * cases of `area-15.json`, on what credits a player can spend, lose and be
 * asked for. The other cases are in `area-15-keywords.drivers.ts` and
 * `area-15-credit-sources.drivers.ts`. A driver
 * builds the position by legal moves (tests/helpers/game.ts), sets only the
 * credit pools, the Corp's bad publicity and the clicks left, plays the listed
 * steps and reports. It does not say what should happen.
 *
 * The batch's own keys here (each explained in its `why`):
 * - `legal(<step>)`: whether the engine both lists the step's action (or the
 *   open choice's option) and accepts it. Steps that are probes are each
 *   tried from the same position.
 * - `runner.badPublicityFund`: credits left in the bad publicity fund.
 * - `known(<seat>,runner-bid)`: the Runner's psi bid as the seat's own view
 *   (`getPublicView`) tells it once both bids are in: the bid, when that view
 *   differs from the view after each other bid, or null when it does not.
 * - `runner.credits+counters(Stimhack,credit)`: the pool and Stimhack's
 *   credits together. The engine resolves both of Whitespace's subroutines in
 *   one step, so after the first it is read from the state after both: the
 *   second changes no credits.
 * - `gained(corp,GameNET: Where Dreams are Real)`: how much the Corp's pool
 *   grew over the step, with the Corp's own psi bid added back.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { getPublicView, legalActions } from "../../src/index.js";
import type { Action, GameState, ServerId } from "../../src/index.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  takeOffer,
  toRunnerAction,
  toTurnBeginChoice,
  payFromCards,
  payWith,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { walk } from "../helpers/walk.js";
import type { Driver } from "./driving.js";
import { debug, go, idle, playRun, raw, toAccessOf, what } from "./driving.js";
import { accepts, offered } from "./harness.js";
import type { Report } from "./harness.js";

const GHOST = "ghost-runner-1";
const CORRODER = "corroder-1";
const GORDIAN = "gordian-blade-1";
const CLOAK = "cloak-1";
const SMC = "self-modifying-code-1";
const CAPRICE = "caprice-nisei-1";
const NAPD = "napd-contract-1";
const PAD = "pad-campaign-1";
const BELLONA = "bellona-1";
const ICE_WALL = "ice-wall-1";
const GAMENET = "gamenet-where-dreams-are-real";
const GAINED = "gained(corp,GameNET: Where Dreams are Real)";

/** The position's own numbers, set where the Runner is about to act. */
interface Numbers {
  runner?: number;
  corp?: number;
  badPublicity?: number;
  clicks?: number;
}

export function withNumbers(s: GameState, n: Numbers): GameState {
  const next = structuredClone(s);
  if (n.runner !== undefined) next.runner.credits = n.runner;
  if (n.corp !== undefined) next.corp.credits = n.corp;
  if (n.badPublicity !== undefined) next.corp.badPublicity = n.badPublicity;
  if (n.clicks !== undefined) next.runner.clicks = n.clicks;
  return next;
}

/**
 * The Corp's first turn does `build`, the Runner's installs `rig`; then the
 * Runner's next action, with the Corp on 10 credits unless `numbers` differs.
 */
export function runnerAction(
  cards: Deal,
  numbers: Numbers,
  build: (s: GameState) => GameState = (s) => s,
  rig: readonly string[] = [],
): GameState {
  let s = build(withNumbers(newGame(cards), { corp: 40 }));
  s = withNumbers(toRunnerAction(endTurn(s)), { runner: 30 });
  for (const id of rig) s = runnerInstall(s, id);
  return withNumbers(toRunnerAction(s), { corp: 10, ...numbers });
}

/** Name the cards for the comparison by their titles. */
export function names(r: Report, s: GameState, ...ids: string[]): void {
  for (const id of ids) r.ids.set(s.cards[id]!.title, id);
}

const listed = (s: GameState, action: Action): boolean => {
  const key = (a: object) => JSON.stringify(Object.entries(a).sort());
  return legalActions(s).some((a) => key(a) === key(action));
};

/**
 * Whether the engine lists the action and accepts it. An unlisted action is
 * not tried: the engine takes some of these breaks all the same and leaves the
 * Runner on -1 credits, which the state checks refuse.
 */
export const legal = (s: GameState, action: Action): boolean =>
  listed(s, action) && accepts(s, action);

/** The state after the action if it is legal, or the state as it stands. */
export const attempt = (s: GameState, action: Action): GameState =>
  legal(s, action) ? raw(s, action) : s;

/**
 * Play one step: record whether it is legal, take it if it is, and keep the
 * state after it, or the state as it stands when it is not legal.
 */
export function playStep(
  r: Report,
  label: string,
  s: GameState,
  action: Action | undefined,
): GameState {
  if (!action) debug(`${label}: no such action or option; ${what(s)}`);
  r.fact(`legal(${label})`, !!action && legal(s, action), label);
  return r.snap(label, action ? attempt(s, action) : s);
}

/** The open choice's option whose id or label matches, as an action. */
export function option(s: GameState, match: RegExp): Action | undefined {
  const found = s.pendingChoice?.options.find(
    (o) => match.test(o.id) || match.test(o.label),
  );
  return found && { type: "choose_option", optionId: found.id };
}

const fund = (s: GameState): number => s.badPublicityFund ?? 0;
export const reportFund = (r: Report, label: string, s: GameState) =>
  r.fact("runner.badPublicityFund", fund(s), label);

export const steal = (cardId: string): Action => ({
  type: "steal_agenda",
  cardId,
});
export const trash = (cardId: string): Action => ({
  type: "trash_accessed",
  cardId,
});
export const breakWith = (breakerId: string): Action => ({
  type: "break_subroutine",
  breakerId,
  subIndex: 0,
});
export const use = (cardId: string, abilityId: string): Action => ({
  type: "use_paid_ability",
  cardId,
  abilityId,
});
export const runOn = (s: GameState, serverId: ServerId): GameState =>
  raw(s, { type: "basic_run", serverId });

export const inEncounter =
  (iceId: string) =>
  (s: GameState): boolean =>
    s.timingKey === "run.encounterPaw" && s.run?.encounter?.iceId === iceId;

/** `defId` alone in a remote's root, behind `ice` if any (outermost last). */
export const inRemote =
  (defId: string, ...ice: string[]) =>
  (s: GameState): GameState => {
    s = corpInstall(s, `${defId}-1`, "new");
    for (const i of ice) {
      s = corpInstall(s, `${i}-1`, { ice: serverOf(s, `${defId}-1`) });
    }
    return s;
  };

/** `ice` protects HQ, innermost first. */
export const onHq =
  (...ice: string[]) =>
  (s: GameState): GameState =>
    ice.reduce((x, i) => corpInstall(x, `${i}-1`, { ice: "hq" }), s);

/** Run the server a card is in, and access that card. */
export function accessInRemote(
  s: GameState,
  cardId: string,
  rezIds: string[] = [],
): GameState {
  s = walk(
    runOn(s, serverOf(s, cardId)),
    (x) => !x.run || offered(x, "access_card", cardId).length > 0,
    { rez: rezIds },
  );
  s = toAccessOf(s, cardId);
  if (s.run?.accessingCardId !== cardId) {
    throw new Error(`${cardId} is not being accessed: ${what(s)}`);
  }
  return s;
}

/** `ice` protects HQ and `rig` is installed: encounter it with `numbers`. */
export function encounter(
  r: Report,
  ice: string,
  rig: readonly string[],
  numbers: Numbers,
  more: Deal = {},
): GameState {
  const s = runnerAction(
    { ...more, hq: [ice], grip: rig },
    numbers,
    onHq(ice),
    rig.map((c) => `${c}-1`),
  );
  names(r, s, ...rig.map((c) => `${c}-1`));
  return startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
}

/** Run HQ, rezzing `rezIds` on approach, to a choice or the run's end. */
const toChoice = (s: GameState, rezIds: string[] = []): GameState =>
  walk(s, (x) => !x.run || !!x.pendingChoice, { rez: rezIds });

// ---------------------------------------------------------------------------
// Accesses
// ---------------------------------------------------------------------------

function napdGhost(r: Report): void {
  let s = runnerAction(
    { hq: ["napd-contract"], grip: ["ghost-runner"] },
    { runner: 1 },
    inRemote("napd-contract"),
    [GHOST],
  );
  names(r, s, GHOST, NAPD);
  s = r.snap("access", accessInRemote(s, NAPD));
  playStep(r, "steal", s, steal(NAPD));
}

function napdOverclock(r: Report): void {
  let s = runnerAction(
    { hq: ["napd-contract"], grip: ["overclock"] },
    // Overclock costs 1.
    { runner: 1 },
    inRemote("napd-contract"),
  );
  names(r, s, "overclock-1", NAPD);
  s = playRun(s, "overclock-1", serverOf(s, NAPD));
  s = r.snap("access", toAccessOf(s, NAPD));
  playStep(r, "steal", s, steal(NAPD));
  r.cannotObserve(
    "counters(Overclock,credit)",
    "the steal ends the access and the run in one step, and Overclock is trashed",
  );
}

function bellonaFund(r: Report): void {
  let s = runnerAction(
    { hq: ["bellona"] },
    { runner: 3, badPublicity: 2 },
    inRemote("bellona"),
  );
  s = r.snap("access", accessInRemote(s, BELLONA));
  s = playStep(r, "steal", s, steal(BELLONA));
  reportFund(r, "steal", s);
}

function trashFund(r: Report): void {
  let s = runnerAction(
    { hq: ["pad-campaign"] },
    { runner: 2, badPublicity: 2 },
    inRemote("pad-campaign"),
  );
  names(r, s, PAD);
  s = r.snap("access", accessInRemote(s, PAD));
  playStep(r, "trash", s, trash(PAD));
}

/** `target` alone in a remote behind RSVP, accessed after its subroutine. */
function accessAfterRsvp(target: string): GameState {
  const s = runnerAction(
    { hq: ["rsvp", target] },
    { runner: 10 },
    inRemote(target, "rsvp"),
  );
  return accessInRemote(s, `${target}-1`, ["rsvp-1"]);
}

// ---------------------------------------------------------------------------
// Costs of X credits
// ---------------------------------------------------------------------------

/** Vamp's offer on HQ, `pool` left after playing it (its play cost is 0). */
function vampOffer(pool: number, rigged: string, corp: number): GameState {
  const s = runnerAction(
    { hq: ["hedge-fund"], grip: [rigged, "vamp"] },
    { runner: pool, corp },
    undefined,
    [`${rigged}-1`],
  );
  return walk(
    playRun(s, "vamp-1", "hq"),
    (x) => !x.run || !!option(x, /^vamp:/),
  );
}

const vampX = (pool: number, xs: number[]): Driver => {
  return (r) => {
    const s = vampOffer(pool, "ghost-runner", 10);
    for (const x of xs) {
      playStep(r, `x-${x}`, s, option(s, new RegExp(`^vamp:${x}$`)));
    }
  };
};

function paperclipX(r: Report): void {
  const s = encounter(r, "wall-of-static", ["paperclip"], {
    runner: 3,
    badPublicity: 2,
  });
  const chosen = attempt(s, use("paperclip-1", "paperclip-x"));
  debug(what(chosen));
  for (const x of [0, 5, 6]) {
    playStep(r, `x-${x}`, chosen, option(chosen, new RegExp(`Spend ${x}\\b`)));
  }
}

// ---------------------------------------------------------------------------
// Psi games
// ---------------------------------------------------------------------------

/** Caprice Nisei, rezzed, behind an unrezzed Ice Wall: run to her bids. */
export function capriceBids(
  numbers: Numbers,
  rig: string[] = [],
  corpIdentity?: string,
): GameState {
  const s = runnerAction(
    { hq: ["caprice-nisei", "ice-wall"], grip: rig, corpIdentity },
    numbers,
    (c) => rez(inRemote("caprice-nisei", "ice-wall")(c), CAPRICE),
    rig.map((c) => `${c}-1`),
  );
  return walk(
    runOn(s, serverOf(s, CAPRICE)),
    (x) => !x.run || offered(x, "psi_runner_bid").length > 0,
  );
}

export const runnerBid = (amount: number): Action => ({
  type: "psi_runner_bid",
  amount,
});
export const corpBid = (amount: number): Action => ({
  type: "psi_corp_bid",
  amount,
});

function capriceShown(r: Report): void {
  const start = capriceBids({ runner: 0 }, ["ghost-runner"]);
  names(r, start, GHOST);
  let s = playStep(r, "bid-2", start, runnerBid(2));
  if (offered(s, "psi_corp_bid").length > 0) s = raw(s, corpBid(1));
  r.snap("reveal", s);
  for (const seat of ["corp", "runner"] as const) {
    const seen = JSON.stringify(getPublicView(s, seat));
    const alike = [0, 1].some((n) => {
      const other = raw(raw(start, runnerBid(n)), corpBid(1));
      return JSON.stringify(getPublicView(other, seat)) === seen;
    });
    r.fact(`known(${seat},runner-bid)`, alike ? null : 2, "reveal");
  }
}

function capriceFund(r: Report): void {
  const s = capriceBids({ runner: 0, badPublicity: 2 });
  debug(`fund ${fund(s)}`, what(s));
  for (const n of [0, 1, 2]) playStep(r, `bid-${n}`, s, runnerBid(n));
}

// ---------------------------------------------------------------------------
// GameNET
// ---------------------------------------------------------------------------

function gamenetBellona(r: Report): void {
  let s = runnerAction(
    { hq: ["bellona"], corpIdentity: GAMENET },
    { runner: 6 },
    inRemote("bellona"),
  );
  s = accessInRemote(s, BELLONA);
  const before = s.corp.credits;
  s = r.snap("steal", go(attempt(s, steal(BELLONA)), idle));
  r.fact(GAINED, s.corp.credits - before, "steal");
}

function gamenetPsi(r: Report): void {
  let s = capriceBids({ runner: 6 }, [], GAMENET);
  const before = s.corp.credits;
  const bid = 0;
  s = raw(attempt(s, runnerBid(1)), corpBid(bid));
  s = r.snap("psi", go(s, idle));
  r.fact(GAINED, s.corp.credits + bid - before, "psi");
}

// ---------------------------------------------------------------------------
// Ice that asks for credits, and ice that takes them
// ---------------------------------------------------------------------------

function popupFund(r: Report): void {
  let s = runnerAction(
    { hq: ["pop-up-window"] },
    { runner: 0, badPublicity: 1 },
    onHq("pop-up-window"),
  );
  s = toChoice(runOn(s, "hq"), ["pop-up-window-1"]);
  s = playStep(r, "pay", s, option(s, /Pay 1/));
  reportFund(r, "pay", s);
}

function tollboothFund(r: Report): void {
  let s = runnerAction(
    { hq: ["tollbooth"] },
    { runner: 0, badPublicity: 3 },
    onHq("tollbooth"),
  );
  // The engine pays, or ends the run, without asking when only one is
  // possible: stop at its question, at the window after it, or at the end.
  s = walk(
    runOn(s, "hq"),
    (x) => !x.run || !!x.pendingChoice || inEncounter("tollbooth-1")(x),
    { rez: ["tollbooth-1"] },
  );
  debug(`tollbooth: fund ${fund(s)}, run ${!!s.run}`, what(s));
  const paid = 3 - s.runner.credits - fund(s);
  playStep(r, "decline", s, option(s, /declin|don't|end the run/i));
  if (s.pendingChoice) {
    s = playStep(r, "pay", s, option(s, /pay 3/i));
  } else {
    r.fact("legal(pay)", !!s.run && paid === 3, "pay");
    r.snap("pay", s);
  }
  reportFund(r, "pay", s);
}

function manegarmFund(r: Report): void {
  const id = "manegarm-skunkworks-1";
  let s = runnerAction(
    { hq: ["manegarm-skunkworks"] },
    // The run's click is the last one.
    { runner: 3, badPublicity: 2, clicks: 1 },
    (c) => rez(inRemote("manegarm-skunkworks")(c), id),
  );
  s = toChoice(runOn(s, serverOf(s, id)));
  debug(
    `manegarm: clicks ${s.runner.clicks} fund ${fund(s)} run ${!!s.run}`,
    (s.pendingChoice?.options ?? []).map((o) => `${o.id} "${o.label}"`),
  );
  playStep(r, "spend-clicks", s, option(s, /click/i));
  // With nothing payable the engine ends the run without asking: the Runner
  // has paid neither cost, which is the step.
  const decline = option(s, /declin|end the run/i);
  if (!s.pendingChoice && !s.run) {
    r.fact("legal(decline)", true, "decline");
    r.snap("decline", s);
  } else {
    playStep(r, "decline", s, decline);
  }
  playStep(r, "pay-credits", s, option(s, /5¢/));
}

const total = (s: GameState): number =>
  s.runner.credits + (s.run?.eventCredits ?? 0);

/**
 * Let Whitespace's two subroutines resolve. The engine resolves both in one
 * step, but the second only ends the run, so the pool after it is the pool
 * after the first.
 */
function whitespaceSubs(s: GameState): GameState {
  for (let i = 0; i < 10 && inEncounter("whitespace-1")(s); i++) {
    // Which of the pool and Stimhack's credits are lost does not matter here.
    s = payFromCards(raw(s, { type: "pass_window" }));
  }
  return s;
}

function stimhackWhitespace(r: Report): void {
  let s = runnerAction(
    { hq: ["whitespace"], grip: ["stimhack", "sure-gamble", "sure-gamble"] },
    // Stimhack costs 0.
    { runner: 1 },
    onHq("whitespace"),
  );
  names(r, s, "stimhack-1");
  s = walk(playRun(s, "stimhack-1", "hq"), inEncounter("whitespace-1"), {
    rez: ["whitespace-1"],
  });
  const onStimhack = s.run?.eventCredits ?? 0;
  s = r.snap("sub-2", whitespaceSubs(s));
  // A run that ended took the credits left on Stimhack with it: then the
  // pool shows what was lost, and Stimhack still had its own until the end.
  r.fact(
    "runner.credits+counters(Stimhack,credit)",
    s.run ? total(s) : s.runner.credits + onStimhack,
    "sub-1",
  );
}

function rsvpWhitespace(r: Report): void {
  let s = runnerAction(
    { hq: ["whitespace", "rsvp"] },
    { runner: 5 },
    onHq("whitespace", "rsvp"),
  );
  s = walk(runOn(s, "hq"), inEncounter("whitespace-1"), {
    rez: ["rsvp-1", "whitespace-1"],
  });
  // Whitespace's second subroutine touches no credits.
  r.snap("sub-1", whitespaceSubs(s));
}

// ---------------------------------------------------------------------------
// Aircheck
// ---------------------------------------------------------------------------

/** `ice` protects HQ; Aircheck is played on HQ, leaving 5 in the pool. */
function aircheck(r: Report, ice: string, more: string[], rig: string[]) {
  const s = runnerAction(
    { hq: [ice, ...more], grip: ["aircheck", ...rig] },
    // Aircheck costs 1.
    { runner: 6 },
    onHq(ice),
    rig.map((c) => `${c}-1`),
  );
  names(r, s, "aircheck-1");
  return playRun(s, "aircheck-1", "hq");
}

function aircheckPopup(r: Report): void {
  const s = toChoice(aircheck(r, "pop-up-window", [], []), ["pop-up-window-1"]);
  playStep(r, "pay", s, option(s, /Pay 1/));
}

function aircheckTrash(r: Report): void {
  let s = aircheck(r, "ice-wall", ["pad-campaign"], ["corroder"]);
  s = walk(s, inEncounter(ICE_WALL), { rez: [ICE_WALL] });
  s = toAccessOf(raw(s, breakWith(CORRODER)), PAD);
  if (s.run?.accessingCardId !== PAD) throw new Error(what(s));
  playStep(r, "trash", s, trash(PAD));
}

// ---------------------------------------------------------------------------
// Credits on the Runner's cards
// ---------------------------------------------------------------------------

function rsvpOverclock(r: Report): void {
  let s = runnerAction(
    {
      hq: ["ice-wall", "rsvp"],
      grip: ["ghost-runner", "corroder", "overclock"],
    },
    { runner: 1 },
    onHq("ice-wall", "rsvp"),
    [GHOST, CORRODER],
  );
  s = walk(playRun(s, "overclock-1", "hq"), inEncounter(ICE_WALL), {
    rez: ["rsvp-1", ICE_WALL],
  });
  playStep(r, "break", s, breakWith(CORRODER));
  playStep(r, "pump", s, use(CORRODER, "corroder-pump"));
}

function cyberfeederFaceup(r: Report): void {
  const id = "cyberfeeder-1";
  let s = newGame({
    runnerIdentity: "apex-invasive-predator",
    grip: ["cyberfeeder", "assimilator"],
  });
  s = takeOffer(toTurnBeginChoice(s, "runner"));
  s = withNumbers(toRunnerAction(takeOffer(s, "Cyberfeeder")), { runner: 7 });
  s = runnerInstall(s, "assimilator-1");
  s = toRunnerAction(declineOffer(toTurnBeginChoice(s, "runner")));
  names(r, s, id);
  if (s.cards[id]!.faceup || s.runner.clicks < 2) throw new Error(what(s));
  s = act(s, use("assimilator-1", "assimilator-faceup"));
  if (s.pendingChoice) s = takeOffer(s);
  r.snap("turn-faceup", s);
}

function netCelebrity(r: Report): void {
  let s = runnerAction(
    { hq: ["ice-wall"], grip: ["net-celebrity", "corroder"] },
    { runner: 1 },
    onHq("ice-wall"),
    [CORRODER],
  );
  names(r, s, "net-celebrity-1");
  s = act(s, { type: "play_event", cardId: "net-celebrity-1" });
  r.snap("play", s);
  s = withNumbers(toRunnerAction(s), { runner: 0 });
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [ICE_WALL] });
  s = r.snap("spend", attempt(s, use(CORRODER, "corroder-pump")));
  s = go(s, idle);
  r.snap("next-turn", toRunnerAction(endTurn(endTurn(s))));
}

/** One card's credit and one icebreaker, empty pool, against rezzed ice. */
const breaking =
  (source: string, breaker: string, ice: string, pump?: string): Driver =>
  (r) => {
    const s = encounter(r, ice, [source, breaker], { runner: 0 });
    if (s.cards[`${source}-1`]!.recurringCredits !== 1) {
      throw new Error(`${source} does not hold 1 credit`);
    }
    playStep(r, "break", s, breakWith(`${breaker}-1`));
    // Only whether the pump is offered: taking it leaves -1 credits (see
    // `legal`), and the reading asks for nothing after it.
    if (pump) {
      r.fact("legal(pump)", listed(s, use(`${breaker}-1`, pump)), "pump");
    }
  };

function houdiniCloak(r: Report): void {
  let s = runnerAction(
    { hq: ["enigma"], grip: ["houdini", "cloak", "overclock"] },
    { runner: 1 },
    onHq("enigma"),
    ["houdini-1", CLOAK],
  );
  names(r, s, "houdini-1", CLOAK, "overclock-1");
  s = walk(playRun(s, "overclock-1", "hq"), inEncounter("enigma-1"), {
    rez: ["enigma-1"],
  });
  playStep(r, "pump", s, use("houdini-1", "houdini-pump"));
}

function flameOut(r: Report): void {
  const host = "flame-out-1";
  let s = runnerAction(
    { hq: ["ice-wall"], grip: ["flame-out", "corroder"] },
    { runner: 30 },
    onHq("ice-wall"),
    [host],
  );
  names(r, s, host);
  s = act(s, {
    type: "basic_install",
    cardId: CORRODER,
    destination: { kind: "host_card", hostId: host },
  });
  s = withNumbers(toRunnerAction(s), { runner: 0 });
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [ICE_WALL] });
  playStep(r, "break", s, breakWith(CORRODER));
}

const cloakSmc =
  (pool: number): Driver =>
  (r) => {
    let s = runnerAction(
      { grip: ["cloak", "self-modifying-code"] },
      { runner: 30 },
      undefined,
      [CLOAK],
    );
    // The paid ability window after the install (CR 5.7.2).
    s = withNumbers(runnerInstall(s, SMC), { runner: pool });
    names(r, s, CLOAK, SMC);
    debug(what(s));
    playStep(r, "use", s, use(SMC, "smc-search"));
  };

function smcFund(r: Report): void {
  let s = encounter(
    r,
    "ice-wall",
    ["self-modifying-code"],
    { runner: 4, badPublicity: 2 },
    { stack: ["gordian-blade"] },
  );
  names(r, s, GORDIAN);
  // Its 2 credits come from the pool, none from the fund.
  s = r.snap("smc", payWith(attempt(s, use(SMC, "smc-search")), 0));
  debug(`after smc: pool ${s.runner.credits} fund ${fund(s)}`, what(s));
  s = playStep(r, "install", s, option(s, /Gordian Blade/));
  reportFund(r, "install", s);
}

function safecracker(r: Report): void {
  const s = runnerAction(
    { hq: ["hedge-fund"], grip: ["cloak", "mu-safecracker"] },
    { runner: 0 },
    undefined,
    [CLOAK, "mu-safecracker-1"],
  );
  names(r, s, CLOAK);
  const at = walk(runOn(s, "hq"), (x) => !x.run || !!option(x, /Pay 1/), {
    answer: (x) => {
      debug(
        "safecracker:",
        x.pendingChoice!.options.map((o) => `${o.id} "${o.label}"`),
      );
      const next = option(x, /Mu Safecracker/) ?? option(x, /declin/i);
      return next?.type === "choose_option" ? next.optionId : undefined;
    },
  });
  playStep(r, "pay", at, option(at, /Pay 1/));
}

// ---------------------------------------------------------------------------
// Ixodidae
// ---------------------------------------------------------------------------

function ixodidaeSnare(r: Report): void {
  let s = runnerAction(
    {
      hq: ["snare"],
      grip: ["ixodidae", "sure-gamble", "sure-gamble", "sure-gamble"],
    },
    { runner: 4, corp: 5 },
    undefined,
    ["ixodidae-1"],
  );
  s = toAccessOf(runOn(s, "hq"), "snare-1");
  const pay = option(s, /Pay 4/);
  if (!pay) throw new Error(`Snare! is not paid for: ${what(s)}`);
  r.snap("corp-pays", raw(s, pay));
}

function ixodidaeVamp(r: Report): void {
  const s = vampOffer(3, "ixodidae", 5);
  const spend = option(s, /^vamp:3$/);
  if (!spend) throw new Error(`Vamp does not offer 3: ${what(s)}`);
  r.snap("vamp", go(raw(s, spend), idle));
}

export const drivers: Record<string, Driver> = {
  "1.10.4c-napd-ghost-runner": napdGhost,
  "1.10.4c-napd-overclock": napdOverclock,
  "10.6.2-bellona-fund": bellonaFund,
  "10.6.2-trash-cost-fund": trashFund,
  "1.16.2c-vamp-x-ghost-runner#a": vampX(0, [0, 3, 4]),
  "1.16.2c-vamp-x-ghost-runner#b": vampX(2, [0, 5, 6]),
  "1.2.2-rsvp-overclock-break": rsvpOverclock,
  "10.14.4-caprice-bid-shown": capriceShown,
  "1.10.3b-stimhack-whitespace": stimhackWhitespace,
  "1.10.5b-cyberfeeder-turned-faceup": cyberfeederFaceup,
  "1.10.4b-cyberfeeder-break": breaking("cyberfeeder", "corroder", "ice-wall"),
  "1.10.5c-net-celebrity": netCelebrity,
  "10.6.2-popup-window-fund": popupFund,
  "10.6.2-tollbooth-fund": tollboothFund,
  "10.6.2-manegarm-fund": manegarmFund,
  "1.2.2-rsvp-access#a": (r) => {
    playStep(r, "trash", accessAfterRsvp("pad-campaign"), trash(PAD));
  },
  "1.2.2-rsvp-access#b": (r) => {
    playStep(r, "steal", accessAfterRsvp("napd-contract"), steal(NAPD));
  },
  "1.10.3b-rsvp-whitespace": rsvpWhitespace,
  "1.10.4c-aircheck#a": aircheckPopup,
  "1.10.4c-aircheck#b": aircheckTrash,
  "10.14.3-caprice-fund": capriceFund,
  "1.16.10b-gamenet-bellona": gamenetBellona,
  "10.14.4b-gamenet-psi": gamenetPsi,
  "10.6.2-smc-fund": smcFund,
  "1.10.4b-silencer-corroder": breaking(
    "silencer",
    "corroder",
    "ice-wall",
    "corroder-pump",
  ),
  "1.10.4b-silencer-mimic": breaking("silencer", "mimic", "architect"),
  "1.10.4b-lockpick#a": breaking(
    "lockpick",
    "corroder",
    "ice-wall",
    "corroder-pump",
  ),
  "1.10.4b-lockpick#b": breaking("lockpick", "gordian-blade", "enigma"),
  "1.10.4b-dyson#a": breaking(
    "dyson-fractal-generator",
    "gordian-blade",
    "enigma",
    "gordian-pump",
  ),
  "1.10.4b-dyson#b": breaking(
    "dyson-fractal-generator",
    "corroder",
    "ice-wall",
  ),
  "1.10.3c-houdini-cloak": houdiniCloak,
  "1.10.4b-flame-out": flameOut,
  "1.10.4b-cloak-smc#a": cloakSmc(1),
  "1.10.4b-cloak-smc#b": cloakSmc(2),
  "1.10.4b-cloak-mu-safecracker": safecracker,
  "1.10.3b-ixodidae#a": ixodidaeSnare,
  "1.10.3b-ixodidae#b": ixodidaeVamp,
  "1.16.2c-paperclip-x": paperclipX,
};
