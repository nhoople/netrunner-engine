/**
 * Second reader, area 12: the cases of `area-12.json` on which card, how many
 * and whether the Corp places advancement counters, counters a card is
 * considered to have, and The Price of Freedom. The cases on hosted cards,
 * virus counters and what each seat sees are in
 * `area-12-hosting.drivers.ts`. One driver per case. A driver builds the
 * position by legal moves (tests/helpers/game.ts), sets only the credit pools,
 * the Runner's tags and grip, plays the listed steps and reports. It does not
 * say what should happen. Where the engine does not offer a step, the driver
 * reports that and plays on.
 *
 * The batch's own keys used here (each explained in its `why`):
 * - `legal(<step>)`: whether the engine lists the step and accepts it. For a
 *   probe of a card, whether the open question has that card as an answer. For
 *   a probe of how many counters go where, whether some way to answer all the
 *   operation's questions ends with those counters placed.
 * - `chooser(<step>)`: the player asked the question the step answers, or
 *   "nobody" when play reaches its next point with no such question.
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
  play,
  rez,
  runnerInstall,
  score,
  startRun,
  toCorpAction,
  toTurnBeginChoice,
} from "../helpers/game.js";
import { putCard, setZone } from "../helpers/setup.js";
import { walk } from "../helpers/walk.js";
import {
  attempt,
  legal,
  names,
  option,
  playStep,
  runOn,
  withNumbers,
} from "./area-15-credits.drivers.js";
import type { Driver } from "./driving.js";
import { debug, raw, what } from "./driving.js";
import type { Report } from "./harness.js";

const AKHET = "akhet-1";
const ATLAS = "project-atlas-1";
const COHORT = "cohort-guidance-program-1";
const FACTORY = "pad-factory-1";
const GRID = "satellite-grid-1";
const ICE_WALL = "ice-wall-1";
const PAD = "pad-campaign-1";
const SERICULTURE = "sericulture-expansion-1";
const STOKE = "stoke-the-embers-1";
const SUCCESS = "success-1";
const SYAILENDRA = "syailendra-1";
const TAKEOVER = "hostile-takeover-1";

/** An identity that does nothing here, and decks that outlast the turns played. */
export const QUIET: Deal = {
  corpIdentity: "nbn-making-news",
  rd: Array<string>(12).fill("hedge-fund"),
  stack: Array<string>(12).fill("sure-gamble"),
};

/** Each player's credits in most of the positions. */
export const TWENTY = { corp: 20, runner: 20 };

/** The position the case names is the one built, or the driver stops. */
export function position(ok: boolean, text: string): void {
  if (!ok) throw new Error(`the position is off: ${text}`);
}

export const advancements = (s: GameState, id: string): number =>
  s.cards[id]!.advancementCounters ?? 0;

/** The open question's answer that is this card. */
export const cardOption = (s: GameState, cardId: string): Action | undefined =>
  option(s, new RegExp(`(^|:)${cardId}$`));

/** Who is asked the open question. */
export const chooser = (s: GameState): string =>
  s.pendingChoice?.chooser ?? "nobody";

/** Report whether the open question may be answered with each card, and who is asked. */
export function probe(
  r: Report,
  s: GameState,
  cards: Record<string, string>,
): void {
  debug(what(s));
  for (const [label, cardId] of Object.entries(cards)) {
    const answer = cardOption(s, cardId);
    r.fact(`legal(${label})`, !!answer && legal(s, answer), label);
    r.fact(`chooser(${label})`, chooser(s), label);
    r.snap(label, s);
  }
}

/** Choose PAD Campaign if the question has it, and Ice Wall if not. */
function pick(s: GameState): GameState {
  const answer = cardOption(s, PAD) ?? cardOption(s, ICE_WALL);
  if (!answer) debug(`no card to choose; ${what(s)}`);
  return answer ? attempt(s, answer) : s;
}

/** The probes of PAD Campaign and Ice Wall, then the step that picks. */
function probeAndPick(r: Report, s: GameState, prefix: string, at: string) {
  probe(r, s, {
    [`${prefix}-pad-campaign`]: PAD,
    [`${prefix}-ice-wall`]: ICE_WALL,
  });
  return r.snap(at, pick(s));
}

