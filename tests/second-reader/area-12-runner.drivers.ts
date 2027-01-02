/**
 * Second reader, area 12: fourteen cases of `area-12.json`, on the abilities of
 * Runner cards that place, move, remove or count counters, and on Surge. One
 * driver per case, built and reported as in `area-12-abilities.drivers.ts`,
 * which also explains `legal(<step>)` and `chooser(<step>)`.
 *
 * The batch's other keys used here (each explained in its `why`):
 * - `legal(surge)`: whether Surge can be played and its counters can go on
 *   the program the step names.
 * - `brokenSubroutines(<ice>)`: how many of the ice's subroutines are marked
 *   broken in the encounter in progress.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { legalActions } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  runnerInstall,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../helpers/game.js";
import { walk } from "../helpers/walk.js";
import { atRunnerAction, drive } from "../rulings/rulings-helpers.js";
import { position, TWENTY } from "./area-12-corp.drivers.js";
import {
  answerOf,
  asks,
  DECKS,
  meet,
  mustUse,
  power,
  probe,
  probeCards,
  reportChooser,
  runOver,
  wholeRun,
} from "./area-12-abilities.drivers.js";
import {
  accessInRemote,
  attempt,
  breakWith,
  inRemote,
  legal,
  names,
  onHq,
  option,
  runOn,
  runnerAction,
  trash,
  use,
  withNumbers,
} from "./area-15-credits.drivers.js";
import type { Driver } from "./driving.js";
import { debug, passedIce, raw } from "./driving.js";
import type { Report } from "./harness.js";

const virus = (s: GameState, id: string): number =>
  s.cards[id]!.virusCounters ?? 0;
const surgeIs: Action = { type: "play_event", cardId: "surge-1" };

// ---------------------------------------------------------------------------
// The Runner's abilities
// ---------------------------------------------------------------------------

const amelia: Driver = (r) => {
  const AMELIA = "amelia-earhart-1";
  let s = runnerAction(
    {
      ...DECKS,
      hq: ["red-herrings", "red-herrings"],
      grip: ["amelia-earhart"],
    },
    {},
    // Two upgrades in the root of R&D make a run there access 3 cards.
    (c) =>
      [1, 2].reduce(
        (x, n) => corpInstall(x, `red-herrings-${n}`, { root: "rd" }),
        c,
      ),
    [AMELIA],
  );
  names(r, s, AMELIA);
  for (let i = 0; i < 2; i++) s = toRunnerAction(wholeRun(s, "rd"));
  s = toCorpAction(s);
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  // Stops at the first question as the turn begins, or at the first action.
  s = withNumbers(drive(s, atRunnerAction), TWENTY);
  position(s.activeSide === "runner", "the Runner's turn begins");
  position(power(s, AMELIA) === 2, "2 power counters on Amelia Earhart");
  s = r.snap("turn-begins", s);
  const remove = probe(r, "remove-and-trash", s, AMELIA, /remove 3/i);
  r.snap("remove-and-trash", remove ? attempt(s, remove) : s);
};

const crypsis: Driver = (r) => {
  const CRYPSIS = "crypsis-1";
  let s = runnerAction(
    { ...DECKS, hq: ["vanilla"], grip: ["crypsis"] },
    {},
    onHq("vanilla"),
    [CRYPSIS],
  );
  for (let i = 0; i < 2; i++) s = act(s, use(CRYPSIS, "crypsis-virus"));
  names(r, s, CRYPSIS, "vanilla-1");
  s = meet(toRunnerAction(s), "hq", "vanilla-1");
  position(virus(s, CRYPSIS) === 2, "2 virus counters on Crypsis");
  position(legal(s, breakWith(CRYPSIS)), "Crypsis may break Vanilla");
  s = raw(s, breakWith(CRYPSIS));
  s = r.snap(
    "break",
    walk(s, (x) => asks(x, CRYPSIS) || passedIce(x)),
  );
  const remove = probe(r, "remove-counter", s, CRYPSIS, /remove/i);
  r.snap("remove-counter", remove ? attempt(s, remove) : s);
  const trashIt = probe(r, "trash", s, CRYPSIS, /trash/i);
  r.snap("trash", trashIt ? attempt(s, trashIt) : s);
};

const daVinci: Driver = (r) => {
  const DAVINCI = "davinci-1";
  let s = runnerAction(
    { ...DECKS, grip: ["davinci", "imp", "medium", "marjanah"] },
    {},
    undefined,
    [DAVINCI],
  );
  s = wholeRun(toRunnerAction(wholeRun(s, "archives")), "archives");
  // On to the paid ability window before the turn's next action.
  s = walk(s, (x) => legal(x, use(DAVINCI, "davinci-install")));
  s = withNumbers(s, TWENTY);
  names(r, s, DAVINCI, "imp-1", "medium-1", "marjanah-1");
  position(power(s, DAVINCI) === 2, "2 power counters on DaVinci");
  s = r.snap("use", mustUse(s, DAVINCI, "davinci-install"));
  probeCards(r, s, DAVINCI, {
    "probe-imp": "imp-1",
    "probe-medium": "medium-1",
    "probe-marjanah": "marjanah-1",
  });
  const imp = answerOf(s, DAVINCI, /imp-1/);
  r.snap("install", imp ? walk(raw(s, imp), atRunnerAction) : s);
};

const gorman: Driver = (r) => {
  const DRIP = "gorman-drip-v1-1";
  let s = runnerAction(
    { ...DECKS, hq: ["beanstalk-royalties"], grip: ["gorman-drip-v1"] },
    TWENTY,
    undefined,
    [DRIP],
  );
  names(r, s, DRIP);
  position(virus(s, DRIP) === 0, "no virus counter on Gorman Drip v1");
  const credit: Action = { type: "basic_gain_credit" };
  const draw: Action = { type: "basic_draw" };
  s = r.snap("runner-credit", toRunnerAction(act(s, credit)));
  s = r.snap("runner-draw", toRunnerAction(act(s, draw)));
  // The turn's last click goes on a run: not a credit, not a draw.
  s = toCorpAction(wholeRun(s, "archives"));
  s = r.snap("corp-credit", toCorpAction(act(s, credit)));
  s = r.snap("corp-draw", toCorpAction(act(s, draw)));
  s = act(s, { type: "play_operation", cardId: "beanstalk-royalties-1" });
  r.snap("corp-beanstalk", s);
};

/**
 * A program whose [click], [trash] ability counts its virus counters, used
 * against Skorpios. `gain` names the ability; `answer` is the Corp's option.
 */
