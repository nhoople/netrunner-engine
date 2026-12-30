/**
 * Second reader, area 15: one driver per case for the 27 cases of
 * `area-15.json` on which credits pay for a thing and who chooses them
 * (slice 15b). A driver builds the position by legal moves, sets only the
 * credit pools, the Corp's bad publicity, the clicks left, the grip's size and
 * the Runner's agenda points, plays the listed steps and reports. It does not say what should happen.
 *
 * The keys `legal(<step>)` and `runner.badPublicityFund` are those of
 * `area-15-credits.drivers.ts`. A step that names what pays is legal when the
 * action is legal and, if the engine asks how many credits come from the card
 * or the fund, that number is one of the answers. `legal(damage)` is whether
 * the Corp is asked about Shackleton Grid's damage, `chooser(damage)` the
 * player asked, and `winner` the winning side or "none".
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { legalActions } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  optionFor,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { accessFromHq, putCard, setZone } from "../helpers/setup.js";
import { walk } from "../helpers/walk.js";
import {
  accessInRemote,
  attempt,
  breakWith,
  capriceBids,
  corpBid,
  encounter,
  inEncounter,
  inRemote,
  legal,
  names,
  onHq,
  option,
  playStep,
  reportFund,
  runnerAction,
  runnerBid,
  steal,
  trash,
  use,
  withNumbers,
} from "./area-15-credits.drivers.js";
import type { Driver } from "./driving.js";
import {
  accessMark,
  accessedAfter,
  go,
  idle,
  playRun,
  raw,
  toAccessOf,
  what,
} from "./driving.js";
import type { Report } from "./harness.js";

const CORRODER = "corroder-1";
const ICE_WALL = "ice-wall-1";
const PAD = "pad-campaign-1";
const SMC = "self-modifying-code-1";
const MUMBA = "mumba-temple-1";
const SMOKE = "ele-smoke-scovak-cynosure-of-the-net";

/** The open question's answer "this many credits from outside the pool". */
const fromSource = (s: GameState, n: number): Action | undefined =>
  option(s, new RegExp(`^credit-source:${n}$`));

/** `playStep`, with `n` credits from outside the pool if the engine asks. */
function playPaid(
  r: Report,
  label: string,
  s: GameState,
  action: Action,
  n: number,
): GameState {
  const taken = attempt(s, action);
  const pick = fromSource(taken, n);
  if (!pick) return playStep(r, label, s, action);
  return playStep(r, label, taken, pick);
}

// ---------------------------------------------------------------------------
// The Runner's choice of what pays
// ---------------------------------------------------------------------------

/** Break Ice Wall with 5 in the pool, `n` credits from outside it. */
const breakPaying =
  (rig: string[], badPublicity: number, n: number): Driver =>
  (r) => {
    let s = encounter(r, "ice-wall", [...rig, "corroder"], {
      runner: 5,
      badPublicity,
    });
    r.snap("run", s);
    reportFund(r, "run", s);
    s = playPaid(r, "break", s, breakWith(CORRODER), n);
    reportFund(r, "break", s);
  };

function pariciaSplit(r: Report): void {
  let s = runnerAction(
    { hq: ["pad-campaign"], grip: ["paricia"] },
    { runner: 5 },
    inRemote("pad-campaign"),
    ["paricia-1"],
  );
  names(r, s, PAD, "paricia-1");
  s = r.snap("access", accessInRemote(s, PAD));
  playPaid(r, "trash", s, trash(PAD), 1);
}