/** Board P as the Corp's first two clicks: PAD Campaign unrezzed in a remote, Ice Wall unrezzed on HQ. */
function boardP(more: Deal): GameState {
  let s = newGame({
    ...QUIET,
    ...more,
    hq: ["pad-campaign", "ice-wall", ...(more.hq ?? [])],
  });
  s = withNumbers(s, { corp: 60 });
  s = corpInstall(s, PAD, "new");
  return corpInstall(s, ICE_WALL, { ice: "hq" });
}

/** Board P's cards are as the case gives them. */
function checkBoardP(s: GameState): void {
  for (const id of [PAD, ICE_WALL]) {
    position(!s.cards[id]!.rezzed, `${id} is unrezzed`);
    position(advancements(s, id) === 0, `no counter on ${id}`);
  }
  position(installedByRunner(s) === 0, "the Runner has nothing installed");
}

const installedByRunner = (s: GameState): number =>
  Object.values(s.cards).filter((c) => c.zone === "runner:installed").length;

/** The Runner's grip holds exactly `n` Sure Gamble. */
function gripOfGambles(s: GameState, n: number): GameState {
  s = structuredClone(s);
  const ids = Array.from(
    { length: n },
    () => putCard(s, "sure-gamble", "runner:grip").id,
  );
  setZone(s, "runner:grip", ids);
  return s;
}

/** The Corp's next turn, at its first action, with 20 credits each. */
const nextCorpTurn = (s: GameState): GameState =>
  withNumbers(toCorpAction(endTurn(s)), TWENTY);

const operation = (cardId: string): Action => ({
  type: "play_operation",
  cardId,
});

// ---------------------------------------------------------------------------
// "An installed card"
// ---------------------------------------------------------------------------

const bigDeal: Driver = (r) => {
  let s = nextCorpTurn(boardP({ hq: ["big-deal"] }));
  names(r, s, PAD, ICE_WALL);
  checkBoardP(s);
  s = playStep(r, "play", s, operation("big-deal-1"));
  position(s.corp.credits === 3, "17 credits paid");
  probeAndPick(r, s, "probe", "pick");
};

const akhet: Driver = (r) => {
  let s = corpInstall(boardP({ hq: ["akhet"] }), AKHET, { ice: "rd" });
  s = startRun(endTurn(s), "rd", "encounter_ice", 0, { rez: [AKHET] });
  s = withNumbers(s, TWENTY);
  names(r, s, PAD, ICE_WALL, AKHET);
  checkBoardP(s);
  position(!!s.cards[AKHET]!.rezzed, "Akhet is rezzed");
  position(advancements(s, AKHET) === 0, "no counter on Akhet");
  r.snap("run", s);
  s = r.snap(
    "sub",
    walk(s, (x) => !x.run || !!x.pendingChoice),
  );
  probe(r, s, { "probe-akhet": AKHET });
  probeAndPick(r, s, "probe", "pick");
};

const sericulture: Driver = (r) => {
  let s = corpInstall(
    boardP({ hq: ["sericulture-expansion"] }),
    SERICULTURE,
    "new",
  );
  s = toCorpAction(endTurn(s));
  for (let i = 0; i < 3; i++) s = advance(s, SERICULTURE);
  s = score(advance(toCorpAction(endTurn(s)), SERICULTURE), SERICULTURE);
  s = withNumbers(toCorpAction(s), TWENTY);
  names(r, s, PAD, ICE_WALL, SERICULTURE);
  checkBoardP(s);
  position(s.cards[SERICULTURE]!.agendaCounters === 1, "1 agenda counter");
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = walk(s, (x) => !!x.pendingChoice || x.activeSide === "runner");
  // The offer to use the ability, unless the card is asked for at once.
  const yes =
    s.pendingChoice?.sourceId === SERICULTURE
      ? (cardOption(s, ICE_WALL) ??
        option(s, /^(?!decline|done|none)/) ??
        undefined)
      : undefined;
  r.fact(
    "legal(discard-phase-ends)",
    !!yes && legal(s, yes),
    "discard-phase-ends",
  );
  if (yes && !cardOption(s, ICE_WALL)) s = raw(s, yes);
  r.snap("discard-phase-ends", s);
  probeAndPick(r, s, "probe", "pick");
};

