/**
 * Second reader, area 12: the cases of `area-12.json` on counters an agenda
 * has in the Runner's score area, "the first time each turn", two copies of
 * Medium, what an advance sets off, and the counter Satellite Grid gives ice.
 * One driver per case. A driver builds the position by legal moves
 * (tests/helpers/game.ts), sets only the credit pools, the Runner's tags and
 * the cards in R&D, plays the listed steps and reports. It does not say what
 * should happen. Where the engine does not offer a step, the driver reports
 * that and plays on.
 *
 * The batch's own keys used here (each explained in its `why`):
 * - `legal(<step>)`: whether the engine lists the step and accepts it. For a
 *   step that answers a question or orders two abilities, whether an open
 *   question has that answer: false when nothing is asked, whatever the engine
 *   then does on its own.
 * - `chooser(<step>)`: the player asked the question the step answers, or
 *   "nobody" when no open question has that answer.
 * - `asked(<Medium>)`: how many times that copy asks for its number in the
 *   run. The driver answers at most `MOST_ANSWERS` questions, then reports the
 *   state as it stands, with any further question still open.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import type { Action, GameState } from "../../src/index.js";
import { legalActions } from "../../src/index.js";
import type { Deal } from "../helpers/game.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  rez,
  runnerInstall,
  score,
  serverOf,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { putCard, setZone } from "../helpers/setup.js";
import { walk } from "../helpers/walk.js";
import { atRunnerAction } from "../rulings/rulings-helpers.js";
import {
  advancements,
  position,
  QUIET,
  TWENTY,
} from "./area-12-corp.drivers.js";
import {
  accessInRemote,
  attempt,
  legal,
  names,
  option,
  playStep,
  runOn,
  steal,
  use,
  withNumbers,
} from "./area-15-credits.drivers.js";
import type { Driver } from "./driving.js";
import {
  accessedAfter,
  accessMark,
  debug,
  letSubsFire,
  passedIce,
  raw,
  rezOnApproach,
  what,
} from "./driving.js";
import type { Report } from "./harness.js";

const BEALE = "project-beale-1";
const COLOSSUS = "colossus-1";
const CORRODER = "corroder-1";
const CRITIC = "film-critic-1";
const DATASUCKER = "datasucker-1";
const DISTRICT = "district-99-1";
const ENIGMA = "enigma-1";
const GRID = "satellite-grid-1";
const ISAAC = "isaac-liberdade-1";
const KATI = "kati-jones-1";
const MEDIUMS = { "medium-1": "a", "medium-2": "b" } as const;
const MIMIC = "mimic-1";
const MOST_ANSWERS = 6;
const OAKTOWN = "oaktown-renovation-1";
const OBERTH = "oberth-protocol-1";
const PRIORITY = "priority-requisition-1";
const TAKEOVER = "hostile-takeover-1";
const TURNTABLE = "turntable-1";
const VACHERON = "project-vacheron-1";
const YOG = "yog-0-1";

const agendaCounters = (s: GameState, id: string): number =>
  s.cards[id]!.agendaCounters ?? 0;
const powerCounters = (s: GameState, id: string): number =>
  s.cards[id]!.powerCounters ?? 0;
const virusCounters = (s: GameState, id: string): number =>
  s.cards[id]!.virusCounters ?? 0;

/** The Corp's first action of a new game, with credits for any build. */
const start = (cards: Deal): GameState =>
  withNumbers(newGame({ ...QUIET, ...cards }), { corp: 60, runner: 60 });
/** The Corp's next turn, at its first action, with 20 credits each. */
const corpTurn = (s: GameState): GameState =>
  withNumbers(toCorpAction(endTurn(s)), TWENTY);
/** The Runner's turn after the Corp's, at its first action, with 20 credits each. */
const runnerTurn = (s: GameState): GameState =>
  withNumbers(toRunnerAction(endTurn(toCorpAction(s))), TWENTY);

const operation = (cardId: string): Action => ({
  type: "play_operation",
  cardId,
});

/** Whether `cardId` asks the open question (not one that orders abilities). */
const asks = (s: GameState, cardId: string): boolean =>
  s.pendingChoice?.sourceId === cardId &&
  !s.pendingChoice.options.some((o) => o.id.startsWith("trigger:"));

/** The open question's option that names the card. */
const naming = (s: GameState, cardId: string): Action | undefined =>
  option(s, new RegExp(`${cardId}|${s.cards[cardId]!.title}`));

// ---------------------------------------------------------------------------
// Agendas added to the Runner's score area
// ---------------------------------------------------------------------------

