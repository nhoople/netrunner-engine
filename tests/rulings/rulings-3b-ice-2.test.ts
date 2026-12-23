/**
 * Official rulings on ice, TL-rulings-3b batch ice-2 (CR audit tool 1.14).
 *
 * Each it() names a card, states in our own words what the rules require, and
 * ends with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Expected values come from the printed text and the CR (v26.03), never from
 * the engine. Every board is reached by legal moves with the game builder
 * (tests/helpers/game.ts); only the credit and tag pools are set, where a test says so.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { setRng } from "../../src/state/rng.js";
import type { ServerId } from "../../src/state/types/servers.js";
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
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { anyOrder } from "../helpers/choices.js";
import { accessFromHq } from "../helpers/setup.js";
import { drive } from "./rulings-helpers.js";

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

/** A Corp identity whose one ability only gives bioroid ice +1 strength. */
const PLAIN_CORP = "haas-bioroid-stronger-together";

/** Hedge Funds under the cards a test deals, so the Corp does not deck out. */
const PAD = Array.from({ length: 12 }, () => "hedge-fund");

/** Cards the Corp draws in its first turns, above a card that must stay in R&D. */
const DRAWN = Array.from({ length: 6 }, () => "hedge-fund");

function game(cards: Deal = {}): GameState {
  const s = newGame({
    corpIdentity: PLAIN_CORP,
    ...cards,
    rd: [...(cards.rd ?? []), ...PAD],
  });
  s.corp.credits = 40; // pool for the installs, advances and rezzes
  return s;
}

/** Take one action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
}

function find(s: GameState, match: (a: Action) => boolean): Action {
  const a = legalActions(s).find(match);
  if (!a) {
    throw new Error(
      `not listed at ${s.timingKey}: ${legalActions(s)
        .map((x) => JSON.stringify(x))
        .join(", ")}`,
    );
  }
  return a;
}

const listed = (s: GameState, match: (a: Action) => boolean): boolean =>
  legalActions(s).some(match);

const ability = (cardId: string, abilityId: string) => (a: Action) =>
  a.type === "use_paid_ability" &&
  a.cardId === cardId &&
  a.abilityId === abilityId;

function choiceIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/** Choose the first option whose id contains `part`. */
function pick(s: GameState, part: string): GameState {
  const optionId = choiceIds(s).find((x) => x.includes(part));
  if (!optionId) {
    throw new Error(
      `no option with "${part}" at ${s.timingKey}: ${choiceIds(s).join(", ")}`,
    );
  }
  return take(s, { type: "choose_option", optionId });
}

/** Basic run action on `serverId`. */
const run = (s: GameState, serverId: ServerId): GameState =>
  act(s, { type: "basic_run", serverId });

/** Play a run event naming `serverId`. */
const playRun = (s: GameState, cardId: string, serverId: ServerId): GameState =>
  act(s, { type: "play_event", cardId, serverId });

const PASSIVE: Action["type"][] = [
  "pass_window",
  "continue_run",
  "resolve_trace",
  "accept_damage",
  "access_card",
  "finish_access",
  "finish_breach",
];

/**
 * Pass, go on with the run, take the damage offered and access what is
 * offered, until `stop` holds, the run ends or a choice other than the breach
 * itself opens. The Corp rezzes each ice in `rezIce` when it may.
 */
function goOn(
  s: GameState,
  stop: (s: GameState) => boolean = () => false,
  rezIce: readonly string[] = [],
): GameState {
  for (let i = 0; i < 100 && s.run && !stop(s) && !s.done; i++) {
    if (s.pendingChoice) {
      if (choiceIds(s).join() !== "breach") return s;
      s = pick(s, "breach");
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && rezIce.includes(a.cardId)) ??
      PASSIVE.map((t) => legal.find((a) => a.type === t)).find(Boolean);
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = take(s, next);
  }
  return s;
}

/** The Runner's paid ability window of the encounter with `iceId` (CR 6.9.3b). */
const inEncounterWindow = (iceId: string) => (s: GameState) =>
  s.timingKey === "run.encounterPaw" && s.run?.encounter?.iceId === iceId;

/** Past the last ice, or accessing. */
const pastIce = (s: GameState) => s.run?.position === null;

/** Use `breakerId`'s pump `times` times, then break the subroutines at `subs`. */
function pumpAndBreak(
  s: GameState,
  breakerId: string,
  pumpId: string,
  times: number,
  subs: readonly number[],
): GameState {
  for (let i = 0; i < times; i++) {
    s = take(s, find(s, ability(breakerId, pumpId)));
  }
  for (const subIndex of subs) {
    s = take(
      s,
      find(
        s,
        (a) =>
          a.type === "break_subroutine" &&
          a.breakerId === breakerId &&
          a.subIndex === subIndex,
      ),
    );
  }
  return s;
}

const isRezzed = (s: GameState, id: string) => s.cards[id]!.rezzed === true;

/** Choose the option whose label matches. */
function pickLabel(s: GameState, label: RegExp): GameState {
  const option = s.pendingChoice?.options.find((o) => label.test(o.label));
  if (!option) throw new Error(`no option labelled ${label} at ${s.timingKey}`);
  return take(s, { type: "choose_option", optionId: option.id });
}

const canAccess = (s: GameState) => listed(s, (a) => a.type === "access_card");
const canSteal = (s: GameState) => listed(s, (a) => a.type === "steal_agenda");
const steal = (s: GameState) =>
  take(
    s,
    find(s, (a) => a.type === "steal_agenda"),
  );

/** Which subroutines of the encountered ice are broken. */
const broken = (s: GameState) => s.run?.encounter?.broken;

/** From the Runner's turn: the Corp's whole turn passes, then the Runner's action. */
const nextRunnerTurn = (s: GameState) =>
  toRunnerAction(endTurn(toCorpAction(endTurn(toRunnerAction(s)))));

const hostOnIce = (s: GameState, cardId: string, iceId: string): GameState =>
  act(s, {
    type: "basic_install",
    cardId,
    destination: { kind: "host_ice", iceId },
  });

/**
 * The Runner has installed Tsakhia this turn; play to their next turn and
 * answer its "when your turn begins" choice with `answer`.
 */
function tsakhiaTurn(s: GameState, answer: string): GameState {
  s = toCorpAction(endTurn(s));
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, (x) => x.timingKey === "runner.takeAction");
  return toRunnerAction(pick(s, answer));
}