const placingAssets: Driver = (r) => {
  let s = boardP({
    hq: ["stoke-the-embers", "pad-factory", "cohort-guidance-program"],
  });
  s = corpInstall(s, STOKE, "new");
  s = rez(corpInstall(toCorpAction(endTurn(s)), FACTORY, "new"), FACTORY);
  s = advance(advance(toCorpAction(s), STOKE), STOKE);
  s = corpInstall(toCorpAction(endTurn(s)), COHORT, "new");
  s = advance(advance(toCorpAction(rez(s, COHORT)), STOKE), STOKE);
  s = structuredClone(endTurn(s));
  const facedown = putCard(s, "hedge-fund", "corp:archives");
  setZone(s, "corp:archives", [facedown.id]);
  position(!facedown.faceup, "the card in Archives is facedown");
  s = withNumbers(toTurnBeginChoice(s, "corp"), TWENTY);
  names(r, s, PAD, ICE_WALL, COHORT, STOKE, FACTORY);
  checkBoardP(s);
  position(advancements(s, STOKE) === 4, "4 counters on Stoke the Embers");
  for (const id of [COHORT, FACTORY]) {
    position(!!s.cards[id]!.rezzed, `${id} is rezzed`);
  }

  // The stop for the facedown card in Archives is a question of its own.
  if (s.pendingChoice?.sourceId !== COHORT) {
    s = attempt(s, option(s, /Cohort Guidance Program/)!);
  }
  const mode = option(s, /faceup-archives/);
  s = mode ? attempt(s, mode) : s;
  const card = cardOption(s, facedown.id);
  r.fact("legal(cohort)", !!card && legal(s, card), "cohort");
  s = r.snap("cohort", card ? attempt(s, card) : s);
  s = probeAndPick(r, s, "cohort", "cohort-pick");

  // The stop, if it still waits.
  const goOn = s.pendingChoice && option(s, /^continue$/);
  // The window before the first action is where the Corp may score.
  const scored: Action = { type: "score_agenda", cardId: STOKE };
  s = walk(
    goOn ? raw(s, goOn) : s,
    (x) => legal(x, scored) || x.timingKey === "corp.takeAction",
  );
  position(s.corp.clicks === 3, "no action taken yet");
  s = r.snap("stoke", raw(s, scored));
  s = probeAndPick(r, s, "stoke", "stoke-pick");

  s = toCorpAction(s);
  const { clicks } = s.corp;
  const ability = legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === FACTORY,
  );
  s = playStep(r, "factory", s, ability);
  position(s.corp.clicks === clicks - 1, "a click spent on PAD Factory");
  probeAndPick(r, s, "factory", "factory-pick");
};

const focusGroup: Driver = (r) => {
  let s = endTurn(boardP({ hq: ["focus-group"] }));
  s = walk(runOn(s, "archives"), (x) => !x.run);
  s = gripOfGambles(nextCorpTurn(s), 3);
  names(r, s, PAD, ICE_WALL);
  checkBoardP(s);
  s = playStep(r, "play", s, operation("focus-group-1"));
  s = playStep(r, "type", s, option(s, /event$/i));
  const x = option(s, /^fg-x:2$/);
  const asked = x ? attempt(s, x) : s;
  // The engine asks for X and then whether to pay it.
  const pay = option(asked, /^pay-place/);
  r.fact("legal(x)", !!x && legal(s, x) && !!pay && legal(asked, pay), "x");
  s = r.snap("x", pay ? attempt(asked, pay) : asked);
  probeAndPick(r, s, "probe", "pick");
};

// ---------------------------------------------------------------------------
// How many, on how many cards, and whether the Corp may say no
// ---------------------------------------------------------------------------

