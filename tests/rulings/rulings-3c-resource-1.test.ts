/**
 * Official rulings on resources, TL-rulings-3c batch resource-1 (CR audit
 * tool 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the expected values come
 * from the CR (v26.03) and the printed text, not from the engine. A pool
 * (credits, tags) is set directly only where how it got there is not what the
 * test is about, and a comment says so.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  applyAction,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { ServerId } from "../../src/state/types/servers.js";
import { setRng } from "../../src/state/rng.js";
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
  serverOf,
  toCorpAction,
  toRunnerAction,
  payFromCards,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { anyOrder } from "../helpers/choices.js";
import { setZone } from "../helpers/setup.js";
import { step, walk } from "../helpers/walk.js";
import { optionIds, paidAbility, pick } from "./rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

afterEach(() => setRng(null));

// ---------------------------------------------------------------------------
// Shared steps
// ---------------------------------------------------------------------------

/** Identities whose abilities touch nothing here; the Runner's has 0 link. */
const PLAIN_CORP = "the-syndicate-profit-over-principle";
const PLAIN_RUNNER = "the-catalyst-convention-breaker";

const copies = (id: string, n: number) => Array<string>(n).fill(id);

/** The ids `newGame` gives the dealt cards: numbered per title. */
function ids(titles: readonly string[]): string[] {
  const count: Record<string, number> = {};
  return titles.map((id) => `${id}-${(count[id] = (count[id] ?? 0) + 1)}`);
}

/**
 * A new game at the Corp's first action. HQ and the grip hold exactly the
 * dealt cards; `cards.rd` is what the Corp draws from its second turn on.
 * Both players' credits are for costs; a test about credits compares them.
 */
function game(
  cards: Deal & { hq: readonly string[]; grip: readonly string[] },
): GameState {
  const s = newGame({
    corpIdentity: PLAIN_CORP,
    runnerIdentity: PLAIN_RUNNER,
    ...cards,
    rd: ["hedge-fund", ...(cards.rd ?? []), ...copies("hedge-fund", 14)],
    stack: [...(cards.stack ?? []), ...copies("sure-gamble", 14)],
  });
  setZone(s, "corp:hq", ids(cards.hq));
  setZone(s, "runner:grip", ids(cards.grip));
  s.corp.credits = 30;
  s.runner.credits = 30;
  return s;
}

const zone = (s: GameState, id: string) => s.cards[id]!.zone;
const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;
const isRezzed = (s: GameState, id: string) => s.cards[id]!.rezzed === true;
const corpPoints = (s: GameState) => getPublicView(s, "corp").self.scorePoints;

const listed = (s: GameState, type: Action["type"]) =>
  legalActions(s).find((a) => a.type === type);

/** Take the listed action of this type. */
function take(s: GameState, type: Action["type"]): GameState {
  const action = listed(s, type);
  if (!action) throw new Error(`${type} is not listed at ${s.timingKey}`);
  return step(s, action);
}

/** Use the listed paid ability of a card. */
function use(s: GameState, cardId: string): GameState {
  const ability = paidAbility(s, cardId);
  if (!ability) throw new Error(`${cardId} is not usable at ${s.timingKey}`);
  return step(s, ability);
}

/** A choice is open, other than the one-option question that opens a breach. */
const asks = (s: GameState) =>
  !!s.pendingChoice && optionIds(s).join() !== "breach";

/** Choose the option whose text names `text`. */
function pickLabel(s: GameState, text: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.label.includes(text));
  if (!option) throw new Error(`no option reads "${text}"`);
  return step(s, { type: "choose_option", optionId: option.id });
}

const asksFrom = (s: GameState, cardId: string) =>
  asks(s) && s.pendingChoice?.sourceId === cardId;

const run = (s: GameState, serverId: ServerId) =>
  act(toRunnerAction(s), { type: "basic_run", serverId });

/** Play the run on to `stop`, a choice, or its end, rezzing `rezIds` as they are approached. */
const goOn = (
  s: GameState,
  rezIds: readonly string[] = [],
  stop: (s: GameState) => boolean = () => false,
) => walk(s, (x) => !x.run || !!x.done || asks(x) || stop(x), { rez: rezIds });

const encountering = (s: GameState, iceId: string) =>
  s.run?.phase === "encounter_ice" &&
  s.servers[s.run.attackedServerId]!.ice[s.run.position ?? -1] === iceId;

/** Resolve a trace with no credits spent by either player. */
function noSpendTrace(s: GameState): GameState {
  s = step(s, { type: "boost_trace", credits: 0 });
  s = step(s, { type: "spend_link", amount: 0 });
  return listed(s, "resolve_trace") ? take(s, "resolve_trace") : s;
}

/**
 * Play the run to its end, accessing everything offered. Each choice takes
 * the option `answer` names, else the first one. Returns the accessed cards.
 */
function playOut(
  s: GameState,
  answer: (s: GameState) => string | undefined = () => undefined,
): { s: GameState; accessed: string[] } {
  const accessed: string[] = [];
  for (let i = 0; i < 200 && s.run; i++) {
    if (s.pendingChoice) {
      s = pick(s, answer(s) ?? optionIds(s)[0]!);
    } else if (listed(s, "boost_trace")) {
      s = noSpendTrace(s);
    } else if (listed(s, "access_card")) {
      const action = legalActions(s).find((a) => a.type === "access_card")!;
      const result = applyAction(s, action);
      if (!result.ok) throw new Error(result.error);
      // A random card from HQ is named by the result (CR 7.3.4a).
      accessed.push(result.accessedCardId ?? action.cardId);
      s = result.state;
    } else {
      const next = (
        [
          "continue_run",
          "finish_access",
          "finish_breach",
          "pass_window",
        ] as const
      ).find((type) => listed(s, type));
      if (!next) throw new Error(`stuck at ${s.timingKey}`);
      s = take(s, next);
    }
  }
  return { s, accessed };
}

/** From any point of the Corp's or the Runner's turn, through the Corp's next turn, to the choice as the Runner's turn begins or their first action. */
function nextRunnerTurn(s: GameState): GameState {
  s = toCorpAction(s);
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return walk(
    s,
    (x) => !!x.pendingChoice || x.timingKey === "runner.takeAction",
  );
}

/** Spend the Runner's clicks for credits, to the choice as the action phase ends or the Corp's turn. */
function endActionPhase(s: GameState): GameState {
  s = toRunnerAction(s);
  while (s.activeSide === "runner" && s.runner.clicks > 0) {
    s = act(s, { type: "basic_gain_credit" });
  }
  return walk(s, (x) => !!x.pendingChoice || x.activeSide === "corp");
}

// ---------------------------------------------------------------------------
// No Free Lunch
// ---------------------------------------------------------------------------