// ---------------------------------------------------------------------------
// Gatekeeper
// ---------------------------------------------------------------------------

describe("Gatekeeper (CR 1.2.4)", () => {
  /** Encounter Gatekeeper on HQ, break `subs`; the Corp draws and reveals nothing. */
  function decks(subs: readonly number[]) {
    setRng(() => 0.3); // any stream that changes the order when R&D is shuffled
    let s = game({
      hq: ["gatekeeper"],
      rd: ["hedge-fund", "ice-wall", "enigma", "vanilla", "wraparound"],
      grip: ["gordian-blade"],
    });
    s = toRunnerAction(corpInstall(s, "gatekeeper-1", { ice: "hq" }));
    s.runner.credits = 30; // pool for the install, pumps and breaks
    s = runnerInstall(s, "gordian-blade-1");
    s = goOn(run(s, "hq"), inEncounterWindow("gatekeeper-1"), ["gatekeeper-1"]);
    const before = {
      rd: [...s.corp.deck],
      hq: [...s.corp.hand],
      archives: [...s.corp.discardPile],
    };
    // Gordian Blade 2 + 4 = 6, Gatekeeper's strength on the turn it is rezzed.
    s = pumpAndBreak(s, "gordian-blade-1", "gordian-pump", 4, subs);
    s = goOn(s, pastIce);
    if (!subs.includes(0)) {
      s = goOn(pick(s, "draw-up-to:0"), pastIce);
      if (s.pendingChoice) s = goOn(pick(s, "done-agendas"), pastIce);
    }
    expect(s.pendingChoice ?? null).toBeNull();
    expect(pastIce(s)).toBe(true);
    expect(s.corp.hand).toEqual(before.hq);
    expect(s.corp.discardPile).toEqual(before.archives);
    expect([...s.corp.deck].sort()).toEqual([...before.rd].sort());
    return { before: before.rd, after: s.corp.deck };
  }

  it("Gatekeeper: with its first subroutine broken, R&D keeps its order (ruling 1; the comparison case)", () => {
    const { before, after } = decks([0, 1]);
    expect(after).toEqual(before);
  });

  it.skip("Gatekeeper: R&D is shuffled even when the Corp draws no card and reveals no agenda (ruling 1; filed, area 13, CR 1.2.4: with no agenda revealed R&D is not shuffled)", () => {
    const { before, after } = decks([1]);
    expect(after).not.toEqual(before);
  });
});

// ---------------------------------------------------------------------------
// Gemini
// ---------------------------------------------------------------------------