/** Whitespace's loss of 3 on a Stimhack run, `n` of it from Stimhack. */
const stimhackLoss =
  (n: number): Driver =>
  (r) => {
    let s = runnerAction(
      { hq: ["whitespace"], grip: ["stimhack"] },
      // Stimhack costs 0.
      { runner: 5 },
      onHq("whitespace"),
    );
    names(r, s, "stimhack-1");
    s = walk(playRun(s, "stimhack-1", "hq"), inEncounter("whitespace-1"), {
      rez: ["whitespace-1"],
    });
    r.snap("encounter", s);
    const resolves = (x: GameState) =>
      walk(x, (y) => !!y.pendingChoice || !inEncounter("whitespace-1")(y));
    s = resolves(s);
    const pick = fromSource(s, n);
    r.fact("legal(sub1)", !!pick && legal(s, pick), "sub1");
    // The engine resolves both subroutines in one step, and the second
    // changes no credits: both steps are read from the state after both.
    if (pick) s = resolves(raw(s, pick));
    r.snap("sub1", s);
    r.fact(
      "runner.credits+counters(Stimhack,credit)",
      s.runner.credits + (s.run?.eventCredits ?? 0),
      "sub1",
    );
    r.snap("sub2", s);
  };

function capriceAfterReveal(r: Report): void {
  let s = capriceBids({ runner: 5, badPublicity: 1 });
  r.snap("run", s);
  reportFund(r, "run", s);
  s = raw(attempt(s, runnerBid(1)), corpBid(1));
  r.snap("bid", s);
  const pick = fromSource(s, 1);
  r.fact("chooser(pay)", s.pendingChoice?.chooser ?? null, "pay");
  s = playStep(r, "pay", s, pick);
  reportFund(r, "pay", s);
}

// ---------------------------------------------------------------------------
// What a card's credits pay for
// ---------------------------------------------------------------------------

const omniDrive =
  (hosted: boolean): Driver =>
  (r) => {
    const omni = "omni-drive-1";
    let s = runnerAction(
      { hq: ["ice-wall"], grip: ["omni-drive", "corroder"] },
      { runner: 30 },
      onHq("ice-wall"),
      [omni],
    );
    s = act(s, {
      type: "basic_install",
      cardId: CORRODER,
      destination: hosted
        ? { kind: "host_card", hostId: omni }
        : { kind: "installed" },
    });
    names(r, s, omni, CORRODER);
    s = withNumbers(toRunnerAction(s), { runner: 0 });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [ICE_WALL] });
    playStep(r, "break", s, breakWith(CORRODER));
  };

function smokeCorroder(r: Report): void {
  let s = runnerAction(
    { runnerIdentity: SMOKE, hq: ["ice-wall"], grip: ["corroder"] },
    { runner: 30 },
    onHq("ice-wall"),
    [CORRODER],
  );
  names(r, s, s.runner.identityId);
  // The identity's credit is unspent: the Runner's next turn refills it.
  s = withNumbers(toRunnerAction(endTurn(endTurn(s))), { runner: 0 });
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [ICE_WALL] });
  r.snap("encounter", s);
  s = playStep(r, "break", s, breakWith(CORRODER));
  s = go(s, idle);
  r.snap("next-turn", toRunnerAction(endTurn(endTurn(s))));
}

const smokeSmc =
  (pool: number): Driver =>
  (r) => {
    let s = runnerAction(
      {
        runnerIdentity: SMOKE,
        grip: ["self-modifying-code"],
        stack: ["magnum-opus"],
      },
      { runner: 30 },
    );
    // The paid ability window after the install (CR 5.7.2).
    s = withNumbers(runnerInstall(s, SMC), { runner: pool });
    names(r, s, s.runner.identityId, SMC);
    playStep(r, "smc", s, use(SMC, "smc-search"));
  };