describe("No Free Lunch (CR 9.2.7b, 9.2.7f, 9.2.8c)", () => {
  const NFL = "no-free-lunch-1";
  const B1001 = "b-1001-1";

  /** The Runner approached Ping on HQ and passed; the Corp rezzed it for a tag and still has priority. */
  function tagged(): GameState {
    let s = game({ hq: ["ping", "b-1001"], grip: ["no-free-lunch"] });
    s = corpInstall(s, "ping-1", { ice: "hq" });
    s = rez(corpInstall(s, B1001, "new"), B1001);
    s = runnerInstall(endTurn(s), NFL);
    s = goOn(run(s, "hq"), [], (x) => !!listed(x, "rez_ice"));
    expect(s.runner.tags).toBe(0);
    s = step(s, { type: "rez_ice", cardId: "ping-1" });
    expect(s.runner.tags).toBe(1);
    return s;
  }

  it("No Free Lunch: the tag from the Ping the Corp just rezzed cannot be removed before the Corp spends it on B-1001 (ruling 2)", () => {
    let s = tagged();
    expect(paidAbility(s, NFL)).toBeUndefined();
    s = use(s, B1001);
    expect(s.runner.tags).toBe(0);
    expect(zone(s, NFL)).toBe("runner:installed");
    const end = playOut(s);
    s = end.s;
    expect(s.run).toBeFalsy();
    // The run ended before HQ was breached.
    expect(end.accessed).toEqual([]);
    expect(zone(s, NFL)).toBe("runner:installed");
  });

  it("No Free Lunch: control, once the Corp passes instead, the Runner removes the tag and B-1001 has nothing to pay with (ruling 2; follow-up)", () => {
    let s = step(tagged(), { type: "pass_window" });
    s = step(s, {
      type: "use_paid_ability",
      cardId: NFL,
      abilityId: "nfl-tag",
    });
    expect(s.runner.tags).toBe(0);
    expect(zone(s, NFL)).toBe("runner:heap");
    // The Corp gets priority again, and B-1001 is not among its actions.
    s = step(s, { type: "pass_window" });
    expect(s.run?.phase).toBe("approach_ice");
    expect(paidAbility(s, B1001)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// No One Home
// ---------------------------------------------------------------------------

describe("No One Home (CR 9.11.4f, 9.11.4g, 9.9.4b, 9.9.4c, 9.9.5a)", () => {
  const FIRST = "no-one-home-1";
  const SECOND = "no-one-home-2";

  /** The Runner accesses Snare! in HQ with `installed` No One Homes and 4 other cards; the Corp has exactly the 4 credits it pays. */
  function snared(installed: 1 | 2): GameState {
    let s = game({
      hq: ["snare"],
      grip: [...copies("no-one-home", installed), ...copies("sure-gamble", 3)],
    });
    s = endTurn(s);
    for (const id of [FIRST, SECOND].slice(0, installed)) {
      s = runnerInstall(s, id);
    }
    s = toRunnerAction(s);
    // Nothing is left for the trace; how the Corp got here is not the point.
    s.corp.credits = 4;
    s = goOn(run(s, "hq"), [], (x) => !!listed(x, "access_card"));
    s = take(s, "access_card");
    expect(s.pendingChoice?.chooser).toBe("corp");
    return pick(s, "pay");
  }

  /** Trash No One Home and let the trace[0] fail against 0 link. */
  function traced(s: GameState, id: string): GameState {
    s = use(s, id);
    expect(zone(s, id)).toBe("runner:heap");
    if (s.pendingChoice) s = pick(s, "trace");
    return listed(s, "boost_trace") ? noSpendTrace(s) : s;
  }

  it("No One Home: it is offered on Snare! after the Corp paid 4 credits and before any tag or damage (ruling 2)", () => {
    const s = snared(1);
    expect(s.corp.credits).toBe(0);
    expect(s.runner.tags).toBe(0);
    expect(s.runner.hand).toHaveLength(3);
    expect(paidAbility(s, FIRST)).toBeDefined();
  });

  it.skip("No One Home: after the trace fails, the Runner picks between no tag and no net damage (ruling 2; filed, area 11, CR 1.2.1: the tag is prevented with no choice)", () => {
    const s = traced(snared(1), FIRST);
    expect(s.pendingChoice?.chooser).toBe("runner");
    const results = optionIds(s).map((id) => {
      const done = playOut(pick(s, id)).s;
      return { tags: done.runner.tags, cards: done.runner.hand.length };
    });
    expect(anyOrder(results.map((r) => `${r.tags}/${r.cards}`))).toEqual(
      anyOrder(["0/0", "1/3"]),
    );
  });

  it.skip("No One Home: two copies are used one after the other, and together prevent the tag and the net damage (ruling 2; follow-up; filed, area 11, CR 1.2.1: the first copy prevents the tag with no choice, and the second is not offered against the net damage)", () => {
    let s = traced(snared(2), FIRST);
    expect(zone(s, SECOND)).toBe("runner:installed");
    if (s.pendingChoice) s = pick(s, "tag");
    expect(paidAbility(s, SECOND)).toBeDefined();
    s = traced(s, SECOND);
    if (s.pendingChoice) s = pick(s, "net");
    s = playOut(s).s;
    expect(s.runner.tags).toBe(0);
    expect(s.runner.hand).toHaveLength(3);
  });

  /** Neural Katana does net damage and then Ping gives a tag, in one turn. */
  function damageThenTag(netDamageFirst: boolean): GameState {
    let s = game({
      hq: ["neural-katana", "ping"],
      grip: ["no-one-home", "no-one-home", ...copies("sure-gamble", 3)],
    });
    s = corpInstall(s, "neural-katana-1", { ice: "hq" });
    s = corpInstall(s, "ping-1", { ice: "rd" });
    s = endTurn(s);
    if (netDamageFirst) {
      s = runnerInstall(s, FIRST);
      s = goOn(
        run(s, "hq"),
        ["neural-katana-1"],
        (x) => !!listed(x, "accept_damage"),
      );
      // The Corp's credits are gone, so it cannot win the trace.
      s.corp.credits = 0;
      const grip = s.runner.hand.length;
      s = traced(s, FIRST);
      s = playOut(s).s;
      expect(s.runner.hand).toHaveLength(grip);
      s.corp.credits = 10;
    }
    s = runnerInstall(toRunnerAction(s), SECOND);
    return goOn(run(s, "rd"), ["ping-1"], (x) => isRezzed(x, "ping-1"));
  }

  it.skip("No One Home: a second copy installed after net damage was already prevented that turn is not offered against a tag (ruling 2; follow-up; filed, area 11, CR 9.2.9e: the trace cannot start while the net damage is pending)", () => {
    const s = damageThenTag(true);
    expect(s.runner.tags).toBe(1);
    expect(zone(s, SECOND)).toBe("runner:installed");
    expect(paidAbility(s, SECOND)).toBeUndefined();
  });

  it("No One Home: control, with no earlier tag or net damage that turn the newly installed copy is offered against the tag (ruling 2; follow-up)", () => {
    const s = damageThenTag(false);
    expect(s.runner.tags).toBe(0);
    expect(paidAbility(s, SECOND)).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Nurse Hạnh
// ---------------------------------------------------------------------------

describe("Nurse Hạnh (CR 1.21.3a)", () => {
  const TAKEOVERS = ["hostile-takeover-1", "hostile-takeover-2"];

  /** Nurse Hạnh is installed, Moon Pool is in a remote, and Archives holds 2 facedown agendas the Corp discarded. */
  function ready(): GameState {
    let s = game({
      hq: [
        "moon-pool",
        ...copies("hedge-fund", 5),
        ...copies("hostile-takeover", 2),
      ],
      grip: ["nurse-hanh"],
    });
    s = endTurn(corpInstall(s, "moon-pool-1", "new"));
    s = toRunnerAction(runnerInstall(s, "nurse-hanh-1"));
    expect(anyOrder(s.corp.discardPile)).toEqual(anyOrder(TAKEOVERS));
    for (const id of TAKEOVERS) expect(s.cards[id]!.faceup).toBeFalsy();
    return s;
  }

  it("Nurse Hạnh: facedown agendas Moon Pool reveals from Archives and shuffles away are not turned faceup, so the Runner draws nothing (ruling 1)", () => {
    let s = endActionPhase(ready());
    // The Corp may look at Archives as its turn begins.
    s = walk(s, (x) => x.timingKey === "corp.takeAction", {
      answer: () => "continue",
    });
    const grip = s.runner.hand.length;
    s = rez(act(s, { type: "basic_gain_credit" }), "moon-pool-1");
    s = use(
      walk(s, (x) => !!paidAbility(x, "moon-pool-1")),
      "moon-pool-1",
    );
    // No card from HQ is trashed.
    s = pick(s, "done");
    for (const id of TAKEOVERS) s = pick(s, id);
    while (s.pendingChoice) s = pick(s, "decline");
    for (const id of TAKEOVERS) expect(zone(s, id)).toBe("corp:rd");
    for (const seat of ["corp", "runner"] as const) {
      expect(
        getPublicView(s, seat).reveals.flatMap((r) =>
          r.cards.map((c) => c.defId),
        ),
      ).toEqual(copies("hostile-takeover", 2));
    }
    expect(s.runner.hand).toHaveLength(grip);
  });

  it("Nurse Hạnh: control, breaching Archives turns the same 2 cards faceup and the Runner draws 2 (ruling 1; follow-up)", () => {
    const before = ready();
    const s = goOn(run(before, "archives"), [], (x) =>
      Boolean(listed(x, "access_card")),
    );
    for (const id of TAKEOVERS) expect(s.cards[id]!.faceup).toBe(true);
    expect(s.runner.hand).toHaveLength(before.runner.hand.length + 2);
  });
});

// ---------------------------------------------------------------------------
// "Pretty" Mary da Silva
// ---------------------------------------------------------------------------

describe("“Pretty” Mary da Silva (CR 7.3.5a, 7.3.5b, 9.2.8b, 9.2.8d, 9.6.5d)", () => {
  const MARY = "pretty-mary-da-silva-1";
  const EYE = "the-makers-eye-1";
  const TWINNING = "the-twinning-1";

  /** Mary is installed, with `upgrade` (rezzed, for Mwanza City Grid) in the root of R&D. */
  function ready(upgrade?: "mwanza-city-grid" | "prisec"): GameState {
    let s = game({
      hq: upgrade ? [upgrade] : [],
      grip: ["pretty-mary-da-silva", "the-makers-eye", "sure-gamble"],
    });
    if (upgrade) s = corpInstall(s, `${upgrade}-1`, { root: "rd" });
    if (upgrade === "mwanza-city-grid") s = rez(s, `${upgrade}-1`);
    return runnerInstall(endTurn(s), MARY);
  }

  /** Use Mary whenever she is offered; decline Prisec; else the first option. */
  const answer = (s: GameState) =>
    s.pendingChoice!.sourceId === MARY
      ? "pretty-mary-bonus"
      : s.pendingChoice!.chooser === "corp"
        ? "decline"
        : undefined;

  /** Every card accessed, split into cards from the deck and the root. */
  function accesses(s: GameState, root?: string) {
    const deck = [...s.corp.deck];
    const { accessed } = playOut(s, answer);
    const fromDeck = accessed.filter((id) => id !== root);
    // The top cards of R&D, in order (CR 7.3.4b).
    expect(fromDeck).toEqual(deck.slice(0, fromDeck.length));
    return {
      deck: fromDeck.length,
      root: accessed.filter((id) => id === root).length,
    };
  }
  const eyeRun = (s: GameState) =>
    act(toRunnerAction(s), {
      type: "play_event",
      cardId: EYE,
      serverId: "rd",
    });

  it.skip("“Pretty” Mary da Silva: she resolves before Mwanza City Grid allows more accesses, so she adds none: 4 cards of R&D and the grid (ruling 1; filed, cut C, CR 7.3.5b, 9.6.5d: with her choice the grid counts twice and she still adds 1, 8 cards in all)", () => {
    expect(
      accesses(run(ready("mwanza-city-grid"), "rd"), "mwanza-city-grid-1"),
    ).toEqual({ deck: 4, root: 1 });
  });

  it.skip("“Pretty” Mary da Silva: control, with The Maker's Eye the Runner may access 3 before the grid's 3, so she adds 1: 7 cards of R&D (ruling 1; follow-up; filed, cut C, CR 7.3.5b: with her choice the grid counts twice, 10 cards in all)", () => {
    expect(
      accesses(eyeRun(ready("mwanza-city-grid")), "mwanza-city-grid-1"),
    ).toEqual({ deck: 7, root: 1 });
  });

  it("“Pretty” Mary da Silva: an upgrade in the root is not one of the accesses she counts, so she adds none (ruling 2; CR 4.6.7c, 7.3.5)", () => {
    expect(accesses(run(ready("prisec"), "rd"), "prisec-1")).toEqual({
      deck: 1,
      root: 1,
    });
  });

  it("“Pretty” Mary da Silva: control, with The Maker's Eye and the upgrade she adds 1, for 4 cards of R&D (ruling 2; follow-up)", () => {
    expect(accesses(eyeRun(ready("prisec")), "prisec-1")).toEqual({
      deck: 4,
      root: 1,
    });
  });

  it("“Pretty” Mary da Silva: the one access every breach gives is not enough for her (ruling 3)", () => {
    expect(accesses(run(ready(), "rd"))).toEqual({ deck: 1, root: 0 });
  });

  /** A breach of R&D with Mary and The Twinning, which has 1 counter (from Prepaid VoicePAD's credit). */
  function bothTrigger(): GameState {
    let s = game({
      hq: [],
      grip: [
        "pretty-mary-da-silva",
        "the-twinning",
        "prepaid-voicepad",
        "sure-gamble",
      ],
    });
    s = endTurn(s);
    for (const id of [MARY, TWINNING, "prepaid-voicepad-1"]) {
      s = runnerInstall(s, id);
    }
    s = payFromCards(play(s, "sure-gamble-1"));
    expect(power(s, TWINNING)).toBe(1);
    s = nextRunnerTurn(s);
    return goOn(run(s, "rd"));
  }

  /** Resolve the two abilities in the given order, then count the accesses. */
  function inOrder(first: "The Twinning" | "Mary") {
    let s = bothTrigger();
    // Without a question about the order, the first ability must be the one asking.
    if (!asksFrom(s, first === "Mary" ? MARY : TWINNING)) {
      s = pickLabel(s, first === "Mary" ? "Mary" : "Twinning");
    }
    const deck = [...s.corp.deck];
    let removed = false;
    const { s: end, accessed } = playOut(s, (x) => {
      if (x.pendingChoice!.sourceId !== TWINNING) return answer(x);
      removed = true;
      return "access:1";
    });
    expect(removed).toBe(true);
    expect(power(end, TWINNING)).toBe(0);
    expect(accessed).toEqual(deck.slice(0, accessed.length));
    return accessed.length;
  }

  it("“Pretty” Mary da Silva: with The Twinning's extra access taken first, she adds another, for 3 cards (ruling 3; follow-up)", () => {
    expect(inOrder("The Twinning")).toBe(3);
  });

  it("“Pretty” Mary da Silva: control, with The Twinning's counter kept she adds none, for 1 card (ruling 3; follow-up)", () => {
    const s = pick(bothTrigger(), "decline");
    expect(power(s, TWINNING)).toBe(1);
    expect(accesses(s)).toEqual({ deck: 1, root: 0 });
  });

  it.skip("“Pretty” Mary da Silva: control, used before The Twinning she adds none, for 2 cards (ruling 3; follow-up; filed, area 11, CR 9.2.8d: the Runner is not asked which ability to resolve first; The Twinning always comes first)", () => {
    expect(inOrder("Mary")).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Slipstream
// ---------------------------------------------------------------------------

describe("Slipstream (CR 6.6.2, 9.2.8e, 9.2.8f, 6.2.8a)", () => {
  /** The Runner breaks the ice on HQ, passes it, and trashes Slipstream for the ice on R&D, up to the jack out question. */
  function slipped(passed: "kakugo" | "palisade"): GameState {
    let s = game({
      hq: [passed, "ice-wall"],
      grip: ["slipstream", "corroder", ...copies("sure-gamble", 3)],
    });
    s = corpInstall(s, `${passed}-1`, { ice: "hq" });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s = runnerInstall(runnerInstall(s, "slipstream-1"), "corroder-1");
    s = goOn(
      run(s, "hq"),
      [`${passed}-1`],
      (x) => !!listed(x, "break_subroutine"),
    );
    s = goOn(take(s, "break_subroutine"));
    expect(asksFrom(s, "slipstream-1")).toBe(true);
    s = pick(pick(s, "accept"), "ice-wall-1");
    expect(zone(s, "slipstream-1")).toBe("runner:heap");
    expect(s.run?.attackedServerId).toBe("rd");
    expect(s.runner.hand).toHaveLength(3);
    return s;
  }

  it("Slipstream: used as Kakugo is passed, it moves the Runner first and Kakugo still does 1 net damage (ruling 2)", () => {
    const s = goOn(
      pick(slipped("kakugo"), "continue"),
      [],
      (x) => x.run?.phase === "approach_ice" && x.runner.hand.length < 3,
    );
    expect(s.run?.attackedServerId).toBe("rd");
    expect(s.run?.position).toBe(0);
    expect(s.runner.hand).toHaveLength(2);
  });

  it("Slipstream: jacking out with it does not avoid Kakugo's net damage (ruling 2; follow-up)", () => {
    const s = goOn(pick(slipped("kakugo"), "jack_out"));
    expect(s.run).toBeFalsy();
    expect(s.runner.hand).toHaveLength(2);
  });

  it("Slipstream: control, passing Palisade the same way does no damage (ruling 2; follow-up)", () => {
    const s = goOn(
      pick(slipped("palisade"), "continue"),
      [],
      (x) => !!listed(x, "rez_ice"),
    );
    expect(s.run?.phase).toBe("approach_ice");
    expect(s.runner.hand).toHaveLength(3);
  });

  /** AgInfusion trashes the ice on HQ in the turn's first run and names the remote with Front Company, behind a rezzed Palisade. */
  function redirected(): { s: GameState; remote: ServerId } {
    const AGINFUSION = "aginfusion-new-miracles-for-a-new-world";
    let s = game({
      corpIdentity: AGINFUSION,
      hq: ["front-company", "palisade", "ice-wall"],
      grip: copies("sure-gamble", 3),
    });
    s = rez(corpInstall(s, "front-company-1", "new"), "front-company-1");
    const remote = serverOf(s, "front-company-1");
    s = corpInstall(s, "palisade-1", { ice: remote });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "hq" }));
    // Turn 1: the first run is on R&D, the second meets Palisade.
    s = playOut(run(s, "rd")).s;
    s = goOn(run(s, remote), ["palisade-1"]);
    s = nextRunnerTurn(s);
    // Control: the turn's first run may not be announced on the remote.
    const servers = legalActions(s).flatMap((a) =>
      a.type === "basic_run" ? [a.serverId] : [],
    );
    expect(anyOrder(servers)).toEqual(anyOrder(["hq", "rd", "archives"]));
    s = goOn(run(s, "hq"), [], (x) => !!paidAbility(x, `${AGINFUSION}-1`));
    s = use(s, `${AGINFUSION}-1`);
    s = pick(s, `server:${remote}`);
    expect(zone(s, "ice-wall-1")).toBe("corp:archives");
    return { s, remote };
  }

  it("Slipstream: a run moved to a remote by the Corp's AgInfusion may go on there, though Front Company forbids starting it there (ruling 2; follow-up; CR 6.3.2a, 6.2.8b)", () => {
    const { s, remote } = redirected();
    expect(s.run?.attackedServerId).toBe(remote);
  });

  it.skip("Slipstream: the Runner moved by AgInfusion encounters the Palisade protecting the remote (ruling 2; follow-up; CR 6.2.8a; filed, area 11, CR 1.14.5: the Runner passes the new server's ice without an encounter)", () => {
    const { s: moved, remote } = redirected();
    const s = goOn(moved, [], (x) => encountering(x, "palisade-1"));
    expect(s.run?.attackedServerId).toBe(remote);
    expect(encountering(s, "palisade-1")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Tsakhia "Bankhar" Gantulga, and Stick and Poke
// ---------------------------------------------------------------------------

const TSAKHIA = "tsakhia-bankhar-gantulga-1";

interface TsakhiaDeal {
  /** Ice protecting HQ, innermost first. */
  hqIce?: readonly string[];
  /** More cards the Runner installs on turn 1, besides Tsakhia. */
  installs?: readonly string[];
  /** Other cards in the grip. */
  grip?: readonly string[];
}

/** Turn 2 begins with Tsakhia installed, and the Runner is asked to choose a server. */
function tsakhiaAsks({ hqIce = [], installs = [], grip }: TsakhiaDeal) {
  let s = game({
    hq: hqIce,
    grip: [
      "tsakhia-bankhar-gantulga",
      ...installs,
      ...(grip ?? copies("sure-gamble", 5)),
    ],
  });
  for (const id of ids(hqIce)) s = corpInstall(s, id, { ice: "hq" });
  s = runnerInstall(endTurn(s), TSAKHIA);
  for (const id of ids(installs)) s = runnerInstall(s, id);
  s = nextRunnerTurn(s);
  expect(asksFrom(s, TSAKHIA)).toBe(true);
  return s;
}

const choose = (s: GameState, server: ServerId | "decline") =>
  toRunnerAction(pick(s, server === "decline" ? server : `server:${server}`));

/** Run HQ to its end, or to a choice, rezzing `rezIds`; whether HQ was breached, and the net damage taken. */
function runHq(s: GameState, rezIds: readonly string[]) {
  const grip = s.runner.hand.length;
  let accessed = false;
  s = walk(run(s, "hq"), (x) => !x.run || asks(x), {
    rez: rezIds,
    record: (x) => {
      if (listed(x, "access_card")) accessed = true;
    },
  });
  return { s, accessed, damage: grip - s.runner.hand.length };
}

describe("Stick and Poke (CR 9.8.3a, 9.8.7b, 9.8.9, 9.9.9b)", () => {
  function firstEncounter(server: "hq" | "rd") {
    const s = choose(
      tsakhiaAsks({
        hqIce: ["palisade"],
        installs: ["stick-and-poke"],
        grip: copies("sure-gamble", 4),
      }),
      server,
    );
    const stack = s.runner.deck.length;
    const result = runHq(s, ["palisade-1"]);
    return { ...result, drawn: stack - result.s.runner.deck.length };
  }

  it("Stick and Poke: Tsakhia “Bankhar” Gantulga replaces the subroutine it adds as well as Palisade's own: 2 net damage, no card, and the run goes on (ruling 1)", () => {
    const { s, accessed, drawn, damage } = firstEncounter("hq");
    expect(drawn).toBe(0);
    expect(damage).toBe(2);
    expect(s.runner.discardPile).toHaveLength(2);
    expect(accessed).toBe(true);
  });

  it("Stick and Poke: control, with another server chosen its subroutine does 1 net damage and draws 1 card, then Palisade ends the run (ruling 1; follow-up)", () => {
    const { s, accessed, drawn } = firstEncounter("rd");
    expect(s.runner.discardPile).toHaveLength(1);
    expect(drawn).toBe(1);
    expect(accessed).toBe(false);
  });
});

describe("The Turning Wheel (CR 7.3.5, 7.3.5b)", () => {
  const WHEEL = "the-turning-wheel-1";

  /** The Maker's Eye run on R&D, Archangel on top, on the Runner's second turn; the Wheel has 2 counters from two runs on HQ. */
  function eyeRun(): GameState {
    let s = game({
      hq: ["hedge-fund"],
      rd: ["hedge-fund", "archangel"],
      grip: ["the-turning-wheel", "the-makers-eye"],
    });
    s = runnerInstall(endTurn(s), WHEEL);
    s = playOut(run(s, "hq")).s;
    s = playOut(run(s, "hq")).s;
    expect(power(s, WHEEL)).toBe(2);
    s = nextRunnerTurn(s);
    expect(s.corp.deck[0]).toBe("archangel-1");
    return act(s, {
      type: "play_event",
      cardId: "the-makers-eye-1",
      serverId: "rd",
    });
  }

  /** Spend the 2 counters and name R&D. */
  function spin(s: GameState): GameState {
    s = pick(use(s, WHEEL), "rd");
    expect(power(s, WHEEL)).toBe(0);
    return s;
  }

  it("The Turning Wheel: used while encountering an Archangel accessed in R&D, it is paid for but adds no access to that breach (ruling 3)", () => {
    let s = goOn(eyeRun(), [], (x) => !!listed(x, "access_card"));
    const top = s.corp.deck.slice(0, 3);
    s = take(s, "access_card");
    expect(s.pendingChoice?.chooser).toBe("corp");
    const { credits } = s.corp;
    s = pick(s, "accept");
    expect(s.corp.credits).toBe(credits - 3);
    s = walk(
      s,
      (x) => x.run?.phase === "encounter_ice" && !!paidAbility(x, WHEEL),
    );
    const { accessed } = playOut(spin(s));
    expect(["archangel-1", ...accessed]).toEqual(top);
  });

  it("The Turning Wheel: control, used before the breach it makes 4 accesses (ruling 3; follow-up)", () => {
    const s = goOn(eyeRun(), [], (x) => !!paidAbility(x, WHEEL));
    const top = s.corp.deck.slice(0, 4);
    expect(
      playOut(spin(s), (x) =>
        x.pendingChoice!.chooser === "corp" ? "decline" : undefined,
      ).accessed,
    ).toEqual(top);
  });
});

describe("The Twinning (CR 7.4.2b, 7.3.5b)", () => {
  const TWINNING = "the-twinning-1";

  /** R&D is breached with Flagship in its root and 2 counters on The Twinning (one a turn, from Prepaid VoicePAD's credit), up to the question how many to remove. */
  function breached(flagshipRezzed: boolean): GameState {
    let s = game({
      hq: ["flagship"],
      grip: ["the-twinning", "prepaid-voicepad", ...copies("sure-gamble", 2)],
    });
    s = corpInstall(s, "flagship-1", { root: "rd" });
    if (flagshipRezzed) s = rez(s, "flagship-1");
    s = runnerInstall(endTurn(s), TWINNING);
    s = runnerInstall(s, "prepaid-voicepad-1");
    s = payFromCards(play(s, "sure-gamble-1"));
    s = payFromCards(play(nextRunnerTurn(s), "sure-gamble-2"));
    expect(power(s, TWINNING)).toBe(2);
    s = goOn(run(s, "rd"));
    expect(asksFrom(s, TWINNING)).toBe(true);
    return s;
  }

  function removeTwo(s: GameState) {
    s = pick(s, "access:2");
    expect(power(s, TWINNING)).toBe(0);
    // The Runner has no reason to pay Flagship's trash cost.
    return playOut(s).accessed;
  }

  it("The Twinning: Flagship does not stop the Runner from removing 1 or 2 counters as R&D is breached (ruling 8)", () => {
    const s = breached(true);
    expect(optionIds(s).some((id) => id.endsWith("access:1"))).toBe(true);
    expect(power(pick(s, "access:1"), TWINNING)).toBe(1);
    expect(power(pick(s, "access:2"), TWINNING)).toBe(0);
  });

  it.skip("The Twinning: with Flagship rezzed, 2 removed counters still leave 1 card of R&D besides Flagship (ruling 8; filed, area 11, CR 7.4.2b, 7.3.5b: 3 cards of R&D can be accessed)", () => {
    const accessed = removeTwo(breached(true));
    expect(accessed).toContain("flagship-1");
    expect(accessed.filter((id) => id !== "flagship-1")).toHaveLength(1);
  });

  it("The Twinning: control, with Flagship unrezzed 2 removed counters give 3 cards of R&D (ruling 8; follow-up)", () => {
    const accessed = removeTwo(breached(false));
    expect(accessed.filter((id) => id !== "flagship-1")).toHaveLength(3);
  });
});

describe("Tsakhia “Bankhar” Gantulga (CR 6.9.3a, 9.8.9, 9.10.3b)", () => {
  /** The first run on HQ, up to Klevetnik's question as it is rezzed. */
  function klevetnikAsks(): GameState {
    const start = choose(tsakhiaAsks({ hqIce: ["klevetnik"] }), "hq");
    const { s } = runHq(start, ["klevetnik-1"]);
    expect(asksFrom(s, "klevetnik-1")).toBe(true);
    expect(s.pendingChoice!.chooser).toBe("corp");
    return s;
  }

  it("Tsakhia “Bankhar” Gantulga: once Klevetnik takes its abilities away, no subroutine is replaced, in that encounter or a later one (ruling 1; CR 9.1.9a)", () => {
    let s = klevetnikAsks();
    const { credits } = s.runner;
    const grip = s.runner.hand.length;
    s = pick(s, "give-credits");
    if (asks(s)) s = pick(s, TSAKHIA);
    expect(s.runner.credits).toBe(credits + 2);
    let encountered = false;
    let accessed = false;
    s = walk(s, (x) => !x.run, {
      record: (x) => {
        encountered ||= encountering(x, "klevetnik-1");
        accessed ||= !!listed(x, "access_card");
      },
    });
    expect(encountered).toBe(true);
    expect(accessed).toBe(false);
    const again = runHq(toRunnerAction(s), []);
    expect(again.accessed).toBe(false);
    expect(again.s.runner.hand).toHaveLength(grip);
  });

  it("Tsakhia “Bankhar” Gantulga: control, when the Corp gives no credits Klevetnik's subroutine is replaced by 1 net damage and the run goes on (ruling 1; follow-up; CR 9.8.9)", () => {
    const s = klevetnikAsks();
    const end = goOn(pick(s, "decline"), [], (x) => !!listed(x, "access_card"));
    expect(listed(end, "access_card")).toBeDefined();
    expect(end.runner.credits).toBe(s.runner.credits);
    expect(end.runner.hand).toHaveLength(s.runner.hand.length - 1);
  });

  /**
   * Turn 2: the Runner chose `server` and ran HQ; the Corp rezzed Konjin,
   * the bids differ, and it picks the Neural Katana on R&D, rezzed on turn
   * 1. Returns the state after both encounters.
   */
  function konjinToKatana(server: ServerId) {
    let s = game({
      hq: ["konjin", "neural-katana"],
      grip: ["tsakhia-bankhar-gantulga", ...copies("sure-gamble", 5)],
    });
    s = corpInstall(s, "konjin-1", { ice: "hq" });
    s = endTurn(corpInstall(s, "neural-katana-1", { ice: "rd" }));
    s = toRunnerAction(runnerInstall(s, TSAKHIA));
    s = playOut(goOn(run(s, "rd"), ["neural-katana-1"])).s;
    for (let i = 0; i < 2; i++) {
      s = act(toRunnerAction(s), { type: "basic_draw" });
    }
    s = choose(nextRunnerTurn(s), server);
    const grip = s.runner.hand.length;
    expect(grip).toBeGreaterThanOrEqual(4);
    s = goOn(run(s, "hq"), ["konjin-1"], (x) => !!listed(x, "psi_runner_bid"));
    s = step(s, { type: "psi_runner_bid", amount: 0 });
    s = step(s, { type: "psi_corp_bid", amount: 1 });
    s = pick(s, "neural-katana-1");
    s = goOn(s, [], (x) => !!listed(x, "access_card"));
    // The run went on at HQ once Konjin's encounter was finished.
    expect(s.run?.attackedServerId).toBe("hq");
    expect(listed(s, "access_card")).toBeDefined();
    return grip - s.runner.hand.length;
  }

  it.skip("Tsakhia “Bankhar” Gantulga: the encounter Konjin forces falls within the first encounter on the chosen server, so Neural Katana does 1 net damage (ruling 2; CR 6.5.9a, 6.5.9c; filed, area 11, CR 6.5.9a: the subroutine is not replaced, so it does 3 net damage)", () => {
    expect(konjinToKatana("hq")).toBe(1);
  });

  it("Tsakhia “Bankhar” Gantulga: control, with Archives chosen the forced Neural Katana does 3 net damage (ruling 2; follow-up; CR 6.5.9a)", () => {
    expect(konjinToKatana("archives")).toBe(3);
  });

  /** The first encounter of the turn, with Neural Katana on the chosen remote; ZATO City Grid's ability asks the Corp. */
  function zatoAsks(): { s: GameState; grip: number } {
    let s = game({
      hq: ["zato-city-grid", "neural-katana"],
      grip: ["tsakhia-bankhar-gantulga", ...copies("sure-gamble", 5)],
    });
    s = corpInstall(s, "zato-city-grid-1", "new");
    s = rez(s, "zato-city-grid-1");
    const remote = serverOf(s, "zato-city-grid-1");
    s = endTurn(corpInstall(s, "neural-katana-1", { ice: remote }));
    s = nextRunnerTurn(runnerInstall(s, TSAKHIA));
    s = choose(s, remote);
    const grip = s.runner.hand.length;
    s = goOn(run(s, remote), ["neural-katana-1"]);
    expect(asksFrom(s, "zato-city-grid-1")).toBe(true);
    expect(s.pendingChoice!.chooser).toBe("corp");
    return { s, grip };
  }

  it("Tsakhia “Bankhar” Gantulga: a subroutine ZATO City Grid resolves by trashing the ice resolves after the encounter, so Neural Katana does its full 3 net damage (ruling 3; CR 1.16.11a, 9.11.4f, 8.5.10)", () => {
    const { s: asked, grip } = zatoAsks();
    let s = pick(asked, "zato:0");
    expect(zone(s, "neural-katana-1")).toBe("corp:archives");
    s = goOn(s, [], (x) => x.run?.phase === "success");
    // The run was not ended.
    expect(s.run?.phase).toBe("success");
    expect(s.runner.hand).toHaveLength(grip - 3);
  });

  it("Tsakhia “Bankhar” Gantulga: control, when the Corp keeps the ice its subroutine is replaced by 1 net damage (ruling 3; follow-up; CR 9.8.9)", () => {
    const { s: asked, grip } = zatoAsks();
    const s = goOn(
      pick(asked, "decline"),
      [],
      (x) => x.run?.phase === "success",
    );
    expect(isRezzed(s, "neural-katana-1")).toBe(true);
    expect(s.runner.hand).toHaveLength(grip - 1);
  });

  /** The Runner chose HQ, spent 3 clicks on credits, and ran HQ with the last one, into Palisade. */
  function lastClickRun() {
    let s = choose(tsakhiaAsks({ hqIce: ["palisade"] }), "hq");
    for (let i = 0; i < 3; i++) {
      s = act(toRunnerAction(s), { type: "basic_gain_credit" });
    }
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(1);
    return runHq(s, ["palisade-1"]);
  }

  /** The turn after `lastClickRun`: the Runner chooses `server` or nothing, and runs HQ. */
  function nextTurnRun(server: ServerId | "decline") {
    const next = nextRunnerTurn(lastClickRun().s);
    expect(asksFrom(next, TSAKHIA)).toBe(true);
    expect(isRezzed(next, "palisade-1")).toBe(true);
    return runHq(choose(next, server), []);
  }

  it("Tsakhia “Bankhar” Gantulga: the chosen server still counts for a first encounter with the turn's last click (ruling 4)", () => {
    const { damage, accessed } = lastClickRun();
    expect(damage).toBe(1);
    expect(accessed).toBe(true);
  });

  it.skip("Tsakhia “Bankhar” Gantulga: the choice ends with its turn: when the Runner declines on the next one, Palisade ends the run (ruling 4; filed, area 10, CR 9.10.3b: the server chosen the turn before still counts)", () => {
    const { damage, accessed } = nextTurnRun("decline");
    expect(damage).toBe(0);
    expect(accessed).toBe(false);
  });

  it("Tsakhia “Bankhar” Gantulga: control, choosing HQ again on the next turn replaces the subroutine again, and choosing R&D does not (ruling 4; follow-up)", () => {
    expect(nextTurnRun("hq")).toMatchObject({ damage: 1, accessed: true });
    expect(nextTurnRun("rd")).toMatchObject({ damage: 0, accessed: false });
  });

  const PERSEPHONE = "persephone-1";
  const RESPONDERS = "first-responders-1";

  /** The first encounter of the turn, with Neural Katana on the chosen HQ. */
  function katanaEncounter(): GameState {
    const s = choose(
      tsakhiaAsks({
        hqIce: ["neural-katana"],
        installs: ["persephone", "first-responders"],
        grip: copies("sure-gamble", 3),
      }),
      "hq",
    );
    return goOn(run(s, "hq"), ["neural-katana-1"], (x) =>
      encountering(x, "neural-katana-1"),
    );
  }

  it("Tsakhia “Bankhar” Gantulga: the replaced subroutine is still one of Neural Katana's that resolved, for Persephone and for First Responders (ruling 5)", () => {
    let s = katanaEncounter();
    const grip = s.runner.hand.length;
    const rd = [...s.corp.deck];
    s = goOn(s);
    expect(s.runner.hand).toHaveLength(grip - 1);
    expect(asksFrom(s, PERSEPHONE)).toBe(true);
    const stack = s.runner.deck.length;
    s = pick(
      s,
      optionIds(s).find((id) => id !== "decline")!,
    );
    expect(s.runner.deck).toHaveLength(stack - 1);
    expect(s.corp.deck).toEqual(rd.slice(1));
    expect(zone(s, rd[0]!)).toBe("corp:archives");

    s = goOn(s, [], (x) => !!paidAbility(x, RESPONDERS));
    const { credits } = s.runner;
    s = use(s, RESPONDERS);
    expect(s.runner.credits).toBe(credits - 2);
    expect(s.runner.hand).toHaveLength(grip);
  });

  it("Tsakhia “Bankhar” Gantulga: control, with the subroutine broken Persephone trashes nothing from R&D and First Responders cannot be used (ruling 5; follow-up)", () => {
    let s = katanaEncounter();
    const rd = [...s.corp.deck];
    const grip = s.runner.hand.length;
    while (!listed(s, "break_subroutine")) s = use(s, PERSEPHONE);
    s = take(s, "break_subroutine");
    let usable = false;
    s = walk(s, (x) => !x.run, {
      answer: (x) => optionIds(x).find((id) => id !== "decline"),
      record: (x) => {
        usable ||= !!paidAbility(x, RESPONDERS);
      },
    });
    expect(s.runner.hand).toHaveLength(grip);
    expect(s.corp.deck).toEqual(rd);
    // After the run, in the Runner's action phase window.
    expect(s.timingKey).toBe("runner.actionPaw");
    expect(usable || !!paidAbility(s, RESPONDERS)).toBe(false);
  });

  it.skip("Tsakhia “Bankhar” Gantulga: a bypassed encounter with Palisade was the first one, so the Neural Katana behind it does 3 net damage (ruling 6; CR 6.9.3a, 6.5.8a; filed, area 11, CR 6.9.3a, 6.5.8a: the bypassed encounter is not counted as the first, so the subroutine is replaced)", () => {
    const start = choose(
      tsakhiaAsks({
        hqIce: ["neural-katana", "palisade"],
        grip: ["inside-job", ...copies("sure-gamble", 4)],
      }),
      "hq",
    );
    let s = act(start, {
      type: "play_event",
      cardId: "inside-job-1",
      serverId: "hq",
    });
    const grip = s.runner.hand.length;
    s = goOn(s, ["palisade-1", "neural-katana-1"], (x) =>
      encountering(x, "neural-katana-1"),
    );
    // Palisade was bypassed: nothing happened there and the run went on.
    expect(isRezzed(s, "palisade-1")).toBe(true);
    expect(s.runner.hand).toHaveLength(grip);
    s = goOn(s);
    expect(s.runner.hand).toHaveLength(grip - 3);
  });

  it("Tsakhia “Bankhar” Gantulga: control, with Palisade left unrezzed Neural Katana is the first encounter and does 1 net damage (ruling 6; follow-up; CR 6.9.3a)", () => {
    const start = choose(
      tsakhiaAsks({ hqIce: ["neural-katana", "palisade"] }),
      "hq",
    );
    const { s, damage } = runHq(start, ["neural-katana-1"]);
    expect(isRezzed(s, "palisade-1")).toBe(false);
    expect(isRezzed(s, "neural-katana-1")).toBe(true);
    expect(damage).toBe(1);
  });

  it("Tsakhia “Bankhar” Gantulga: only the first encounter is affected, Palisade's, and Neural Katana after it does 3 net damage (ruling 7; outdated: CR 6.9.3a)", () => {
    const start = choose(
      tsakhiaAsks({ hqIce: ["neural-katana", "palisade"] }),
      "hq",
    );
    const grip = start.runner.hand.length;
    expect(grip).toBeGreaterThanOrEqual(5);
    let s = goOn(run(start, "hq"), ["palisade-1", "neural-katana-1"], (x) =>
      encountering(x, "neural-katana-1"),
    );
    expect(s.runner.hand).toHaveLength(grip - 1);
    s = goOn(s, [], (x) => !!listed(x, "access_card"));
    expect(listed(s, "access_card")).toBeDefined();
    expect(s.runner.hand).toHaveLength(grip - 1 - 3);
  });

  it("Tsakhia “Bankhar” Gantulga: after a first run on HQ that met no rezzed ice, the first encounter comes in the second run and is affected (ruling 7; outdated: CR 6.4.4, 6.9.3a)", () => {
    const start = choose(tsakhiaAsks({ hqIce: ["palisade"] }), "hq");
    const first = runHq(start, []);
    expect(isRezzed(first.s, "palisade-1")).toBe(false);
    expect(first.accessed).toBe(true);
    const second = runHq(first.s, ["palisade-1"]);
    expect(second.damage).toBe(1);
    expect(second.accessed).toBe(true);
  });

  it("Tsakhia “Bankhar” Gantulga: control, when Palisade was encountered in the first run it ends the second (ruling 7; follow-up; CR 6.9.3a)", () => {
    const start = choose(tsakhiaAsks({ hqIce: ["palisade"] }), "hq");
    const first = runHq(start, ["palisade-1"]);
    expect(first.damage).toBe(1);
    const second = runHq(first.s, []);
    expect(second.damage).toBe(0);
    expect(second.accessed).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Underdome Irregulars
// ---------------------------------------------------------------------------

describe("Underdome Irregulars (CR 5.7.1h, 5.7.2a, 9.6.5b)", () => {
  const IRREGULARS = "underdome-irregulars-1";

  /**
   * The Runner's action phase ends with 5 cards in the grip and 1 tag (set;
   * how it was taken is not the point). They ran HQ before Underdome
   * Irregulars was installed, and the Corp did or did not rez Palisade.
   */
  function phaseEnds(iceRezzed: boolean): GameState {
    let s = game({
      hq: ["palisade"],
      grip: ["underdome-irregulars", ...copies("sure-gamble", 5)],
    });
    s = endTurn(corpInstall(s, "palisade-1", { ice: "hq" }));
    s.runner.tags = 1;
    s = playOut(goOn(run(s, "hq"), iceRezzed ? ["palisade-1"] : [])).s;
    expect(isRezzed(s, "palisade-1")).toBe(iceRezzed);
    s = endActionPhase(runnerInstall(toRunnerAction(s), IRREGULARS));
    expect(s.runner.hand).toHaveLength(5);
    return s;
  }

  it("Underdome Irregulars: the 2 cards are drawn before the discard step, where the Runner goes from 7 back to 5 (ruling 1; CR 5.5.4c)", () => {
    let s = pick(phaseEnds(true), "draw");
    expect(s.runner.hand).toHaveLength(7);
    s = walk(s, (x) => x.activeSide === "corp", {
      answer: (x) => optionIds(x)[0],
    });
    expect(s.runner.hand).toHaveLength(5);
    expect(s.runner.discardPile).toHaveLength(2);
  });

  it("Underdome Irregulars: control, removing the tag instead leaves 5 cards and nothing to discard (ruling 1; follow-up)", () => {
    let s = pick(phaseEnds(true), "untag");
    expect(s.runner.tags).toBe(0);
    s = walk(s, (x) => x.activeSide === "corp");
    expect(s.runner.hand).toHaveLength(5);
    expect(s.runner.discardPile).toHaveLength(0);
  });

  it("Underdome Irregulars: it counts ice rezzed earlier in the turn, before it was installed (ruling 2; CR 9.6.5d)", () => {
    const s = phaseEnds(true);
    expect(anyOrder(optionIds(s))).toEqual(anyOrder(["draw", "untag"]));
    expect(zone(pick(s, "draw"), IRREGULARS)).toBe("runner:installed");
    expect(zone(pick(s, "untag"), IRREGULARS)).toBe("runner:installed");
  });

  it("Underdome Irregulars: control, with no ice rezzed that turn it is trashed for nothing (ruling 2; follow-up)", () => {
    const s = phaseEnds(false);
    expect(s.pendingChoice).toBeNull();
    expect(zone(s, IRREGULARS)).toBe("runner:heap");
    expect(s.runner.tags).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Urban Art Vernissage
// ---------------------------------------------------------------------------

describe("Urban Art Vernissage (CR 2.16.3)", () => {
  const VERNISSAGE = "urban-art-vernissage-1";
  const hosted = (s: GameState) => s.cards[VERNISSAGE]!.hostedCredits ?? 0;

  const onIce = (s: GameState, cardId: string, iceId: string) =>
    act(toRunnerAction(s), {
      type: "basic_install",
      cardId,
      destination: { kind: "host_ice", iceId },
    });

  /** The Runner's next turn, up to Vernissage's question or their first action, with their other turn-begin abilities resolved. */
  function turnBegins(s: GameState): GameState {
    s = nextRunnerTurn(s);
    while (asks(s) && !asksFrom(s, VERNISSAGE)) {
      const mine = s.pendingChoice!.options.some((o) =>
        o.label.includes("Urban Art"),
      );
      s = mine ? pickLabel(s, "Urban Art") : pick(s, "trigger");
    }
    return s;
  }

  /** The programs Vernissage offers. */
  const offered = (s: GameState) =>
    ["saci-1", "botulus-1", "mimic-1"].filter((id) =>
      optionIds(s).some((o) => o.includes(id)),
    );

  /** Mimic, Botulus and, with `saci`, Saci are installed, the trojans on ice. */
  function installed(saci: boolean): GameState {
    let s = game({
      hq: ["palisade", "ice-wall"],
      grip: ["urban-art-vernissage", "saci", "botulus", "mimic"],
    });
    s = corpInstall(s, "palisade-1", { ice: "hq" });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s = runnerInstall(runnerInstall(s, VERNISSAGE), "mimic-1");
    s = onIce(s, "botulus-1", "ice-wall-1");
    if (saci) s = onIce(s, "saci-1", "palisade-1");
    return turnBegins(s);
  }

  /** Take Saci back with Vernissage. */
  function takesSaci(s: GameState): void {
    expect(asksFrom(s, VERNISSAGE)).toBe(true);
    expect(offered(s)).toEqual(["saci-1"]);
    s = pick(s, "saci-1");
    expect(zone(s, "saci-1")).toBe("runner:grip");
    expect(hosted(s)).toBe(2);
  }

  it("Urban Art Vernissage: only a trojan that is not also a virus may be taken back: Saci, not Botulus or Mimic (ruling 1)", () => {
    takesSaci(installed(true));
  });

  it("Urban Art Vernissage: control, with only Botulus and Mimic installed nothing can be chosen and no credits are placed (ruling 1; follow-up)", () => {
    const s = installed(false);
    expect(offered(s)).toEqual([]);
    const after = toRunnerAction(asks(s) ? pick(s, "decline") : s);
    expect(hosted(after)).toBe(0);
    expect(zone(after, "botulus-1")).not.toBe("runner:grip");
  });

  /** The trojan was on Palisade; the Corp rezzed Magnet and moved it there. */
  function onMagnet(trojan: "saci" | "botulus"): GameState {
    let s = game({
      hq: ["palisade", "magnet"],
      grip: ["urban-art-vernissage", trojan],
    });
    s = corpInstall(s, "palisade-1", { ice: "rd" });
    s = endTurn(corpInstall(s, "magnet-1", { ice: "hq" }));
    s = onIce(runnerInstall(s, VERNISSAGE), `${trojan}-1`, "palisade-1");
    s = goOn(run(s, "hq"), ["magnet-1"]);
    if (asks(s)) s = goOn(pick(s, `${trojan}-1`));
    expect(s.cards[`${trojan}-1`]!.hostId).toBe("magnet-1");
    return turnBegins(s);
  }

  it("Urban Art Vernissage: Saci on Magnet has lost its abilities but is still a trojan and no virus, so it may be taken back (ruling 2; CR 9.1.9a)", () => {
    takesSaci(onMagnet("saci"));
  });

  it("Urban Art Vernissage: control, Botulus on Magnet is still a virus and may not be taken back (ruling 2; follow-up; CR 9.1.9a)", () => {
    const s = onMagnet("botulus");
    expect(offered(s)).toEqual([]);
    const after = toRunnerAction(asks(s) ? pick(s, "decline") : s);
    expect(after.cards["botulus-1"]!.hostId).toBe("magnet-1");
    expect(hosted(after)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Valentina Ferreira Carvalho
// ---------------------------------------------------------------------------

describe("Valentina Ferreira Carvalho (CR 1.17.1a, 9.3.6f)", () => {
  const VALENTINA = "valentina-ferreira-carvalho-1";

  /** The Runner stole Vanity Project (4 points), has 1 tag (set; how it was taken is not the point), and installs Valentina. */
  function installs(): GameState {
    let s = game({
      hq: ["vanity-project"],
      grip: ["valentina-ferreira-carvalho"],
    });
    s = endTurn(corpInstall(s, "vanity-project-1", "new"));
    s = playOut(goOn(run(s, serverOf(s, "vanity-project-1")))).s;
    expect(getPublicView(s, "runner").self.scorePoints).toBe(4);
    s = toRunnerAction(s);
    s.runner.tags = 1;
    s.runner.credits = 10;
    s = runnerInstall(s, VALENTINA);
    expect(asksFrom(s, VALENTINA)).toBe(true);
    expect(s.runner.credits).toBe(8);
    return s;
  }

  it("Valentina Ferreira Carvalho: removing the tag with the threat ability also gives the credit of the first ability (ruling 1)", () => {
    const s = toRunnerAction(pick(installs(), "untag"));
    expect(s.runner.tags).toBe(0);
    expect(s.runner.credits).toBe(9);
  });

  it("Valentina Ferreira Carvalho: control, taking the 2 credits instead leaves the tag and gives nothing more (ruling 1; follow-up)", () => {
    const s = toRunnerAction(pick(installs(), "credits"));
    expect(s.runner.tags).toBe(1);
    expect(s.runner.credits).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// Word on the Street
// ---------------------------------------------------------------------------

describe("Word on the Street (CR 1.16.10b, 1.16.10c, 9.6.5b, 10.1.1, 10.1.3)", () => {
  const WORD = "word-on-the-street-1";
  const NEWER = "word-on-the-street-2";
  const BAZ = "barry-baz-wong-tri-maf-veteran";
  const AZEF = "azef-protocol-1";
  const KATANA = "neural-katana-1";

  /**
   * On turn 2 the Corp scores Azef Protocol, installed that turn or on turn
   * 1, trashing the rezzed Neural Katana for it; Ob installs and rezzes
   * Palisade, up to Baz's question. The Runner drew Word on the Street on
   * turn 1 after Neural Katana was rezzed, and installs it then if
   * `wordFirst`.
   */
  function scoring(installed: "this turn" | "turn 1", wordFirst = false) {
    let s = game({
      corpIdentity: "ob-superheavy-logistics-extract-export-excel",
      runnerIdentity: BAZ,
      hq: ["azef-protocol", "neural-katana", "audacity", "hedge-fund"],
      rd: ["hedge-fund", "palisade"],
      grip: copies("sure-gamble", 5),
      stack: ["word-on-the-street"],
    });
    s = corpInstall(s, KATANA, { ice: "hq" });
    if (installed === "turn 1") s = corpInstall(s, AZEF, "new");
    s = playOut(goOn(run(endTurn(s), "hq"), [KATANA])).s;
    expect(isRezzed(s, KATANA)).toBe(true);
    for (let i = 0; i < 2; i++) {
      s = act(toRunnerAction(s), { type: "basic_draw" });
    }
    expect(s.runner.hand).toContain(WORD);
    if (wordFirst) s = runnerInstall(toRunnerAction(s), WORD);
    s = toCorpAction(s);
    if (installed === "this turn") s = corpInstall(s, AZEF, "new");
    s = play(s, "audacity-1");
    for (let i = 0; i < 2; i++) if (s.pendingChoice) s = pick(s, AZEF);
    s = advance(s, AZEF);
    s = pick(score(s, AZEF), KATANA);
    expect(zone(s, KATANA)).toBe("corp:archives");
    s = pick(pick(pick(s, "search"), "palisade-1"), "install-dest:hq");
    expect(isRezzed(s, "palisade-1")).toBe(true);
    // The cost is paid and the agenda is not scored yet.
    expect(zone(s, AZEF)).not.toBe("corp:score");
    return s;
  }

  it.skip("Word on the Street: installed with Baz while an agenda installed this turn is being scored, it adds nothing to the cost already paid and stays installed (ruling 1; filed, area 11, CR 1.16.10b: its additional cost is still taken)", () => {
    const before = scoring("this turn");
    expect(before.pendingChoice?.sourceId).toBe(`${BAZ}-1`);
    expect(before.runner.hand).toHaveLength(4);
    const s = pick(before, WORD);
    expect(s.corp.scoreArea).toEqual([AZEF]);
    expect(corpPoints(s)).toBe(2);
    expect(zone(s, WORD)).toBe("runner:installed");
    expect(s.runner.credits).toBe(before.runner.credits - 2);
    // 3 other cards, less Azef Protocol's 2 meat damage, and none drawn.
    expect(s.runner.hand).toHaveLength(1);
  });

  it("Word on the Street: installed that late for an agenda installed on an earlier turn, it is trashed for 4 credits and a card (ruling 1; follow-up)", () => {
    const before = scoring("turn 1");
    expect(before.pendingChoice?.sourceId).toBe(`${BAZ}-1`);
    expect(before.runner.hand).toHaveLength(4);
    const s = pick(before, WORD);
    expect(s.corp.scoreArea).toEqual([AZEF]);
    expect(corpPoints(s)).toBe(2);
    expect(zone(s, WORD)).toBe("runner:heap");
    expect(s.runner.credits).toBe(before.runner.credits - 2 + 4);
    expect(s.runner.deck).toHaveLength(before.runner.deck.length - 1);
    // 3 other cards, less 2 meat damage, plus the card drawn.
    expect(s.runner.hand).toHaveLength(2);
  });

  it.skip("Word on the Street: control, installed before the score began it goes to the Corp's score area as part of the cost, for 1 point in all (ruling 1; follow-up; filed, area 10, CR 8.1.4f: Word on the Street counts as rezzed in the Corp's score area)", () => {
    let s = scoring("this turn", true);
    if (s.pendingChoice) s = pick(s, "decline");
    expect(anyOrder(s.corp.scoreArea)).toEqual(anyOrder([WORD, AZEF]));
    expect(corpPoints(s)).toBe(1);
  });

  /** The Runner installed Word on the Street on turn 1 and has a second copy in the grip; HQ holds 2 Hostile Takeovers. */
  function firstCopy(): GameState {
    const s = game({
      hq: copies("hostile-takeover", 2),
      grip: copies("word-on-the-street", 2),
    });
    return runnerInstall(endTurn(s), WORD);
  }

  /** The Corp scored a Hostile Takeover the turn it was installed, and the Runner then installed the second copy. */
  function secondCopy(): GameState {
    let s = installAndScore(firstCopy(), "hostile-takeover-1");
    expect(anyOrder(s.corp.scoreArea)).toEqual(
      anyOrder([WORD, "hostile-takeover-1"]),
    );
    s = runnerInstall(endTurn(s), NEWER);
    return toRunnerAction(s);
  }

  it.skip("Word on the Street: a copy made into a Corp agenda has no name left to be unique, so a newly installed copy trashes nothing (ruling 2; filed, area 10, CR 10.1.3: the converted copy is trashed to the heap)", () => {
    const s = secondCopy();
    expect(zone(s, NEWER)).toBe("runner:installed");
    expect(zone(s, WORD)).toBe("corp:score");
    expect(corpPoints(s)).toBe(0);
  });

  it.skip("Word on the Street: two copies made into Corp agendas both stay in the score area, at -1 each (ruling 3; filed, area 10, CR 10.1.3: the first converted copy is trashed when the second is installed)", () => {
    const s = installAndScore(secondCopy(), "hostile-takeover-2");
    expect(anyOrder(s.corp.scoreArea)).toEqual(
      anyOrder([WORD, NEWER, "hostile-takeover-1", "hostile-takeover-2"]),
    );
    expect(corpPoints(s)).toBe(0);
  });

  it("Word on the Street: control, a second copy the Runner installs trashes the first (rulings 2, 3; follow-up)", () => {
    const s = toRunnerAction(runnerInstall(firstCopy(), NEWER));
    expect(zone(s, NEWER)).toBe("runner:installed");
    expect(zone(s, WORD)).toBe("runner:heap");
  });
});