const againstSkorpios =
  (program: string, counters: number, gain: string, answer: RegExp): Driver =>
  (r) => {
    const SKORPIOS = "skorpios-defense-systems-persuasive-power";
    const id = `${program}-1`;
    let s = runnerAction(
      { ...DECKS, corpIdentity: SKORPIOS, grip: [program] },
      TWENTY,
      undefined,
      [id],
    );
    if (program === "fermenter") {
      // Its second counter comes as the Runner's next turn begins.
      s = toRunnerAction(endTurn(toCorpAction(endTurn(s))));
    } else {
      // Each credit the Corp takes puts one on Gorman Drip v1. The Runner's
      // clicks go on runs: not a credit, not a draw.
      while (s.runner.clicks > 0) {
        s = wholeRun(toRunnerAction(s), "archives");
      }
      s = toCorpAction(s);
      for (let n = 0; n < counters; n++) {
        s = act(toCorpAction(s), { type: "basic_gain_credit" });
      }
      s = toRunnerAction(s);
    }
    s = withNumbers(s, { runner: 10 });
    s.runner.clicks = 3;
    names(r, s, id);
    position(virus(s, id) === counters, `${counters} virus counters on it`);
    s = act(s, use(id, gain));
    position(asks(s, s.corp.identityId), "the Corp is asked about Skorpios");
    r.snap("use", s);
    const pick = option(s, answer);
    position(pick !== undefined, `the Corp's ${answer.source} option`);
    s = raw(s, pick!);
    r.snap("skorpios", walk(s, atRunnerAction));
  };