describe("Gemini (CR 10.8.4, 10.8.5)", () => {
  /** Cards lost from the grip when the Corp adds `boost` and the Runner pays `link`. */
  function damage(boost: number, link: number): number {
    let s = game({
      hq: ["gemini"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(corpInstall(s, "gemini-1", { ice: "hq" }));
    s = goOn(run(s, "hq"), inEncounterWindow("gemini-1"), ["gemini-1"]);
    const grip = s.runner.hand.length;
    expect(s.runner.credits).toBe(5);
    const boosts = (x: GameState) =>
      listed(x, (a) => a.type === "boost_trace") || pastIce(x);
    s = goOn(s, boosts);
    expect(listed(s, (a) => a.type === "boost_trace")).toBe(true);
    s = take(s, { type: "boost_trace", credits: boost });
    s = goOn(s, (x) => listed(x, (a) => a.type === "spend_link") || pastIce(x));
    s = take(s, { type: "spend_link", amount: link });
    expect(s.runner.credits).toBe(5 - link);
    s = goOn(s, pastIce);
    expect(pastIce(s)).toBe(true);
    return grip - s.runner.hand.length;
  }

  it.skip("Gemini: at trace strength 5 the Runner takes 1 net damage even when the trace fails, and 2 when it succeeds (ruling 2; filed, area 11, CR 10.8.2: the trace has no boost window)", () => {
    expect(damage(3, 5)).toBe(1);
    expect(damage(3, 4)).toBe(2);
    expect(damage(2, 4)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Hafrún
// ---------------------------------------------------------------------------

describe("Hafrún (CR 9.8.5, 9.1.3b)", () => {
  /** Run R&D with `cards` installed; stop at the choice Hafrún's rez opens. */
  function atRez(cards: readonly string[], more: readonly string[] = []) {
    let s = game({ hq: ["hafrun", "hedge-fund"], grip: [...cards, ...more] });
    s = toRunnerAction(corpInstall(s, "hafrun-1", { ice: "rd" }));
    s.runner.credits = 30; // pool for the installs and the encounter
    for (const c of cards) s = runnerInstall(s, `${c}-1`);
    for (const c of more) {
      s = act(s, {
        type: "basic_install",
        cardId: `${c}-1`,
        destination: { kind: "host_card", hostId: `${cards[0]}-1` },
      });
    }
    return goOn(run(s, "rd"), undefined, ["hafrun-1"]);
  }

  /** The Corp trashes a card and names `cardId`; go to the encounter. */
  function forbid(s: GameState, cardId: string): GameState {
    s = pick(s, "trash-hq:hedge-fund-1");
    expect(s.corp.discardPile).toEqual(["hedge-fund-1"]);
    if (s.pendingChoice) s = pick(s, cardId);
    return goOn(s, inEncounterWindow("hafrun-1"));
  }

  it("Hafrún: naming Banner does not stop Banner, which keeps the subroutine from ending the run without breaking it (ruling 1)", () => {
    let s = forbid(atRez(["banner"]), "banner-1");
    const credits = s.runner.credits;
    s = take(s, find(s, ability("banner-1", "banner-suppress-etr")));
    expect(s.runner.credits).toBe(credits - 2);
    expect(broken(s)).toEqual([false]);
    s = goOn(s, pastIce);
    expect(pastIce(s)).toBe(true);

    // The comparison case: a named Corroder breaks nothing, so the run ends.
    let c = forbid(atRez(["corroder"]), "corroder-1");
    c = take(c, find(c, ability("corroder-1", "corroder-pump")));
    expect(listed(c, (a) => a.type === "break_subroutine")).toBe(false);
    c = goOn(c, pastIce);
    expect(c.run ?? null).toBeNull();
  });

  it("Hafrún: naming Corroder also stops the break Adjusted Matrix gives it (ruling 2)", () => {
    const start = atRez(["corroder"], ["adjusted-matrix"]);
    const clickBreak = ability(
      "corroder-1",
      "adjusted-matrix-lose-click-break",
    );
    const ownBreak = (a: Action) =>
      a.type === "break_subroutine" && a.breakerId === "corroder-1";
    const pump = (s: GameState) =>
      take(s, find(s, ability("corroder-1", "corroder-pump")));

    let s = pump(forbid(start, "corroder-1"));
    const clicks = s.runner.clicks;
    expect(clicks).toBeGreaterThan(0);
    expect(listed(s, clickBreak)).toBe(false);
    expect(listed(s, ownBreak)).toBe(false);
    s = goOn(s, pastIce);
    expect(s.run ?? null).toBeNull();
    expect(s.runner.clicks).toBe(clicks);

    // The comparison case: no card trashed from HQ, so no card is named.
    let c = goOn(pick(start, "decline"), inEncounterWindow("hafrun-1"));
    c = pump(c);
    expect(listed(c, ownBreak)).toBe(true);
    c = take(c, find(c, clickBreak));
    c = pick(c, "break:0");
    expect(c.runner.clicks).toBe(clicks - 1);
    expect(broken(c)).toEqual([true]);
    expect(pastIce(goOn(c, pastIce))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Hammer
// ---------------------------------------------------------------------------

describe("Hammer (CR 1.2.2)", () => {
  /** Encounter Hammer with Botulus (2 counters), Boomerang and Bukhgalter ready. */
  function encounter(): GameState {
    let s = game({
      hq: ["hammer"],
      grip: ["botulus", "boomerang", "bukhgalter"],
    });
    s = toRunnerAction(corpInstall(s, "hammer-1", { ice: "rd" }));
    s.runner.credits = 30; // pool for the installs, pumps and breaks
    s = hostOnIce(s, "botulus-1", "hammer-1");
    s = pick(runnerInstall(s, "boomerang-1"), "hammer-1");
    s = runnerInstall(s, "bukhgalter-1");
    s = toRunnerAction(endTurn(s));
    expect(s.cards["botulus-1"]!.virusCounters).toBe(2);
    s = goOn(run(s, "rd"), inEncounterWindow("hammer-1"), ["hammer-1"]);
    // The engine asks about a Boomerang bypass the card does not print.
    if (s.pendingChoice) s = pick(s, "decline");
    return goOn(s, inEncounterWindow("hammer-1"));
  }

  const botulus = ability("botulus-1", "break-host");
  const boomerang = ability("boomerang-1", "boomerang-break");
  const count = (s: GameState) => broken(s)!.filter(Boolean).length;
  /** Use an ability when it is offered; it may break nothing more. */
  const tryUse = (s: GameState, use: (a: Action) => boolean) =>
    listed(s, use) ? take(s, find(s, use)) : s;

  it("Hammer: Botulus and Boomerang together break only 1 of its subroutines, and a killer can break the rest (ruling 1)", () => {
    const start = encounter();

    // Botulus breaks one; a second counter breaks nothing more.
    const one = take(start, find(start, botulus));
    expect(broken(one)).toEqual([true, false, false]);
    let two = tryUse(one, botulus);
    expect(broken(two)).toEqual([true, false, false]);
    // The other two resolve: Boomerang is the only hardware, Botulus the only
    // program that is not a decoder, fracter or killer.
    two = goOn(two, pastIce);
    expect(two.runner.tags).toBe(0);
    expect(two.runner.discardPile).toEqual(
      expect.arrayContaining(["boomerang-1", "botulus-1"]),
    );

    // Boomerang after Botulus breaks nothing more either.
    const both = tryUse(one, boomerang);
    expect(broken(both)).toEqual([true, false, false]);

    // Boomerang first: 1 subroutine at most, not the 2 it prints.
    let first = take(start, find(start, boomerang));
    expect(count(first)).toBe(1);
    first = tryUse(first, botulus);
    expect(count(first)).toBe(1);

    // Bukhgalter, a killer at strength 1 + 3, breaks the other two.
    let killer = pumpAndBreak(
      both,
      "bukhgalter-1",
      "bukhgalter-pump",
      3,
      [1, 2],
    );
    expect(broken(killer)).toEqual([true, true, true]);
    killer = goOn(killer, pastIce);
    expect(killer.runner.tags).toBe(0);
    expect(killer.runner.installed).toContain("botulus-1");
  });
});

// ---------------------------------------------------------------------------
// Klevetnik
// ---------------------------------------------------------------------------

describe("Klevetnik (CR 9.1.9a, 9.9.8b)", () => {
  it("Klevetnik: a Tsakhia that lost its abilities no longer replaces the subroutine, so the run ends with no damage (ruling 1)", () => {
    let s = game({
      hq: ["klevetnik"],
      grip: ["tsakhia-bankhar-gantulga", "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(corpInstall(s, "klevetnik-1", { ice: "hq" }));
    s.runner.credits = 30; // pool for the install
    s = runnerInstall(s, "tsakhia-bankhar-gantulga-1");
    s = tsakhiaTurn(s, "hq");
    s = goOn(run(s, "hq"), undefined, ["klevetnik-1"]);
    const { credits, hand } = s.runner;

    let a = pick(s, "give-credits");
    if (a.pendingChoice) a = pick(a, "tsakhia");
    expect(a.runner.credits).toBe(credits + 2);
    a = goOn(a, pastIce);
    expect(a.run ?? null).toBeNull();
    expect(a.runner.hand).toEqual(hand);

    // The comparison case: Tsakhia keeps its abilities.
    const b = goOn(pick(s, "decline"), pastIce);
    expect(pastIce(b)).toBe(true);
    expect(b.runner.credits).toBe(credits);
    expect(b.runner.hand.length).toBe(hand.length - 1);
  });
});

// ---------------------------------------------------------------------------
// Knowledge Seeker
// ---------------------------------------------------------------------------

describe("Knowledge Seeker (CR 6.9.3e, 6.9.4a, 10.3.6)", () => {
  const SEEKER = "knowledge-seeker-1";

  function board(): GameState {
    let s = game({
      hq: ["knowledge-seeker", "sisyphus-protocol"],
      grip: ["gordian-blade"],
    });
    s = corpInstall(s, SEEKER, { ice: "hq" });
    s = toRunnerAction(installAndScore(s, "sisyphus-protocol-1"));
    s.corp.credits = 40; // pool for the rez
    s.runner.credits = 60; // pool for the install, pumps and breaks
    return runnerInstall(s, "gordian-blade-1");
  }

  /** Run HQ, break only "End the run" and let the other two resolve. */
  function encounterOnce(s: GameState): GameState {
    s = goOn(run(s, "hq"), inEncounterWindow(SEEKER), [SEEKER]);
    s = pumpAndBreak(s, "gordian-blade-1", "gordian-pump", 3, [2]);
    s = goOn(s, pastIce);
    while (choiceIds(s)[0]?.startsWith("rd-arr")) {
      s = goOn(pick(s, "rd-arr"), pastIce);
    }
    return s;
  }

  const counters = (s: GameState) => s.cards[SEEKER]!.virusCounters ?? 0;

  /** The Corp's Sisyphus Protocol choice, put first if an order is asked. */
  function sisyphus(s: GameState): GameState {
    const order = s.pendingChoice?.options.some(
      (o) => o.label === "Sisyphus Protocol",
    );
    return order ? pickLabel(s, /^Sisyphus Protocol$/) : s;
  }

  /** Decline Sisyphus Protocol and go to the Runner's next turn. */
  const declineAndWait = (s: GameState) =>
    nextRunnerTurn(goOn(pick(sisyphus(s), "decline")));

  it("Knowledge Seeker: below 3 virus counters it stays rezzed, and Sisyphus Protocol can make the Runner encounter it again (ruling 1; the comparison case)", () => {
    let s = sisyphus(encounterOnce(board()));
    expect(counters(s)).toBe(1);
    expect(isRezzed(s, SEEKER)).toBe(true);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const credits = s.corp.credits;
    s = goOn(pick(s, "pay"), inEncounterWindow(SEEKER));
    expect(s.corp.credits).toBe(credits - 1);
    expect(inEncounterWindow(SEEKER)(s)).toBe(true);
  });

  it.skip("Knowledge Seeker: at 3 virus counters it is derezzed as the encounter ends, before the Runner passes it, so Sisyphus Protocol gets no choice (ruling 1; filed, area 11, CR 6.9.3e: Sisyphus Protocol is offered beside the derez)", () => {
    let s = declineAndWait(encounterOnce(board()));
    s = declineAndWait(encounterOnce(s));
    expect(counters(s)).toBe(2);
    const credits = s.corp.credits;
    s = encounterOnce(s);
    expect(s.pendingChoice ?? null).toBeNull();
    expect(isRezzed(s, SEEKER)).toBe(false);
    expect(counters(s)).toBe(0);
    expect(pastIce(s)).toBe(true);
    expect(s.corp.credits).toBe(credits);
  });
});

// ---------------------------------------------------------------------------
// Lamplighter
// ---------------------------------------------------------------------------

describe("Lamplighter (CR 10.3.1a, 4.6.8e)", () => {
  /** Steal Offworld Office from behind Lamplighter; stop at Ob's destinations. */
  function stolen(moreIce: readonly string[]) {
    let s = game({
      corpIdentity: "ob-superheavy-logistics-extract-export-excel",
      hq: ["lamplighter", "offworld-office", ...moreIce],
      rd: [...DRAWN, "amaze-amusements"],
    });
    s = corpInstall(s, "offworld-office-1", "new");
    const remote = serverOf(s, "offworld-office-1");
    s = corpInstall(s, "lamplighter-1", { ice: remote });
    for (const c of moreIce) s = corpInstall(s, `${c}-1`, { ice: remote });
    s = toRunnerAction(s);
    s.runner.credits = 30; // pool for Lamplighter's 3 credits
    s = goOn(run(s, remote), canSteal, ["lamplighter-1"]);
    s = goOn(pick(s, "pay"), canSteal); // no tag, so the run goes on
    s = steal(s);
    expect(s.runner.scoreArea).toContain("offworld-office-1");
    expect(s.corp.discardPile).toContain("lamplighter-1");
    s = pick(pick(s, "search"), "amaze-amusements-1");
    return { s, remote };
  }

  const dest = (remote: string) => `install-dest:${remote}`;

  it("Lamplighter: once it is trashed from the emptied remote, Ob cannot install AMAZE Amusements there, and the Runner gets no tags (ruling 1)", () => {
    const { s: at, remote } = stolen([]);
    expect(anyOrder(choiceIds(at))).toEqual(
      anyOrder([
        dest("__new_remote__"),
        dest("hq"),
        dest("rd"),
        dest("archives"),
      ]),
    );
    expect(at.servers[remote]).toBeUndefined();
    let s = pick(at, dest("__new_remote__"));
    expect(isRezzed(s, "amaze-amusements-1")).toBe(true);
    s = goOn(s);
    expect(s.run ?? null).toBeNull();
    expect(s.runner.tags).toBe(0);

    // The comparison case: Vanilla keeps the server in the game.
    const kept = stolen(["vanilla"]);
    expect(choiceIds(kept.s)).toContain(dest(kept.remote));
  });

  it.skip("Lamplighter: when Vanilla keeps the server, AMAZE Amusements installed there gives 2 tags as the run ends (ruling 1; filed, area 10, CR 9.6.5b: AMAZE Amusements that enters play during the run gives no tags)", () => {
    const { s: at, remote } = stolen(["vanilla"]);
    let s = pick(at, dest(remote));
    if (s.pendingChoice) s = pick(s, "root-access:no");
    expect(isRezzed(s, "amaze-amusements-1")).toBe(true);
    s = goOn(s);
    expect(s.run ?? null).toBeNull();
    expect(s.runner.tags).toBe(2);
  });

  it("Lamplighter: unrezzed, it is not trashed when the agenda is stolen (ruling 2; CR 1.8.3c, 9.1.7)", () => {
    const afterSteal = (rezzed: boolean) => {
      let s = game({ hq: ["lamplighter", "offworld-office"] });
      s = corpInstall(s, "offworld-office-1", "new");
      const remote = serverOf(s, "offworld-office-1");
      s = toRunnerAction(corpInstall(s, "lamplighter-1", { ice: remote }));
      s.runner.credits = 30; // pool for Lamplighter's 3 credits
      s = goOn(run(s, remote), canSteal, rezzed ? ["lamplighter-1"] : []);
      if (rezzed) s = goOn(pick(s, "pay"), canSteal);
      s = goOn(steal(s));
      expect(s.runner.scoreArea).toContain("offworld-office-1");
      return { s, remote };
    };

    const { s, remote } = afterSteal(false);
    expect(s.corp.discardPile).toEqual([]);
    expect(s.servers[remote]!.ice).toEqual(["lamplighter-1"]);
    expect(isRezzed(s, "lamplighter-1")).toBe(false);

    expect(afterSteal(true).s.corp.discardPile).toEqual(["lamplighter-1"]);
  });
});

// ---------------------------------------------------------------------------
// Lethe
// ---------------------------------------------------------------------------

describe("Lethe (CR 7.4.7a, 1.12.1, 7.3.5)", () => {
  /**
   * Breach R&D with an access limit of 4. `answers` are the Corp's choices for
   * Ganked! and for Lethe's first subroutine, in order. Returns the cards
   * accessed, in order.
   */
  function accesses(answers: readonly string[]): string[] {
    let s = game({
      hq: ["lethe"],
      rd: [
        "hedge-fund",
        "hedge-fund",
        "ganked",
        "ice-wall",
        "enigma",
        "vanilla",
      ],
      grip: ["r-d-interface", "the-makers-eye", "corroder", "mimic"],
    });
    s = toRunnerAction(corpInstall(s, "lethe-1", { ice: "rd" }));
    s.runner.credits = 30; // pool for the installs and the event
    // Corroder and Mimic are there for Lethe's second subroutine to return.
    for (const c of ["corroder", "mimic", "r-d-interface"]) {
      s = runnerInstall(s, `${c}-1`);
    }
    s = playRun(s, "the-makers-eye-1", "rd");
    const seen: string[] = [];
    const left = [...answers];
    for (let i = 0; i < 100 && s.run; i++) {
      s = goOn(s, canAccess, ["lethe-1"]);
      if (!s.run) break;
      if (s.pendingChoice) {
        const forCorp = /trash-encounter|arch-top/.test(choiceIds(s).join());
        s = pick(s, forCorp ? left.shift()! : "grip:");
        continue;
      }
      const access = find(s, (a) => a.type === "access_card");
      if (access.type === "access_card") seen.push(access.cardId);
      s = take(s, access);
    }
    expect(s.run ?? null).toBeNull();
    expect(left).toEqual([]);
    return seen;
  }

  const FUND = "hedge-fund-2";
  const GANKED = "ganked-1";
  const TOP = "arch-top:ganked-1";

  it("Lethe: Ganked! put back on top of R&D is a new card there, accessed again until the limit of 4 is met (ruling 1)", () => {
    // Branch A: the Corp uses Ganked! at the second and third accesses.
    expect(
      accesses(["trash-encounter", TOP, "trash-encounter", TOP, "decline"]),
    ).toEqual([FUND, GANKED, GANKED, GANKED]);
    // Even put back once more after the fourth, no fifth card is accessed.
    expect(
      accesses([
        "trash-encounter",
        TOP,
        "trash-encounter",
        TOP,
        "trash-encounter",
        TOP,
      ]),
    ).toEqual([FUND, GANKED, GANKED, GANKED]);

    // Branch B: it stays in R&D at the third access.
    expect(accesses(["trash-encounter", TOP, "decline"])).toEqual([
      FUND,
      GANKED,
      GANKED,
      "ice-wall-1",
    ]);

    // The comparison cases: Ganked! is not put back on top.
    for (const answer of ["arch-bottom:ganked-1", "decline"]) {
      expect(accesses(["trash-encounter", answer])).toEqual([
        FUND,
        GANKED,
        "ice-wall-1",
        "enigma-1",
      ]);
    }
  });
});

// ---------------------------------------------------------------------------
// Lionsmane
// ---------------------------------------------------------------------------

describe("Lionsmane (CR 6.1.5, 6.1.4c, 1.16.1)", () => {
  const offersJackOut = (s: GameState) =>
    s.pendingChoice?.chooser === "runner" &&
    s.pendingChoice.options.some((o) => /jack out/i.test(o.label));

  it("Lionsmane: encountered on an access outside a run, it still lets the Runner jack out, which ends the encounter without the damage (ruling 1)", () => {
    let s = game({
      hq: ["lionsmane", "ganked", "project-atlas"],
      grip: ["gang-sign", ...Array.from({ length: 5 }, () => "sure-gamble")],
    });
    s = corpInstall(s, "lionsmane-1", { ice: "hq" });
    s = corpInstall(s, "project-atlas-1", "new");
    s = toRunnerAction(s);
    s.runner.credits = 30; // pool for the install and Lionsmane's 3 credits
    s = runnerInstall(s, "gang-sign-1");
    // A run on HQ, so that the Corp rezzes Lionsmane; the Runner jacks out.
    s = goOn(run(s, "hq"), undefined, ["lionsmane-1"]);
    s = goOn(pick(s, "unless-pay"));
    s = goOn(pickLabel(s, /jack out/i));
    expect(s.run ?? null).toBeNull();

    s = toCorpAction(s);
    for (let i = 0; i < 3; i++) s = advance(s, "project-atlas-1");
    s = score(s, "project-atlas-1");
    s = accessFromHq(drive(s, canAccess), "ganked-1");
    const grip = s.runner.hand.length;
    s = outsideRun(pick(s, "trash-encounter"));
    expect(s.runner.hand.length).toBe(grip - 2); // the first subroutine
    s = outsideRun(pick(s, "unless-pay")); // 3 credits for the second
    expect(s.runner.hand.length).toBe(grip - 2);
    expect(offersJackOut(s)).toBe(true);

    const out = outsideRun(pickLabel(s, /jack out/i));
    expect(out.runner.hand.length).toBe(grip - 2);
    expect(out.run?.encounter ?? null).toBeNull();

    // The comparison case: the Runner does not jack out.
    const stay = outsideRun(pick(s, "unless-instruction"));
    expect(stay.runner.hand.length).toBe(grip - 4);
  });

  /** Pass and take damage until a choice opens or the Corp may act again. */
  function outsideRun(s: GameState): GameState {
    for (let i = 0; i < 40 && !s.pendingChoice; i++) {
      if (s.timingKey === "corp.takeAction") return s;
      const next = (["accept_damage", "pass_window"] as const)
        .map((t) => legalActions(s).find((a) => a.type === t))
        .find(Boolean);
      if (!next) return s;
      s = take(s, next);
    }
    return s;
  }

  it.skip("Lionsmane: its third subroutine, resolved by Unleash with no run, still lets the Runner jack out to avoid the damage (ruling 1; filed, area 11, CR 6.1.5: outside an encounter the Runner is not asked and takes the damage)", () => {
    let s = game({
      hq: ["lionsmane", "unleash"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(corpInstall(s, "lionsmane-1", { ice: "hq" }));
    s = toCorpAction(endTurn(s));
    s.runner.tags = 1; // pool: Unleash's additional cost
    const grip = s.runner.hand.length;
    s = play(s, "unleash-1");
    if (s.pendingChoice?.options.some((o) => o.id.includes("unleash-rez"))) {
      s = pick(s, "unleash-rez:lionsmane-1");
    }
    expect(s.runner.tags).toBe(0);
    s = outsideRun(pick(s, "unleash-sub:lionsmane-1:2"));
    expect(offersJackOut(s)).toBe(true);
    const out = outsideRun(pickLabel(s, /jack out/i));
    expect(out.runner.hand.length).toBe(grip);
    const stay = outsideRun(pick(s, "unless-instruction"));
    expect(stay.runner.hand.length).toBe(grip - 2);
  });
});

// ---------------------------------------------------------------------------
// Loki
// ---------------------------------------------------------------------------

describe("Loki (CR 1.13.10, 9.1.3b)", () => {
  /** Mausolus on R&D, rezzed by a run; Loki on HQ, not yet rezzed. */
  function board(more: readonly string[]): GameState {
    let s = game({
      hq: ["loki", "mausolus", ...more],
      grip: Array.from({ length: 5 }, () => "sure-gamble"),
    });
    s = corpInstall(s, "loki-1", { ice: "hq" });
    s = corpInstall(s, "mausolus-1", { ice: "rd" });
    for (const c of more) s = rez(corpInstall(s, `${c}-1`, "new"), `${c}-1`);
    s = toRunnerAction(s);
    s = goOn(goOn(run(s, "rd"), undefined, ["mausolus-1"]));
    expect(isRezzed(s, "mausolus-1")).toBe(true);
    return s;
  }

  const tokens = (s: GameState, id: string) =>
    s.cards[id]!.advancementCounters ?? 0;

  /** The Corp chooses Mausolus and its subroutines resolve on Loki. */
  function copied(s: GameState) {
    const { credits } = s.corp;
    const { tags, hand } = s.runner;
    s = goOn(pick(s, "loki:mausolus-1"), pastIce);
    return {
      s,
      gained: s.corp.credits - credits,
      damage: hand.length - s.runner.hand.length,
      tags: s.runner.tags - tags,
    };
  }

  it("Loki: the subroutines it copies from Mausolus count the advancement counters on Loki, not those on Mausolus (ruling 3)", () => {
    // Position 1: 3 counters on Mausolus, none on Loki.
    let s = toCorpAction(endTurn(toRunnerAction(board([]))));
    for (let i = 0; i < 3; i++) s = advance(s, "mausolus-1");
    s = goOn(run(toRunnerAction(s), "hq"), undefined, ["loki-1"]);
    expect([tokens(s, "mausolus-1"), tokens(s, "loki-1")]).toEqual([3, 0]);
    const small = copied(s);
    expect(small).toMatchObject({ gained: 1, damage: 1, tags: 1 });
    // The run goes on to Loki's own subroutine, which asks the Runner.
    expect(small.s.run?.encounter?.iceId).toBe("loki-1");
    expect(small.s.pendingChoice?.chooser).toBe("runner");
    expect(small.s.pendingChoice?.options.map((o) => o.label)).toContainEqual(
      expect.stringMatching(/shuffle/i),
    );

    // Position 2: Anson Rose gathers 3 counters in 3 turns and moves them to
    // Loki as it is rezzed; Mausolus has none.
    let t = board(["anson-rose"]);
    for (let i = 0; i < 3; i++) t = nextRunnerTurn(t);
    t = goOn(run(t, "hq"), undefined, ["loki-1"]);
    t = goOn(pick(t, "loki-1:3"));
    expect([tokens(t, "mausolus-1"), tokens(t, "loki-1")]).toEqual([0, 3]);
    const large = copied(t);
    expect(large).toMatchObject({ gained: 3, damage: 3, tags: 1 });
    // The run ended before Loki's own subroutine: no choice, no shuffle.
    expect(large.s.run ?? null).toBeNull();
    expect(large.s.pendingChoice ?? null).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Lycian Multi-Munition
// ---------------------------------------------------------------------------

const LYCIAN = "lycian-multi-munition-1";

/** The Corp rezzed Lycian Multi-Munition: name `subtypes` and go on. */
function chooseSubtypes(s: GameState, subtypes: readonly string[]): GameState {
  for (const t of subtypes) s = pick(s, `lycian:${t}`);
  return s.pendingChoice ? pick(s, "lycian-done") : s;
}

describe("Lycian Multi-Munition (CR 9.10.1, 9.1.9a)", () => {
  /** Rezzed as a barrier in a run on HQ this turn, with 2 clicks left. */
  function barrier(): GameState {
    let s = game({
      hq: ["lycian-multi-munition"],
      grip: ["hush", "corroder"],
    });
    s = toRunnerAction(corpInstall(s, LYCIAN, { ice: "hq" }));
    s.runner.credits = 30; // pool for the installs and breaks
    s = runnerInstall(s, "corroder-1");
    s = goOn(run(s, "hq"), undefined, [LYCIAN]);
    s = goOn(chooseSubtypes(s, ["barrier"]));
    expect(s.run ?? null).toBeNull();
    return toRunnerAction(s);
  }

  /** Run HQ again: still only a barrier, breakable by a fracter. */
  function expectStillBarrier(s: GameState): void {
    s = goOn(run(s, "hq"), inEncounterWindow(LYCIAN));
    expect(inEncounterWindow(LYCIAN)(s)).toBe(true);
    // Corroder (strength 2) can break all three of its subroutines.
    const breaks = pumpAndBreak(s, "corroder-1", "corroder-pump", 0, [0, 1, 2]);
    expect(broken(breaks)).toEqual([true, true, true]);
    // Unbroken, only the barrier subroutine does anything.
    const { credits, clicks } = s.runner;
    const corp = s.corp.credits;
    s = goOn(s, pastIce);
    expect(s.run ?? null).toBeNull();
    expect(s.corp.credits).toBe(corp + 1);
    expect(s.runner.credits).toBe(credits);
    expect(s.runner.clicks).toBe(clicks);
    expect(s.runner.installed).toContain("corroder-1");
  }

  it("Lycian Multi-Munition: Hush hosted on it does not take away the subtype it already gained (ruling 1; the same turn)", () => {
    expectStillBarrier(hostOnIce(barrier(), "hush-1", LYCIAN));
  });

  it("Lycian Multi-Munition: without Hush it is derezzed when the turn ends (ruling 1; the comparison case)", () => {
    const s = barrier();
    expect(isRezzed(s, LYCIAN)).toBe(true);
    expect(isRezzed(toCorpAction(endTurn(s)), LYCIAN)).toBe(false);
  });

  it.skip("Lycian Multi-Munition: with Hush hosted on it, it is not derezzed when a turn ends and is still a barrier in later turns (ruling 1; filed, area 10, CR 9.1.9a: it is derezzed though Hush took that ability away)", () => {
    let s = hostOnIce(barrier(), "hush-1", LYCIAN);
    s = toCorpAction(endTurn(s));
    expect(isRezzed(s, LYCIAN)).toBe(true);
    s = toRunnerAction(endTurn(s));
    expect(isRezzed(s, LYCIAN)).toBe(true);
    expectStillBarrier(s);
  });

  it("Lycian Multi-Munition: as a sentry only it still has 3 subroutines, so breaking 1 is not a full break and breaking 3 is (ruling 2; CR 6.5.7a)", () => {
    let s = game({ hq: ["lycian-multi-munition"], grip: ["bukhgalter"] });
    s = toRunnerAction(corpInstall(s, LYCIAN, { ice: "hq" }));
    s.runner.credits = 30; // pool for the install and breaks
    s = runnerInstall(s, "bukhgalter-1");
    s = goOn(run(s, "hq"), undefined, [LYCIAN]);
    s = goOn(chooseSubtypes(s, ["sentry"]), inEncounterWindow(LYCIAN));
    expect(broken(s)).toEqual([false, false, false]);
    const { credits } = s.runner;
    const after = (subs: readonly number[]) => {
      const x = pumpAndBreak(s, "bukhgalter-1", "bukhgalter-pump", 0, subs);
      return goOn(x, pastIce).runner.credits;
    };
    expect(after([1])).toBe(credits - 1);
    expect(after([0, 1, 2])).toBe(credits - 3 + 2);
  });

  it("Lycian Multi-Munition: Tsakhia replaces each of its 3 subroutines, those that would do nothing too, for 3 net damage (ruling 2; CR 9.8.9)", () => {
    const encounter = (answer: string) => {
      let s = game({
        hq: ["lycian-multi-munition"],
        grip: [
          "tsakhia-bankhar-gantulga",
          "corroder",
          ...Array.from({ length: 4 }, () => "sure-gamble"),
        ],
      });
      s = toRunnerAction(corpInstall(s, LYCIAN, { ice: "hq" }));
      s.runner.credits = 30; // pool for the installs
      s = runnerInstall(s, "tsakhia-bankhar-gantulga-1");
      s = tsakhiaTurn(runnerInstall(s, "corroder-1"), answer);
      s = goOn(run(s, "hq"), undefined, [LYCIAN]);
      const grip = s.runner.hand.length;
      s = goOn(chooseSubtypes(s, ["sentry"]), pastIce);
      expect(pastIce(s)).toBe(true);
      return { s, damage: grip - s.runner.hand.length };
    };

    const replaced = encounter("hq");
    expect(replaced.damage).toBe(3);
    expect(replaced.s.runner.installed).toContain("corroder-1");

    // The comparison case: Tsakhia names no server.
    const plain = encounter("decline");
    expect(plain.damage).toBe(0);
    expect(plain.s.runner.discardPile).toEqual(["corroder-1"]);
  });

  /** The encounter with Lycian (all 3 subtypes) in front of ZATO City Grid. */
  function zatoOffer(): GameState {
    let s = game({
      hq: ["lycian-multi-munition", "zato-city-grid"],
      grip: ["corroder"],
    });
    s = corpInstall(s, "zato-city-grid-1", "new");
    const remote = serverOf(s, "zato-city-grid-1");
    s = rez(corpInstall(s, LYCIAN, { ice: remote }), "zato-city-grid-1");
    s = toRunnerAction(s);
    s.runner.credits = 30; // pool for the install and the code gate subroutine
    s = runnerInstall(s, "corroder-1");
    s = goOn(run(s, remote), undefined, [LYCIAN]);
    s = goOn(chooseSubtypes(s, ["code gate", "sentry", "barrier"]));
    expect(s.pendingChoice?.sourceId).toBe("zato-city-grid-1");
    return s;
  }

  it("Lycian Multi-Munition: when ZATO City Grid does not trash it, its subroutines take effect for every subtype chosen (ruling 3; the comparison case; CR 9.10.1)", () => {
    const start = zatoOffer();
    const s = goOn(pick(start, "decline"), pastIce);
    expect(isRezzed(s, LYCIAN)).toBe(true);
    expect(s.runner.credits).toBe(start.runner.credits - 1);
    expect(s.runner.clicks).toBe(start.runner.clicks - 1);
    expect(s.runner.discardPile).toEqual(["corroder-1"]);
    expect(s.corp.credits).toBe(start.corp.credits + 1);
    expect(s.run ?? null).toBeNull();
  });

  it.skip("Lycian Multi-Munition: trashed by ZATO City Grid it has lost its chosen subtypes, so the subroutine resolved does nothing (ruling 3; filed, area 10, CR 10.3.4: the subroutine still finds the subtypes and takes effect)", () => {
    const start = zatoOffer();
    for (const sub of [0, 1, 2]) {
      const s = goOn(pick(start, `zato:${sub}`), pastIce);
      expect(s.corp.discardPile).toContain(LYCIAN);
      expect(s.runner.credits).toBe(start.runner.credits);
      expect(s.runner.clicks).toBe(start.runner.clicks);
      expect(s.runner.installed).toContain("corroder-1");
      expect(s.corp.credits).toBe(start.corp.credits);
      expect(pastIce(s)).toBe(true);
    }
  });

  it("Lycian Multi-Munition: turned faceup in Archives by Nanisivik Grid it is no barrier or sentry, so its subroutine does nothing (ruling 4; CR 1.8.4b, 2.16.4)", () => {
    /** Approach HQ with `ice` facedown in Archives and Nanisivik Grid rezzed. */
    const approach = (ice: string) => {
      let s = game({
        hq: [
          ice,
          "nanisivik-grid",
          ...Array.from({ length: 5 }, () => "hedge-fund"),
        ],
        grip: ["corroder"],
      });
      s = corpInstall(s, "nanisivik-grid-1", { root: "hq" });
      s = rez(s, "nanisivik-grid-1");
      while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
      // The Corp discards down to 5 cards: `ice` and one Hedge Fund.
      s = drive(s, (x) => x.activeSide === "runner");
      s = pick(s, `choose-card:${ice}-1`);
      while (s.pendingChoice) s = pick(s, "choose-card:");
      s = toRunnerAction(s);
      expect(s.corp.discardPile).toContain(`${ice}-1`);
      expect(s.cards[`${ice}-1`]!.faceup).toBe(false);
      s = runnerInstall(s, "corroder-1");
      return goOn(run(s, "hq"));
    };

    const start = approach("lycian-multi-munition");
    for (const sub of [0, 1, 2]) {
      let s = pick(start, `flip:${LYCIAN}:${sub}`);
      expect(s.pendingChoice?.chooser).not.toBe("corp"); // no subtypes to name
      s = goOn(s, canAccess);
      expect(canAccess(s)).toBe(true); // the run goes on to the breach
      expect(s.corp.discardPile).toContain(LYCIAN);
      expect(s.cards[LYCIAN]!.faceup).toBe(true);
      expect(s.corp.credits).toBe(start.corp.credits);
      expect(s.runner.credits).toBe(start.runner.credits);
      expect(s.runner.clicks).toBe(start.runner.clicks);
      expect(s.runner.installed).toContain("corroder-1");
    }

    // The comparison case: Vanilla's subroutine needs no subtype.
    const vanilla = goOn(
      pick(approach("vanilla"), "flip:vanilla-1:0"),
      canAccess,
    );
    expect(vanilla.run ?? null).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// M.I.C.
// ---------------------------------------------------------------------------

describe("M.I.C. (CR 6.9.3b, 9.2.7a, 9.2.7b)", () => {
  /**
   * Pass M.I.C. (breaking `subs`), break Envelopment's 4 "End the run" and
   * pass priority to the Corp, who uses M.I.C.
   */
  function useMic(subs: readonly number[]): GameState {
    let s = game({
      hq: ["envelopment", "m-i-c"],
      grip: ["corroder", "gordian-blade"],
    });
    s = corpInstall(s, "envelopment-1", { ice: "hq" });
    s = toRunnerAction(corpInstall(s, "m-i-c-1", { ice: "hq" }));
    s.runner.credits = 40; // pool for the installs, pumps and breaks
    s = runnerInstall(s, "corroder-1");
    s = runnerInstall(s, "gordian-blade-1");
    s = goOn(run(s, "hq"), inEncounterWindow("m-i-c-1"), ["m-i-c-1"]);
    s = pumpAndBreak(s, "gordian-blade-1", "gordian-pump", 2, subs);
    s = goOn(s, inEncounterWindow("envelopment-1"), ["envelopment-1"]);
    expect(s.cards["envelopment-1"]!.powerCounters).toBe(4);
    s = pumpAndBreak(s, "corroder-1", "corroder-pump", 3, [0, 1, 2, 3]);
    s = take(s, { type: "pass_window" });
    s = take(s, find(s, ability("m-i-c-1", "mic-trash-etr")));
    expect(s.corp.discardPile).toEqual(["m-i-c-1"]);
    return s;
  }

  it("M.I.C.: the Corp can use it after the breaks and before the subroutines, so with no click to spend the run ends and Envelopment is not trashed (ruling 1)", () => {
    // M.I.C.'s own subroutines took the Runner's last click.
    let s = useMic([2]);
    expect(s.runner.clicks).toBe(0);
    s = goOn(s);
    expect(s.pendingChoice ?? null).toBeNull();
    expect(s.run ?? null).toBeNull();
    expect(isRezzed(s, "envelopment-1")).toBe(true);
    expect(s.servers.hq!.ice).toEqual(["envelopment-1"]);

    // The comparison case: the Runner has a click and spends it.
    let c = useMic([0, 1, 2]);
    expect(c.runner.clicks).toBe(1);
    c = goOn(pick(c, "unless-pay"), pastIce);
    expect(c.runner.clicks).toBe(0);
    expect(pastIce(c)).toBe(true);
    expect(c.corp.discardPile).toContain("envelopment-1");
  });
});

// ---------------------------------------------------------------------------
// Magnet
// ---------------------------------------------------------------------------

describe("Magnet (CR 9.6.5b, 9.1.9a, 10.3.1a)", () => {
  it("Magnet: a Saci hosted on it triggers when Magnet is derezzed, for 3 credits (ruling 3)", () => {
    let s = game({
      hq: ["magnet", "ice-wall"],
      grip: ["saci", "rubicon-switch"],
    });
    s = corpInstall(s, "magnet-1", { ice: "hq" });
    s = toRunnerAction(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s.runner.credits = 30; // pool for the installs and Rubicon Switch
    s = runnerInstall(s, "rubicon-switch-1");
    s = toRunnerAction(goOn(run(s, "hq"), undefined, ["magnet-1"]));
    expect(isRezzed(s, "magnet-1")).toBe(true);

    const change = (host: string) => {
      let x = toRunnerAction(hostOnIce(s, "saci-1", host));
      const { credits } = x.runner;
      x = take(x, find(x, ability("rubicon-switch-1", "rubicon-switch-derez")));
      x = pick(x, "derez:magnet-1");
      expect(isRezzed(x, "magnet-1")).toBe(false);
      return x.runner.credits - credits;
    };
    expect(change("magnet-1")).toBe(-3 + 3);
    expect(change("ice-wall-1")).toBe(-3);
  });

  it("Magnet: a Saci hosted on it does not trigger when Magnet is rezzed (ruling 4)", () => {
    const rezWithSaci = (ice: string) => {
      let s = game({ hq: [ice], grip: ["saci"] });
      s = toRunnerAction(corpInstall(s, `${ice}-1`, { ice: "hq" }));
      s = hostOnIce(s, "saci-1", `${ice}-1`);
      const { credits } = s.runner;
      s = goOn(run(s, "hq"), inEncounterWindow(`${ice}-1`), [`${ice}-1`]);
      if (s.pendingChoice) s = pick(s, "saci-1");
      s = goOn(s, inEncounterWindow(`${ice}-1`));
      expect(isRezzed(s, `${ice}-1`)).toBe(true);
      expect(s.cards["saci-1"]!.hostId).toBe(`${ice}-1`);
      return s.runner.credits - credits;
    };
    expect(rezWithSaci("magnet")).toBe(0);
    expect(rezWithSaci("ice-wall")).toBe(3);
  });
});
