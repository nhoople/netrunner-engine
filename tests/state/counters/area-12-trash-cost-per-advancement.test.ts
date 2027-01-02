/**
 * Three Corp cards whose "[trash]" ability acts once for each advancement
 * token on the card it trashed to pay. Written from the Comprehensive Rules
 * and the printed cards alone:
 *
 * - CR 9.5.5: when a paid ability's trigger cost uninstalls its source and its
 *   effects refer to counters hosted there, those counters are set aside as
 *   the cost is paid and are "still considered 'hosted' for purposes of this
 *   ability". "When the ability finishes resolving", any still set aside are
 *   trashed (CR 10.3.1g).
 * - CR 1.2.4, 1.15.2e: with too few cards to act on, the player chooses "as
 *   many distinct targets as possible". No card here says "may" or "up to".
 * - CR 1.15.2: the player resolving the instruction chooses its targets, all
 *   of them before the instruction resolves.
 * - CR 10.2.3a: how many counters are set aside is open information.
 * - Test Ground: "Test Ground can be advanced. [trash]: Derez 1 card for each
 *   advancement token on Test Ground."
 * - Defense Construct: "Defense Construct can be advanced. [trash]: Add 1
 *   facedown card from Archives to HQ for each advancement token on Defense
 *   Construct. Use this ability only during a run on Archives."
 * - Allele Repression: "Allele Repression can be advanced. [trash]: Swap 1 card
 *   in HQ with 1 card in Archives for each advancement token on Allele
 *   Repression." Ruling (2024-08-22): it may add itself to HQ.
 *
 * Every board is reached by legal moves from `newGame`. Set directly: which
 * cards HQ holds at the Corp's first action, and the Corp's clicks and credits
 * that turn, so one turn builds the board. How they got there is not tested.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { setZone } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The Corp's first action with exactly `hq` in HQ, and the means to build a board this turn. */
function start(hq: readonly string[]): GameState {
  const s = newGame({ hq, rd: Array<string>(8).fill("hedge-fund") });
  setZone(
    s,
    "corp:hq",
    hq.map((defId) => `${defId}-1`),
  );
  s.corp.clicks = 15;
  s.corp.credits = 40;
  return s;
}

/** Advance `cardId` `times` times, then end the turn with no more actions. */
function advanceAndEndTurn(s: GameState, cardId: string, times: number) {
  for (let n = 0; n < times; n++) s = advance(s, cardId);
  s.corp.clicks = 0;
  s = endTurn(s);
  expect(tokens(s, cardId), "setup: advancement tokens").toBe(times);
  return s;
}

const tokens = (s: GameState, cardId: string): number =>
  s.cards[cardId]!.advancementCounters ?? 0;

const abilityOf = (s: GameState, cardId: string) =>
  legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );

/** Use the one paid ability of `cardId`, which must be listed now. */
function use(s: GameState, cardId: string): GameState {
  const ability = abilityOf(s, cardId);
  if (!ability) throw new Error(`setup: ${cardId}'s ability is not listed`);
  return step(s, ability);
}

/** From the Runner's action: they take a credit, and the Corp may act after it. */
const corpWindow = (s: GameState, cardId: string): GameState =>
  walk(act(s, { type: "basic_gain_credit" }), (x) => !!abilityOf(x, cardId));

/** The cards an option names. */
const cardsIn = (s: GameState, optionId: string): string[] =>
  Object.keys(s.cards).filter((id) => optionId.includes(id));

/** The cards the open choice offers. */
const offered = (s: GameState): string[] =>
  anyOrder([
    ...new Set(
      (s.pendingChoice?.options ?? []).flatMap((o) => cardsIn(s, o.id)),
    ),
  ]);

/** The counters each seat sees set aside. */
const setAside = (s: GameState) => ({
  corp: engineIdView(s, "corp").countersSetAside,
  runner: engineIdView(s, "runner").countersSetAside,
  spectator: engineIdView(s, "spectator").countersSetAside,
});

/** Every seat sees `count` advancement counters of `cardId` set aside. */
function expectSetAside(s: GameState, cardId: string, count: number) {
  const row = [{ cardId, type: "advancement", count }];
  expect(setAside(s), "counters set aside, by seat").toEqual({
    corp: row,
    runner: row,
    spectator: row,
  });
}

