/**
 * Second reader, area 12: the first nine cases of `area-12.json`, on "you may
 * place a counter", on which cards and how many counters a player may choose,
 * and on what a placed or moved counter sets off. One driver per case. A
 * driver builds the position by legal moves (tests/helpers/game.ts), sets only
 * the credit pools and the clicks left, plays the listed steps and reports. It
 * does not say what should happen. Where the engine never asks a question the
 * case lists, the driver reports that and plays on.
 *
 * The batch's own keys used here (each explained in its `why`):
 * - `chooser(<step>)`: the player asked the question the step answers, or
 *   "nobody" when play reaches its next point with no such question.
 * - `legal(<step>)`: whether the engine lists the step and accepts it. For a
 *   step that declines or chooses, whether the open question has that answer.
 *   For `surge`, whether Surge can be played and its counters go on Datasucker.
 * - `offers(<card>)`: how many times the card's "you may" is asked when the
 *   Runner says yes every time: 0 when it never asks.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import type { Action, GameState } from "../../src/index.js";
import type { Deal } from "../helpers/game.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  serverOf,
  takeOffer,
  toCorpAction,
  toTurnBeginChoice,
} from "../helpers/game.js";
import { walk } from "../helpers/walk.js";
import { atRunnerAction } from "../rulings/rulings-helpers.js";
import {
  accessInRemote,
  attempt,
  inRemote,
  legal,
  names,
  option,
  runOn,
  runnerAction,
  trash,
  use,
  withNumbers,
} from "./area-15-credits.drivers.js";
import type { Driver } from "./driving.js";
import { debug, raw, what } from "./driving.js";
import type { Report } from "./harness.js";

const ASH = "ash-2x3zb9cy-1";
const ATLAS = "project-atlas-1";
const CHIP = "friday-chip-1";
const DATASUCKER = "datasucker-1";
const EARLY = "early-premiere-1";
const GRID = "neotokyo-grid-1";
const ICE_WALL = "ice-wall-1";
const ICE_WALL_B = "ice-wall-2";
const KASI = "kasi-string-1";
const PAD = "pad-campaign-1";
const SIMULCHIP = "simulchip-1";
const SURGE = "surge-1";
const TAKEOVER = "hostile-takeover-1";
const TRICK = "trick-of-light-1";
const VLADISIBIRSK = "vladisibirsk-city-grid-1";

/** The position the case names is the one built, or the driver stops. */
function position(ok: boolean, text: string): void {
  if (!ok) throw new Error(`the position is off: ${text}`);
}

/** Decks that outlast the turns played. */
const DECKS: Deal = {
  rd: Array<string>(8).fill("hedge-fund"),
  stack: Array<string>(8).fill("sure-gamble"),
};

const advancements = (s: GameState, id: string): number =>
  s.cards[id]!.advancementCounters ?? 0;
const virus = (s: GameState, id: string): number =>
  s.cards[id]!.virusCounters ?? 0;

const DECLINES = /^(decline|done|none)(-|$)/;
const choose = (optionId: string): Action => ({
  type: "choose_option",
  optionId,
});
/** The open question's first answer that does not turn it down. */
const yes = (s: GameState): string | undefined =>
  s.pendingChoice?.options.find((o) => !DECLINES.test(o.id))?.id;
/** The open question's answer that turns it down, if it has one. */
const no = (s: GameState): string | undefined =>
  s.pendingChoice?.options.find((o) => DECLINES.test(o.id))?.id;

/** Whether `cardId` asks the open question. */
const asks = (s: GameState, cardId: string): boolean =>
  s.pendingChoice?.sourceId === cardId;

/** Who is asked `cardId`'s question now. */
const chooser = (s: GameState, cardId: string): string =>
  asks(s, cardId) ? s.pendingChoice!.chooser : "nobody";

