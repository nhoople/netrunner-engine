/**
 * Second reader, area 12: the cases of `area-12.json` on counters on a card
 * that is hosted or moved from, a card hosted without being installed, "any
 * virus counter", Because I Can, and the counters each seat's view shows.
 * One driver per case. A driver builds the position by legal moves
 * (tests/helpers/game.ts), sets only the credit pools, plays the listed steps
 * and reports. It does not say what should happen. Where the engine does not
 * offer a step, the driver reports that and plays on.
 *
 * The batch's own keys used here (each explained in its `why`):
 * - `legal(<step>)`: whether the engine lists the step and accepts it. For a
 *   probe of a card, whether the open question has that card as an answer.
 * - `chooser(<step>)`: the player asked the question the step answers, or
 *   "nobody".
 * - `accessed`: the titles accessed during the run, in order.
 * - `known(<seat>,counters(<card>,<kind>))`: whether the seat's own view
 *   (`getPublicView`) tells how many of those counters the card has: it
 *   differs from the view of the same game with any other number of them, up
 *   to one more than there are.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { getPublicView, legalActions } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  declineOffer,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../helpers/game.js";
import { walk } from "../helpers/walk.js";
import {
  advancements,
  chooser,
  position,
  probe,
  QUIET,
  TWENTY,
} from "./area-12-corp.drivers.js";
import {
  accessInRemote,
  names,
  option,
  playStep,
  runOn,
  use,
  withNumbers,
} from "./area-15-credits.drivers.js";
import type { Driver } from "./driving.js";
import {
  accessedAfter,
  accessMark,
  debug,
  playRun,
  raw,
  what,
} from "./driving.js";
import type { Report } from "./harness.js";

const COSTA = "la-costa-grid-1";
const COURIERS = "red-planet-couriers-1";
const HOTEL = "earthrise-hotel-1";
const ICE_WALL = "ice-wall-1";
const IMP = "imp-1";
const KATI = "kati-jones-1";
const NEUROSTASIS = "neurostasis-1";
const NISEI = "nisei-mk-ii-1";
const PAD = "pad-campaign-1";
const SUPPLIER = "the-supplier-1";
const SUPPORT = "public-support-1";
const TAKEOVER = "hostile-takeover-1";
const YUSUF = "yusuf-1";

const virus = (s: GameState, id: string): number =>
  s.cards[id]!.virusCounters ?? 0;

// ---------------------------------------------------------------------------
// Counters on a card hosted by an access, or with nowhere to go
// ---------------------------------------------------------------------------

/** The Runner accesses `card`, with `n` advancement counters, and hosts it on `host` with the action `hosting`. */
const hostAccessed =
  (card: string, n: number, host: string, hosting: Action["type"]): Driver =>
  (r) => {
    const [id, hostId] = [`${card}-1`, `${host}-1`];
    let s = newGame({ ...QUIET, hq: [card], grip: [host] });
    s = corpInstall(withNumbers(s, TWENTY), id, "new");
    for (let i = 0; i < n; i++) s = advance(s, id);
    s = toRunnerAction(runnerInstall(endTurn(s), hostId));
    s = withNumbers(s, TWENTY);
    names(r, s, id, hostId);
    position(!s.cards[id]!.rezzed, `${card} is unrezzed`);
    position(advancements(s, id) === n, `${n} counters on ${card}`);
    s = r.snap("access", accessInRemote(s, id));
    const action = legalActions(s).find((a) => a.type === hosting);
    playStep(r, "host", s, action);
  };

const couriers: Driver = (r) => {
  let s = newGame({
    ...QUIET,
    hq: ["pad-campaign", "la-costa-grid", "red-planet-couriers"],
  });
  s = corpInstall(withNumbers(s, TWENTY), PAD, "new");
  s = rez(corpInstall(s, COSTA, { root: serverOf(s, PAD) }), COSTA);
  s = takeOffer(toTurnBeginChoice(s, "corp"), "PAD Campaign");
  s = withNumbers(toCorpAction(s), TWENTY);
  names(r, s, PAD, COSTA);
  position(!s.cards[PAD]!.rezzed, "PAD Campaign is unrezzed");
  position(advancements(s, PAD) === 1, "1 counter on PAD Campaign");
  position(s.corp.clicks === 3, "3 clicks");
  s = playStep(r, "play-couriers", s, {
    type: "play_operation",
    cardId: COURIERS,
  });
  debug(what(s));
  // The engine asks for a card even when none can be chosen: play it to its end.
  for (let i = 0; i < 4 && s.pendingChoice?.sourceId === COURIERS; i++) {
    const { id } = s.pendingChoice.options[0]!;
    s = raw(s, { type: "choose_option", optionId: id });
  }
  r.snap("play-couriers", s);
};

