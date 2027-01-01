/**
 * Official rulings on assets, TL-rulings-3c batch asset-1 (CR audit tool
 * 1.14).
 *
 * Each it() names a card, states what happens in plain words, and ends with
 * the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the only things set
 * directly are the players' credit pools (how they came about is not what a
 * test is about) and which cards start in HQ, R&D and the grip. The expected
 * values come from the printed text and the CR (v26.03), not from the engine.
 *
 * No test: PAD Factory (ruling 2) and Raman Rai (ruling 2) are about what a
 * player must say about deck building, which no game move depends on.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { RunOutcome } from "../../src/state/types/events.js";
import { setRng } from "../../src/state/rng.js";
import { expectStateDelta, snapshot } from "../effects/kind-coverage.js";
import { anyOrder } from "../helpers/choices.js";
import {
  act,
  advance,
  corpInstall,
  newGame,
  play,
  rez,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
  payFromCards,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { accessFromHq, setZone } from "../helpers/setup.js";
import { engineIdView } from "../helpers/seatView.js";
import { walk } from "../helpers/walk.js";
import {
  atCorpAction,
  atRunnerAction,
  drive,
  must,
  optionIds,
  paidAbility,
  pick,
} from "./rulings-helpers.js";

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

/** Two identities with no ability at all. */
const PLAIN_CORP = "the-syndicate-profit-over-principle";
const PLAIN_RUNNER = "the-catalyst-convention-breaker";

const GAIN: Action = { type: "basic_gain_credit" };
const PASS: Action = { type: "pass_window" };

const copies = (n: number, id: string) => Array<string>(n).fill(id);

/** `newGame`'s ids for the cards dealt: `<defId>-<n>`. */
function dealtIds(defIds: readonly string[]): string[] {
  const count: Record<string, number> = {};
  return defIds.map((id) => `${id}-${(count[id] = (count[id] ?? 0) + 1)}`);
}

/**
 * A new game at the Corp's first action with exactly `hq` in HQ and `grip`
 * in the grip, `rd` on top of R&D over Ice Walls, and credits enough for the
 * Corp's costs.
 */
function game(cards: Deal): GameState {
  const s = newGame({
    corpIdentity: PLAIN_CORP,
    runnerIdentity: PLAIN_RUNNER,
    ...cards,
    // The first card is the turn's mandatory draw, not kept in HQ below.
    rd: ["marked-accounts", ...(cards.rd ?? []), ...copies(12, "ice-wall")],
    stack: [...(cards.stack ?? []), ...copies(10, "sure-gamble")],
  });
  setZone(s, "corp:hq", dealtIds(cards.hq ?? []));
  setZone(s, "runner:grip", dealtIds(cards.grip ?? []));
  s.corp.credits = 20;
  return s;
}

const zone = (s: GameState, id: string) => s.cards[id]!.zone;
const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;
const recurring = (s: GameState, id: string) =>
  s.cards[id]!.recurringCredits ?? 0;
/** Bad publicity is absent until the Corp first takes some. */
const badPublicity = (s: GameState) => s.corp.badPublicity ?? 0;
const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });
const isListed = (s: GameState, match: (a: Action) => boolean) =>
  legalActions(s).some(match);

/** Install a card in a new remote server and rez it. */
const rezzed = (s: GameState, id: string) => rez(corpInstall(s, id, "new"), id);

/** Take one action exactly, with no passing for a player who can only pass. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
}

/** Use a card's paid ability; the named one when it has several. */
function use(s: GameState, cardId: string, abilityId?: string): GameState {
  const action = legalActions(s).find(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === cardId &&
      (abilityId === undefined || a.abilityId === abilityId),
  );
  if (!action) throw new Error(`${cardId} has no ability at ${s.timingKey}`);
  return take(s, action);
}

/** `actions` one after the other, each at the Corp's next action. */
const actions = (s: GameState, ...list: Action[]) =>
  list.reduce((x, a) => act(toCorpAction(x), a), s);

const plays = (cardId: string): Action => ({ type: "play_operation", cardId });

/** Both players finish their turns: the Corp's next turn begins, to the first choice or the first action. */
function corpTurnBegins(s: GameState): GameState {
  if (s.activeSide === "corp") s = toRunnerAction(s);
  while (s.runner.clicks > 0) s = act(s, GAIN);
  return drive(s, atCorpAction);
}

/**
 * The next Corp turn begins and `title`'s ability is the one resolving: any
 * order choice is answered with it, and a bare "continue" is taken.
 */
function abilityAtTurnBegin(s: GameState, title: string): GameState {
  s = corpTurnBegins(s);
  for (let i = 0; i < 5 && s.pendingChoice; i++) {
    const { options, sourceId } = s.pendingChoice;
    if (sourceId && s.cards[sourceId]!.title === title) return s;
    const next =
      options.find((o) => o.id.startsWith("trigger:") && o.label === title) ??
      options.find((o) => o.id === "continue");
    if (!next) break;
    s = drive(choose(s, next.id), atCorpAction);
  }
  throw new Error(
    `${title} did not resolve at ${s.timingKey}: ${optionIdsOrNone(s)}`,
  );
}

const optionIdsOrNone = (s: GameState) =>
  s.pendingChoice ? optionIds(s).join(", ") : "no choice";

/** The Corp's next action after a turn start with nothing to decide. */
function nextCorpTurn(s: GameState): GameState {
  s = corpTurnBegins(s);
  return walk(s, atCorpAction, { answer: () => "continue" });
}

/** Finish the run, leaving each card accessed; how it ended and what was accessed. */
function finishRun(s: GameState) {
  const outcomes: RunOutcome[] = [];
  const accessed: string[] = [];
  for (let i = 0; i < 60 && !atRunnerAction(s) && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next = (
      [
        "continue_run",
        "access_card",
        "finish_access",
        "finish_breach",
        "pass_window",
      ] as const
    )
      .map((t) => legal.find((a) => a.type === t))
      .find(Boolean);
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    if (next.type === "access_card") accessed.push(next.cardId);
    const r = applyAction(s, next);
    if (!r.ok) throw new Error(`${next.type}: ${r.error}`);
    for (const e of r.events)
      if (e.kind === "end_run") outcomes.push(e.outcome);
    s = r.state;
  }
  return { state: s, outcomes, accessed };
}

/** Pass until `cardId`'s ability can be used, and use it. */
function passAndUse(s: GameState, cardId: string): GameState {
  for (let i = 0; i < 6 && !paidAbility(s, cardId); i++) s = take(s, PASS);
  return use(s, cardId);
}

/** The remote servers the Runner sees. */
const remotes = (s: GameState) =>
  getPublicView(s, "runner")
    .servers.map((x) => x.id)
    .filter((id) => id.startsWith("remote"));

// ---------------------------------------------------------------------------
// Deck building facts that end with the start of the game
// ---------------------------------------------------------------------------