const musaazi: Driver = (r) => {
  const MUSAAZI = "musaazi-1";
  const IMP = "imp-1";
  let s = runnerAction(
    { ...DECKS, hq: ["guard"], grip: ["musaazi", "imp"] },
    {},
    (c) => corpInstall(c, "guard-1", { ice: "rd" }),
    [MUSAAZI, IMP],
  );
  names(r, s, MUSAAZI, IMP, "guard-1");
  s = r.snap("encounter", meet(s, "rd", "guard-1"));
  position(virus(s, MUSAAZI) === 0, "no virus counter on Musaazi");
  position(virus(s, IMP) === 2, "2 virus counters on Imp");
  /** Use it if the engine lists it, paying with Imp's counter where it asks. */
  const step = (label: string, abilityId: string) => {
    const action = use(MUSAAZI, abilityId);
    r.fact(`legal(${label})`, legal(s, action), label);
    s = attempt(s, action);
    const fromImp = option(s, /imp-1/);
    s = r.snap(label, fromImp ? raw(s, fromImp) : s);
  };
  step("pump", "musaazi-pump");
  step("break", "musaazi-break");
  const broken = s.run?.encounter?.broken ?? [];
  r.fact("brokenSubroutines(Guard)", broken.filter(Boolean).length, "break");
};

const sunya: Driver = (r) => {
  const breakers = ["sunya-1", "mimic-1", "sunya-1"];
  const ERRAND = "errand-boy-1";
  let s = runnerAction(
    { ...DECKS, hq: ["errand-boy"], grip: ["sunya", "mimic"] },
    {},
    onHq("errand-boy"),
    ["sunya-1", "mimic-1"],
  );
  names(r, s, "sunya-1", "mimic-1", ERRAND);
  s = r.snap("encounter", meet(s, "hq", ERRAND));
  position(power(s, "sunya-1") === 0, "no power counter on Sūnya");
  breakers.forEach((breakerId, subIndex) => {
    const action: Action = { type: "break_subroutine", breakerId, subIndex };
    position(legal(s, action), `${breakerId} may break ${subIndex}`);
    s = raw(s, action);
  });
  r.snap("breaks", walk(s, passedIce));
};

const trope: Driver = (r) => {
  const TROPE = "trope-1";
  const marks = [1, 2, 3].map((n) => `easy-mark-${n}`);
  let s = runnerAction(
    { ...DECKS, grip: ["trope", ...marks.map(() => "easy-mark")] },
    {},
    undefined,
    [TROPE],
  );
  for (const cardId of marks) s = act(s, { type: "play_event", cardId });
  for (let i = 0; i < 2; i++) s = toRunnerAction(endTurn(s));
  s = withNumbers(s, TWENTY);
  names(r, s, TROPE);
  position(power(s, TROPE) === 2, "2 power counters on Trope");
  position(
    [...s.runner.discardPile].sort().join() === marks.join(),
    "the heap holds the 3 Easy Marks and nothing else",
  );
  s = mustUse(s, TROPE, "trope-shuffle");
  reportChooser(r, "use", s, TROPE);
  // Each card asked for is the first Easy Mark still offered.
  for (const _ of marks) {
    const mark = answerOf(s, TROPE, /easy-mark-/);
    if (mark) s = raw(s, mark);
  }
  r.snap("use", s);
};

// ---------------------------------------------------------------------------
// Virus counters moved and placed
// ---------------------------------------------------------------------------

const VBG = "virus-breeding-ground-1";

