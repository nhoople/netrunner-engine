/**
 * Second reader, area 12: the cases of `area-12-per-advancement.json`, on
 * [trash] abilities that act once for each advancement counter on their own
 * card (Test Ground, Defense Construct, Allele Repression). One driver per
 * case. A driver builds the position by legal moves (tests/helpers/game.ts),
 * sets only the credit pools and which cards HQ and Archives hold, plays the
 * listed steps and reports. It does not say what should happen.
 *
 * `legal(more)`, `legal(second-swap)` and `legal(third-swap)` are the batch's
 * probes: whether the engine waits for the Corp to choose again for the same
 * ability. Nothing is played for them.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import type { GameState } from "../../src/index.js";
import {
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";
import { step, walk } from "../helpers/walk.js";
import {
  advancements,
  cardOption,
  chooser,
  position,
  QUIET,
  TWENTY,
} from "./area-12-corp.drivers.js";
import { names, playStep, withNumbers } from "./area-15-credits.drivers.js";
import type { Driver } from "./driving.js";
import { ability, debug, raw, what } from "./driving.js";
import type { Report } from "./harness.js";

const ALLELE = "allele-repression-1";
const CONSTRUCT = "defense-construct-1";
const ENIGMA = "enigma-1";
const FUND = "hedge-fund-1";
const GROUND = "test-ground-1";
const PAD = "pad-campaign-1";
const WALL = "ice-wall-1";

/** The Corp's next turn, at its first action, both players on 20 credits. */
const nextTurn = (s: GameState): GameState =>
  withNumbers(toCorpAction(endTurn(s)), TWENTY);

/** The paid ability window after the Corp's first action of the turn (CR 5.6.2). */
const inWindow = (s: GameState): GameState =>
  withNumbers(raw(toCorpAction(s), { type: "basic_gain_credit" }), TWENTY);

/** The Corp's first turn with these cards in HQ and no others. */
function deal(hq: string[], archives: string[] = []): GameState {
  const s = newGame({ ...QUIET, hq: [...hq, ...archives] });
  const ids = (cards: string[]) => cards.map((card) => `${card}-1`);
  setZone(s, "corp:archives", ids(archives));
  setZone(s, "corp:hq", ids(hq));
  return withNumbers(s, TWENTY);
}

/** The Corp answers the open question with each card in turn. */
function pick(
  r: Report,
  label: string,
  s: GameState,
  cards: string[],
): GameState {
  for (const cardId of cards) {
    debug(label, what(s), s.pendingChoice?.options.map((o) => o.id).join(" "));
    s = playStep(r, label, s, cardOption(s, cardId));
  }
  return s;
}

/** Report whether the Corp is asked to choose again. */
function askedAgain(r: Report, label: string, s: GameState): void {
  r.fact(`legal(${label})`, chooser(s) === "corp", label);
  r.snap(label, s);
}

/** The Runner runs into `cardId` on `serverId`, and the Corp rezzes it. */
function runInto(s: GameState, serverId: "hq" | "rd", cardId: string) {
  s = step(s, { type: "basic_run", serverId });
  return toRunnerAction(walk(s, (x) => !x.run, { rez: [cardId] }));
}

/** Test Ground with `count` counters, and rezzed: PAD Campaign, and `ice` on HQ and R&D. */
function testGround(count: number, ice: boolean): GameState {
  let s = deal([
    "test-ground",
    "pad-campaign",
    ...(ice ? ["ice-wall", "enigma"] : []),
  ]);
  s = rez(corpInstall(s, GROUND, "new"), GROUND);
  s = rez(corpInstall(s, PAD, "new"), PAD);
  if (ice) {
    s = nextTurn(corpInstall(s, WALL, { ice: "hq" }));
    s = toRunnerAction(endTurn(corpInstall(s, ENIGMA, { ice: "rd" })));
    s = runInto(runInto(s, "hq", WALL), "rd", ENIGMA);
    s = withNumbers(toCorpAction(endTurn(s)), TWENTY);
  } else {
    s = nextTurn(s);
  }
  for (let i = 0; i < count; i += 1) {
    if (s.corp.clicks < 2) s = nextTurn(s);
    s = advance(s, GROUND);
  }
  s = inWindow(s.corp.clicks > 0 ? s : nextTurn(s));
  position(advancements(s, GROUND) === count, `${count} counters`);
  for (const id of [GROUND, PAD, ...(ice ? [WALL, ENIGMA] : [])]) {
    position(!!s.cards[id]!.rezzed, `${id} is rezzed`);
  }
  return s;
}