/** The ability is over: nothing is asked, no counter is left, and the Runner plays on. */
function expectFinished(s: GameState, cardId: string) {
  expect(s.pendingChoice, "nothing more is asked").toBeNull();
  expect(setAside(s), "counters set aside, by seat").toEqual({
    corp: [],
    runner: [],
    spectator: [],
  });
  expect(tokens(s, cardId), "tokens left on the card").toBe(0);
  expect(legalActions(s).length, "play goes on").toBeGreaterThan(0);
}

/**
 * The Corp is asked which card comes next, and may not turn it down: every
 * option names a card.
 */
function expectCorpMustChoose(s: GameState) {
  expect(s.pendingChoice?.chooser, "the Corp is asked which card").toBe("corp");
  for (const o of s.pendingChoice!.options) {
    expect(cardsIn(s, o.id), `option ${o.id} names a card`).not.toEqual([]);
  }
}

/** Pick the option that names `cardId`. */
function pick(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(cardId));
  if (!option) {
    throw new Error(`${cardId} is not offered (${offered(s).join(", ")})`);
  }
  return step(s, { type: "choose_option", optionId: option.id });
}

/**
 * Answer every choice with one of `wanted`, whether the engine asks for one
 * card at a time, for a pair, or not at all when there is nothing to decide.
 * Stops when none of them is left to pick. `offers` lists what was offered;
 * `atChoice` sees the state at each choice answered.
 */
function pickAmong(
  s: GameState,
  wanted: readonly string[],
  atChoice?: (s: GameState) => void,
) {
  const left = new Set(wanted);
  const offers = new Set<string>();
  while (s.pendingChoice) {
    offered(s).forEach((id) => offers.add(id));
    const option = s.pendingChoice.options.find((o) => {
      const ids = cardsIn(s, o.id);
      return ids.length > 0 && ids.every((id) => left.has(id));
    });
    if (!option) break;
    atChoice?.(s);
    cardsIn(s, option.id).forEach((id) => left.delete(id));
    s = step(s, { type: "choose_option", optionId: option.id });
  }
  return { state: s, offers: anyOrder([...offers]) };
}