const breedingGround: Driver = (r) => {
  const rig = ["virus-breeding-ground", "imp", "cache", "datasucker"];
  const ids = rig.map((defId) => `${defId}-1`);
  const SANDSTONE = "sandstone-1";
  let s = runnerAction(
    { ...DECKS, hq: ["sandstone"], grip: rig },
    {},
    (c) => corpInstall(c, SANDSTONE, { ice: "archives" }),
    ids,
  );
  names(r, s, ...ids, SANDSTONE);
  // The four installs took a turn, so Virus Breeding Ground has its counter.
  // Sandstone gets its own from a first encounter with it.
  s = toRunnerAction(meet(s, "archives", SANDSTONE, runOver));
  s = withNumbers(s, TWENTY);
  const counters = [...ids, SANDSTONE].map((id) => virus(s, id));
  position(counters.join() === "1,2,3,0,1", `the counters (${counters})`);
  s = r.snap("use", mustUse(s, VBG, "vbg-move"));
  probeCards(r, s, VBG, {
    "probe-imp": "imp-1",
    "probe-cache": "cache-1",
    "probe-datasucker": "datasucker-1",
    "probe-sandstone": SANDSTONE,
  });
  const sandstone = answerOf(s, VBG, /sandstone-1/);
  r.snap("choose-sandstone", sandstone ? attempt(s, sandstone) : s);
};

/** Play Surge with `programId` as its program, if the engine allows both. */
function surgeOn(r: Report, s: GameState, programId: string): void {
  s = walk(s, atRunnerAction);
  const played = attempt(s, surgeIs);
  const program = played.pendingChoice
    ? option(played, new RegExp(programId))
    : undefined;
  if (!legal(s, surgeIs)) {
    debug(`surge: ${legalActions(s).map((a) => a.type)}`);
  }
  r.fact(
    "legal(surge)",
    legal(s, surgeIs) && (!played.pendingChoice || !!program),
    "surge",
  );
  r.snap("surge", program ? raw(played, program) : played);
}

const surgeAfterMove: Driver = (r) => {
  const IMP = "imp-1";
  let s = runnerAction(
    { ...DECKS, grip: ["virus-breeding-ground", "imp", "surge"] },
    TWENTY,
    undefined,
    [VBG, IMP],
  );
  names(r, s, VBG, IMP);
  s = withNumbers(toRunnerAction(endTurn(s)), TWENTY);
  s = r.snap("turn-begins", s);
  position(virus(s, VBG) === 1, "1 virus counter on Virus Breeding Ground");
  position(virus(s, IMP) === 2, "2 virus counters on Imp");
  s = mustUse(s, VBG, "vbg-move");
  const toImp = option(s, /imp-1/);
  s = r.snap("move", toImp ? raw(s, toImp) : s);
  surgeOn(r, s, IMP);
};

const surgeAfterChip: Driver = (r) => {
  const CHIP = "friday-chip-1";
  const DATASUCKER = "datasucker-1";
  const PAD = "pad-campaign-1";
  let s = runnerAction(
    {
      ...DECKS,
      hq: ["pad-campaign"],
      grip: ["friday-chip", "datasucker", "surge"],
    },
    {},
    inRemote("pad-campaign"),
    [CHIP, DATASUCKER],
  );
  names(r, s, CHIP, DATASUCKER);
  s = raw(accessInRemote(s, PAD), trash(PAD));
  // Friday Chip gets its counter, whether or not the engine asks.
  if (asks(s, CHIP)) s = takeOffer(s);
  s = withNumbers(toTurnBeginChoice(s, "runner"), TWENTY);
  position(virus(s, CHIP) === 1, "1 virus counter on Friday Chip");
  position(virus(s, DATASUCKER) === 0, "no virus counter on Datasucker");
  position(asks(s, CHIP), "Friday Chip asks as the turn begins");
  s = takeOffer(s);
  const onDatasucker = answerOf(s, CHIP, /datasucker-1/);
  if (onDatasucker) s = raw(s, onDatasucker);
  s = r.snap("turn-begins", walk(s, atRunnerAction));
  surgeOn(r, s, DATASUCKER);
};