const groundTwo: Driver = (r) => {
  let s = testGround(2, true);
  names(r, s, GROUND, PAD, WALL, ENIGMA);
  s = playStep(r, "use", s, ability(s, GROUND));
  pick(r, "pick", s, [PAD, WALL]);
};

const groundFewer: Driver = (r) => {
  let s = testGround(3, false);
  names(r, s, GROUND, PAD);
  s = playStep(r, "use", s, ability(s, GROUND));
  // With one card to take, the engine may have taken it without asking.
  if (s.pendingChoice) s = pick(r, "pick", s, [PAD]);
  askedAgain(r, "more", s);
};

const construct: Driver = (r) => {
  let s = deal(
    ["defense-construct", "pad-campaign"],
    ["hedge-fund", "ice-wall", "enigma"],
  );
  s = rez(corpInstall(s, CONSTRUCT, { root: "archives" }), CONSTRUCT);
  s = advance(advance(s, CONSTRUCT), CONSTRUCT);
  s = withNumbers(toRunnerAction(endTurn(s)), TWENTY);
  s = walk(
    step(s, { type: "basic_run", serverId: "archives" }),
    (x) => !x.run || !!ability(x, CONSTRUCT),
  );
  names(r, s, CONSTRUCT, FUND, WALL, ENIGMA, PAD);
  position(!!s.run, "a run on Archives before the breach");
  position(advancements(s, CONSTRUCT) === 2, "2 counters");
  position(s.corp.hand.join() === PAD, `HQ: ${s.corp.hand.join()}`);
  position(
    s.corp.discardPile.length === 3 &&
      s.corp.discardPile.every((id) => !s.cards[id]!.faceup),
    "3 facedown cards in Archives",
  );
  s = playStep(r, "use", s, ability(s, CONSTRUCT));
  pick(r, "pick", s, [FUND, WALL]);
};

/** Allele Repression with `count` counters, HQ and Archives holding exactly these. */
function allele(count: number, hq: string[], archives: string[]): GameState {
  const ids = (cards: string[]) => cards.map((card) => `${card}-1`);
  // All in HQ until the window: a facedown card in Archives would stop the
  // Corp as each turn begins, and HQ gains a card each turn.
  const dealt = [...hq, ...archives];
  let s = deal(["allele-repression", ...dealt]);
  s = rez(corpInstall(s, ALLELE, "new"), ALLELE);
  for (let i = 0; i < count; i += 1) {
    if (s.corp.clicks < 1) {
      s = nextTurn(s);
      setZone(s, "corp:hq", ids(dealt));
    }
    s = advance(s, ALLELE);
  }
  s = inWindow(nextTurn(s));
  setZone(s, "corp:archives", ids(archives));
  setZone(s, "corp:hq", ids(hq));
  position(advancements(s, ALLELE) === count, `${count} counters`);
  position(s.corp.discardPile.length === archives.length, "Archives");
  return s;
}

/** The Corp swaps one card in HQ with one in Archives. */
function swap(
  r: Report,
  label: string,
  s: GameState,
  fromHq: string,
  fromArchives: string,
): GameState {
  debug(label, what(s), s.pendingChoice?.options.map((o) => o.id).join(" "));
  const option = s.pendingChoice?.options.find(
    (o) => o.id.includes(fromHq) && o.id.endsWith(`:${fromArchives}`),
  );
  return playStep(
    r,
    label,
    s,
    option && { type: "choose_option", optionId: option.id },
  );
}

const alleleOne: Driver = (r) => {
  let s = allele(1, ["pad-campaign", "ice-wall"], ["hedge-fund", "enigma"]);
  names(r, s, ALLELE, PAD, WALL, FUND, ENIGMA);
  s = playStep(r, "use", s, ability(s, ALLELE));
  s = swap(r, "swap", s, PAD, FUND);
  askedAgain(r, "second-swap", s);
};

const alleleThree: Driver = (r) => {
  let s = allele(3, ["hedge-fund", "ice-wall", "enigma"], ["pad-campaign"]);
  names(r, s, ALLELE, FUND, WALL, ENIGMA, PAD);
  s = playStep(r, "use", s, ability(s, ALLELE));
  s = swap(r, "swap", s, FUND, PAD);
  s = swap(r, "swap", s, WALL, ALLELE);
  askedAgain(r, "third-swap", s);
};

export const drivers: Record<string, Driver> = {
  "9.5.5-test-ground-two-counters": groundTwo,
  "1.2.4-test-ground-fewer-rezzed-cards": groundFewer,
  "9.5.5-defense-construct-archives-run": construct,
  "9.5.5-allele-repression-one-counter": alleleOne,
  "1.15.2f-allele-repression-third-swap": alleleThree,
};