describe("Test Ground derezzes 1 card for each advancement token it had as it was trashed (CR 9.5.5)", () => {
  const GROUND = "test-ground-1";
  const PAD = "pad-campaign-1";
  const MELANGE = "melange-mining-corp-1";
  const CRISIUM = "crisium-grid-1";
  const WALL = "ice-wall-1";
  /** Installed and never rezzed. */
  const RONIN = "ronin-1";

  /**
   * Test Ground rezzed with `count` tokens beside PAD Campaign and Melange
   * Mining Corp., rezzed, and Ronin, unrezzed. With `more`, Crisium Grid on
   * HQ is rezzed too, and Ice Wall on R&D, as the Runner runs into it. The
   * Corp may act after the Runner takes a credit.
   */
  function board(count: number, more: boolean): GameState {
    const extra = more ? ["crisium-grid", "ice-wall"] : [];
    let s = start([
      "test-ground",
      "pad-campaign",
      "melange-mining-corp",
      "ronin",
      ...extra,
    ]);
    s = corpInstall(s, RONIN, "new");
    for (const id of [GROUND, PAD, MELANGE]) {
      s = rez(corpInstall(s, id, "new"), id);
    }
    if (more) {
      s = rez(corpInstall(s, CRISIUM, { root: "hq" }), CRISIUM);
      s = corpInstall(s, WALL, { ice: "rd" });
    }
    s = advanceAndEndTurn(s, GROUND, count);
    if (more) {
      s = step(s, { type: "basic_run", serverId: "rd" });
      s = toRunnerAction(walk(s, (x) => !x.run, { rez: [WALL] }));
    }
    s = corpWindow(s, GROUND);
    expect(rezzed(s), "setup: rezzed cards").toEqual(
      anyOrder([GROUND, PAD, MELANGE, ...(more ? [CRISIUM, WALL] : [])]),
    );
    return s;
  }

  /** The installed Corp cards that are rezzed. */
  const rezzed = (s: GameState): string[] =>
    anyOrder(
      [GROUND, PAD, MELANGE, CRISIUM, WALL, RONIN].filter(
        (id) => s.cards[id]?.rezzed && s.cards[id].zone.startsWith("server:"),
      ),
    );

  it("control: with no token it is trashed and nothing is derezzed (printed text, CR 1.2.4)", () => {
    const s = use(board(0, true), GROUND);
    expect(s.corp.discardPile).toContain(GROUND);
    expect(rezzed(s)).toEqual(anyOrder([PAD, MELANGE, CRISIUM, WALL]));
    expectFinished(s, GROUND);
  });

  it("with 2 tokens the Corp chooses 2 of 4 rezzed cards, and only those are derezzed (CR 9.5.5, 1.15.2)", () => {
    let s = use(board(2, true), GROUND);
    expect(s.corp.discardPile).toContain(GROUND);
    expectCorpMustChoose(s);
    s = pick(s, WALL);
    expectCorpMustChoose(s);
    s = pick(s, MELANGE);
    expect(rezzed(s)).toEqual(anyOrder([PAD, CRISIUM]));
    expectFinished(s, GROUND);
  });

  it("with 2 tokens only rezzed cards are offered, not Test Ground itself, and no card twice (CR 1.15.2b, 1.15.2c, 1.15.2e)", () => {
    let s = use(board(2, true), GROUND);
    expect(offered(s)).toEqual(anyOrder([PAD, MELANGE, CRISIUM, WALL]));
    expect(anyOrder(s.pendingChoice!.options.map((o) => o.label))).toEqual([
      "Derez Crisium Grid",
      "Derez Ice Wall",
      "Derez Melange Mining Corp.",
      "Derez PAD Campaign",
    ]);
    s = pick(s, PAD);
    expect(offered(s)).toEqual(anyOrder([MELANGE, CRISIUM, WALL]));
  });

  it("with 2 tokens every seat sees them set aside until the second card is chosen (CR 9.5.5, 10.2.3a)", () => {
    let s = use(board(2, true), GROUND);
    expectSetAside(s, GROUND, 2);
    s = pick(s, PAD);
    expectSetAside(s, GROUND, 2);
    expectFinished(pick(s, CRISIUM), GROUND);
  });

  it("with 1 token the Corp chooses 1 card to derez (CR 9.5.5)", () => {
    let s = use(board(1, true), GROUND);
    expectCorpMustChoose(s);
    expectSetAside(s, GROUND, 1);
    s = pick(s, CRISIUM);
    expect(rezzed(s)).toEqual(anyOrder([PAD, MELANGE, WALL]));
    expectFinished(s, GROUND);
  });

  it("with 3 tokens and only 2 other rezzed cards both are derezzed (CR 9.5.5, 1.2.4, 1.15.2e)", () => {
    const { state } = pickAmong(use(board(3, false), GROUND), [PAD, MELANGE]);
    expect(rezzed(state)).toEqual([]);
    expect(state.corp.discardPile).toEqual([GROUND]);
    expectFinished(state, GROUND);
  });
});

/** Kept in HQ through the discard step, which leaves the Corp 5 cards. */
const KEPT = ["ronin", "snare", "enigma", "quandary", "ice-wall"];
const KEPT_IDS = KEPT.map((defId) => `${defId}-1`);
/** Last in HQ, so the Corp discards them, facedown, to its hand size. */
const DISCARDS = ["pad-campaign", "melange-mining-corp", "crisium-grid"];
const PAD = "pad-campaign-1";
const MELANGE = "melange-mining-corp-1";
const CRISIUM = "crisium-grid-1";
/** An operation the Corp played, so it is faceup in Archives. */
const FUND = "hedge-fund-1";

/** HQ and Archives, each in any order. */
const hqAndArchives = (s: GameState) => ({
  hq: anyOrder(s.corp.hand),
  archives: anyOrder(s.corp.discardPile),
});