/** Play on to `cardId`'s question, or the Runner's next action if none comes. */
function toQuestion(s: GameState, cardId: string): GameState {
  s = walk(s, (x) => asks(x, cardId) || atRunnerAction(x));
  if (!asks(s, cardId)) debug(`${cardId} asks nothing; ${what(s)}`);
  return s;
}

/** Report `cardId`'s question at `at`, then decline it as the step `name`. */
function decline(
  r: Report,
  s: GameState,
  cardId: string,
  name: string,
  at: string,
): void {
  const declined = asks(s, cardId) ? no(s) : undefined;
  const answer = declined === undefined ? undefined : choose(declined);
  r.fact(`chooser(${name})`, chooser(s, cardId), at);
  r.fact(`legal(${name})`, !!answer && legal(s, answer), at);
  r.snap(name, toQuestion(answer ? attempt(s, answer) : s, cardId));
}

const fridayChip: Driver = (r) => {
  let s = runnerAction(
    { ...DECKS, hq: ["pad-campaign"], grip: ["friday-chip"] },
    { runner: 10 },
    inRemote("pad-campaign"),
    [CHIP],
  );
  names(r, s, CHIP, PAD);
  position(virus(s, CHIP) === 0, "no virus counter on Friday Chip");
  s = r.snap("trash", raw(accessInRemote(s, PAD), trash(PAD)));
  decline(r, toQuestion(s, CHIP), CHIP, "friday-chip", "trash");
};

const kasiString: Driver = (r) => {
  let s = runnerAction(
    { ...DECKS, hq: ["pad-campaign"], grip: ["kasi-string"] },
    {},
    inRemote("pad-campaign"),
    [KASI],
  );
  names(r, s, KASI, PAD);
  position(!s.cards[KASI]!.powerCounters, "no power counter on Kasi String");
  s = raw(accessInRemote(s, PAD), { type: "finish_access" });
  s = r.snap("run", toQuestion(s, KASI));
  decline(r, s, KASI, "kasi-string", "run");
};

const earlyPremiere: Driver = (r) => {
  let s = newGame({
    ...DECKS,
    hq: ["early-premiere", "hostile-takeover", "vladisibirsk-city-grid"],
  });
  s = corpInstall(s, EARLY, "new");
  s = corpInstall(s, TAKEOVER, "new");
  s = corpInstall(s, VLADISIBIRSK, { root: "hq" });
  s = toTurnBeginChoice(rez(s, EARLY), "corp");
  names(r, s, EARLY, TAKEOVER, VLADISIBIRSK);
  position(asks(s, EARLY), "Early Premiere asks as the turn begins");
  const { credits } = s.corp;
  s = r.snap("pay", takeOffer(s));
  position(asks(s, EARLY), "the card for the counter is asked for");
  const naming = (cardId: string) => option(s, new RegExp(cardId));
  const may = (cardId: string): boolean => {
    const answer = naming(cardId);
    return !!answer && legal(s, answer);
  };
  r.fact("legal(choose-vladisibirsk)", may(VLADISIBIRSK), "pay");
  r.fact("legal(choose-hostile-takeover)", may(TAKEOVER), "pay");
  r.fact("legal(choose-early-premiere)", may(EARLY), "pay");
  const chosen = may(VLADISIBIRSK) ? VLADISIBIRSK : TAKEOVER;
  s = r.snap("place", toCorpAction(raw(s, naming(chosen)!)));
  position(s.corp.credits === credits - 1, "1 credit paid");
};

const moveTo = (cardId: string) => choose(`move-adv-to:${cardId}`);
const moveFrom = (cardId: string) => choose(`move-adv-from:${cardId}`);
const moveCount = (n: number) => choose(`move-adv-count:${n}`);
const playTrick: Action = { type: "play_operation", cardId: TRICK };