/**
 * Every way to answer the questions open at `s`: where each ends, and who
 * answered them. Questions of another card than `sourceId` end it.
 */
function ways(
  s: GameState,
  sourceId: string,
  askers: string[] = [],
): Array<{ end: GameState; askers: string[] }> {
  if (s.pendingChoice?.sourceId !== sourceId) return [{ end: s, askers }];
  const { chooser: asker, options } = s.pendingChoice;
  return options.flatMap((o) => {
    const answer: Action = { type: "choose_option", optionId: o.id };
    return legal(s, answer)
      ? ways(raw(s, answer), sourceId, [...askers, asker])
      : [];
  });
}

/** Report whether some way to answer the questions ends as `holds` says, and who would answer. */
function probeWays(
  r: Report,
  all: ReturnType<typeof ways>,
  label: string,
  holds: (end: GameState) => boolean,
): void {
  const way = all.find(({ end }) => holds(end));
  r.fact(`legal(${label})`, !!way, label);
  r.fact(`chooser(${label})`, way?.askers.at(-1) ?? "nobody", label);
}

const sansan: Driver = (r) => {
  const SHIPMENT = "shipment-from-sansan-1";
  let s = nextCorpTurn(boardP({ hq: ["shipment-from-sansan"] }));
  names(r, s, PAD, ICE_WALL);
  checkBoardP(s);
  s = playStep(r, "play", s, operation(SHIPMENT));
  debug(what(s));
  const all = ways(s, SHIPMENT);
  for (const n of [0, 1, 2]) {
    probeWays(r, all, `place-${n}`, (end) => advancements(end, ICE_WALL) === n);
  }
};

const vladisibirsk: Driver = (r) => {
  const SHIPMENT = "shipment-from-vladisibirsk-1";
  let s = newGame({
    ...QUIET,
    hq: ["hostile-takeover", "project-atlas", "shipment-from-vladisibirsk"],
  });
  s = corpInstall(s, TAKEOVER, "new");
  s = nextCorpTurn(corpInstall(s, ATLAS, "new"));
  s.runner.tags = 2;
  names(r, s, TAKEOVER, ATLAS);
  s = playStep(r, "play", s, operation(SHIPMENT));
  position(s.corp.credits === 19, "1 credit paid");
  debug(what(s));
  const all = ways(s, SHIPMENT);
  const split = (end: GameState): string =>
    [TAKEOVER, ATLAS].map((id) => advancements(end, id)).join("+");
  const inAll = (end: GameState): number =>
    advancements(end, TAKEOVER) + advancements(end, ATLAS);
  probeWays(r, all, "two-each", (end) => split(end) === "2+2");
  probeWays(r, all, "four-on-one", (end) =>
    ["4+0", "0+4"].includes(split(end)),
  );
  probeWays(r, all, "three-in-all", (end) => inAll(end) === 3);
};

const touchUps: Driver = (r) => {
  let s = newGame({ ...QUIET, hq: ["ice-wall", "touch-ups"] });
  s = corpInstall(s, ICE_WALL, { ice: "hq" });
  s = gripOfGambles(nextCorpTurn(s), 3);
  names(r, s, ICE_WALL);
  s = raw(s, operation("touch-ups-1"));
  s = r.snap("play", raw(s, cardOption(s, ICE_WALL)!));
  debug(what(s));
  const answer = option(s, /^(decline|done|none)(-|$)/);
  r.fact("legal(decline-type)", !!answer && legal(s, answer), "decline-type");
  r.fact("chooser(decline-type)", chooser(s), "decline-type");
};

// ---------------------------------------------------------------------------
// Counters a card is considered to have, and "cannot advance"
// ---------------------------------------------------------------------------

/** Syailendra protects R&D and a rezzed Satellite Grid is in its root, on the Corp's second turn. */
function behindGrid(corpIdentity?: string): GameState {
  let s = newGame({
    ...QUIET,
    ...(corpIdentity ? { corpIdentity } : {}),
    hq: ["syailendra", "satellite-grid"],
  });
  s = withNumbers(s, TWENTY);
  s = corpInstall(s, SYAILENDRA, { ice: "rd" });
  s = rez(corpInstall(s, GRID, { root: "rd" }), GRID);
  return nextCorpTurn(s);
}