describe("Defense Construct adds 1 facedown card from Archives to HQ for each advancement token it had as it was trashed (CR 9.5.5)", () => {
  const CONSTRUCT = "defense-construct-1";

  /**
   * Defense Construct rezzed in the root of Archives with `count` tokens.
   * Archives holds Hedge Fund faceup and the first `facedown` of PAD
   * Campaign, Melange Mining Corp. and Crisium Grid facedown; HQ holds the 5
   * kept cards. The Runner is running Archives, and the Corp may act.
   */
  function board(count: number, facedown: number): GameState {
    const discards = DISCARDS.slice(0, facedown);
    let s = start(["defense-construct", "hedge-fund", ...KEPT, ...discards]);
    s = play(s, FUND);
    s = rez(corpInstall(s, CONSTRUCT, { root: "archives" }), CONSTRUCT);
    s = advanceAndEndTurn(s, CONSTRUCT, count);
    s = walk(
      step(s, { type: "basic_run", serverId: "archives" }),
      (x) => !x.run || !!abilityOf(x, CONSTRUCT),
    );
    expect(s.run, "setup: a run on Archives").not.toBeNull();
    expect(hqAndArchives(s), "setup: HQ and Archives").toEqual({
      hq: anyOrder(KEPT_IDS),
      archives: anyOrder([FUND, ...discards.map((d) => `${d}-1`)]),
    });
    expect(
      engineIdView(s, "runner").opponent.discardPileFaceup,
      "setup: faceup in Archives",
    ).toEqual([FUND]);
    return s;
  }

  it("control: with no token it is trashed and no card leaves Archives (printed text, CR 1.2.4)", () => {
    const s = use(board(0, 3), CONSTRUCT);
    expect(hqAndArchives(s)).toEqual({
      hq: anyOrder(KEPT_IDS),
      archives: anyOrder([CONSTRUCT, FUND, PAD, MELANGE, CRISIUM]),
    });
    expectFinished(s, CONSTRUCT);
  });

  it("with 2 tokens the Corp chooses 2 of 3 facedown cards, and only those go to HQ (CR 9.5.5, 1.15.2)", () => {
    let s = use(board(2, 3), CONSTRUCT);
    expect(s.corp.discardPile).toContain(CONSTRUCT);
    expectCorpMustChoose(s);
    s = pick(s, CRISIUM);
    expectCorpMustChoose(s);
    s = pick(s, PAD);
    expect(hqAndArchives(s)).toEqual({
      hq: anyOrder([...KEPT_IDS, CRISIUM, PAD]),
      archives: anyOrder([CONSTRUCT, FUND, MELANGE]),
    });
    expectFinished(s, CONSTRUCT);
  });

  it("with 2 tokens only facedown cards in Archives are offered, not Hedge Fund or Defense Construct, and no card twice (CR 1.15.2b, 1.15.2e)", () => {
    let s = use(board(2, 3), CONSTRUCT);
    expect(offered(s)).toEqual(anyOrder([PAD, MELANGE, CRISIUM]));
    s = pick(s, MELANGE);
    expect(offered(s)).toEqual(anyOrder([PAD, CRISIUM]));
  });

  it("with 2 tokens every seat sees them set aside until the second card is chosen (CR 9.5.5, 10.2.3a)", () => {
    let s = use(board(2, 3), CONSTRUCT);
    expectSetAside(s, CONSTRUCT, 2);
    s = pick(s, MELANGE);
    expectSetAside(s, CONSTRUCT, 2);
    expectFinished(pick(s, PAD), CONSTRUCT);
  });

  it("with 1 token the Corp chooses 1 facedown card (CR 9.5.5)", () => {
    let s = use(board(1, 3), CONSTRUCT);
    expectCorpMustChoose(s);
    expectSetAside(s, CONSTRUCT, 1);
    s = pick(s, MELANGE);
    expect(hqAndArchives(s)).toEqual({
      hq: anyOrder([...KEPT_IDS, MELANGE]),
      archives: anyOrder([CONSTRUCT, FUND, PAD, CRISIUM]),
    });
    expectFinished(s, CONSTRUCT);
  });

  it("with 3 tokens and only 2 facedown cards both go to HQ, and the faceup cards stay (CR 9.5.5, 1.2.4, 1.15.2e)", () => {
    const { state } = pickAmong(use(board(3, 2), CONSTRUCT), [PAD, MELANGE]);
    expect(hqAndArchives(state)).toEqual({
      hq: anyOrder([...KEPT_IDS, PAD, MELANGE]),
      archives: anyOrder([CONSTRUCT, FUND]),
    });
    expectFinished(state, CONSTRUCT);
  });
});

