/**
 * Second reader, area 12: seven cases of `area-12.json`, on the abilities of
 * Corp cards that place or spend counters. One driver per case. A driver
 * builds the position by legal moves (tests/helpers/game.ts), sets only the
 * credit pools, plays the listed steps and reports. It does not say what
 * should happen. Where the engine does not offer a step, the driver reports
 * that and plays on.
 *
 * The batch's own keys used here (each explained in its `why`):
 * - `legal(<step>)`: whether the engine lists the step and accepts it. For a
 *   step that answers a question, whether that card's open question has the
 *   answer.
 * - `chooser(<step>)`: the player asked the question the step answers, or
 *   "nobody" when play reaches its next point with no such question.
 *
 * `area-12-runner.drivers.ts` shares the helpers exported here.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import type { Action, GameState, ServerId } from "../../src/index.js";
import type { Deal } from "../helpers/game.js";
import {
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { walk } from "../helpers/walk.js";
import { position, TWENTY } from "./area-12-corp.drivers.js";
import {
  attempt,
  inEncounter,
  legal,
  names,
  option,
  runOn,
  runnerAction,
  use,
  withNumbers,
} from "./area-15-credits.drivers.js";
import type { Driver } from "./driving.js";
import { debug, raw, what } from "./driving.js";
import type { Report } from "./harness.js";
import { offered } from "./harness.js";

/** An identity with no abilities. */
const NO_ABILITY = "the-syndicate-profit-over-principle";
/** Decks that outlast the turns played. */
export const DECKS: Deal = {
  corpIdentity: NO_ABILITY,
  rd: Array<string>(8).fill("hedge-fund"),
  stack: Array<string>(8).fill("sure-gamble"),
};

export const power = (s: GameState, id: string): number =>
  s.cards[id]!.powerCounters ?? 0;

export const runOver = (s: GameState): boolean => !s.run;

/** Whether `cardId` asks the open question. */
export const asks = (s: GameState, cardId: string): boolean =>
  s.pendingChoice?.sourceId === cardId;

/** `cardId`'s open question's answer whose id or label matches. */
export const answerOf = (s: GameState, cardId: string, match: RegExp) =>
  asks(s, cardId) ? option(s, match) : undefined;

/** Report who is asked `cardId`'s question, as the step `label`. */
export function reportChooser(
  r: Report,
  label: string,
  s: GameState,
  cardId: string,
) {
  const chooser = asks(s, cardId) ? s.pendingChoice!.chooser : "nobody";
  r.fact(`chooser(${label})`, chooser, label);
}

/**
 * Report the step `label` that answers `cardId`'s question with `match`: who
 * is asked, and whether the question has that answer. Returns the answer.
 */
export function probe(
  r: Report,
  label: string,
  s: GameState,
  cardId: string,
  match: RegExp,
): Action | undefined {
  const answer = answerOf(s, cardId, match);
  if (!answer) debug(`${label}: no such answer; ${what(s)}`);
  reportChooser(r, label, s, cardId);
  r.fact(`legal(${label})`, !!answer && legal(s, answer), label);
  return answer;
}

/** `probe` for each step that chooses a card, by the card's id. */
export function probeCards(
  r: Report,
  s: GameState,
  cardId: string,
  steps: Record<string, string>,
): void {
  for (const [label, target] of Object.entries(steps)) {
    probe(r, label, s, cardId, new RegExp(target));
  }
}

/** Use an ability the position offers, or stop: the case takes it as legal. */
export function mustUse(
  s: GameState,
  cardId: string,
  abilityId: string,
): GameState {
  const action = use(cardId, abilityId);
  position(legal(s, action), `${abilityId} is offered (${what(s)})`);
  return raw(s, action);
}

/** Run `server` to the end of the run; no choice may open on the way. */
export const wholeRun = (s: GameState, server: ServerId): GameState =>
  walk(runOn(s, server), runOver);

/**
 * Run `server`, where the Corp rezzes `iceId` on approach, and play on to
 * `stop`. Both players have 20 credits once it is rezzed, before the
 * encounter: the position of each case has the ice rezzed already.
 */
export function meet(
  s: GameState,
  server: ServerId,
  iceId: string,
  stop: (s: GameState) => boolean = inEncounter(iceId),
): GameState {
  s = walk(runOn(s, server), (x) => offered(x, "rez_ice", iceId).length > 0);
  s = withNumbers(raw(s, offered(s, "rez_ice", iceId)[0]!), TWENTY);
  return walk(s, stop);
}