const vacheronFilmCritic: Driver = (r) => {
  let s = start({ hq: ["project-vacheron"], grip: ["film-critic"] });
  s = endTurn(corpInstall(s, VACHERON, "new"));
  s = runnerTurn(runnerInstall(s, CRITIC));
  names(r, s, VACHERON, CRITIC);
  position(s.runner.clicks === 4, "4 clicks");
  position(s.runner.scoreArea.length === 0, "an empty score area");
  position(!s.cards[VACHERON]!.rezzed, "Project Vacheron is unrezzed");
  s = accessInRemote(s, VACHERON);
  s = playStep(r, "host", s, {
    type: "access_host_agenda_on_film_critic",
    cardId: VACHERON,
    hostId: CRITIC,
  });
  s = r.snap("host", walk(s, atRunnerAction));
  s = runnerTurn(s);
  position(s.runner.clicks === 4, "4 clicks on the next turn");
  playStep(r, "film-critic-score", s, use(CRITIC, "film-critic-score"));
};

/** The Runner steals `stolen` from its remote and swaps it for the Corp's `swapped`. */
function turntable(
  r: Report,
  s: GameState,
  stolen: string,
  swapped: string,
): void {
  names(r, s, stolen, swapped, TURNTABLE);
  position(s.runner.clicks === 4, "4 clicks");
  position(s.runner.scoreArea.length === 0, "an empty score area");
  position(s.corp.scoreArea.join() === swapped, `the Corp scored ${swapped}`);
  position(!s.cards[stolen]!.rezzed, `${stolen} is unrezzed`);
  s = r.snap("steal", raw(accessInRemote(s, stolen), steal(stolen)));
  s = walk(s, (x) => asks(x, TURNTABLE) || atRunnerAction(x));
  debug(what(s));
  while (asks(s, TURNTABLE)) {
    s = takeOffer(s, naming(s, swapped) ? s.cards[swapped]!.title : undefined);
  }
  r.snap("swap", s);
}

const vacheronTurntable: Driver = (r) => {
  let s = start({
    hq: ["project-vacheron", "priority-requisition"],
    grip: ["turntable"],
  });
  s = toCorpAction(installAndScore(s, VACHERON));
  s = endTurn(corpInstall(toCorpAction(endTurn(s)), PRIORITY, "new"));
  s = runnerTurn(runnerInstall(s, TURNTABLE));
  position(agendaCounters(s, VACHERON) === 0, "no agenda counter");
  turntable(r, s, PRIORITY, VACHERON);
};

const vacheronExchange: Driver = (r) => {
  let s = start({
    hq: ["project-vacheron", "priority-requisition", "exchange-of-information"],
  });
  s = toCorpAction(installAndScore(s, VACHERON));
  s = endTurn(corpInstall(toCorpAction(endTurn(s)), PRIORITY, "new"));
  s = corpTurn(
    walk(raw(accessInRemote(s, PRIORITY), steal(PRIORITY)), atRunnerAction),
  );
  s.runner.tags = 2;
  names(r, s, VACHERON, PRIORITY);
  position(s.corp.clicks === 3, "3 clicks");
  position(s.corp.scoreArea.join() === VACHERON, "Vacheron is the Corp's");
  position(s.runner.scoreArea.join() === PRIORITY, "Priority is the Runner's");
  position(agendaCounters(s, VACHERON) === 0, "no agenda counter");
  s = playStep(r, "play-exchange", s, operation("exchange-of-information-1"));
  debug(what(s));
  while (s.pendingChoice) {
    const agenda = naming(s, VACHERON) ?? naming(s, PRIORITY);
    if (!agenda) throw new Error(`no agenda to choose: ${what(s)}`);
    s = raw(s, agenda);
  }
  r.snap("play-exchange", s);
};

const bealeTurntable: Driver = (r) => {
  let s = start({
    hq: ["project-beale", "hostile-takeover"],
    grip: ["turntable"],
  });
  s = corpInstall(s, BEALE, "new");
  // Two counters more than its requirement of 3: 1 agenda counter.
  s = advance(advance(s, BEALE), BEALE);
  s = toCorpAction(endTurn(s));
  s = advance(advance(advance(s, BEALE), BEALE), BEALE);
  s = toCorpAction(endTurn(score(s, BEALE)));
  s = endTurn(corpInstall(s, TAKEOVER, "new"));
  s = runnerTurn(runnerInstall(s, TURNTABLE));
  position(agendaCounters(s, BEALE) === 1, "1 agenda counter on Beale");
  position(!s.corp.badPublicity, "no bad publicity");
  turntable(r, s, TAKEOVER, BEALE);
};