function technicianTeam(r: Report): void {
  const team = "dedicated-technician-team-1";
  let s = newGame({
    hq: [
      "dedicated-technician-team",
      "ice-wall",
      "ice-wall",
      "ice-wall",
      "ice-wall",
    ],
  });
  s = rez(corpInstall(s, team, "new"), team);
  const own = serverOf(s, team);
  s = corpInstall(s, "ice-wall-1", { ice: own });
  s = corpInstall(s, "ice-wall-2", { ice: "hq" });
  // The Corp draws for the turn: HQ is measured from the two Ice Walls.
  s = withNumbers(toCorpAction(endTurn(s)), { corp: 0 });
  names(r, s, team);
  const others = s.corp.hand.length - 2;
  const install = (serverId: typeof own): Action => ({
    type: "basic_install",
    cardId: "ice-wall-3",
    destination: { kind: "protect", serverId },
  });
  const held = (x: GameState): GameState => {
    const seen = structuredClone(x);
    setZone(seen, "corp:hq", seen.corp.hand.slice(others));
    return seen;
  };
  playStep(r, "install-b", s, install("hq"));
  r.snap("install-b", held(attempt(s, install("hq"))));
  playStep(r, "install-a", s, install(own));
  r.snap("install-a", held(attempt(s, install(own))));
}

function theRootAdvance(r: Report): void {
  let s = newGame({ hq: ["the-root", "hostile-takeover"] });
  s = withNumbers(s, { corp: 10 });
  s = rez(corpInstall(s, "the-root-1", "new"), "the-root-1");
  s = corpInstall(s, "hostile-takeover-1", "new");
  s = withNumbers(toCorpAction(endTurn(s)), { corp: 0 });
  names(r, s, "the-root-1", "hostile-takeover-1");
  playStep(r, "advance", s, { type: "advance", cardId: "hostile-takeover-1" });
}

function codeSiphon(r: Report): void {
  let s = newGame({
    hq: ["ice-wall"],
    grip: ["code-siphon", "sahasrara"],
    stack: ["magnum-opus"],
  });
  s = endTurn(corpInstall(s, ICE_WALL, { ice: "rd" }));
  s = toRunnerAction(runnerInstall(s, "sahasrara-1"));
  s = withNumbers(s, { runner: 0 });
  names(r, s, "sahasrara-1", "magnum-opus-1");
  const siphon = legalActions(s).find(
    (a) => a.type === "play_event" && a.cardId === "code-siphon-1",
  );
  if (!siphon) throw new Error(`Code Siphon is not listed: ${what(s)}`);
  s = walk(act(s, siphon), (x) => !!x.pendingChoice);
  s = act(s, optionFor(s, "Code Siphon"));
  s = r.snap("run", act(s, option(s, /^code-siphon-search$/)!));
  s = playStep(r, "install", s, option(s, /^choose-card:magnum-opus-1$/));
  // Trash no program first (CR 8.5.6c), and let the rest resolve.
  const none = option(s, /^choose-cards-done$/);
  if (none) s = raw(s, none);
  const breached = !!s.run?.accessingCardId;
  s = go(s, idle);
  r.snap("install", s);
  r.fact("accessed", breached ? ["R&D"] : [], "install");
}

// ---------------------------------------------------------------------------
// Between paying and what was paid for
// ---------------------------------------------------------------------------

const GRID = "shackleton-grid-1";

function bahiaTrash(r: Report): void {
  const bahia = "bahia-bands-1";
  let s = runnerAction(
    { rd: ["hedge-fund", "pad-campaign"], grip: ["bahia-bands"] },
    { runner: 2 },
  );
  names(r, s, bahia, PAD);
  s = r.snap("play", playRun(s, bahia, "rd"));
  const hosted = (x: GameState) => x.cards[bahia]?.hostedCredits ?? 0;
  s = go(s, (x) => hosted(x) > 0 && !x.pendingChoice, [
    "Bahia Bands",
    "draw2",
    "bank-trash-credits",
  ]);
  r.snap("resolve", s);
  s = r.snap("access", toAccessOf(s, PAD));
  playStep(r, "trash", s, trash(PAD));
}