const epiphany: Driver = (r) => {
  const agendas = [1, 2, 3].map((n) => `hostile-takeover-${n}`);
  let s = runnerAction(
    {
      ...DECKS,
      corpIdentity: "epiphany-analytica-nations-undivided",
      hq: agendas.map(() => "hostile-takeover"),
    },
    TWENTY,
    (c) => agendas.reduce((x, id) => corpInstall(x, id, "new"), c),
  );
  names(r, s, s.corp.identityId);
  position(power(s, s.corp.identityId) === 0, "no counter on the identity");
  agendas.forEach((id, i) => {
    if (i === 2) s = r.snap("corp-turn", toRunnerAction(endTurn(s)));
    s = r.snap(`steal-${i + 1}`, wholeRun(s, serverOf(s, id)));
    position(s.runner.scoreArea.includes(id), `${id} is stolen`);
    s = toRunnerAction(s);
  });
};

const hypeMachine: Driver = (r) => {
  const HYPE = "hype-machine-1";
  const TARGETS = {
    "probe-takeover-1": "hostile-takeover-1",
    "probe-takeover-2": "hostile-takeover-2",
    "probe-ice-wall": "ice-wall-1",
  };
  let s = newGame({
    ...DECKS,
    hq: ["hype-machine", "ice-wall", "hostile-takeover", "hostile-takeover"],
  });
  s = corpInstall(s, "hostile-takeover-1", "new");
  s = corpInstall(s, "hostile-takeover-2", "new");
  const server = serverOf(s, "hostile-takeover-1");
  s = corpInstall(s, HYPE, { root: server });
  s = withNumbers(toCorpAction(endTurn(s)), { corp: 20 });
  s = rez(corpInstall(s, "ice-wall-1", { ice: server }), HYPE);
  s = withNumbers(s, TWENTY);
  names(r, s, HYPE, "ice-wall-1");
  r.ids.set("Hostile Takeover 1", "hostile-takeover-1");
  r.ids.set("Hostile Takeover 2", "hostile-takeover-2");
  s = r.snap("use", mustUse(s, HYPE, "hype-machine-advance"));
  probeCards(r, s, HYPE, TARGETS);
  const first = answerOf(s, HYPE, /hostile-takeover-1/);
  r.snap("pick", first ? attempt(s, first) : s);
};

const labyrinthine: Driver = (r) => {
  const LS = "labyrinthine-servers-1";
  const jackOut: Action = { type: "jack_out" };
  let s = newGame({
    ...DECKS,
    hq: ["labyrinthine-servers", "ice-wall", "eli-1-0"],
  });
  s = withNumbers(s, { corp: 30 });
  s = corpInstall(s, "ice-wall-1", { ice: "rd" });
  s = corpInstall(s, "eli-1-0-1", { ice: "rd" });
  s = toRunnerAction(installAndScore(s, LS));
  s = withNumbers(s, TWENTY);
  names(r, s, LS, "ice-wall-1", "eli-1-0-1");
  position(power(s, LS) === 2, "2 power counters on it");
  const mayJackOut = (after: number) => (x: GameState) =>
    !x.run || (x.timingKey === "run.jackOutWindow" && x.run.position === after);
  s = r.snap("run", walk(runOn(s, "rd"), mayJackOut(0)));
  position(legal(s, jackOut), "the Runner may jack out after Eli 1.0");
  s = r.snap("jack-out", raw(s, jackOut));
  const interrupt = use(LS, "labyrinthine-jack");
  r.fact("legal(use)", legal(s, interrupt), "use");
  s = r.snap("use", attempt(s, interrupt));
  // With the run over there is no ice left to pass.
  s = r.snap("pass-inner", walk(s, mayJackOut(1)));
  r.fact("legal(jack-out-again)", legal(s, jackOut), "jack-out-again");
  r.snap("jack-out-again", attempt(s, jackOut));
};