describe("Deck requirements are not checked again during a game (CR 2.14.3, 3.1.2)", () => {
  it("Mumba Temple: when Spin Doctor leaves the game, it stays rezzed and its 2 recurring credits still refill and pay rez costs (ruling 4)", () => {
    let s = game({
      hq: ["mumba-temple", "spin-doctor", "pad-campaign", "pad-campaign"],
    });
    s = rezzed(s, "mumba-temple-1");
    s = use(rezzed(s, "spin-doctor-1"), "spin-doctor-1");
    if (s.pendingChoice) s = choose(s, "choose-cards-done");
    expect(zone(s, "spin-doctor-1")).toBe("removed-from-game");
    expect(s.cards["mumba-temple-1"]!.rezzed).toBe(true);
    expect(recurring(s, "mumba-temple-1")).toBe(2);
    // PAD Campaign's rez cost of 2 is paid with them.
    const { credits } = s.corp;
    s = payFromCards(rezzed(s, "pad-campaign-1"));
    expect(recurring(s, "mumba-temple-1")).toBe(0);
    expect(s.corp.credits).toBe(credits);
    s = nextCorpTurn(s);
    expect(s.cards["mumba-temple-1"]!.rezzed).toBe(true);
    expect(recurring(s, "mumba-temple-1")).toBe(2);
    const next = s.corp.credits;
    s = payFromCards(rezzed(s, "pad-campaign-2"));
    expect(s.cards["pad-campaign-2"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(next);
    expect(s.done).toBe(false);
  });

  it("Mumba Temple: likewise The Professor's programs stay installed, work and can be installed after Cerebral Static blanks the identity (ruling 4)", () => {
    let s = game({
      runnerIdentity: "the-professor-keeper-of-knowledge",
      hq: ["cerebral-static", "ice-wall"],
      grip: ["corroder", "paperclip"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = runnerInstall(toRunnerAction(s), "corroder-1");
    s = nextCorpTurn(s);
    s = toRunnerAction(play(s, "cerebral-static-1"));
    expect(zone(s, "corroder-1")).toBe("runner:installed");
    s.runner.credits = 10;
    s = runnerInstall(s, "paperclip-1");
    expect(s.runner.credits).toBe(6);
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["corroder-1", "paperclip-1"]),
    );
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = walk(s, (x) =>
      isListed(
        x,
        (a) => a.type === "break_subroutine" && a.breakerId === "corroder-1",
      ),
    );
    expect(s.run!.phase).toBe("encounter_ice");
  });

  it("Museum of History: with 50 cards at first and 49 after Spin Doctor leaves the game, it still shuffles a card from Archives into R&D as the turn begins (ruling 3)", () => {
    let s = game({
      hq: ["museum-of-history", "spin-doctor", "hedge-fund"],
      rd: copies(30, "ice-wall"),
    });
    /** The Corp's cards still in the game. */
    const inGame = (x: GameState) =>
      [...x.corp.deck, ...x.corp.hand, ...x.corp.discardPile].length +
      ["museum-of-history-1", "spin-doctor-1"].filter(
        (id) =>
          ![
            "corp:hq",
            "corp:rd",
            "corp:archives",
            "removed-from-game",
          ].includes(zone(x, id)),
      ).length;
    // R&D (a starting zone) cut so the deck is 50 cards.
    setZone(s, "corp:rd", s.corp.deck.slice(0, 47));
    expect(inGame(s)).toBe(50);
    s = rezzed(s, "museum-of-history-1");
    s = use(rezzed(s, "spin-doctor-1"), "spin-doctor-1");
    if (s.pendingChoice) s = choose(s, "choose-cards-done");
    expect(zone(s, "spin-doctor-1")).toBe("removed-from-game");
    expect(inGame(s)).toBe(49);
    s = abilityAtTurnBegin(play(s, "hedge-fund-1"), "Museum of History");
    expect(s.pendingChoice!.chooser).toBe("corp");
    expect(zone(s, "hedge-fund-1")).toBe("corp:archives");
    s = choose(s, "accept");
    if (s.pendingChoice) s = pick(s, "hedge-fund-1");
    expect(zone(s, "hedge-fund-1")).toBe("corp:rd");
    s = drive(s, atCorpAction);
    expect(s.cards["museum-of-history-1"]!.rezzed).toBe(true);
    expect(s.corp.clicks).toBe(3);
    expect(s.done).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Mumbad City Hall
// ---------------------------------------------------------------------------

describe("Mumbad City Hall (CR 8.7.2b, 8.7.2e, 8.7.3, 1.2.4)", () => {
  const HALL = "mumbad-city-hall-1";

  /** Mumbad City Hall is rezzed, R&D is dealt `rd` on top, and the Corp has 2 clicks and `credits`. */
  function hall(rd: string[], credits: number): GameState {
    const s = toCorpAction(
      rezzed(game({ hq: ["mumbad-city-hall"], rd }), "mumbad-city-hall-1"),
    );
    s.corp.credits = credits; // the brief's pool
    expect(s.corp.clicks).toBe(2);
    return s;
  }

  it("Mumbad City Hall: the Corp may find nothing though R&D holds an alliance card they could install; the click is spent and R&D is only shuffled (ruling 3; outdated, see docs/cr-removed-rules.md)", () => {
    const s = hall(["jeeves-model-bioroids", "consulting-visit"], 0);
    const deck = [...s.corp.deck];
    setRng(() => 0); // any order but the present one
    let after = use(s, HALL);
    expect(optionIds(after)).toContain("choose-card:jeeves-model-bioroids-1");
    after = choose(after, "choose-cards-done");
    expect(after.pendingChoice).toBeNull();
    expect(after.corp.clicks).toBe(1);
    expect(after.corp.credits).toBe(0);
    expect(after.corp.hand).toEqual(s.corp.hand);
    expect(remotes(after)).toEqual(remotes(s));
    expect(anyOrder(after.corp.deck)).toEqual(anyOrder(deck));
    expect(after.corp.deck).not.toEqual(deck);
  });

  it("Mumbad City Hall: it may be used with R&D empty; the click is spent, nothing is found and the game goes on (ruling 3; outdated, see docs/cr-removed-rules.md)", () => {
    let s = hall([], 0);
    setZone(s, "corp:rd", []); // a starting zone: no cards left
    s = use(s, HALL);
    if (s.pendingChoice) {
      expect(optionIds(s)).toEqual(["choose-cards-done"]);
      s = choose(s, "choose-cards-done");
    }
    s = toCorpAction(s);
    expect(s.corp.clicks).toBe(1);
    expect(s.corp.hand).toEqual([]);
    expect(s.corp.deck).toEqual([]);
    expect(s.done).toBe(false);
  });

  it("Mumbad City Hall: with 0 credits, Consulting Visit cannot be found, since it could not be played (ruling 3; outdated, see docs/cr-removed-rules.md; CR 8.7.2b)", () => {
    let s = use(hall(["consulting-visit"], 0), HALL);
    expect(s.corp.clicks).toBe(1);
    if (s.pendingChoice) {
      expect(optionIds(s)).toEqual(["choose-cards-done"]);
      s = choose(s, "choose-cards-done");
    }
    expect(zone(s, "consulting-visit-1")).toBe("corp:rd");
  });

  it("Mumbad City Hall: control, with the credits and clicks for it Consulting Visit is found and played, all costs paid (ruling 3; outdated, see docs/cr-removed-rules.md; CR 8.6.1)", () => {
    let s = nextCorpTurn(hall(["ice-wall", "consulting-visit"], 20));
    s.corp.credits = 20;
    s = choose(use(s, HALL), "choose-card:consulting-visit-1");
    // Its additional [click] may be declined (CR 1.16.4c).
    expect(optionIds(s)).toEqual(["play-found:consulting-visit-1", "decline"]);
    s = choose(s, "play-found:consulting-visit-1");
    // City Hall's click, then the play cost of 2 and the extra click.
    expect(s.corp.clicks).toBe(1);
    expect(s.corp.credits).toBe(18);
    expect(zone(s, "consulting-visit-1")).not.toBe("corp:hq");
    // Consulting Visit's own search is open.
    expect(s.pendingChoice?.sourceId).toBe("consulting-visit-1");
  });
});

// ---------------------------------------------------------------------------
// Nightmare Archive
// ---------------------------------------------------------------------------

describe("Nightmare Archive (CR 1.16.11b, 9.9.5, 9.11.3, 9.11.4f, 9.6.5a, 10.3.5)", () => {
  const ARCHIVE = "nightmare-archive-1";

  /** The Runner has Caldera and accessed Nightmare Archive in HQ, not adding it to their score area. */
  function damageAhead(): GameState {
    let s = game({
      hq: ["nightmare-archive"],
      grip: ["caldera", "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(s);
    s.runner.credits = 10;
    s = runnerInstall(s, "caldera-1");
    s = accessFromHq(startRun(s, "hq", "breach", null), ARCHIVE);
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["score-neg1", "damage-rfg"]),
    );
    return pick(s, "damage-rfg");
  }

  it("Nightmare Archive: Caldera may prevent its core damage for 3 credits, and it is still removed from the game (ruling 1)", () => {
    const s = damageAhead();
    const before = snapshot(s);
    let after = use(s, "caldera-1");
    if (isListed(after, (a) => a.type === "accept_damage")) {
      after = must(after, { type: "accept_damage" });
    }
    after = drive(after, atRunnerAction);
    expectStateDelta(before, after, { "runner.credits": -3 });
    expect(after.runner.hand).toHaveLength(2);
    expect(after.runner.coreDamage).toBe(0);
    expect(after.runner.maxHandSize).toBe(5);
    expect(after.runner.scoreArea).toEqual([]);
    expect(zone(after, ARCHIVE)).toBe("removed-from-game");
  });

  it("Nightmare Archive: control, without Caldera the core damage trashes a card and lowers the maximum hand size, and it is removed from the game (ruling 1)", () => {
    const s = drive(
      must(damageAhead(), { type: "accept_damage" }),
      atRunnerAction,
    );
    expect(s.runner.credits).toBe(7);
    expect(s.runner.hand).toHaveLength(1);
    expect(s.runner.discardPile).toHaveLength(1);
    expect(s.runner.coreDamage).toBe(1);
    expect(s.runner.maxHandSize).toBe(4);
    expect(zone(s, ARCHIVE)).toBe("removed-from-game");
  });

  const ESA = "esa-afontov-eco-insurrectionist";

  it.skip("Nightmare Archive: it is out of the game before Esâ Afontov's ability can be used, so it cannot be trashed for that sabotage (ruling 2; filed, area 10, CR 9.11.3: Esâ Afontov's ability resolves before the card is removed)", () => {
    let s = game({
      runnerIdentity: ESA,
      hq: ["nightmare-archive", "hedge-fund"],
      grip: copies(3, "sure-gamble"),
    });
    s = accessFromHq(startRun(s, "hq", "breach", null), ARCHIVE);
    s = pick(s, "damage-rfg");
    if (isListed(s, (a) => a.type === "accept_damage")) {
      s = must(s, { type: "accept_damage" });
    }
    s = drive(s, atRunnerAction);
    expect(s.pendingChoice?.sourceId).toBe(`${ESA}-1`);
    expect(zone(s, ARCHIVE)).toBe("removed-from-game");
    s = choose(s, "draw-sabotage");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(optionIds(s).some((o) => o.includes("hedge-fund-1"))).toBe(true);
    expect(optionIds(s).some((o) => o.includes(ARCHIVE))).toBe(false);
  });

  it("Nightmare Archive: control, still in HQ when the core damage comes from Stimhack, it may be trashed for the sabotage (ruling 2)", () => {
    let s = game({
      runnerIdentity: ESA,
      hq: ["nightmare-archive", "hedge-fund"],
      grip: ["stimhack", ...copies(3, "sure-gamble")],
    });
    s = act(toRunnerAction(s), {
      type: "play_event",
      cardId: "stimhack-1",
      serverId: "rd",
    });
    s = drive(s, atRunnerAction);
    expect(s.runner.coreDamage).toBe(1);
    s = choose(s, "draw-sabotage");
    expect(s.pendingChoice!.chooser).toBe("corp");
    s = pick(s, ARCHIVE);
    s = pick(s, "hedge-fund-1");
    expect(zone(s, ARCHIVE)).toBe("corp:archives");
  });
});

// ---------------------------------------------------------------------------
// Phật Gioan Baotixita
// ---------------------------------------------------------------------------

describe("Phật Gioan Baotixita (CR 9.6.9, 9.6.9c, 9.12.2b)", () => {
  const PHAT = "phat-gioan-baotixita-1";
  const HT = "hostile-takeover-1";

  /** Run on the server that holds the agenda, and steal it. */
  function steals(s: GameState, agendaId: string): GameState {
    const steal: Action = { type: "steal_agenda", cardId: agendaId };
    s = act(s, { type: "basic_run", serverId: serverOf(s, agendaId) });
    s = drive(s, (x) => isListed(x, (a) => a.type === "steal_agenda"));
    return drive(must(s, steal), atRunnerAction);
  }

  /** On turn 2 the Runner stole Hostile Takeover with 2 counters on Phật Gioan and 5 cards in the grip. */
  function stolen(): GameState {
    let s = game({
      hq: ["phat-gioan-baotixita", "hostile-takeover"],
      grip: copies(5, "sure-gamble"),
    });
    s = rezzed(s, PHAT);
    s = corpInstall(s, HT, "new");
    s = toRunnerAction(nextCorpTurn(s));
    expect(power(s, PHAT)).toBe(2);
    expect(s.runner.hand).toHaveLength(5);
    s = steals(s, HT);
    expect(s.runner.scoreArea).toEqual([HT]);
    expect(s.pendingChoice!.sourceId).toBe(PHAT);
    return s;
  }

  it("Phật Gioan Baotixita: the Corp may keep the counters but not decline the ability, so 1 net damage is done (ruling 1)", () => {
    let s = stolen();
    expect(s.pendingChoice!.chooser).toBe("corp");
    // Only how many counters to remove: no option to do nothing.
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["remove-0", "remove-1", "remove-2"]),
    );
    s = drive(choose(s, "remove-0"), atRunnerAction);
    expect(s.runner.hand).toHaveLength(4);
    expect(power(s, PHAT)).toBe(2);
  });

  it("Phật Gioan Baotixita: control, removing both counters does 3 net damage (ruling 1)", () => {
    const s = drive(choose(stolen(), "remove-2"), atRunnerAction);
    expect(s.runner.hand).toHaveLength(2);
    expect(power(s, PHAT)).toBe(0);
  });

  /** Two Hostile Takeovers installed, 5 cards in the grip. */
  function twoAgendas(): GameState {
    let s = game({
      hq: ["hostile-takeover", "hostile-takeover", "phat-gioan-baotixita"],
      grip: copies(5, "sure-gamble"),
    });
    s = corpInstall(s, HT, "new");
    s = corpInstall(s, "hostile-takeover-2", "new");
    return corpInstall(s, PHAT, "new");
  }

  /** Resolve Phật Gioan's ability with no counters to remove, and any other pending one. */
  function resolveAll(s: GameState, stop: (s: GameState) => boolean) {
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      s = drive(choose(s, optionIds(s)[0]!), stop);
    }
    return s;
  }

  it("Phật Gioan Baotixita: with no counters it does 1 net damage when the turn's first agenda is stolen, and nothing for the second (ruling 2)", () => {
    let s = toRunnerAction(twoAgendas());
    // Rezzed in the Runner's turn, so it has had no discard phase to load in.
    s = toRunnerAction(rez(act(s, GAIN), PHAT));
    expect(power(s, PHAT)).toBe(0);
    s = resolveAll(steals(s, HT), atRunnerAction);
    expect(s.runner.scoreArea).toEqual([HT]);
    expect(s.runner.hand).toHaveLength(4);
    s = resolveAll(steals(s, "hostile-takeover-2"), atRunnerAction);
    expect(s.runner.scoreArea).toHaveLength(2);
    expect(s.runner.hand).toHaveLength(4);
  });

  it("Phật Gioan Baotixita: with no counters it does 1 net damage when the turn's first agenda is scored, and nothing for the second (ruling 2)", () => {
    let s = nextCorpTurn(twoAgendas());
    for (const id of [HT, HT, "hostile-takeover-2"]) s = advance(s, id);
    s = nextCorpTurn(s);
    s = rez(advance(s, "hostile-takeover-2"), PHAT);
    expect(power(s, PHAT)).toBe(0);
    s = resolveAll(score(s, HT), atCorpAction);
    expect(s.corp.scoreArea).toEqual([HT]);
    expect(s.runner.hand).toHaveLength(4);
    s = resolveAll(
      score(act(toCorpAction(s), GAIN), "hostile-takeover-2"),
      atCorpAction,
    );
    expect(s.corp.scoreArea).toHaveLength(2);
    expect(s.runner.hand).toHaveLength(4);
  });
});

// ---------------------------------------------------------------------------
// Plutus
// ---------------------------------------------------------------------------

describe("Plutus (CR 8.6.6d, 5.2.6e, 8.6.2, 1.16.10, 4.4.6b, 1.21.6)", () => {
  /** Rez Plutus, revealing and trashing the three named HQ cards. */
  function rezPlutus(s: GameState, ...trash: [string, string, string]) {
    s = choose(rez(s, "plutus-1"), "trash-hq-3");
    for (const id of trash) s = choose(s, `choose-card:${id}`);
    expect(s.cards["plutus-1"]!.rezzed).toBe(true);
    return s;
  }

  /**
   * Turn 3 begins with Plutus's ability open. Archives holds Hedge Fund and a
   * facedown Hostile Takeover (discarded to hand size on turn 1), Regenesis
   * has 2 counters, and Beanstalk Royalties is in HQ.
   */
  function regenesisTurn(): GameState {
    let s = game({
      hq: [
        "plutus",
        "regenesis",
        "hedge-fund",
        "beanstalk-royalties",
        ...copies(4, "ice-wall"),
        "hostile-takeover",
      ],
    });
    s = corpInstall(s, "plutus-1", "new");
    s = corpInstall(s, "regenesis-1", "new");
    s = nextCorpTurn(play(s, "hedge-fund-1"));
    expect(zone(s, "hostile-takeover-1")).toBe("corp:archives");
    expect(s.cards["hostile-takeover-1"]!.faceup).toBe(false);
    s = advance(advance(s, "regenesis-1"), "regenesis-1");
    s = rezPlutus(s, "ice-wall-1", "ice-wall-2", "ice-wall-3");
    return abilityAtTurnBegin(s, "Plutus");
  }

  /** Hedge Fund played with Plutus, at the first action. */
  function hedgePlayed(): GameState {
    let s = regenesisTurn();
    const { credits } = s.corp;
    s = choose(s, "hedge-fund-1");
    // The facedown card in Archives may still ask for a "continue".
    s = walk(s, atCorpAction, { answer: () => "continue" });
    expect(s.corp.credits).toBe(credits + 4);
    expect(zone(s, "hedge-fund-1")).toBe("removed-from-game");
    return advance(s, "regenesis-1");
  }

  it("Plutus: the operation it plays goes from the play area out of the game, not to Archives, so Regenesis can still add the facedown agenda (ruling 1)", () => {
    let s = score(hedgePlayed(), "regenesis-1");
    expect(s.pendingChoice?.sourceId).toBe("regenesis-1");
    s = choose(s, "regenesis:hostile-takeover-1");
    expect(anyOrder(s.corp.scoreArea)).toEqual(
      anyOrder(["regenesis-1", "hostile-takeover-1"]),
    );
  });

  it("Plutus: control, Beanstalk Royalties played from HQ goes to Archives, and Regenesis adds nothing (ruling 1)", () => {
    let s = play(hedgePlayed(), "beanstalk-royalties-1");
    expect(zone(s, "beanstalk-royalties-1")).toBe("corp:archives");
    s = score(s, "regenesis-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.scoreArea).toEqual(["regenesis-1"]);
    expect(zone(s, "hostile-takeover-1")).toBe("corp:archives");
  });

  const FIVE = [
    "plutus",
    "hedge-fund",
    "blue-level-clearance",
    "ice-wall",
    "hedge-fund",
  ];

  /** Plutus rezzed on turn 1; Hedge Fund, Blue Level Clearance and Ice Wall are the cards trashed. */
  const plutusReady = () =>
    rezPlutus(
      corpInstall(game({ hq: FIVE }), "plutus-1", "new"),
      "hedge-fund-1",
      "blue-level-clearance-1",
      "ice-wall-1",
    );

  it("Plutus asks how its additional cost is paid, then for the 3 cards from HQ, and only then is it rezzed with them in Archives (CR 1.16.10b, 8.1.2e)", () => {
    let s = rez(corpInstall(game({ hq: FIVE }), "plutus-1", "new"), "plutus-1");
    const before = snapshot(s);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options.map((o) => o.label)).toEqual([
      "Reveal and trash 3 cards from HQ",
    ]);
    s = choose(s, "trash-hq-3");
    const PICKS = ["hedge-fund-1", "blue-level-clearance-1", "ice-wall-1"];
    for (const [n, id] of PICKS.entries()) {
      // Nothing is paid until the last card is chosen.
      expect(s.corp.hand).toEqual(before.corp.hand);
      expect(s.corp.credits).toBe(before.corp.credits);
      expect(s.cards["plutus-1"]!.rezzed).toBe(false);
      expect(s.pendingChoice!.prompt).toBe(
        `Choose a card to reveal and trash from HQ (${n + 1} of 3).`,
      );
      s = choose(s, `choose-card:${id}`);
    }
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["plutus-1"]!.rezzed).toBe(true);
    for (const id of PICKS) {
      expect(zone(s, id)).toBe("corp:archives");
      expect(s.cards[id]!.faceup).toBe(true);
    }
    expect(s.corp.hand).toHaveLength(before.corp.hand.length - 3);
  });

  it("Plutus: Hedge Fund played from Archives as the turn begins costs its 5 credits but no click (ruling 2)", () => {
    const s = abilityAtTurnBegin(plutusReady(), "Plutus");
    const { credits } = s.corp;
    const after = drive(choose(s, "hedge-fund-1"), atCorpAction);
    expect(after.corp.credits).toBe(credits - 5 + 9);
    expect(after.corp.clicks).toBe(3);
    expect(zone(after, "hedge-fund-1")).toBe("removed-from-game");
  });

  it("Plutus: Blue Level Clearance played from Archives still costs its extra click, so the Corp starts the action phase with 2 clicks (ruling 2; CR 1.16.10)", () => {
    const s = abilityAtTurnBegin(plutusReady(), "Plutus");
    const { credits, hand } = s.corp;
    const after = drive(choose(s, "blue-level-clearance-1"), atCorpAction);
    expect(after.corp.credits).toBe(credits - 2 + 5);
    // Its 2 cards and the mandatory draw.
    expect(after.corp.hand).toHaveLength(hand.length + 2 + 1);
    expect(after.corp.clicks).toBe(2);
    expect(zone(after, "blue-level-clearance-1")).toBe("removed-from-game");
  });

  it("Plutus: control, Hedge Fund played from HQ with the basic action spends a click (ruling 2)", () => {
    const s = game({ hq: ["hedge-fund"] });
    const before = snapshot(s);
    expectStateDelta(before, play(s, "hedge-fund-1"), {
      "corp.credits": 4,
      "corp.clicks": -1,
    });
  });

  /** What the Runner sees of Archives. */
  const seen = (s: GameState) =>
    engineIdView(s, "runner").opponent.discardPileFaceup;

  it("Plutus: the 3 HQ cards trashed to rez it are faceup in Archives, where the Runner sees them (ruling 3)", () => {
    const s = plutusReady();
    const trashed = ["hedge-fund-1", "blue-level-clearance-1", "ice-wall-1"];
    expect(anyOrder(s.corp.discardPile)).toEqual(anyOrder(trashed));
    for (const id of trashed) expect(s.cards[id]!.faceup).toBe(true);
    expect(anyOrder(seen(s))).toEqual(anyOrder(trashed));
  });

  it("Plutus: control, a card discarded to hand size is facedown in Archives, and the Runner does not see which it is (ruling 3)", () => {
    const s = toRunnerAction(
      game({ hq: [...copies(5, "ice-wall"), "hedge-fund"] }),
    );
    expect(s.corp.discardPile).toEqual(["hedge-fund-1"]);
    expect(s.cards["hedge-fund-1"]!.faceup).toBe(false);
    expect(seen(s)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Political Dealings
// ---------------------------------------------------------------------------

describe("Political Dealings (CR 1.8.5, 8.4.2)", () => {
  it("Political Dealings: an agenda Fast Track adds to HQ is not drawn, so there is no offer to install it (ruling 3)", () => {
    let s = game({
      hq: ["political-dealings", "fast-track"],
      rd: ["hostile-takeover"],
    });
    s = play(rezzed(s, "political-dealings-1"), "fast-track-1");
    s = pick(s, "hostile-takeover-1");
    expect(zone(s, "hostile-takeover-1")).toBe("corp:hq");
    expect(s.pendingChoice).toBeNull();
    s = toCorpAction(s);
    expect(s.corp.hand).toEqual(["hostile-takeover-1"]);
    expect(s.corp.clicks).toBe(1);
  });

  it("Political Dealings: control, the same agenda drawn with the basic action may be revealed and installed (ruling 3)", () => {
    let s = game({ hq: ["political-dealings"], rd: ["hostile-takeover"] });
    s = act(toCorpAction(rezzed(s, "political-dealings-1")), {
      type: "basic_draw",
    });
    expect(s.pendingChoice?.sourceId).toBe("political-dealings-1");
    s = choose(choose(s, "pd:install"), "install-dest:__new_remote__");
    expect(s.corp.hand).toEqual([]);
    expect(serverOf(s, "hostile-takeover-1")).toMatch(/^remote/);
  });
});

// ---------------------------------------------------------------------------
// Spin Doctor
// ---------------------------------------------------------------------------

describe("Spin Doctor: a remote server that loses its last card during a run (CR 4.6.8e, 8.5.8, 10.3.1h)", () => {
  const SPIN = "spin-doctor-1";
  const SMC = "self-modifying-code-1";

  /**
   * The Runner has Self-modifying Code, and after Overclock's cost 1 credit,
   * and is running the server that holds only Spin Doctor.
   */
  function overclocked(): GameState {
    let s = game({
      hq: ["spin-doctor"],
      grip: ["self-modifying-code", "overclock"],
      stack: ["corroder"],
    });
    s = rezzed(s, SPIN);
    const serverId = serverOf(s, SPIN);
    s = toRunnerAction(runnerInstall(toRunnerAction(s), SMC));
    s.runner.credits = 2;
    s = must(s, { type: "play_event", cardId: "overclock-1", serverId });
    expect(s.runner.credits).toBe(1);
    return s;
  }

  /** The Corp removes Spin Doctor in the run's first window, and passes. */
  function spinLeaves(s: GameState): GameState {
    const window = s.timingKey;
    s = passAndUse(s, SPIN);
    expect(s.timingKey).toBe(window);
    expect(zone(s, SPIN)).toBe("removed-from-game");
    expect(remotes(s)).toEqual([]);
    s = take(s, PASS);
    expect(s.timingKey).toBe(window);
    expect(s.run).not.toBeNull();
    return s;
  }

  /** Both players pass the window open now. */
  function windowCloses(s: GameState): GameState {
    const window = s.timingKey;
    for (let i = 0; i < 2 && s.run && s.timingKey === window; i++) {
      s = take(s, PASS);
    }
    return s;
  }

  it("Spin Doctor: its server is gone at once but the run is not, so in the same window the Runner may pay for Self-modifying Code from Overclock (ruling 4; outdated: CR 4.6.8e)", () => {
    const s = payFromCards(use(spinLeaves(overclocked()), SMC));
    // The 2 credits came from Overclock: the 1 in the pool is still there.
    expect(s.runner.credits).toBe(1);
    expect(zone(s, SMC)).toBe("runner:heap");
    expect(s.pendingChoice!.sourceId).toBe(SMC);
    const { state, outcomes, accessed } = finishRun(choose(s, "find-nothing"));
    expect(outcomes).toEqual(["neither"]);
    expect(accessed).toEqual([]);
    expect(state.run ?? null).toBeNull();
  });

  it("Spin Doctor: in that window Self-modifying Code installs Corroder with 2 more of Overclock's credits (ruling 4; outdated: CR 4.6.8e, CR 1.10.3c)", () => {
    let s = payFromCards(use(spinLeaves(overclocked()), SMC));
    s = payFromCards(pick(s, "corroder-1"));
    expect(zone(s, "corroder-1")).toBe("runner:installed");
    expect(s.runner.credits).toBe(1);
  });

  it("Spin Doctor: control, when the Runner passes instead, the run ends with no access and Overclock can no longer pay for Self-modifying Code (ruling 4; outdated: CR 4.6.8e)", () => {
    const s = spinLeaves(overclocked());
    expect(paidAbility(s, SMC)).toBeDefined();
    const { state, outcomes, accessed } = finishRun(s);
    expect(outcomes).toEqual(["neither"]);
    expect(accessed).toEqual([]);
    expect(zone(state, "overclock-1")).toBe("runner:heap");
    expect(zone(state, SMC)).toBe("runner:installed");
    // With 1 credit in the pool, its cost of 2 cannot be paid.
    expect(state.runner.credits).toBe(1);
    expect(paidAbility(state, SMC)).toBeUndefined();
  });

  it.skip("Spin Doctor: the run ends as soon as that window closes (ruling 4; outdated: CR 4.6.8e; filed, area 11, CR 4.6.8e: the run goes on through the later windows of the movement phase)", () => {
    const s = windowCloses(spinLeaves(overclocked()));
    expect(s.run ?? null).toBeNull();
  });

  const HANNAH = "hannah-wheels-pilintra-1";

  /** Hannah's run on the server that holds only a rezzed Spin Doctor. */
  function hannahRuns(): GameState {
    let s = game({ hq: ["spin-doctor"], grip: ["hannah-wheels-pilintra"] });
    s = rezzed(s, SPIN);
    s = toRunnerAction(runnerInstall(toRunnerAction(s), HANNAH));
    expect(s.runner.tags).toBe(0);
    s = use(s, HANNAH, "wheels-run");
    expect(s.run!.attackedServerId).toBe(serverOf(s, SPIN));
    return s;
  }

  it('Spin Doctor: removed during a run with Hannah "Wheels" Pilintra, it leaves the run neither successful nor unsuccessful, so the Runner takes no tag (ruling 5)', () => {
    const { state, outcomes, accessed } = finishRun(spinLeaves(hannahRuns()));
    expect(outcomes).toEqual(["neither"]);
    expect(accessed).toEqual([]);
    expect(state.runner.tags).toBe(0);
  });

  it.skip('Spin Doctor: that run with Hannah "Wheels" Pilintra ends as soon as the window closes (ruling 5; filed, area 11, CR 4.6.8e: the run goes on through the later windows of the movement phase)', () => {
    const s = windowCloses(spinLeaves(hannahRuns()));
    expect(s.run ?? null).toBeNull();
  });

  it('Spin Doctor: control, while it stays, jacking out of the run with Hannah "Wheels" Pilintra gives the Runner 1 tag (ruling 5)', () => {
    let s = hannahRuns();
    for (let i = 0; i < 8 && !isListed(s, (a) => a.type === "jack_out"); i++) {
      s = must(s, PASS);
    }
    s = drive(must(s, { type: "jack_out" }), atRunnerAction);
    expect(zone(s, SPIN)).not.toBe("removed-from-game");
    expect(s.runner.tags).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Superdeep Borehole
// ---------------------------------------------------------------------------

describe("Superdeep Borehole (CR 1.13.3, 6.9.1b, 10.6.3a)", () => {
  const BORE = "superdeep-borehole-1";
  const hosted = (s: GameState) => s.cards[BORE]!.badPublicityCounters ?? 0;

  const borehole = () =>
    rezzed(game({ hq: ["superdeep-borehole", "elizabeth-mills"] }), BORE);

  it("Superdeep Borehole: Elizabeth Mills removes only the Corp's own bad publicity, so with none the 6 hosted stay (ruling 1)", () => {
    let s = borehole();
    expect([hosted(s), badPublicity(s)]).toEqual([6, 0]);
    s = rezzed(s, "elizabeth-mills-1");
    expect(s.cards["elizabeth-mills-1"]!.rezzed).toBe(true);
    expect([hosted(s), badPublicity(s)]).toEqual([6, 0]);
  });

  it("Superdeep Borehole: once the Corp has taken 1, Elizabeth Mills removes that one and the 5 hosted stay (ruling 1)", () => {
    let s = nextCorpTurn(borehole());
    expect([hosted(s), badPublicity(s)]).toEqual([5, 1]);
    s = rezzed(s, "elizabeth-mills-1");
    expect([hosted(s), badPublicity(s)]).toEqual([5, 0]);
  });

  /** The Runner's bad publicity credits as a run on Archives begins. */
  function creditsForARun(s: GameState): number {
    s = must(toRunnerAction(s), { type: "basic_run", serverId: "archives" });
    expect(s.run).not.toBeNull();
    return getPublicView(s, "runner").badPublicityFund;
  }

  it("Superdeep Borehole: the 6 bad publicity hosted on it give the Runner no credits for a run (ruling 2)", () => {
    const s = borehole();
    expect([hosted(s), badPublicity(s)]).toEqual([6, 0]);
    expect(creditsForARun(s)).toBe(0);
  });

  it("Superdeep Borehole: once the Corp has taken 1, the Runner has 1 credit for a run, and none for the 5 still hosted (ruling 2)", () => {
    const s = nextCorpTurn(borehole());
    expect([hosted(s), badPublicity(s)]).toEqual([5, 1]);
    expect(creditsForARun(s)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Synchrocyclotron
// ---------------------------------------------------------------------------

describe("Synchrocyclotron (CR 1.16.2a, 1.16.10)", () => {
  const SYNC = "synchrocyclotron-1";
  const FIRST = "blue-level-clearance-1";
  const SECOND = "blue-level-clearance-2";
  const cards = {
    hq: ["synchrocyclotron", "blue-level-clearance", "blue-level-clearance"],
  };
  const playable = (s: GameState, id: string) =>
    isListed(s, (a) => a.type === "play_operation" && a.cardId === id);

  it("Synchrocyclotron: Blue Level Clearance may be played with the last click as the turn's first double (ruling 1)", () => {
    let s = toCorpAction(actions(rezzed(game(cards), SYNC), GAIN));
    expect(s.corp.clicks).toBe(1);
    const { credits, hand } = s.corp;
    s = play(s, FIRST);
    expect(s.corp.clicks).toBe(0);
    expect(s.corp.credits).toBe(credits - 2 + 5);
    expect(s.corp.hand).toHaveLength(hand.length - 1 + 2);
    expect(zone(s, FIRST)).toBe("corp:archives");
  });

  it("Synchrocyclotron: control, unrezzed it does not help, and with 1 click Blue Level Clearance cannot be played (ruling 1)", () => {
    let s = toCorpAction(corpInstall(game(cards), SYNC, "new"));
    expect(playable(s, FIRST)).toBe(true); // 2 clicks
    s = toCorpAction(act(s, GAIN));
    expect(s.corp.clicks).toBe(1);
    expect(playable(s, FIRST)).toBe(false);
  });

  it("Synchrocyclotron: control, after an earlier double this turn the next one costs both clicks again (ruling 1)", () => {
    let s = toCorpAction(rezzed(game(cards), SYNC));
    s = toCorpAction(play(s, FIRST));
    expect(s.corp.clicks).toBe(1);
    expect(s.corp.credits).toBeGreaterThanOrEqual(2);
    expect(playable(s, SECOND)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Vera Ivanovna Shuyskaya
// ---------------------------------------------------------------------------

describe("Vera Ivanovna Shuyskaya (CR 9.2.8d, 9.6.5a)", () => {
  const VERA = "vera-ivanovna-shuyskaya-1";
  const AZEF = "azef-protocol-1";

  /** Azef Protocol is scored, trashing PAD Campaign, with 2 cards in the grip. */
  function azefScored(veraRezzed: boolean): GameState {
    let s = game({
      hq: ["vera-ivanovna-shuyskaya", "pad-campaign", "azef-protocol"],
      grip: ["sure-gamble", "diesel"],
    });
    s = corpInstall(s, VERA, "new");
    if (veraRezzed) s = rez(s, VERA);
    s = rezzed(s, "pad-campaign-1");
    s = nextCorpTurn(corpInstall(s, AZEF, "new"));
    for (let i = 0; i < 3; i++) s = advance(s, AZEF);
    s = choose(score(s, AZEF), "trash:pad-campaign-1");
    expect(zone(s, "pad-campaign-1")).toBe("corp:archives");
    expect(s.corp.scoreArea).toEqual([AZEF]);
    return s;
  }

  /** The Corp resolves `title`'s pending ability next. */
  function resolves(s: GameState, title: string): GameState {
    expect(s.pendingChoice?.chooser).toBe("corp");
    const labels = s.pendingChoice!.options.map((o) => o.label);
    expect(anyOrder(labels)).toEqual(
      anyOrder(["Vera Ivanovna Shuyskaya", "Azef Protocol"]),
    );
    return choose(
      s,
      s.pendingChoice!.options.find((o) => o.label === title)!.id,
    );
  }
  const turnOver = (s: GameState) => s.timingKey === "corp.discard";

  it.skip("Vera Ivanovna Shuyskaya: the Corp may resolve Azef Protocol first; its 2 meat damage empties the grip, and Vera has nothing to trash (ruling 1; filed, area 11, CR 9.2.8d: no order is offered and Azef Protocol's damage is lost)", () => {
    let s = resolves(azefScored(true), "Azef Protocol");
    expect(s.runner.hand).toEqual([]);
    if (s.pendingChoice) s = choose(s, optionIds(s)[0]!);
    s = drive(s, turnOver);
    expect(s.done).toBe(false);
    expect(s.runner.discardPile).toHaveLength(2);
  });

  it.skip("Vera Ivanovna Shuyskaya: the Corp may resolve her first; she trashes 1 of the 2 cards, and Azef Protocol's 2 meat damage flatlines the Runner (ruling 1; filed, area 11, CR 9.2.8d: no order is offered and Azef Protocol's damage is lost)", () => {
    let s = resolves(azefScored(true), "Vera Ivanovna Shuyskaya");
    s = choose(s, "reveal-grip");
    s = drive(choose(s, "trash-grip:diesel-1"), turnOver);
    expect(s.done).toBe(true);
    expect(s.winner).toBe("corp");
  });

  it("Vera Ivanovna Shuyskaya: control, with her unrezzed Azef Protocol's 2 meat damage empties the grip and the Runner survives (ruling 1)", () => {
    const s = drive(azefScored(false), turnOver);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.discardPile).toHaveLength(2);
    expect(s.done).toBe(false);
  });

  it("Vera Ivanovna Shuyskaya: control, on an agenda with no damage she may reveal the grip and trash 1 card (ruling 1)", () => {
    let s = game({
      hq: ["vera-ivanovna-shuyskaya", "hostile-takeover"],
      grip: ["sure-gamble", "diesel"],
    });
    s = rezzed(s, VERA);
    s = nextCorpTurn(corpInstall(s, "hostile-takeover-1", "new"));
    s = advance(advance(s, "hostile-takeover-1"), "hostile-takeover-1");
    s = score(s, "hostile-takeover-1");
    s = walk(s, (x) => x.pendingChoice?.sourceId === VERA, {
      answer: (x) =>
        x.pendingChoice!.options.find((o) => o.label.startsWith("Vera"))!.id,
    });
    s = choose(choose(s, "reveal-grip"), "trash-grip:diesel-1");
    expect(s.runner.hand).toEqual(["sure-gamble-1"]);
    expect(zone(s, "diesel-1")).toBe("runner:heap");
  });
});

// ---------------------------------------------------------------------------
// Wage Workers, and Nanoetching Matrix with it
// ---------------------------------------------------------------------------

describe("Wage Workers and Nanoetching Matrix (CR 5.2.5a, 5.2.5b, 5.2.2d, 5.2.6h, 5.6.2b, 9.6.4, 9.6.5b)", () => {
  const WAGE = "wage-workers-1";

  /** `cards.hq` besides Wage Workers, which is installed (and rezzed) on turn 1; turn 2's first action. */
  function wageTurn(cards: Deal, rezIt = true): GameState {
    let s = game({ ...cards, hq: ["wage-workers", ...(cards.hq ?? [])] });
    s = corpInstall(s, WAGE, "new");
    if (rezIt) s = rez(s, WAGE);
    s = nextCorpTurn(s);
    expect(s.corp.clicks).toBe(3);
    return s;
  }

  /** The Corp's action phase is over: no click is left and no action follows. */
  function phaseIsOver(s: GameState) {
    expect(s.corp.clicks).toBe(0);
    s = drive(s, (x) => atCorpAction(x) || x.timingKey === "corp.discard");
    expect(s.timingKey).toBe("corp.discard");
  }

  it("Wage Workers: control, the basic action for 1 credit taken three times gives 1 click (rulings 2, 3)", () => {
    const s = toCorpAction(actions(wageTurn({}), GAIN, GAIN, GAIN));
    expect(s.corp.clicks).toBe(1);
  });

  /** On turn 3 three rezzed copies of Nanoetching Matrix are used once each, beside Wage Workers. */
  function threeMatrices(): void {
    let s = game({
      hq: ["wage-workers", ...copies(3, "nanoetching-matrix")],
    });
    s = rezzed(rezzed(s, WAGE), "nanoetching-matrix-1");
    s = rezzed(s, "nanoetching-matrix-2");
    s = nextCorpTurn(rezzed(nextCorpTurn(s), "nanoetching-matrix-3"));
    expect(s.corp.clicks).toBe(3);
    const { credits } = s.corp;
    for (const n of [1, 2, 3]) {
      s = use(toCorpAction(s), `nanoetching-matrix-${n}`);
    }
    expect(s.corp.credits).toBe(credits + 6);
    phaseIsOver(s);
  }

  it("Nanoetching Matrix: the abilities of three copies are three different actions, so Wage Workers gives no click and the action phase ends (ruling 2; CR 5.2.5b)", () => {
    threeMatrices();
  });

  it("Wage Workers: using three copies of Nanoetching Matrix once each is not taking one action three times (ruling 3; CR 5.2.5b)", () => {
    threeMatrices();
  });

  it("Nanoetching Matrix: control, the basic action for 1 credit taken three times does make Wage Workers give 1 click (ruling 2)", () => {
    const s = toCorpAction(actions(wageTurn({}), GAIN, GAIN, GAIN));
    expect(s.corp.clicks).toBe(1);
  });

  it("Wage Workers: Petty Cash's own ability is another action than playing an operation, so the click comes only after the third Hedge Fund (ruling 1; CR 5.2.5b)", () => {
    let s = game({
      hq: ["petty-cash", "wage-workers", ...copies(3, "hedge-fund")],
    });
    s = play(s, "petty-cash-1");
    s = nextCorpTurn(rezzed(s, WAGE));
    s.corp.credits = 20; // enough for every play cost here
    s = toCorpAction(use(s, "petty-cash-1"));
    const clicks = [s.corp.clicks];
    for (const n of [1, 2, 3]) {
      s = toCorpAction(play(s, `hedge-fund-${n}`));
      clicks.push(s.corp.clicks);
    }
    // 1 spent and 1 gained; then 2; then the third operation: 1; then 0 + 1.
    expect(clicks).toEqual([3, 2, 1, 1]);
  });

  /** MirrorMorph on turn 2, with Petty Cash in Archives and two Hedge Funds in HQ. */
  function mirrorMorph(): GameState {
    let s = game({
      corpIdentity: "mirrormorph-endless-iteration",
      hq: ["petty-cash", "hedge-fund", "hedge-fund"],
    });
    s = nextCorpTurn(play(s, "petty-cash-1"));
    s.corp.credits = 20; // enough for every play cost here
    return s;
  }

  it("Wage Workers: for MirrorMorph too, Petty Cash's own ability, playing an operation and gaining 1 credit are three different actions (ruling 1; CR 5.2.5b)", () => {
    let s = toCorpAction(use(mirrorMorph(), "petty-cash-1"));
    s = actions(s, plays("hedge-fund-1"), GAIN);
    s = drive(s, atCorpAction);
    expect(s.pendingChoice?.sourceId).toBe("mirrormorph-endless-iteration-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
  });

  it("Wage Workers: control, playing two Hedge Funds from HQ is the same action twice, and MirrorMorph offers nothing (ruling 1; CR 5.2.5a)", () => {
    const s = actions(
      mirrorMorph(),
      plays("hedge-fund-1"),
      plays("hedge-fund-2"),
      GAIN,
    );
    expect(s.pendingChoice).toBeNull();
    phaseIsOver(s);
  });

  it("Wage Workers: purging virus counters is one action that costs 3 clicks, so it gives no click (ruling 2; CR 5.2.6h, 5.2.5a)", () => {
    let s = game({ hq: ["wage-workers"], grip: ["imp"] });
    s = runnerInstall(toRunnerAction(rezzed(s, WAGE)), "imp-1");
    s = nextCorpTurn(s);
    expect(s.cards["imp-1"]!.virusCounters).toBe(2);
    expect(s.corp.clicks).toBe(3);
    s = act(s, { type: "basic_purge_virus" });
    expect(s.cards["imp-1"]!.virusCounters ?? 0).toBe(0);
    phaseIsOver(s);
  });

  it("Wage Workers: rezzed just before the third time the same action is taken, it counts the two before and gives 1 click (ruling 4; CR 9.6.5b)", () => {
    let s = actions(wageTurn({}, false), GAIN, GAIN);
    expect(s.corp.clicks).toBe(1);
    s = toCorpAction(actions(rez(s, WAGE), GAIN));
    expect(s.corp.clicks).toBe(1);
  });

  it("Wage Workers: control, rezzed only after the third action it gives no click for it (ruling 4; CR 9.6.5b)", () => {
    const s = rez(actions(wageTurn({}, false), GAIN, GAIN, GAIN), WAGE);
    expect(s.cards[WAGE]!.rezzed).toBe(true);
    phaseIsOver(s);
  });

  it("Wage Workers: it triggers once for the third credit action and again for the third play action of the same turn (ruling 5; CR 5.2.5a, 9.6.4)", () => {
    let s = wageTurn({ hq: ["biotic-labor", "biotic-labor", "hedge-fund"] });
    s.corp.credits = 12; // the ruling's pool
    s = toCorpAction(actions(s, GAIN, GAIN, GAIN));
    const clicks = [s.corp.clicks];
    for (const id of ["biotic-labor-1", "biotic-labor-2", "hedge-fund-1"]) {
      s = toCorpAction(play(s, id));
      clicks.push(s.corp.clicks);
    }
    // The third is also the control: two play actions give nothing more.
    expect(clicks).toEqual([1, 2, 3, 3]);
    expect(s.corp.credits).toBe(11);
  });

  /** Three Biotic Labors played, on a turn with three Hedge Funds in HQ too. */
  function threeBiotics(): GameState {
    let s = wageTurn({
      hq: [...copies(3, "biotic-labor"), ...copies(2, "hedge-fund")],
      rd: ["hedge-fund"],
    });
    s.corp.credits = 20; // the ruling's pool
    expect(s.corp.hand).toHaveLength(6);
    s = actions(
      s,
      plays("biotic-labor-1"),
      plays("biotic-labor-2"),
      plays("biotic-labor-3"),
    );
    s = toCorpAction(s);
    expect(s.corp.clicks).toBe(7);
    return s;
  }

  it("Wage Workers: six play actions in a turn give a click only after the third, not after the sixth (ruling 6; CR 5.2.5a)", () => {
    const s = threeBiotics();
    const funds = s.corp.hand.filter((id) => id.startsWith("hedge-fund"));
    expect(funds).toHaveLength(3);
    const after = toCorpAction(actions(s, ...funds.map(plays)));
    expect(after.corp.clicks).toBe(4);
  });

  it("Wage Workers: control, three credit actions after the three Biotic Labors give a second click (ruling 6; CR 5.2.5a)", () => {
    const s = toCorpAction(actions(threeBiotics(), GAIN, GAIN, GAIN));
    expect(s.corp.clicks).toBe(5);
  });

  const HEDGES = copies(3, "hedge-fund");
  const threeHedges = [1, 2, 3].map((n) => plays(`hedge-fund-${n}`));

  it("Wage Workers: the click comes when the third play action is finished, before the next paid ability window, so the action phase goes on (ruling 7; CR 5.2.2d, 5.6.2b)", () => {
    let s = toCorpAction(
      actions(wageTurn({ hq: HEDGES }), ...threeHedges.slice(0, 2)),
    );
    expect(s.corp.clicks).toBe(1);
    const { credits } = s.corp;
    s = take(s, threeHedges[2]!);
    // The next window: Hedge Fund is done and the click is already there.
    expect(s.timingKey).toBe("corp.actionPaw");
    expect(isListed(s, (a) => a.type === "pass_window")).toBe(true);
    expect(zone(s, "hedge-fund-3")).toBe("corp:archives");
    expect(s.corp.credits).toBe(credits - 5 + 9);
    expect(s.corp.clicks).toBe(1);
    s = drive(s, (x) => atCorpAction(x) || x.timingKey === "corp.discard");
    expect(s.timingKey).toBe("corp.takeAction");
  });

  it("Wage Workers: control, unrezzed, the action phase ends after the third Hedge Fund (ruling 7; CR 5.6.2b)", () => {
    phaseIsOver(actions(wageTurn({ hq: HEDGES }, false), ...threeHedges));
  });
});

// ---------------------------------------------------------------------------
// Warm Reception
// ---------------------------------------------------------------------------

describe("Warm Reception (CR 9.11.3)", () => {
  const WARM = "warm-reception-1";
  const PAD = "pad-campaign-1";

  /** Warm Reception and PAD Campaign are rezzed, and Warm Reception's install choice is open. */
  function installOffer(): GameState {
    let s = game({ hq: ["warm-reception", "pad-campaign", "ice-wall"] });
    s = rezzed(rezzed(s, WARM), PAD);
    s = abilityAtTurnBegin(s, "Warm Reception");
    expect(optionIds(s)).toContain("choose-card:ice-wall-1");
    return s;
  }

  /** The Corp is offered to derez, accepts, and derezzes PAD Campaign with it. */
  function derezBoth(s: GameState): void {
    expect(s.pendingChoice?.sourceId).toBe(WARM);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.timingKey).toBe("corp.turnBegins");
    s = choose(choose(s, "derez-pair"), `derez:${PAD}`);
    expect(s.cards[WARM]!.rezzed).toBe(false);
    expect(s.cards[PAD]!.rezzed).toBe(false);
  }

  it("Warm Reception: right after installing a card with it, the Corp may derez it to derez another card (ruling 1)", () => {
    let s = choose(installOffer(), "choose-card:ice-wall-1");
    s = choose(s, "install-dest:__new_remote__");
    expect(serverOf(s, "ice-wall-1")).not.toBe(serverOf(s, WARM));
    derezBoth(s);
  });

  it("Warm Reception: the same offer comes when the Corp installs nothing (ruling 1)", () => {
    const s = choose(installOffer(), "choose-cards-done");
    expect(zone(s, "ice-wall-1")).toBe("corp:hq");
    derezBoth(s);
  });

  it("Warm Reception: declined then, the derez is not offered again during the turn (ruling 1)", () => {
    let s = choose(installOffer(), "choose-cards-done");
    s = must(s, { type: "choose_option", optionId: "decline-derez" });
    const points = new Set<string>();
    /** Play on to the next action or the discard step; Warm Reception offers nothing on the way. */
    const onward = (from: GameState) =>
      walk(from, (x) => {
        points.add(x.timingKey);
        expect(x.pendingChoice?.sourceId).not.toBe(WARM);
        expect(isListed(x, (a) => "cardId" in a && a.cardId === WARM)).toBe(
          false,
        );
        return atCorpAction(x) || x.timingKey === "corp.discard";
      });
    s = onward(s);
    for (let i = 0; i < 3; i++) s = onward(must(s, GAIN));
    expect([...points]).toEqual(
      expect.arrayContaining([
        "corp.takeAction",
        "corp.actionPaw",
        "corp.discard",
      ]),
    );
    expect(s.cards[WARM]!.rezzed).toBe(true);
    expect(s.cards[PAD]!.rezzed).toBe(true);
  });

  it("Warm Reception: control, when the ice it installs protects its own server, the derez is not offered (ruling 1)", () => {
    let s = choose(installOffer(), "choose-card:ice-wall-1");
    s = choose(s, `install-dest:${serverOf(s, WARM)}`);
    expect(serverOf(s, "ice-wall-1")).toBe(serverOf(s, WARM));
    // PAD Campaign's credit may still be waiting, but nothing from Warm Reception.
    expect(s.pendingChoice?.sourceId).not.toBe(WARM);
    s = drive(s, atCorpAction);
    expect(s.timingKey).toBe("corp.takeAction");
    expect(s.cards[WARM]!.rezzed).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Working Prototype
// ---------------------------------------------------------------------------

describe("Working Prototype (CR 1.2.4, 1.15.3)", () => {
  const PROTO = "working-prototype-1";

  /** The Corp has 1 click and 5 counters, and uses the 5-counter ability; Kati Jones is installed or not. */
  function sixCredits(kati: boolean) {
    let s = game({
      hq: [
        "working-prototype",
        "ngo-front",
        "marked-accounts",
        "rashida-jaheem",
        "drago-ivanov",
      ],
      grip: ["kati-jones"],
    });
    for (const id of [PROTO, "ngo-front-1", "marked-accounts-1"]) {
      s = rezzed(s, id);
    }
    s = toRunnerAction(s);
    if (kati) s = runnerInstall(s, "kati-jones-1");
    s = nextCorpTurn(s);
    s = rezzed(rezzed(s, "rashida-jaheem-1"), "drago-ivanov-1");
    s = toCorpAction(s);
    expect(s.corp.clicks).toBe(1);
    expect(power(s, PROTO)).toBe(5);
    const before = snapshot(s);
    return { before, after: use(s, PROTO, "wp-gain-6") };
  }

  it("Working Prototype: with no resource installed the 5-counter ability may still be used for its 6 credits (ruling 1)", () => {
    const { before, after } = sixCredits(false);
    expectStateDelta(before, after, { "corp.credits": 6, "corp.clicks": -1 });
    expect(power(after, PROTO)).toBe(0);
    expect(after.pendingChoice).toBeNull();
    expect(zone(after, "kati-jones-1")).toBe("runner:grip");
  });

  it("Working Prototype: control, with Kati Jones installed she also goes to the top of the stack (ruling 1)", () => {
    const { after } = sixCredits(true);
    const s = pick(after, "kati-jones-1");
    expect(s.runner.deck[0]).toBe("kati-jones-1");
    expect(zone(s, "kati-jones-1")).toBe("runner:stack");
    expect(s.corp.clicks).toBe(0);
  });
});