/** The Corp is asked about Shackleton Grid, uses it, and is asked no more. */
function gridDamage(r: Report, s: GameState): GameState {
  const asked = s.pendingChoice?.sourceId === GRID;
  r.fact("legal(damage)", asked, "damage");
  r.fact("chooser(damage)", asked ? s.pendingChoice!.chooser : null, "damage");
  if (asked) s = takeOffer(s);
  return r.snap("damage", s);
}

/** `root` and a rezzed Shackleton Grid in one remote; its first card accessed is `cardId`. */
function accessWithGrid(
  root: string[],
  cardId: string,
  numbers: Parameters<typeof runnerAction>[1],
  grip: string[],
  cards: { hand: number; points?: number },
  rezIds: string[] = [GRID],
): GameState {
  const s = runnerAction(
    { hq: [...root, "shackleton-grid"], grip },
    { badPublicity: 1, ...numbers },
    (x) => {
      for (const id of root) x = corpInstall(x, `${id}-1`, "new");
      const place = root.length ? { root: serverOf(x, `${root[0]}-1`) } : "new";
      return corpInstall(x, GRID, place);
    },
    grip.map((id) => `${id}-1`),
  );
  const hand = [...s.runner.hand];
  while (hand.length < cards.hand) {
    hand.push(putCard(s, "sure-gamble", "runner:grip").id);
  }
  setZone(s, "runner:grip", hand.slice(0, cards.hand));
  for (let i = 0; i < (cards.points ?? 0) / 2; i++) {
    putCard(s, "project-vitruvius", "runner:score");
  }
  return accessInRemote(s, cardId, rezIds);
}

function gridBellona(r: Report): void {
  let s = accessWithGrid(["bellona"], "bellona-1", { runner: 4 }, [], {
    hand: 2,
    points: 4,
  });
  names(r, s, GRID, "bellona-1");
  r.snap("run", s);
  s = playStep(r, "pay", s, steal("bellona-1"));
  reportFund(r, "pay", s);
  s = gridDamage(r, s);
  r.fact("winner", s.winner ?? "none", "damage");
  s = r.snap("after", go(s, idle));
  r.fact("winner", s.winner ?? "none", "after");
}

function gridCupellation(r: Report): void {
  let s = accessWithGrid([], GRID, { runner: 0 }, ["cupellation"], { hand: 5 });
  names(r, s, GRID, "cupellation-1");
  r.snap("run", s);
  s = playStep(r, "pay", s, {
    type: "access_host_non_agenda_faceup",
    cardId: GRID,
  });
  reportFund(r, "pay", s);
  s = gridDamage(r, s);
  r.snap("host", s);
}

/**
 * Cupellation's cost is paid from the fund, and Heartbeat trashes it while the
 * Grid's damage is pending. The option that pays Heartbeat's cost is taken as
 * soon as the engine offers it.
 */
function cupellationHeartbeat(r: Report): void {
  let s = accessWithGrid(
    ["pad-campaign"],
    PAD,
    { runner: 5 },
    ["cupellation", "heartbeat"],
    { hand: 5 },
    [PAD, GRID],
  );
  names(r, s, GRID, PAD, "cupellation-1", "heartbeat-1");
  r.snap("run", s);
  const from = accessMark(s) - 1;
  s = playPaid(
    r,
    "cupellation",
    s,
    { type: "access_host_non_agenda_faceup", cardId: PAD },
    1,
  );
  const asked = s.pendingChoice?.sourceId === GRID;
  r.fact("legal(shackleton)", asked, "shackleton");
  r.fact(
    "chooser(shackleton)",
    asked ? s.pendingChoice!.chooser : null,
    "shackleton",
  );
  if (asked) s = takeOffer(s);
  r.snap("shackleton", s);
  const heartbeat = use("heartbeat-1", "heartbeat-prevent");
  r.fact("legal(heartbeat)", legal(s, heartbeat), "heartbeat");
  s = attempt(s, heartbeat);
  const onlyTrash = (x: GameState): boolean =>
    x.cards["cupellation-1"]!.zone === "runner:heap" && !x.pendingDamage;
  // The cost is paid before the rest of the damage is suffered (CR 9.9.4c).
  const suffer = (x: GameState): GameState | undefined =>
    x.pendingDamage && !x.pendingChoice
      ? raw(x, { type: "accept_damage" })
      : undefined;
  s = r.snap("heartbeat", go(s, onlyTrash, ["hb:cupellation-1"], suffer));
  s = r.snap("run-ends", go(s, idle));
  r.fact("accessed", accessedAfter(s, from), "run-ends");
}