// ---------------------------------------------------------------------------
// The first time each turn
// ---------------------------------------------------------------------------

/** Install a program and trash `trashed` as part of it, to District 99's question or the next action. */
function installOver(s: GameState, cardId: string, trashed: string): GameState {
  const install = legalActions(s).find(
    (a) => a.type === "basic_install" && a.cardId === cardId && a.trashFirst,
  );
  position(!!install, `${cardId} may be installed with a trash first`);
  s = raw(s, install!);
  const chosen = naming(s, trashed);
  position(!!chosen, `${trashed} may be trashed`);
  s = raw(s, chosen!);
  const done = option(s, /^cost-card-done$/);
  if (done) s = raw(s, done);
  s = walk(s, (x) => asks(x, DISTRICT) || atRunnerAction(x));
  position(s.runner.installed.includes(cardId), `${cardId} is installed`);
  return s;
}

const districtLate: Driver = (r) => {
  let s = start({
    runnerIdentity: "whizzard-master-gamer",
    grip: ["corroder", "mimic", "district-99", "datasucker", "yog-0"],
  });
  s = runnerInstall(runnerInstall(endTurn(s), CORRODER), MIMIC);
  s = runnerTurn(s);
  names(r, s, CORRODER, MIMIC, DISTRICT, DATASUCKER, YOG);
  position(s.runner.clicks === 4, "4 clicks");
  for (const id of [DISTRICT, DATASUCKER, YOG]) {
    position(s.runner.hand.includes(id), `${id} is in the grip`);
  }
  s = r.snap("first-trash", installOver(s, DATASUCKER, CORRODER));
  s = toRunnerAction(runnerInstall(s, DISTRICT));
  s = r.snap("install-district", s);
  s = r.snap("second-trash", installOver(s, YOG, MIMIC));
  debug(what(s));
  const place = asks(s, DISTRICT)
    ? s.pendingChoice!.options.find((o) => !/^(decline|done|none)/.test(o.id))
    : undefined;
  s = playStep(
    r,
    "place-counter",
    s,
    place && { type: "choose_option", optionId: place.id },
  );
  debug(`power counters: ${powerCounters(s, DISTRICT)}`);
};

// ---------------------------------------------------------------------------
// Two copies of Medium
// ---------------------------------------------------------------------------

/** R&D holds exactly `n` Hedge Fund. */
function rdOfFunds(s: GameState, n: number): GameState {
  s = structuredClone(s);
  const ids = Array.from(
    { length: n },
    () => putCard(s, "hedge-fund", "corp:rd").id,
  );
  setZone(s, "corp:rd", ids);
  return s;
}

const twoMediums: Driver = (r) => {
  const copies = Object.keys(MEDIUMS) as Array<keyof typeof MEDIUMS>;
  let s = endTurn(start({ grip: ["cookbook", "medium", "medium"] }));
  s = runnerInstall(s, "cookbook-1");
  for (const id of copies) s = takeOffer(runnerInstall(s, id));
  // The Corp trashes Cookbook, so that only the Mediums are installed.
  s = toCorpAction(s);
  s.runner.tags = 1;
  s = act(s, { type: "basic_trash_resource", cardId: "cookbook-1" });
  s.runner.tags = 0;
  s = rdOfFunds(withNumbers(toRunnerAction(endTurn(s)), TWENTY), 6);
  r.ids.set("Medium A", copies[0]!);
  r.ids.set("Medium B", copies[1]!);
  position(s.runner.clicks === 4, "4 clicks");
  position(
    s.runner.installed.join() === copies.join(),
    "only the Mediums are installed",
  );
  for (const id of copies) {
    position(virusCounters(s, id) === 1, `1 virus counter on ${id}`);
  }

  const mark = accessMark(s);
  const asked = { "medium-1": 0, "medium-2": 0 };
  const may = { "medium-1": false, "medium-2": false };
  const copyAsks = (x: GameState) => copies.find((id) => asks(x, id));
  // Play on to the next number asked for, or the end of the run. Which of
  // two pending abilities goes first does not matter to the case.
  const onward = (x: GameState) =>
    walk(x, (y) => !!copyAsks(y) || atRunnerAction(y), {
      answer: (y) =>
        y.pendingChoice!.options.find((o) => o.id.startsWith("trigger:"))?.id,
    });
  s = r.snap("run", onward(runOn(s, "rd")));
  for (let i = 0; i < MOST_ANSWERS; i++) {
    const copy = copyAsks(s);
    if (!copy) break;
    debug(`${copy} asks; ${what(s)}`);
    asked[copy] += 1;
    const one = option(s, /:1$/);
    if (!one || !legal(s, one)) break;
    may[copy] = true;
    s = onward(raw(s, one));
  }
  debug(what(s));
  for (const id of copies) {
    const letter = MEDIUMS[id];
    r.fact(`legal(answer-${letter})`, may[id], `answer-${letter}`);
    r.fact(`asked(Medium ${letter.toUpperCase()})`, asked[id], "breach");
  }
  r.fact("accessed", accessedAfter(s, mark), "breach");
  r.snap("breach", s);
};