const reducedService: Driver = (r) => {
  const RS = "reduced-service-1";
  let s = runnerAction({ ...DECKS, hq: ["reduced-service"] }, TWENTY, (c) =>
    takeOffer(rez(corpInstall(c, RS, "new"), RS), "3"),
  );
  names(r, s, RS);
  position(power(s, RS) === 3, "3 power counters on it");
  position(s.runner.clicks === 4, "a full turn of 4 clicks");
  s = r.snap("run-rd", wholeRun(s, "rd"));
  s = r.snap("run-archives", wholeRun(toRunnerAction(s), "archives"));
  r.snap("declare-remote", runOn(toRunnerAction(s), serverOf(s, RS)));
};

/** The card each probe of an installed card chooses, in `fourCards`. */
const INSTALLED = {
  "probe-ice-wall": "ice-wall-1",
  "probe-eli": "eli-1-0-1",
  "probe-pad-campaign": "pad-campaign-1",
  "probe-hostile-takeover": "hostile-takeover-1",
  "probe-corroder": "corroder-1",
};

/**
 * The Corp's second turn: unrezzed Ice Wall on HQ, Eli 1.0 on R&D, and PAD
 * Campaign and Hostile Takeover each in a remote; the Runner's Corroder is
 * installed and they made no run. `card` is in HQ.
 */
function fourCards(r: Report, card: string): GameState {
  let s = newGame({
    ...DECKS,
    hq: [card, "ice-wall", "eli-1-0", "pad-campaign", "hostile-takeover"],
    grip: ["corroder"],
  });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "eli-1-0-1", { ice: "rd" });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = runnerInstall(endTurn(s), "corroder-1");
  s = corpInstall(toCorpAction(s), "hostile-takeover-1", "new");
  names(r, s, `${card}-1`, ...Object.values(INSTALLED));
  return withNumbers(toCorpAction(s), { corp: 30 });
}

const remastered: Driver = (r) => {
  const RE = "remastered-edition-1";
  let s = installAndScore(fourCards(r, "remastered-edition"), RE);
  s = withNumbers(s, TWENTY);
  position(s.cards[RE]!.agendaCounters === 1, "1 agenda counter on it");
  s = r.snap("use", mustUse(s, RE, "remastered-edition-advance"));
  probeCards(r, s, RE, INSTALLED);
};

const tennin: Driver = (r) => {
  const SFT = "shipment-from-tennin-1";
  const play: Action = { type: "play_operation", cardId: SFT };
  let s = withNumbers(fourCards(r, "shipment-from-tennin"), TWENTY);
  r.fact("legal(play)", legal(s, play), "play");
  s = r.snap("play", attempt(s, play));
  probeCards(r, s, SFT, INSTALLED);
  const pad = answerOf(s, SFT, /pad-campaign-1/);
  r.snap("pick", pad ? attempt(s, pad) : s);
};

const slotMachine: Driver = (r) => {
  const SLOT = "slot-machine-1";
  const top = ["corroder", "sure-gamble", "diesel", "sure-gamble"];
  let s = runnerAction(
    {
      ...DECKS,
      hq: ["slot-machine", "ice-wall", "pad-campaign"],
      grip: ["corroder"],
      stack: [...top, ...DECKS.stack!],
    },
    { corp: 30 },
    (c) => {
      c = corpInstall(c, SLOT, { ice: "hq" });
      c = corpInstall(c, "ice-wall-1", { ice: "rd" });
      return corpInstall(c, "pad-campaign-1", "new");
    },
    ["corroder-1"],
  );
  names(r, s, SLOT, "ice-wall-1", "pad-campaign-1", "corroder-1");
  const onTop = s.runner.deck.slice(0, 4).map((id) => s.cards[id]!.defId);
  position(onTop.join() === top.join(), `the stack's top cards (${onTop})`);
  s = r.snap("encounter", meet(s, "hq", SLOT));
  s = r.snap(
    "subs-1-2",
    walk(s, (x) => !x.run || asks(x, SLOT)),
  );
  probeCards(r, s, SLOT, {
    "probe-slot-machine": SLOT,
    "probe-ice-wall": "ice-wall-1",
    "probe-pad-campaign": "pad-campaign-1",
    "probe-corroder": "corroder-1",
  });
};

export const drivers: Record<string, Driver> = {
  "epiphany-steal": epiphany,
  "hype-machine": hypeMachine,
  "labyrinthine-jack-out": labyrinthine,
  "reduced-service-central": reducedService,
  "remastered-any": remastered,
  "tennin-any": tennin,
  "slot-machine-any": slotMachine,
};