const syailendra: Driver = (r) => {
  let s = advance(advance(behindGrid(), SYAILENDRA), SYAILENDRA);
  s = withNumbers(endTurn(s), TWENTY);
  names(r, s, SYAILENDRA, GRID);
  position(!!s.cards[GRID]!.rezzed, "Satellite Grid is rezzed");
  // To the ability's question, if it asks one, else the encounter's window.
  s = walk(
    runOn(s, "rd"),
    (x) =>
      !x.run ||
      x.pendingChoice?.sourceId === SYAILENDRA ||
      x.timingKey === "run.encounterPaw",
    { rez: [SYAILENDRA] },
  );
  position(!!s.cards[SYAILENDRA]!.rezzed, "Syailendra is rezzed");
  position(advancements(s, SYAILENDRA) === 2, "2 counters on Syailendra");
  position(
    s.run?.encounter?.iceId === SYAILENDRA,
    "the Runner encounters Syailendra",
  );
  r.snap("run", s);
  debug(what(s));
  const asked = s.pendingChoice?.sourceId === SYAILENDRA;
  const yes = asked
    ? s.pendingChoice!.options.find((o) => !/^(decline|done|none)/.test(o.id))
    : undefined;
  r.fact(
    "legal(place)",
    !!yes && legal(s, { type: "choose_option", optionId: yes.id }),
    "place",
  );
  r.fact("chooser(place)", asked ? chooser(s) : "nobody", "place");
};

const builtToLast: Driver = (r) => {
  const s = behindGrid("weyland-consortium-built-to-last");
  names(r, s, SYAILENDRA, GRID);
  position(!!s.cards[GRID]!.rezzed, "Satellite Grid is rezzed");
  position(!s.cards[SYAILENDRA]!.rezzed, "Syailendra is unrezzed");
  position(advancements(s, SYAILENDRA) === 0, "no counter on Syailendra");
  const after = playStep(r, "advance", s, {
    type: "advance",
    cardId: SYAILENDRA,
  });
  // The identity's trigger resolves before the next action.
  r.snap("advance", toCorpAction(after));
};

const priceOfFreedom: Driver = (r) => {
  let s = newGame({
    ...QUIET,
    hq: ["hostile-takeover", "ice-wall", "success"],
    grip: ["kati-jones", "the-price-of-freedom"],
  });
  s = withNumbers(s, TWENTY);
  s = corpInstall(s, ICE_WALL, { ice: "hq" });
  s = endTurn(installAndScore(s, TAKEOVER));
  s = play(runnerInstall(s, "kati-jones-1"), "the-price-of-freedom-1");
  s = nextCorpTurn(s);
  names(r, s, ICE_WALL, TAKEOVER);
  position(s.corp.clicks === 3, "3 clicks");
  position(advancements(s, ICE_WALL) === 0, "no counter on Ice Wall");
  position(s.corp.scoreArea.join() === TAKEOVER, "Hostile Takeover is scored");
  position(
    !legal(s, { type: "advance", cardId: ICE_WALL }),
    "The Price of Freedom applies to this turn",
  );
  s = attempt(s, operation(SUCCESS));
  for (let i = 0; i < 4 && s.pendingChoice; i++) {
    const answer = cardOption(s, TAKEOVER) ?? cardOption(s, ICE_WALL);
    debug(what(s));
    if (!answer) break;
    s = raw(s, answer);
  }
  r.snap("play-success", s);
};

export const drivers: Record<string, Driver> = {
  "big-deal-any": bigDeal,
  "akhet-any": akhet,
  "sericulture-any": sericulture,
  "placing-assets-any": placingAssets,
  "focus-group-any": focusGroup,
  "sansan-up-to-two": sansan,
  "vladisibirsk-split": vladisibirsk,
  "touch-ups-type": touchUps,
  "syailendra-satellite": syailendra,
  "built-to-last-satellite": builtToLast,
  "price-of-freedom-success": priceOfFreedom,
};