const neurostasis: Driver = (r) => {
  let s = newGame({
    ...QUIET,
    hq: ["neurostasis"],
    grip: ["the-supplier", "earthrise-hotel", "kati-jones"],
  });
  s = corpInstall(withNumbers(s, TWENTY), NEUROSTASIS, "new");
  s = withNumbers(endTurn(advance(s, NEUROSTASIS)), TWENTY);
  s = runnerInstall(runnerInstall(s, SUPPLIER), KATI);
  s = act(s, use(SUPPLIER, "supplier-host"));
  if (s.pendingChoice) s = takeOffer(s, "Earthrise Hotel");
  s = withNumbers(toRunnerAction(s), TWENTY);
  names(r, s, NEUROSTASIS, SUPPLIER, KATI, HOTEL);
  position(s.cards[HOTEL]!.hostId === SUPPLIER, "Earthrise Hotel is hosted");
  position(!s.cards[HOTEL]!.powerCounters, "no counter on Earthrise Hotel");
  position(advancements(s, NEUROSTASIS) === 1, "1 counter on Neurostasis");
  s = walk(
    runOn(s, serverOf(s, NEUROSTASIS)),
    (x) => !x.run || x.pendingChoice?.sourceId === NEUROSTASIS,
  );
  debug(what(s));
  s = r.snap("access", takeOffer(s));
  probe(r, s, {
    "probe-supplier": SUPPLIER,
    "probe-kati-jones": KATI,
    "probe-earthrise-hotel": HOTEL,
  });
  r.snap("pick", takeOffer(s, "The Supplier"));
};

// ---------------------------------------------------------------------------
// "Any virus counter"
// ---------------------------------------------------------------------------

/** Answer a question of how to pay, if the action asks one, with Imp's counter first. */
function payVirus(s: GameState, sourceId: string): GameState {
  for (let i = 0; i < 4 && s.pendingChoice?.sourceId === sourceId; i++) {
    debug(what(s));
    const answer = option(s, new RegExp(IMP)) ?? option(s, new RegExp(YUSUF));
    if (!answer) break;
    s = raw(s, answer);
  }
  return s;
}

/** Imp and Yusuf are installed, and the Runner has run R&D, Yusuf taking a counter for it or not. */
function virusRig(
  r: Report,
  s: GameState,
  counter: boolean,
  atTop: (s: GameState) => GameState = (x) => x,
): GameState {
  s = runnerInstall(runnerInstall(s, IMP), YUSUF);
  names(r, s, IMP, YUSUF);
  s = toRunnerAction(s);
  if (!counter) return s;
  s = walk(runOn(s, "rd"), (x) => !!x.pendingChoice);
  return toRunnerAction(atTop(takeOffer(s)));
}

const khumalo: Driver = (r) => {
  const isTrash = (a: Action) => a.type === "access_trash_with_virus";
  const byKhumalo = (a: Action) =>
    a.type === "access_trash_with_virus" && !!a.sourceId;
  let s = newGame({
    ...QUIET,
    runnerIdentity: "freedom-khumalo-crypto-anarchist",
    hq: ["pad-campaign"],
    grip: ["imp", "yusuf"],
  });
  s = endTurn(corpInstall(withNumbers(s, TWENTY), PAD, "new"));
  // Imp's ability is used this turn, on the card accessed from R&D.
  s = virusRig(r, s, true, (x) => {
    x = walk(x, (y) => legalActions(y).some(isTrash));
    // Imp's own ability names no other source.
    return raw(
      x,
      legalActions(x).find((a) => isTrash(a) && !byKhumalo(a))!,
    );
  });
  names(r, s, PAD);
  position(virus(s, IMP) === 1, "1 virus counter on Imp");
  position(virus(s, YUSUF) === 1, "1 virus counter on Yusuf");
  s = withNumbers(s, { runner: 0 });
  s = walk(
    runOn(s, serverOf(s, PAD)),
    (x) => x.run?.accessingCardId === PAD || !x.run,
    // Yusuf's offer of another counter for this run.
    {
      answer: (x) =>
        x.pendingChoice!.options.find((o) => /^(decline|done|none)/.test(o.id))
          ?.id,
    },
  );
  position(s.run?.accessingCardId === PAD, "PAD Campaign is accessed");
  r.snap("access", s);
  position(virus(s, YUSUF) === 1, "still 1 virus counter on Yusuf");
  debug(what(s));
  const action = legalActions(s).find(byKhumalo);
  const after = playStep(r, "khumalo", s, action);
  r.snap("khumalo", payVirus(after, s.runner.identityId!));
};