// ---------------------------------------------------------------------------
// What an advance sets off
// ---------------------------------------------------------------------------

const oaktownOberth: Driver = (r) => {
  let s = start({
    hq: ["hostile-takeover", "oaktown-renovation", "oberth-protocol"],
  });
  s = toCorpAction(endTurn(installAndScore(s, TAKEOVER)));
  s = corpInstall(s, OAKTOWN, "new");
  s = corpInstall(s, OBERTH, { root: serverOf(s, OAKTOWN) });
  s = toCorpAction(endTurn(s));
  for (let i = 0; i < 3; i++) s = advance(s, OAKTOWN);
  // Rezzed after the advances, so its first time has not come yet.
  s = withNumbers(corpTurn(rez(s, OBERTH)), { corp: 13 });
  names(r, s, OAKTOWN, OBERTH);
  position(s.corp.clicks === 3, "3 clicks");
  position(advancements(s, OAKTOWN) === 3, "3 counters on Oaktown");
  position(!!s.cards[OAKTOWN]!.faceup, "Oaktown Renovation is faceup");
  position(!!s.cards[OBERTH]!.rezzed, "Oberth Protocol is rezzed");
  position(
    serverOf(s, OBERTH) === serverOf(s, OAKTOWN),
    "both in the same root",
  );
  s = r.snap("advance", raw(s, { type: "advance", cardId: OAKTOWN }));
  debug(`${what(s)}; counters ${advancements(s, OAKTOWN)}`);
  for (const [label, cardId] of [
    ["oaktown-first", OAKTOWN],
    ["oberth-first", OBERTH],
  ] as const) {
    const first = naming(s, cardId);
    r.fact(
      `chooser(${label})`,
      first ? s.pendingChoice!.chooser : "nobody",
      label,
    );
    playStep(r, label, s, first);
  }
  const oaktownFirst = naming(s, OAKTOWN);
  if (oaktownFirst) s = raw(s, oaktownFirst);
  while (s.pendingChoice) s = takeOffer(s);
  r.snap("resolve", s);
};

const successOaktown: Driver = (r) => {
  let s = start({ hq: ["hostile-takeover", "oaktown-renovation", "success"] });
  s = toCorpAction(endTurn(installAndScore(s, TAKEOVER)));
  s = corpTurn(corpInstall(s, OAKTOWN, "new"));
  names(r, s, TAKEOVER, OAKTOWN);
  position(s.corp.clicks === 3, "3 clicks");
  position(s.corp.scoreArea.join() === TAKEOVER, "only Takeover is scored");
  position(advancements(s, OAKTOWN) === 0, "no counter on Oaktown");
  position(!!s.cards[OAKTOWN]!.faceup, "Oaktown Renovation is faceup");
  s = playStep(r, "play-success", s, operation("success-1"));
  while (s.pendingChoice) {
    debug(what(s));
    const answer = naming(s, OAKTOWN) ?? naming(s, TAKEOVER);
    if (!answer) throw new Error(`no answer for ${what(s)}`);
    s = raw(s, answer);
  }
  r.snap("play-success", s);
};

// ---------------------------------------------------------------------------
// The counter Satellite Grid gives each piece of ice protecting its server
// ---------------------------------------------------------------------------

/** Turn 1: a rezzed Satellite Grid in HQ's root, `ice` the only ice protecting HQ. */
function gridOnHq(ice: string, more: Deal = {}): GameState {
  let s = start({ ...more, hq: ["satellite-grid", ice, ...(more.hq ?? [])] });
  s = rez(corpInstall(s, GRID, { root: "hq" }), GRID);
  return corpInstall(s, `${ice}-1`, { ice: "hq" });
}

/** The Corp's next action, Enigma rezzed by a run on HQ that it ended. */
function enigmaRezzed(s: GameState): GameState {
  const run = startRun(endTurn(s), "hq", "encounter_ice", 0, {
    rez: [ENIGMA],
  });
  return withNumbers(toCorpAction(passRun(run)), TWENTY);
}