/** The turn's first HQ breach, with Cupellation's offer taken beside Docklands Pass. */
function cupellationDocklands(r: Report): void {
  let s = runnerAction(
    { hq: ["pad-campaign"], grip: ["cupellation", "docklands-pass"] },
    { runner: 30 },
    inRemote("pad-campaign"),
    ["cupellation-1", "docklands-pass-1"],
  );
  s = startRun(s, serverOf(s, PAD), "breach", null);
  s = go(s, (x) => x.run?.accessingCardId === PAD);
  s = act(s, { type: "access_host_non_agenda_faceup", cardId: PAD });
  s = withNumbers(go(s, idle), { runner: 2, clicks: 2 });
  const hq = Array.from({ length: 8 }, () =>
    putCard(s, "hedge-fund", "corp:hq"),
  );
  setZone(
    s,
    "corp:hq",
    hq.map((c) => c.id),
  );
  names(r, s, "cupellation-1", PAD, "docklands-pass-1");
  const from = accessMark(s);
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = r.snap(
    "run",
    go(s, (x) => Boolean(x.pendingChoice)),
  );
  const asked = s.pendingChoice?.sourceId === "cupellation-1";
  r.fact("legal(cupellation)", asked, "cupellation");
  r.fact(
    "chooser(cupellation)",
    asked ? s.pendingChoice!.chooser : null,
    "cupellation",
  );
  s = r.snap("cupellation", takeOffer(s));
  s = r.snap("access", go(s, idle));
  r.fact("accessed", accessedAfter(s, from), "access");
}

/** Miss Bones's last 4 credits pay a trash cost, and Fall Guy saves her once. */
function missBonesFallGuy(r: Report): void {
  let s = runnerAction(
    { hq: ["pad-campaign"], grip: ["miss-bones", "fall-guy"] },
    { runner: 5 },
    inRemote("pad-campaign"),
    ["miss-bones-1", "fall-guy-1"],
  );
  // 4 of the 12 she was loaded with when she was installed (CR 10.9.1).
  s.cards["miss-bones-1"]!.hostedCredits = 4;
  names(r, s, PAD, "miss-bones-1", "fall-guy-1");
  s = r.snap("run", accessInRemote(s, PAD, [PAD]));
  s = playPaid(r, "pay", s, trash(PAD), 4);
  s = playStep(r, "fall-guy", s, use("fall-guy-1", "fall-guy-prevent"));
  r.snap("run-ends", go(s, idle));
}

// ---------------------------------------------------------------------------
// Placing recurring credits
// ---------------------------------------------------------------------------

function mumbaDerezRez(r: Report): void {
  let s = newGame({ hq: ["mumba-temple", "divert-power"] });
  s = rez(corpInstall(s, MUMBA, "new"), MUMBA);
  names(r, s, MUMBA);
  s = play(s, "divert-power-1");
  for (const id of [
    `derez-any:${MUMBA}`,
    "done-derez-any",
    "decline-rez-discount",
  ]) {
    s = act(s, { type: "choose_option", optionId: id });
  }
  r.snap("derez", s);
  s = r.snap("rez", rez(s, MUMBA));
  r.snap("next-turn", toCorpAction(endTurn(s)));
}

/**
 * A run event played on HQ under Earth Station, whose additional cost to run
 * HQ is 1 credit. One card in HQ, Sure Gamble beside the event in the grip.
 */