const surgeAfterKnobkierie: Driver = (r) => {
  const KNOBKIERIE = "knobkierie-1";
  const MEDIUM = "medium-1";
  let s = runnerAction(
    { ...DECKS, grip: ["knobkierie", "medium", "surge"] },
    TWENTY,
    undefined,
    [KNOBKIERIE, MEDIUM],
  );
  names(r, s, KNOBKIERIE, MEDIUM);
  position(virus(s, MEDIUM) === 0, "no virus counter on Medium");
  s = walk(runOn(s, "archives"), (x) => asks(x, KNOBKIERIE) || !x.run);
  position(asks(s, KNOBKIERIE), "Knobkierie asks after the run");
  s = takeOffer(s);
  const onMedium = answerOf(s, KNOBKIERIE, /medium-1/);
  if (onMedium) s = raw(s, onMedium);
  s = r.snap("run", walk(s, atRunnerAction));
  surgeOn(r, s, MEDIUM);
};

const trypano: Driver = (r) => {
  const TRYPANO = "trypano-1";
  const HIVEMIND = "hivemind-1";
  const ICE_WALL = "ice-wall-1";
  let s = runnerAction(
    { ...DECKS, hq: ["ice-wall"], grip: ["trypano", "hivemind", "surge"] },
    {},
    onHq("ice-wall"),
  );
  s = withNumbers(s, { runner: 30 });
  s = act(s, {
    type: "basic_install",
    cardId: TRYPANO,
    destination: { kind: "host_ice", iceId: ICE_WALL },
  });
  s = toRunnerAction(runnerInstall(s, HIVEMIND));
  names(r, s, TRYPANO, HIVEMIND, ICE_WALL);
  s = meet(s, "hq", ICE_WALL, runOver);
  // The next turn: Trypano's own counter, and 2 more with Surge.
  s = toRunnerAction(takeOffer(toTurnBeginChoice(s, "runner")));
  s = raw(s, surgeIs);
  const onTrypano = option(s, /trypano-1/);
  if (onTrypano) s = raw(s, onTrypano);
  s = withNumbers(toTurnBeginChoice(s, "runner"), TWENTY);
  position(asks(s, TRYPANO), "Trypano asks as the turn begins");
  position(virus(s, TRYPANO) === 3, "3 virus counters on Trypano");
  position(virus(s, HIVEMIND) === 1, "1 virus counter on Hivemind");
  position(!!s.cards[ICE_WALL]!.rezzed, "Ice Wall is rezzed");
  position(s.cards[TRYPANO]!.hostId === ICE_WALL, "Trypano is on Ice Wall");
  r.snap("turn-begins", walk(takeOffer(s), atRunnerAction));
};

export const drivers: Record<string, Driver> = {
  "amelia-two": amelia,
  "crypsis-after-encounter": crypsis,
  "davinci-trash": daVinci,
  "gorman-basic-clicks": gorman,
  "9.5.5-fermenter-skorpios-removed": againstSkorpios(
    "fermenter",
    2,
    "fermenter-cash",
    /rfg/,
  ),
  "9.5.5-gorman-drip-skorpios-heap": againstSkorpios(
    "gorman-drip-v1",
    3,
    "gorman-cash",
    /heap/,
  ),
  "musaazi-any": musaazi,
  "sunya-and-mimic": sunya,
  "trope-remove": trope,
  "breeding-ground-targets": breedingGround,
  "surge-after-move": surgeAfterMove,
  "surge-after-friday-chip": surgeAfterChip,
  "surge-after-knobkierie": surgeAfterKnobkierie,
  "trypano-hivemind": trypano,
};