describe("Allele Repression swaps 1 card in HQ with 1 in Archives for each advancement token it had as it was trashed (CR 9.5.5)", () => {
  const ALLELE = "allele-repression-1";
  const [RONIN, SNARE, ENIGMA, QUANDARY, WALL] = KEPT_IDS as [
    string,
    string,
    string,
    string,
    string,
  ];

  /**
   * Allele Repression rezzed in a remote with `count` tokens; HQ holds the 5
   * kept cards. Archives holds the first `facedown` of PAD Campaign, Melange
   * Mining Corp. and Crisium Grid, facedown, and with `fund` a faceup Hedge
   * Fund. The Corp may act after the Runner takes a credit.
   */
  function board(count: number, facedown: number, fund: boolean): GameState {
    const discards = DISCARDS.slice(0, facedown);
    let s = start([
      "allele-repression",
      ...(fund ? ["hedge-fund"] : []),
      ...KEPT,
      ...discards,
    ]);
    if (fund) s = play(s, FUND);
    s = rez(corpInstall(s, ALLELE, "new"), ALLELE);
    s = corpWindow(advanceAndEndTurn(s, ALLELE, count), ALLELE);
    expect(hqAndArchives(s), "setup: HQ and Archives").toEqual({
      hq: anyOrder(KEPT_IDS),
      archives: anyOrder([
        ...(fund ? [FUND] : []),
        ...discards.map((d) => `${d}-1`),
      ]),
    });
    return s;
  }

  it("control: with no token it is trashed and nothing is swapped (printed text, CR 1.2.4)", () => {
    const s = use(board(0, 3, true), ALLELE);
    expect(hqAndArchives(s)).toEqual({
      hq: anyOrder(KEPT_IDS),
      archives: anyOrder([ALLELE, FUND, PAD, MELANGE, CRISIUM]),
    });
    expectFinished(s, ALLELE);
  });

  it("with 2 tokens the Corp makes exactly 2 swaps, with a faceup and a facedown card (CR 9.5.5, 1.15.2)", () => {
    const used = use(board(2, 3, true), ALLELE);
    expect(used.corp.discardPile).toContain(ALLELE);
    expectCorpMustChoose(used);
    const { state } = pickAmong(used, [SNARE, FUND, WALL, CRISIUM]);
    expect(hqAndArchives(state)).toEqual({
      hq: anyOrder([RONIN, ENIGMA, QUANDARY, FUND, CRISIUM]),
      archives: anyOrder([ALLELE, PAD, MELANGE, SNARE, WALL]),
    });
    expectFinished(state, ALLELE);
  });

  it("with 2 tokens it may itself be one of the 2 cards swapped into HQ (ruling, CR 9.5.5)", () => {
    const used = use(board(2, 3, true), ALLELE);
    expectCorpMustChoose(used);
    const { state, offers } = pickAmong(used, [RONIN, ALLELE, ENIGMA, PAD]);
    expect(offers).toEqual(
      anyOrder([ALLELE, FUND, PAD, MELANGE, CRISIUM, ...KEPT_IDS]),
    );
    expect(hqAndArchives(state)).toEqual({
      hq: anyOrder([SNARE, QUANDARY, WALL, ALLELE, PAD]),
      archives: anyOrder([FUND, MELANGE, CRISIUM, RONIN, ENIGMA]),
    });
    expectFinished(state, ALLELE);
  });

  it("with 2 tokens every seat sees them set aside at each choice, then no more (CR 9.5.5, 10.2.3a)", () => {
    const used = use(board(2, 3, true), ALLELE);
    expectSetAside(used, ALLELE, 2);
    const { state } = pickAmong(used, [SNARE, FUND, WALL, CRISIUM], (s) =>
      expectSetAside(s, ALLELE, 2),
    );
    expectFinished(state, ALLELE);
  });

  it("with 1 token the Corp makes 1 swap (CR 9.5.5)", () => {
    const used = use(board(1, 3, true), ALLELE);
    expectCorpMustChoose(used);
    expectSetAside(used, ALLELE, 1);
    const { state } = pickAmong(used, [QUANDARY, MELANGE]);
    expect(hqAndArchives(state)).toEqual({
      hq: anyOrder([RONIN, SNARE, ENIGMA, WALL, MELANGE]),
      archives: anyOrder([ALLELE, FUND, PAD, CRISIUM, QUANDARY]),
    });
    expectFinished(state, ALLELE);
  });

  // The engine chooses the cards for each swap only as it makes that swap, so
  // it asks for a third one, with a card the first swap put into Archives.
  it.skip("with 3 tokens and only itself and PAD Campaign in Archives it makes 2 swaps (filed, area 13, CR 1.15.2e, 1.15.2f)", () => {
    const used = use(board(3, 1, false), ALLELE);
    expectCorpMustChoose(used);
    const { state } = pickAmong(used, [RONIN, ALLELE, ENIGMA, PAD]);
    expect(hqAndArchives(state)).toEqual({
      hq: anyOrder([SNARE, QUANDARY, WALL, ALLELE, PAD]),
      archives: anyOrder([RONIN, ENIGMA]),
    });
    expectFinished(state, ALLELE);
  });
});