const payToRunHq =
  (event: string, toTheEnd: boolean): Driver =>
  (r) => {
    const s = runnerAction(
      {
        corpIdentity: "earth-station-sea-headquarters",
        grip: [event, "sure-gamble"],
      },
      { corp: 5, runner: 5 },
    );
    setZone(s, "corp:hq", s.corp.hand.slice(0, 1));
    setZone(s, "runner:grip", [`${event}-1`, "sure-gamble-1"]);
    names(r, s, `${event}-1`);
    const run = playStep(r, "play", s, {
      type: "play_event",
      cardId: `${event}-1`,
      serverId: "hq",
    });
    if (toTheEnd) r.snap("run-ends", go(run, idle));
  };

/** The Runner steals Ikawah Project from HQ, with Heinlein Grid rezzed there. */
const ikawahHeinlein =
  (credits: number): Driver =>
  (r) => {
    const agenda = "ikawah-project-1";
    const grid = "heinlein-grid-1";
    let s = runnerAction(
      { hq: ["ikawah-project", "heinlein-grid"] },
      { clicks: 4 },
      (x) => corpInstall(x, grid, { root: "hq" }),
    );
    setZone(s, "corp:hq", [agenda]);
    names(r, s, agenda);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => legalActions(x).some((a) => a.type === "access_card"), {
      rez: [grid],
    });
    s = withNumbers(s, { runner: credits });
    if (!s.cards[grid]!.rezzed) throw new Error("Heinlein Grid is not rezzed");
    s = r.snap("run", accessFromHq(s, agenda));
    r.snap("steal", attempt(s, { type: "steal_agenda", cardId: agenda }));
  };

export const drivers: Record<string, Driver> = {
  "1.10.3c-aircheck-earth-station": payToRunHq("aircheck", true),
  "1.10.4c-overclock-earth-station": payToRunHq("overclock", false),
  "1.10.3c-corroder-pool-over-fund": breakPaying([], 1, 0),
  "10.6.2-corroder-fund-over-pool": breakPaying([], 1, 1),
  "1.10.3c-cyberfeeder-pool-chosen": breakPaying(["cyberfeeder"], 0, 0),
  "1.10.3c-paricia-split": pariciaSplit,
  "1.10.3b-stimhack-loss-from-stimhack": stimhackLoss(3),
  "1.10.3b-stimhack-loss-from-pool": stimhackLoss(0),
  "1.10.5a-mumba-derez-rez": mumbaDerezRez,
  "1.10.4b-omni-drive-not-hosted": omniDrive(false),
  "1.10.4b-omni-drive-hosted": omniDrive(true),
  "1.10.5a-smoke-corroder": smokeCorroder,
  "1.10.4b-smoke-smc#a": smokeSmc(0),
  "1.10.4b-smoke-smc#b": smokeSmc(1),
  "1.10.4b-technician-team-other-server": technicianTeam,
  "1.10.4b-the-root-advance": theRootAdvance,
  "1.10.4b-code-siphon-sahasrara": codeSiphon,
  "10.14.4c-caprice-fund-after-reveal": capriceAfterReveal,
  "1.10.4b-bahia-bands-trash-cost": bahiaTrash,
  "1.16.10c-shackleton-grid-bellona-fund": gridBellona,
  "10.3.4-shackleton-grid-cupellation-fund": gridCupellation,
  "1.16.3-cupellation-heartbeat": cupellationHeartbeat,
  "7.3.5b-cupellation-docklands-pass-first-hq-breach": cupellationDocklands,
  "1.16.3-miss-bones-fall-guy#a": missBonesFallGuy,
  "1.16.3-miss-bones-fall-guy#b": missBonesFallGuy,
  "1.16.10b-ikawah-heinlein": ikawahHeinlein(7),
  "1.16.10b-ikawah-heinlein-exact": ikawahHeinlein(2),
};