const trickOfLight: Driver = (r) => {
  let s = newGame({
    ...DECKS,
    hq: ["ice-wall", "ice-wall", "trick-of-light"],
  });
  s = corpInstall(s, ICE_WALL, { ice: "hq" });
  s = corpInstall(s, ICE_WALL_B, { ice: "rd" });
  s = toCorpAction(endTurn(advance(s, ICE_WALL)));
  s = withNumbers(toCorpAction(advance(s, ICE_WALL)), { corp: 5 });
  r.ids.set("Ice Wall A", ICE_WALL);
  r.ids.set("Ice Wall B", ICE_WALL_B);
  position(advancements(s, ICE_WALL) === 2, "2 counters on Ice Wall A");
  position(advancements(s, ICE_WALL_B) === 0, "no counter on Ice Wall B");
  const asked = r.snap("play", raw(raw(s, playTrick), moveTo(ICE_WALL_B)));
  // "None" may be an answer to which card the counters leave, or to how many.
  const points = [asked, attempt(asked, moveFrom(ICE_WALL))];
  for (const n of [0, 1, 2, 3]) {
    const found = points.flatMap((at) => {
      const none = n === 0 ? no(at) : undefined;
      return [moveCount(n), ...(none ? [choose(none)] : [])]
        .filter((a) => legal(at, a))
        .map((a) => raw(at, a));
    });
    r.fact(`legal(move-${n})`, found.length > 0, `move-${n}`);
    r.snap(`move-${n}`, found[0] ?? asked);
  }
};

/** Project Atlas and a rezzed NeoTokyo Grid in the root of one new remote. */
function atlasAndGrid(s: GameState): GameState {
  s = corpInstall(s, ATLAS, "new");
  s = corpInstall(s, GRID, { root: serverOf(s, ATLAS) });
  return rez(s, GRID);
}

const neotokyoMoved: Driver = (r) => {
  let s = newGame({
    ...DECKS,
    hq: ["neotokyo-grid", "project-atlas", "ice-wall", "trick-of-light"],
  });
  s = atlasAndGrid(s);
  s = corpInstall(s, ICE_WALL, { ice: serverOf(s, ATLAS) });
  s = toCorpAction(endTurn(s));
  s = advance(advance(s, ICE_WALL), ICE_WALL);
  s = withNumbers(toCorpAction(endTurn(s)), { corp: 17 });
  names(r, s, ATLAS, GRID, ICE_WALL);
  position(s.corp.clicks === 3, "the first action of the turn");
  position(advancements(s, ICE_WALL) === 2, "2 counters on Ice Wall");
  position(advancements(s, ATLAS) === 0, "no counter on Project Atlas");
  s = raw(raw(s, playTrick), moveTo(ATLAS));
  s = raw(raw(s, moveFrom(ICE_WALL)), moveCount(2));
  s = r.snap("trick", toCorpAction(s));
  r.snap("advance", toCorpAction(advance(s, ATLAS)));
};

const neotokyoPravdivost: Driver = (r) => {
  const s = runnerAction(
    {
      ...DECKS,
      corpIdentity: "pravdivost-consulting-political-solutions",
      hq: ["neotokyo-grid", "project-atlas"],
    },
    { corp: 19 },
    atlasAndGrid,
  );
  names(r, s, ATLAS, GRID);
  position(!!s.cards[GRID]!.rezzed, "NeoTokyo Grid is rezzed");
  const identity = s.corp.identityId!;
  const asked = r.snap("run", toQuestion(runOn(s, "archives"), identity));
  r.fact("chooser(place)", chooser(asked, identity), "run");
  // The engine may ask whether to use the ability before which card.
  const onAtlas = (x: GameState) =>
    x.pendingChoice!.options.find((o) => o.id.includes(ATLAS))?.id ?? yes(x);
  const placed = walk(asked, atRunnerAction, {
    answer: (x) => (asks(x, identity) ? onAtlas(x) : undefined),
  });
  r.snap("place", placed);
};