/** Satellite Grid and the ice are as the case gives them. */
function checkGrid(s: GameState, iceId: string, real: number): void {
  position(!!s.cards[GRID]!.rezzed, "Satellite Grid is rezzed");
  position(s.cards[GRID]!.zone === "server:hq:root", "it is in HQ's root");
  position(s.servers.hq!.ice.join() === iceId, `only ${iceId} protects HQ`);
  position(advancements(s, iceId) === real, `${real} counters on ${iceId}`);
  const others = Object.values(s.cards).filter(
    (c) => c.id !== iceId && c.advancementCounters,
  );
  position(others.length === 0, "no other card has an advancement counter");
}

const massCommercialization: Driver = (r) => {
  const s = enigmaRezzed(
    gridOnHq("enigma", { hq: ["mass-commercialization"] }),
  );
  names(r, s, GRID, ENIGMA);
  checkGrid(s, ENIGMA, 0);
  position(!!s.cards[ENIGMA]!.rezzed, "Enigma is rezzed");
  position(s.corp.clicks === 3, "3 clicks");
  playStep(r, "play", s, operation("mass-commercialization-1"));
};

const isaac: Driver = (r) => {
  let s = gridOnHq("enigma", { hq: ["isaac-liberdade"] });
  s = enigmaRezzed(corpInstall(s, ISAAC, "new"));
  // Rezzed in the window after a click, and the other clicks used up.
  s = rez(act(s, { type: "basic_gain_credit" }), ISAAC);
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = withNumbers(s, TWENTY);
  names(r, s, GRID, ENIGMA, ISAAC);
  checkGrid(s, ENIGMA, 0);
  position(!!s.cards[ENIGMA]!.rezzed, "Enigma is rezzed");
  position(!!s.cards[ISAAC]!.rezzed, "Isaac Liberdade is rezzed");
  position(/^server:remote/.test(s.cards[ISAAC]!.zone), "in a remote");
  position(s.corp.hand.length <= 5, "5 cards or fewer in HQ");
  s = walk(s, (x) => asks(x, ISAAC) || atRunnerAction(x));
  s = playStep(r, "move-isaac", s, option(s, /^move-root:hq/));
  s = walk(s, (x) => asks(x, ISAAC) || atRunnerAction(x));
  debug(what(s));
  // The engine may ask whether to place one before which ice.
  const place = naming(s, ENIGMA) ?? option(s, /^place-ice/);
  playStep(r, "place-on-enigma", s, place);
  // The probe's counter is not placed: the Corp turns the offer down if asked.
  const decline = option(s, /^(decline|done|none)/);
  r.snap("after", decline ? attempt(s, decline) : s);
};

const colossus: Driver = (r) => {
  let s = gridOnHq("colossus", { grip: ["corroder", "kati-jones"] });
  s = runnerInstall(runnerInstall(endTurn(s), CORRODER), KATI);
  s = toCorpAction(s);
  for (let i = 0; i < 2; i++) s = advance(s, COLOSSUS);
  s = withNumbers(endTurn(s), TWENTY);
  names(r, s, GRID, COLOSSUS, CORRODER, KATI);
  checkGrid(s, COLOSSUS, 2);
  position(!s.cards[COLOSSUS]!.rezzed, "Colossus is unrezzed");
  position(s.runner.clicks === 4, "4 clicks");
  position(s.runner.tags === 0, "no tags");
  position(
    s.runner.installed.join() === [CORRODER, KATI].join(),
    "only Corroder and Kati Jones are installed",
  );
  s = r.snap("rez", rezOnApproach(runOn(s, "hq"), COLOSSUS));
  position(!!s.cards[COLOSSUS]!.rezzed, "the Corp rezzed Colossus");
  s = walk(s, (x) => x.timingKey === "run.encounterPaw");
  s = letSubsFire(s, [CORRODER, KATI], passedIce);
  debug(what(s));
  position(!!s.run && s.timingKey === "run.jackOutWindow", "before the breach");
  r.snap("subroutines", s);
};

export const drivers: Record<string, Driver> = {
  "vacheron-film-critic": vacheronFilmCritic,
  "vacheron-turntable": vacheronTurntable,
  "vacheron-exchange": vacheronExchange,
  "beale-turntable": bealeTurntable,
  "district-99-late": districtLate,
  "two-mediums": twoMediums,
  "oaktown-oberth-order": oaktownOberth,
  "success-oaktown": successOaktown,
  "mass-commercialization-satellite": massCommercialization,
  "isaac-satellite": isaac,
  "colossus-satellite": colossus,
};