const yusufAny: Driver = (r) => {
  let s = newGame({ ...QUIET, hq: ["ice-wall"], grip: ["imp", "yusuf"] });
  s = endTurn(corpInstall(withNumbers(s, TWENTY), ICE_WALL, { ice: "hq" }));
  s = withNumbers(virusRig(r, s, false), TWENTY);
  names(r, s, ICE_WALL);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [ICE_WALL] });
  s = withNumbers(s, TWENTY);
  position(virus(s, IMP) === 2, "2 virus counters on Imp");
  position(virus(s, YUSUF) === 0, "no virus counter on Yusuf");
  position(s.run?.encounter?.iceId === ICE_WALL, "Ice Wall is encountered");
  r.snap("encounter", s);
  debug(what(s));
  const once = (label: string, match: RegExp): void => {
    const action = legalActions(s).find(
      (a) =>
        a.type === "use_paid_ability" &&
        a.cardId === YUSUF &&
        match.test(a.abilityId),
    );
    s = r.snap(label, payVirus(playStep(r, label, s, action), YUSUF));
  };
  once("break", /break/);
  once("pump", /pump|boost|strength/);
};

// ---------------------------------------------------------------------------
// Because I Can, and what each seat sees
// ---------------------------------------------------------------------------

const becauseICan: Driver = (r) => {
  const EVENT = "because-i-can-1";
  let s = newGame({
    ...QUIET,
    hq: ["hostile-takeover"],
    grip: ["because-i-can"],
  });
  s = withNumbers(endTurn(corpInstall(s, TAKEOVER, "new")), TWENTY);
  names(r, s, TAKEOVER);
  const mark = accessMark(s);
  s = walk(
    playRun(s, EVENT, serverOf(s, TAKEOVER)),
    (x) => !x.run || !!x.pendingChoice,
  );
  debug(what(s));
  r.snap("play", s);
  position(chooser(s) === "runner", "the Runner is asked about the shuffle");
  s = walk(declineOffer(s), (x) => !x.run);
  r.fact("accessed", accessedAfter(s, mark), "decline");
  r.snap("decline", s);
};

const hostedCountersSeen: Driver = (r) => {
  let s = newGame({
    ...QUIET,
    hq: ["nisei-mk-ii", "public-support"],
    grip: ["earthrise-hotel", "imp"],
  });
  s = installAndScore(withNumbers(s, { corp: 40 }), NISEI);
  s = corpInstall(toCorpAction(endTurn(s)), SUPPORT, "new");
  s = withNumbers(endTurn(rez(s, SUPPORT)), TWENTY);
  s = toRunnerAction(runnerInstall(runnerInstall(s, HOTEL), IMP));
  s = withNumbers(s, TWENTY);
  names(r, s, NISEI, SUPPORT, HOTEL, IMP);
  r.snap("look", s);
  const counted = [
    [NISEI, "agenda", "agendaCounters", 1],
    [SUPPORT, "power", "powerCounters", 3],
    [HOTEL, "power", "powerCounters", 3],
    [IMP, "virus", "virusCounters", 2],
  ] as const;
  for (const [id, kind, field, n] of counted) {
    const { title } = s.cards[id]!;
    position(s.cards[id]![field] === n, `${n} ${kind} counters on ${title}`);
    for (const seat of ["corp", "runner"] as const) {
      // Copies with another number, only to compare the views.
      const view = (count: number): string => {
        const other = structuredClone(s);
        other.cards[id]![field] = count;
        return JSON.stringify(getPublicView(other, seat));
      };
      const others = Array.from({ length: n + 2 }, (_, i) => i).filter(
        (i) => i !== n,
      );
      r.fact(
        `known(${seat},counters(${title},${kind}))`,
        others.every((i) => view(i) !== view(n)),
        "look",
      );
    }
  }
};

export const drivers: Record<string, Driver> = {
  "film-critic-counter": hostAccessed(
    "hostile-takeover",
    1,
    "film-critic",
    "access_host_agenda_on_film_critic",
  ),
  "cupellation-counters": hostAccessed(
    "grndl-refinery",
    2,
    "cupellation",
    "access_host_non_agenda_faceup",
  ),
  "couriers-no-target": couriers,
  "neurostasis-supplier": neurostasis,
  "khumalo-two-cards": khumalo,
  "yusuf-any": yusufAny,
  "because-i-can-decline": becauseICan,
  "hosted-counters-seen": hostedCountersSeen,
};