/** Answer the cards' questions until the run is over, yes to each card's first `accepted`. */
function answering(s: GameState, cardIds: readonly string[], accepted: number) {
  const asked = Object.fromEntries(cardIds.map((id) => [id, 0]));
  s = walk(s, (x) => !x.run && !x.pendingChoice, {
    answer: (x) => {
      const { sourceId, options } = x.pendingChoice!;
      // Which of several pending abilities to trigger next (CR 9.2.8d).
      if (!(sourceId in asked)) {
        return options.find((o) => o.id.startsWith("trigger:"))?.id;
      }
      return asked[sourceId]!++ < accepted ? yes(x) : no(x);
    },
  });
  return { s, asked };
}

/**
 * Singularity trashes three unrezzed cards in one remote. The Runner says yes
 * to the first `accepted` questions of each card in `rig`, and no after that.
 */
const singularity =
  (rig: readonly string[], accepted: number): Driver =>
  (r) => {
    const rigIds = rig.map((defId) => `${defId}-1`);
    const s = runnerAction(
      {
        ...DECKS,
        hq: ["pad-campaign", "neotokyo-grid", "ash-2x3zb9cy"],
        grip: [...rig, "singularity"],
      },
      { runner: 4, clicks: 2 },
      (x) => {
        x = corpInstall(x, PAD, "new");
        const root = serverOf(x, PAD);
        return corpInstall(corpInstall(x, GRID, { root }), ASH, { root });
      },
      rigIds,
    );
    names(r, s, PAD, GRID, ASH, ...rigIds);
    const played = raw(s, {
      type: "play_event",
      cardId: "singularity-1",
      serverId: serverOf(s, PAD),
    });
    const after = r.snap(
      "play",
      walk(played, (x) => !x.run || !!x.pendingChoice),
    );
    r.fact("chooser(answer)", after.pendingChoice?.chooser ?? "nobody", "play");
    const allYes = answering(after, rigIds, Infinity);
    for (const id of rigIds) {
      r.fact(`offers(${s.cards[id]!.title})`, allYes.asked[id]!, "play");
    }
    r.snap("answer", answering(after, rigIds, accepted).s);
    r.snap("all-yes", allYes.s);
  };

const surge: Driver = (r) => {
  let s = runnerAction(
    { ...DECKS, grip: ["datasucker", "simulchip", "surge"] },
    {},
    undefined,
    [DATASUCKER, SIMULCHIP],
  );
  names(r, s, DATASUCKER, SIMULCHIP, SURGE);
  // Stop as the run ends: the window Simulchip is used in comes next.
  s = walk(runOn(s, "hq"), (x) => !x.run && !x.pendingChoice, {
    answer: (x) => (asks(x, DATASUCKER) ? yes(x) : undefined),
  });
  position(virus(s, DATASUCKER) === 1, "1 virus counter on Datasucker");
  position(s.runner.clicks === 1, "1 click left");
  s = act(s, use(SIMULCHIP, "simulchip-install"));
  while (s.pendingChoice) {
    s = takeOffer(s, "Datasucker");
  }
  s = r.snap("simulchip", walk(s, atRunnerAction));
  let after = attempt(s, { type: "play_event", cardId: SURGE });
  const onDatasucker = option(after, /datasucker/i);
  if (onDatasucker) after = raw(after, onDatasucker);
  const placed = virus(after, DATASUCKER) > virus(s, DATASUCKER);
  r.fact("legal(surge)", placed, "simulchip");
  r.snap("surge", after);
};

export const drivers: Record<string, Driver> = {
  "friday-chip-decline": fridayChip,
  "kasi-string-decline": kasiString,
  "early-premiere-central-root": earlyPremiere,
  "trick-of-light-zero": trickOfLight,
  "neotokyo-grid-moved": neotokyoMoved,
  "neotokyo-grid-pravdivost": neotokyoPravdivost,
  "singularity-consume": singularity(["consume"], 1),
  "singularity-consume-chip": singularity(["consume", "friday-chip"], 2),
  "surge-simulchip": surge,
};
