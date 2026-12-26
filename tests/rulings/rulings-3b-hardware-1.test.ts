/**
 * Official rulings on hardware, TL-rulings-3b batch hardware-1, part 1 (CR
 * audit tool 1.14).
 *
 * Each it() names a card, states what happens in plain words, and ends with
 * the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the only things set
 * directly are the players' credit pools and tags (how they got there is not
 * what a test is about) and which cards each player starts with in HQ and
 * the grip. The expected values come from the printed text and the CR
 * (v26.03), not from the engine.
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
import type { ServerId } from "../../src/state/types/servers.js";
import { setRng } from "../../src/state/rng.js";
import { anyOrder } from "../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";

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

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok)
    throw new Error(
      `${JSON.stringify(action)} at ${s.timingKey}: ${r.error ?? "refused"}`,
    );
  return r.state;
}

const listed = (s: GameState, matches: (a: Action) => boolean): boolean =>
  legalActions(s).some(matches);

function find(s: GameState, matches: (a: Action) => boolean): Action {
  const found = legalActions(s).find(matches);
  if (!found) throw new Error(`the action is not listed at ${s.timingKey}`);
  return found;
}

const ofType = (type: Action["type"]) => (a: Action) => a.type === type;

const isPass = ofType("pass_window");

/** A paid or click ability of a card. */
const ability = (cardId: string, abilityId?: string) => (a: Action) =>
  a.type === "use_paid_ability" &&
  a.cardId === cardId &&
  (abilityId === undefined || a.abilityId === abilityId);

const rezzes = (cardId: string) => (a: Action) =>
  (a.type === "rez_ice" || a.type === "rez_asset") && a.cardId === cardId;

const optionIds = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

/** Take the first option whose id matches. */
function pick(s: GameState, want: RegExp): GameState {
  const optionId = optionIds(s).find((id) => want.test(id));
  if (optionId === undefined)
    throw new Error(`no option ${want}: ${optionIds(s).join(", ")}`);
  return take(s, { type: "choose_option", optionId });
}

/** Who chooses, and for which card. */
const asked = (s: GameState) =>
  s.pendingChoice
    ? { chooser: s.pendingChoice.chooser, sourceId: s.pendingChoice.sourceId }
    : null;

/** Pass windows, for both players, until `stop`, a choice, or no pass is left. */
function pass(
  s: GameState,
  stop: (s: GameState) => boolean = () => false,
): GameState {
  for (let i = 0; i < 80; i++) {
    if (optionIds(s).length === 1 && optionIds(s)[0] === "breach") {
      s = pick(s, /^breach$/);
      continue;
    }
    if (stop(s) || s.pendingChoice || s.done) return s;
    const legal = legalActions(s);
    const next =
      legal.find(ofType("continue_run")) ?? legal.find(ofType("pass_window"));
    if (!next) return s;
    s = take(s, next);
  }
  throw new Error(`pass: no stop at ${s.timingKey}`);
}

/** The Runner may take an action. */
const atAction = (s: GameState): boolean =>
  s.timingKey === "runner.takeAction" && !s.run && !s.pendingChoice;

/** Play the rest of a run, access what is offered, and list what was accessed. */
function finish(s: GameState): { state: GameState; accessed: string[] } {
  const accessed: string[] = [];
  for (let i = 0; i < 40; i++) {
    s = pass(s, atAction);
    if (!s.run || s.pendingChoice) return { state: s, accessed };
    const legal = legalActions(s);
    const next =
      legal.find(ofType("finish_access")) ??
      legal.find(ofType("access_card")) ??
      legal.find(ofType("finish_breach"));
    if (!next) throw new Error(`finish: stuck at ${s.timingKey}`);
    const r = applyAction(s, next);
    if (!r.ok) throw new Error(`finish: ${r.error}`);
    if (next.type === "access_card")
      accessed.push(r.accessedCardId ?? next.cardId);
    s = r.state;
  }
  throw new Error("finish: the run did not end");
}

/** The ids dealt cards get: `<defId>-<n>`, counted in deal order. */
function dealtIds(defIds: readonly string[]): string[] {
  const count: Record<string, number> = {};
  return defIds.map((id) => {
    count[id] = (count[id] ?? 0) + 1;
    return `${id}-${count[id]}`;
  });
}

/**
 * A game at the Corp's first action, with exactly these cards in HQ and the
 * grip, on identities with no ability unless the test names one. The rest of
 * R&D is Hedge Fund and the rest of the stack Sure Gamble. The Corp's 30
 * credits are its pool: how it got them is not what a test is about.
 */
function game(cards: Deal & { hq: string[]; grip: string[] }): GameState {
  const s = newGame({
    corpIdentity: PLAIN_CORP,
    runnerIdentity: PLAIN_RUNNER,
    ...cards,
    rd: [
      "hedge-fund",
      ...(cards.rd ?? []),
      ...Array<string>(8).fill("hedge-fund"),
    ],
    stack: [...(cards.stack ?? []), ...Array<string>(8).fill("sure-gamble")],
  });
  setZone(s, "corp:hq", dealtIds(cards.hq));
  setZone(s, "runner:grip", dealtIds(cards.grip));
  s.corp.credits = 30;
  return s;
}

/**
 * End the Corp's turn, then install cards as the Runner's first actions. The
 * Runner's 40 credits are the pool: not what a test is about.
 */
function toRunner(s: GameState, ...installs: string[]): GameState {
  s = endTurn(s);
  s.runner.credits = 40;
  for (const id of installs) s = runnerInstall(s, id);
  return s;
}

/** Play passively to the Runner's first action of their next turn. */
const nextTurn = (s: GameState): GameState => endTurn(endTurn(s));

const onCard = (cardId: string, hostId: string): Action => ({
  type: "basic_install",
  cardId,
  destination: { kind: "host_card", hostId },
});

const onIce = (cardId: string, iceId: string): Action => ({
  type: "basic_install",
  cardId,
  destination: { kind: "host_ice", iceId },
});

const run = (s: GameState, serverId: ServerId): GameState =>
  act(s, { type: "basic_run", serverId });

const insideJob = (s: GameState, serverId: ServerId): GameState =>
  act(s, { type: "play_event", cardId: "inside-job-1", serverId });

/** The Runner is in the paid ability window of an encounter with this ice. */
const encountering = (iceId: string) => (s: GameState) =>
  s.timingKey === "run.encounterPaw" && s.run?.encounter?.iceId === iceId;

/** Go on with a run, rezzing the named ice, until `stop` or a choice. */
function goOn(
  s: GameState,
  rezIce: string[],
  stop: (s: GameState) => boolean = () => false,
): GameState {
  for (let i = 0; i < 60; i++) {
    s = pass(s, (x) => stop(x) || rezIce.some((id) => listed(x, rezzes(id))));
    if (stop(s) || s.pendingChoice) return s;
    const id = rezIce.find((ice) => listed(s, rezzes(ice)));
    if (!id) return s;
    s = take(s, find(s, rezzes(id)));
  }
  throw new Error("goOn: no stop");
}

/** Run a server and go on to the encounter with a piece of ice on it. */
const runTo = (s: GameState, serverId: ServerId, iceId: string): GameState =>
  goOn(run(s, serverId), [iceId], encountering(iceId));

const hostedOn = (s: GameState, hostId: string): string[] =>
  Object.values(s.cards)
    .filter((c) => c.hostId === hostId)
    .map((c) => c.id);

/** The damage is about to be done, and can still be prevented. */
const damageWaits = (s: GameState): boolean =>
  listed(s, ofType("accept_damage"));
const acceptDamage = (s: GameState): GameState =>
  take(s, { type: "accept_damage" });

/** End of turn: discard to hand size, choosing exactly these cards. */
function discard(s: GameState, ...ids: string[]): GameState {
  s = take(pass(s), { type: "discard_to_hand_size" });
  for (const id of ids) s = pick(s, new RegExp(`^choose-card:${id}$`));
  return s;
}

/** Spend the Runner's remaining clicks for credits, to the discard step. */
function spendClicks(s: GameState): GameState {
  s = pass(s, atAction);
  while (atAction(s) && s.runner.clicks > 0)
    s = pass(act(s, { type: "basic_gain_credit" }), atAction);
  return s;
}

// ---------------------------------------------------------------------------
// Adjusted Matrix
// ---------------------------------------------------------------------------

describe("Adjusted Matrix (CR 9.3.3e, 10.3.1e, 10.3.1g, 1.13.6c)", () => {
  /** Losing a click to break a subroutine, the ability the host gains. */
  const clickBreak = (a: Action) =>
    "abilityId" in a && a.abilityId === "adjusted-matrix-lose-click-break";

  /** Ice Wall protects HQ; the Runner has installed the named card. */
  const setUp = (first: string, ...others: string[]): GameState =>
    toRunner(
      corpInstall(
        game({ hq: ["ice-wall"], grip: [first, ...others, "adjusted-matrix"] }),
        "ice-wall-1",
        { ice: "hq" },
      ),
      `${first}-1`,
    );

  it.skip("Adjusted Matrix: installed on a Corroder that Dinosaurus hosts, it makes Corroder AI, so both go to the heap and Dinosaurus stays (ruling 2; filed, area 10, CR 10.3.1e: Corroder stays on Dinosaurus as an AI breaker)", () => {
    let s = setUp("dinosaurus", "corroder");
    s = act(s, onCard("corroder-1", "dinosaurus-1"));
    expect(hostedOn(s, "dinosaurus-1")).toEqual(["corroder-1"]);
    const { credits } = s.runner;
    s = act(s, onCard("adjusted-matrix-1", "corroder-1"));
    expect(s.runner.credits).toBe(credits - 5);
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["corroder-1", "adjusted-matrix-1"]),
    );
    expect(s.runner.installed).toEqual(["dinosaurus-1"]);
    expect(hostedOn(s, "dinosaurus-1")).toEqual([]);
  });

  it("Adjusted Matrix: a Corroder that already hosts Dedicated Processor keeps both, can lose a click to break, and still has the +4 strength ability (ruling 2)", () => {
    let s = setUp("corroder", "dedicated-processor");
    s = act(s, onCard("dedicated-processor-1", "corroder-1"));
    s = act(s, onCard("adjusted-matrix-1", "corroder-1"));
    s = runTo(nextTurn(s), "hq", "ice-wall-1");
    expect(s.runner.discardPile).toEqual([]);
    expect(anyOrder(hostedOn(s, "corroder-1"))).toEqual(
      anyOrder(["dedicated-processor-1", "adjusted-matrix-1"]),
    );
    expect(s.cards["corroder-1"]!.subtypes).toContain("ai");
    const { clicks, credits } = s.runner;
    const pumped = take(
      s,
      find(s, ability("corroder-1", "dedicated-processor-pump")),
    );
    expect(pumped.runner.credits).toBe(credits - 2);
    const clicked = take(s, find(s, clickBreak));
    expect(clicked.runner.clicks).toBe(clicks - 1);
    expect(clicked.runner.credits).toBe(credits);
    // The only subroutine is broken, so the run goes on into HQ.
    const broken = clicked.pendingChoice ? pick(clicked, /break:0$/) : clicked;
    expect(finish(broken).accessed).toHaveLength(1);
    // Control: with it unbroken the run ends outside.
    expect(finish(s).accessed).toEqual([]);
  });

  it("Adjusted Matrix: control, on a Corroder installed normally with no other hardware, both stay installed (ruling 2)", () => {
    let s = act(setUp("corroder"), onCard("adjusted-matrix-1", "corroder-1"));
    s = pass(s, atAction);
    expect(hostedOn(s, "corroder-1")).toEqual(["adjusted-matrix-1"]);
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["corroder-1", "adjusted-matrix-1"]),
    );
    expect(s.runner.discardPile).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// AirbladeX (JSRF Ed.)
// ---------------------------------------------------------------------------

describe("AirbladeX (JSRF Ed.) (CR 1.16.11b, 9.2.9c, 9.2.9e, 9.6.14a, 9.6.15c)", () => {
  const BLADE = "airbladex-jsrf-ed-1";
  const preventDamage = ability(BLADE, "airblade-prevent-damage");
  const preventEncounter = ability(BLADE, "airblade-prevent-encounter");
  const counters = (s: GameState, id = BLADE) => s.cards[id]!.powerCounters;

  /** AirbladeX with its 3 counters, and 5 other cards in the grip. */
  const blade = (s: GameState): GameState => {
    s = toRunner(s, BLADE);
    expect(counters(s)).toBe(3);
    expect(s.runner.hand).toHaveLength(5);
    return s;
  };
  const GRIP = [
    "airbladex-jsrf-ed",
    "sure-gamble",
    "corroder",
    "corroder",
    "corroder",
    "corroder",
  ];

  /** The named ice alone on HQ, encountered. */
  const against = (ice: string, ...others: string[]): GameState => {
    let s = corpInstall(
      game({ hq: [ice, ...others], grip: GRIP }),
      `${ice}-1`,
      {
        ice: "hq",
      },
    );
    for (const id of others)
      s = rez(corpInstall(s, `${id}-1`, "new"), `${id}-1`);
    return runTo(blade(s), "hq", `${ice}-1`);
  };

  /** Karunā's first subroutine is about to do its 2 net damage. */
  const karuna = (...others: string[]): GameState => {
    const s = pass(against("karuna", ...others), damageWaits);
    expect(damageWaits(s)).toBe(true);
    expect(s.runner.discardPile).toEqual([]);
    return s;
  };

  it.skip("AirbladeX (JSRF Ed.): the 3 net damage suffered as Semak-samun's cost cannot be prevented with its counters (ruling 1; filed, area 11, CR 1.16.11b: the Runner may spend counters on damage that pays a cost)", () => {
    let s = pass(against("semak-samun"));
    expect(asked(s)?.chooser).toBe("runner");
    s = pick(s, /pay/);
    expect(listed(s, preventDamage)).toBe(false);
    if (damageWaits(s)) s = acceptDamage(s);
    expect(s.runner.discardPile).toHaveLength(3);
    expect(s.runner.hand).toHaveLength(2);
    expect(counters(s)).toBe(3);
    expect(s.run?.attackedServerId).toBe("hq");
  });

  it("AirbladeX (JSRF Ed.): control, the net damage from a Karunā subroutine is no cost, so its counters may prevent it (ruling 1; CR 1.16.1a)", () => {
    const s = karuna();
    expect(listed(s, preventDamage)).toBe(true);
  });

  it("AirbladeX (JSRF Ed.): the Runner prevents both points on their turn, and Prāna Condenser gets no counter and the Corp no credits (ruling 2; CR 9.2.1)", () => {
    const start = karuna("prana-condenser");
    const { credits } = start.corp;
    let s = take(start, find(start, preventDamage));
    s = take(s, find(s, preventDamage));
    if (damageWaits(s)) s = acceptDamage(s);
    expect(s.runner.discardPile).toEqual([]);
    expect(counters(s)).toBe(1);
    expect(counters(s, "prana-condenser-1") ?? 0).toBe(0);
    expect(s.corp.credits).toBe(credits);

    // Control: the Runner prevents nothing, and Prāna Condenser prevents 1.
    let t = take(start, find(start, ability("prana-condenser-1")));
    expect(counters(t, "prana-condenser-1")).toBe(1);
    expect(t.corp.credits).toBe(credits + 3);
    t = acceptDamage(t);
    expect(t.runner.discardPile).toHaveLength(1);
    expect(counters(t)).toBe(3);
  });

  it.skip("AirbladeX (JSRF Ed.): on the Runner's turn only the Runner may prevent at first, and Prāna Condenser waits until they pass (ruling 2; filed, area 11, CR 9.2.9c: both players' preventions are listed at once)", () => {
    const s = karuna("prana-condenser");
    expect(listed(s, preventDamage)).toBe(true);
    expect(listed(s, ability("prana-condenser-1"))).toBe(false);
  });

  it("AirbladeX (JSRF Ed.): it may prevent Saisentan's encounter ability before a card type is named, and then none is and no trashed card adds damage (ruling 3)", () => {
    const start = goOn(
      run(
        blade(
          corpInstall(game({ hq: ["saisentan"], grip: GRIP }), "saisentan-1", {
            ice: "hq",
          }),
        ),
        "hq",
      ),
      ["saisentan-1"],
      (x) => listed(x, preventEncounter),
    );
    expect(listed(start, preventEncounter)).toBe(true);
    expect(start.pendingChoice).toBeFalsy();
    // The first card trashed is the grip's only event.
    setRng(() => 0);
    const heapAfter = (s: GameState): string[] => {
      for (let i = 0; i < 20 && s.timingKey !== "run.passIcePaw"; i++) {
        expect(s.pendingChoice).toBeFalsy();
        s = damageWaits(s) ? acceptDamage(s) : take(s, find(s, isPass));
      }
      expect(s.timingKey).toBe("run.passIcePaw");
      return s.runner.discardPile;
    };
    const prevented = take(start, find(start, preventEncounter));
    expect(counters(prevented)).toBe(2);
    const heap = heapAfter(prevented);
    expect(heap).toHaveLength(3);
    expect(heap).toContain("sure-gamble-1");

    // Control: not prevented, the Corp names a type; the event adds 1 damage.
    const named = pass(start);
    expect(asked(named)).toEqual({ chooser: "corp", sourceId: "saisentan-1" });
    expect(counters(named)).toBe(3);
    expect(heapAfter(pick(named, /event/))).toHaveLength(4);
    expect(heapAfter(pick(named, /hardware/))).toHaveLength(3);
  });

  /** A remote with a rezzed ZATO City Grid and Karunā, at the encounter. */
  const zato = (): GameState => {
    let s = game({ hq: ["zato-city-grid", "karuna"], grip: GRIP });
    s = corpInstall(s, "zato-city-grid-1", "new");
    const remote = serverOf(s, "zato-city-grid-1");
    s = corpInstall(rez(s, "zato-city-grid-1"), "karuna-1", { ice: remote });
    return goOn(
      run(blade(s), remote),
      ["karuna-1"],
      (x) => x.run?.phase === "encounter_ice",
    );
  };

  it.skip("AirbladeX (JSRF Ed.): with ZATO City Grid the Corp names a subroutine, the Runner may then prevent the ability, and only then does the Corp decide to trash the ice (ruling 4; filed, area 11, CR 9.6.15c: the Corp names and trashes in one choice and the Runner is never asked)", () => {
    let s = pick(zato(), /1$/);
    expect(s.cards["karuna-1"]!.zone).toMatch(/:ice$/);
    expect(s.pendingChoice).toBeFalsy();
    expect(listed(s, preventEncounter)).toBe(true);
    s = take(s, find(s, preventEncounter));
    expect(counters(s)).toBe(2);
    s = pass(s, encountering("karuna-1"));
    expect(encountering("karuna-1")(s)).toBe(true);
    expect(s.cards["karuna-1"]!.zone).toMatch(/:ice$/);
    expect(s.runner.discardPile).toEqual([]);
  });

  it("AirbladeX (JSRF Ed.): control, ZATO City Grid's ability is not prevented, so the Corp trashes Karunā and its named subroutine does 2 net damage (ruling 4)", () => {
    let s = pick(zato(), /1$/);
    // Asked separately or not, the Corp trashes the ice.
    if (s.pendingChoice) s = pick(s, /trash|yes/);
    if (damageWaits(s)) s = acceptDamage(s);
    expect(s.corp.discardPile).toContain("karuna-1");
    expect(s.runner.discardPile).toHaveLength(2);
    expect(counters(s)).toBe(3);
  });

  it("AirbladeX (JSRF Ed.): two counters may be spent on the same 2 net damage, which then trashes nothing (ruling 5)", () => {
    const start = karuna();
    const once = take(start, find(start, preventDamage));
    let s = take(once, find(once, preventDamage));
    if (damageWaits(s)) s = acceptDamage(s);
    expect(s.runner.discardPile).toEqual([]);
    expect(counters(s)).toBe(1);

    // Control: one counter leaves 1 damage.
    const t = acceptDamage(once);
    expect(t.runner.discardPile).toHaveLength(1);
    expect(counters(t)).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Amanuensis
// ---------------------------------------------------------------------------

describe("Amanuensis (CR 9.6.5c, 1.14.5a)", () => {
  const AMANUENSIS = "amanuensis-1";
  const counters = (s: GameState) => s.cards[AMANUENSIS]!.powerCounters;

  /**
   * The Runner has 2 tags (set directly: how they got them is not the
   * point) and 5 cards in the grip, and Amanuensis got its counter as the
   * Runner's turn ended. It is the Corp's turn.
   */
  function tagged(): GameState {
    let s = game({
      hq: ["end-of-the-line"],
      grip: [
        "amanuensis",
        "networking",
        "corroder",
        "corroder",
        "corroder",
        "corroder",
      ],
    });
    s = toRunner(s, AMANUENSIS);
    s.runner.tags = 2;
    s = endTurn(s);
    expect(counters(s)).toBe(1);
    expect(s.runner.tags).toBe(2);
    expect(s.runner.hand).toHaveLength(5);
    return s;
  }

  it.skip("Amanuensis: a tag the Corp removes to play End of the Line does not let the Runner draw (ruling 1; filed, area 15, CR 1.14.5a: the Runner is offered the draw when the Corp removes the tag)", () => {
    let s = act(tagged(), {
      type: "play_operation",
      cardId: "end-of-the-line-1",
    });
    expect(asked(s)).toBeNull();
    if (damageWaits(s)) s = acceptDamage(s);
    expect(s.runner.tags).toBe(1);
    expect(counters(s)).toBe(1);
    expect(s.runner.discardPile).toHaveLength(4);
    expect(s.runner.hand).toHaveLength(1);
  });

  it.skip("Amanuensis: control, the Runner removes a tag with the basic action and may spend the counter to draw 2 cards (ruling 1; filed, area 15, CR 9.6.5a: the basic action never offers the draw)", () => {
    let s = act(endTurn(tagged()), { type: "basic_remove_tag" });
    expect(s.runner.tags).toBe(1);
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: AMANUENSIS });
    s = pick(s, /draw/);
    expect(counters(s)).toBe(0);
    expect(s.runner.hand).toHaveLength(7);
  });

  it("Amanuensis: control, the Runner removes a tag with Networking and may spend the counter to draw 2 cards (ruling 1; CR 9.6.5a)", () => {
    let s = act(endTurn(tagged()), {
      type: "play_event",
      cardId: "networking-1",
    });
    expect(s.runner.tags).toBe(1);
    // Networking's own offer to return to the grip may come first.
    if (asked(s)?.sourceId === "networking-1") s = pick(s, /decline/);
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: AMANUENSIS });
    const inGrip = s.runner.hand.length;
    s = pick(s, /draw/);
    expect(counters(s) ?? 0).toBe(0);
    expect(s.runner.hand).toHaveLength(inGrip + 2);
  });
});

// ---------------------------------------------------------------------------
// Aniccam
// ---------------------------------------------------------------------------

describe("Aniccam (CR 1.13.13, 10.3.1g, 1.8.4b)", () => {
  /**
   * World Tree trashes a Read-Write Share that hosts one card, on the first
   * successful run of the Runner's second turn. Returns the state once
   * World Tree is done, and the grip before.
   */
  function trashHost(hosted: string): { state: GameState; grip: string[] } {
    let s = game({
      hq: [],
      grip: ["aniccam", "world-tree", "read-write-share", hosted],
    });
    s = toRunner(s, "aniccam-1", "world-tree-1");
    s = act(s, {
      type: "basic_install",
      cardId: "read-write-share-1",
      destination: { kind: "installed" },
    });
    s = pick(s, new RegExp(`${hosted}-1$`));
    expect(hostedOn(s, "read-write-share-1")).toEqual([`${hosted}-1`]);
    s = endTurn(s);
    // The Corp's turn, then Read-Write Share asks as the next turn begins.
    for (let i = 0; i < 3; i++)
      s = pass(
        act(s, { type: "basic_gain_credit" }),
        (x) => x.timingKey === "corp.takeAction",
      );
    if (listed(s, ofType("discard_to_hand_size")))
      s = take(s, { type: "discard_to_hand_size" });
    s = pass(s, atAction);
    expect(asked(s)?.sourceId).toBe("read-write-share-1");
    s = pass(pick(s, /decline/), atAction);
    expect(s.runner.discardPile).toEqual([]);
    s = pass(run(s, "archives"));
    const grip = [...s.runner.hand];
    s = pick(s, /^trash:read-write-share-1$/);
    // Sure Gamble is all the stack holds: World Tree finds no hardware.
    if (asked(s)?.sourceId === "world-tree-1") s = pick(s, /find-nothing/);
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["read-write-share-1", `${hosted}-1`]),
    );
    return { state: s, grip };
  }

  it.skip("Aniccam: an event trashed because its host Read-Write Share was trashed makes the Runner draw 1 card (ruling 3; filed, area 10, CR 10.3.1g: a hosted event trashed with its host never counts for Aniccam)", () => {
    const { state, grip } = trashHost("diesel");
    expect(state.runner.hand).toHaveLength(grip.length + 1);
  });

  it("Aniccam: control, a hosted program trashed the same way draws nothing (ruling 3)", () => {
    const { state, grip } = trashHost("corroder");
    expect(state.runner.hand).toEqual(grip);
  });
});

// ---------------------------------------------------------------------------
// Basilar Synthgland 2KVJ
// ---------------------------------------------------------------------------

describe("Basilar Synthgland 2KVJ (CR 1.11.2, 5.7.1a)", () => {
  it("Basilar Synthgland 2KVJ: installing it does 2 core damage and gives no click this turn; the next turn has 5 (ruling 1)", () => {
    const start = endTurn(
      game({
        hq: [],
        grip: ["basilar-synthgland-2kvj", "corroder", "corroder", "corroder"],
      }),
    );
    start.runner.credits = 40; // the pool: not what this is about
    expect(start.runner.clicks).toBe(4);
    let s = runnerInstall(start, "basilar-synthgland-2kvj-1");
    if (damageWaits(s)) s = acceptDamage(s);
    expect(s.runner.coreDamage).toBe(2);
    expect(s.runner.discardPile).toHaveLength(2);
    s = pass(s, atAction);
    expect(s.runner.clicks).toBe(3);
    expect(nextTurn(s).runner.clicks).toBe(5);

    // Control: without it, the next turn has 4 clicks.
    expect(nextTurn(start).runner.clicks).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// Bling
// ---------------------------------------------------------------------------

describe("Bling (CR 5.7.2, 1.13.10, 1.13.12, 1.16.4)", () => {
  const BLING = "bling-1";
  const HAND = Array<string>(6).fill("sure-gamble");
  const offered = { chooser: "runner", sourceId: BLING };

  const installsOrPlays = (id: string) => (a: Action) =>
    (a.type === "basic_install" || a.type === "play_event") && a.cardId === id;

  /** Install Misdirection (cost 0) in the action phase; Bling hosts the top card. */
  function hostTop(s: GameState): GameState {
    s = runnerInstall(s, "misdirection-1");
    expect(asked(s)).toEqual(offered);
    return pass(pick(s, /^host$/), atAction);
  }

  /**
   * Magdalene Keino-Chemutai discards Misdirection at the end of the turn
   * and installs it from the heap; Bling hosts Corroder.
   */
  function hostedInDiscardStep(): GameState {
    let s = toRunner(
      game({
        runnerIdentity: "magdalene-keino-chemutai-cryptarchitect",
        hq: [],
        grip: ["bling", "misdirection", ...HAND],
        stack: ["corroder"],
      }),
      BLING,
    );
    s = discard(spendClicks(s), "misdirection-1", "sure-gamble-1");
    expect(s.runner.clicks).toBe(0);
    s = pick(s, /^misdirection-1$/);
    expect(asked(s)).toEqual(offered);
    return pick(s, /^host$/);
  }

  it("Bling: a card hosted during the discard step is trashed as that discard phase ends, with no action to use it first (ruling 1)", () => {
    let s = hostedInDiscardStep();
    for (let i = 0; i < 10 && s.activeSide === "runner"; i++) {
      expect(listed(s, installsOrPlays("corroder-1"))).toBe(false);
      s = take(s, find(s, isPass));
    }
    expect(s.activeSide).toBe("corp");
    expect(s.runner.discardPile).toContain("corroder-1");
    expect(hostedOn(s, BLING)).toEqual([]);
    expect(s.runner.installed).toContain("misdirection-1");
  });

  it.skip("Bling: the card hosted during the discard step is still hosted in that phase's paid ability window (ruling 1; filed, area 11, CR 5.7.2d: hosted cards are trashed before the window instead of when the phase ends)", () => {
    const s = hostedInDiscardStep();
    expect(s.timingKey).toBe("runner.discardPaw");
    expect(hostedOn(s, BLING)).toEqual(["corroder-1"]);
    expect(s.runner.discardPile).not.toContain("corroder-1");
  });

  it("Bling: control, a card hosted in the action phase may be installed with a click left (ruling 1)", () => {
    let s = toRunner(
      game({
        hq: [],
        grip: ["bling", "misdirection"],
        stack: ["corroder"],
      }),
      BLING,
    );
    s = hostTop(s);
    expect(hostedOn(s, BLING)).toEqual(["corroder-1"]);
    expect(listed(s, installsOrPlays("corroder-1"))).toBe(true);
    s = runnerInstall(s, "corroder-1");
    expect(s.runner.installed).toContain("corroder-1");
    expect(hostedOn(s, BLING)).toEqual([]);
  });

  /** Kati Jones and Pauleʼs Café with one hosted card, next turn. */
  function fromCafe(hosted: string): GameState {
    let s = toRunner(
      game({
        hq: [],
        grip: ["bling", "kati-jones", "paules-cafe", hosted],
        stack: ["diesel"],
      }),
      BLING,
      "kati-jones-1",
      "paules-cafe-1",
    );
    s = pass(s, atAction);
    s = act(s, find(s, ability("paules-cafe-1", "paules-cafe-host")));
    s = nextTurn(pick(s, new RegExp(`${hosted}-1$`)));
    // The window after an action, in the Runner's own turn.
    s = act(s, { type: "basic_gain_credit" });
    s.runner.credits = 10; // the pool: only what is spent matters
    s = take(s, find(s, ability("paules-cafe-1", "paules-cafe-install")));
    return optionIds(s).some((id) => id.includes(hosted))
      ? pick(s, new RegExp(`${hosted}-1$`))
      : s;
  }

  it("Bling: a card Pauleʼs Café installs for 0 after its discount counts, though the ability itself cost a credit (ruling 2)", () => {
    // Datasucker costs 1, 1 less with a unique connection.
    let s = fromCafe("datasucker");
    expect(s.runner.installed).toContain("datasucker-1");
    expect(s.runner.credits).toBe(9);
    expect(asked(s)).toEqual(offered);
    s = pick(s, /^host$/);
    expect(hostedOn(s, BLING)).toHaveLength(1);

    // Control: Corroder costs 2, so 1 credit is spent on the install.
    const t = fromCafe("corroder");
    expect(t.runner.installed).toContain("corroder-1");
    expect(t.runner.credits).toBe(8);
    expect(asked(t)).toBeNull();
  });

  it("Bling: Steelskin Scarring trashed from it as the turn ends does not let the Runner draw (ruling 3; CR 1.13.12)", () => {
    let s = toRunner(
      game({
        hq: [],
        grip: ["bling", "misdirection", "corroder"],
        stack: ["steelskin-scarring"],
      }),
      BLING,
    );
    s = hostTop(s);
    expect(hostedOn(s, BLING)).toEqual(["steelskin-scarring-1"]);
    const grip = [...s.runner.hand];
    // endTurn throws if a choice opens on the way.
    s = endTurn(s);
    expect(s.runner.discardPile).toContain("steelskin-scarring-1");
    expect(s.runner.hand).toEqual(grip);
  });

  it("Bling: control, Steelskin Scarring trashed from the grip by net damage lets the Runner draw 2 cards (ruling 3; CR 1.13.12)", () => {
    let s = corpInstall(
      game({
        hq: ["karuna"],
        grip: ["steelskin-scarring", "corroder", "corroder", "corroder"],
      }),
      "karuna-1",
      { ice: "hq" },
    );
    s = runTo(toRunner(s), "hq", "karuna-1");
    setRng(() => 0); // the first card of the grip is trashed first
    s = pass(s, damageWaits);
    if (damageWaits(s)) s = acceptDamage(s);
    expect(s.runner.discardPile).toContain("steelskin-scarring-1");
    expect(asked(s)).toEqual({
      chooser: "runner",
      sourceId: "steelskin-scarring-1",
    });
    const inGrip = s.runner.hand.length;
    s = pick(s, /draw/);
    expect(s.runner.hand).toHaveLength(inGrip + 2);
  });

  it("Bling: as the turn ends only its own hosted card is trashed, not one on Pauleʼs Café or on ice (ruling 4)", () => {
    let s = corpInstall(
      game({
        hq: ["ice-wall"],
        grip: ["bling", "paules-cafe", "corroder", "hush", "misdirection"],
        stack: ["clot", "diesel"],
      }),
      "ice-wall-1",
      { ice: "hq" },
    );
    s = pass(toRunner(s, BLING, "paules-cafe-1"), atAction);
    s = act(s, find(s, ability("paules-cafe-1", "paules-cafe-host")));
    s = pass(pick(s, /corroder-1$/), atAction);
    s = act(s, onIce("hush-1", "ice-wall-1"));
    s = hostTop(nextTurn(s));
    const [hosted, ...more] = hostedOn(s, BLING);
    expect(hosted).toBeDefined();
    expect(more).toEqual([]);
    s = endTurn(s);
    expect(s.runner.discardPile).toEqual([hosted]);
    expect(hostedOn(s, BLING)).toEqual([]);
    expect(hostedOn(s, "paules-cafe-1")).toEqual(["corroder-1"]);
    expect(hostedOn(s, "ice-wall-1")).toEqual(["hush-1"]);
  });

  it("Bling: control, two cards hosted on it are both trashed as the turn ends (ruling 4)", () => {
    let s = toRunner(
      game({
        hq: [],
        grip: ["bling", "misdirection", "read-write-share"],
        stack: ["clot", "corroder"],
      }),
      BLING,
    );
    s = act(hostTop(s), {
      type: "basic_install",
      cardId: "read-write-share-1",
      destination: { kind: "installed" },
    });
    expect(asked(s)).toEqual(offered);
    s = pick(s, /^host$/);
    const both = anyOrder(["clot-1", "corroder-1"]);
    expect(anyOrder(hostedOn(s, BLING))).toEqual(both);
    s = endTurn(s);
    expect(anyOrder(s.runner.discardPile)).toEqual(both);
    expect(hostedOn(s, BLING)).toEqual([]);
  });

  it("Bling: a card hosted on it in the Corp's turn outlasts the Corp's discard phase and is trashed as the Runner's next one ends (ruling 5)", () => {
    let s = toRunner(
      game({
        hq: [],
        grip: ["bling", "clone-chip", "misdirection", ...HAND],
        stack: ["corroder"],
      }),
      BLING,
      "clone-chip-1",
    );
    s = spendClicks(s);
    s = discard(s, "misdirection-1", "sure-gamble-1");
    s = pass(s, (x) => x.timingKey === "corp.takeAction");
    s = act(s, { type: "basic_gain_credit" });
    s = pass(s, (x) => listed(x, ability("clone-chip-1")));
    s = take(s, find(s, ability("clone-chip-1")));
    if (optionIds(s).some((id) => id.includes("misdirection")))
      s = pick(s, /misdirection/);
    expect(s.activeSide).toBe("corp");
    expect(asked(s)).toEqual(offered);
    s = endTurn(pick(s, /^host$/));
    expect(s.timingKey).toBe("runner.takeAction");
    expect(hostedOn(s, BLING)).toEqual(["corroder-1"]);
    expect(runnerInstall(s, "corroder-1").runner.installed).toContain(
      "corroder-1",
    );
    // Not installed, it goes to the heap at the end of the Runner's turn.
    s = endTurn(s);
    expect(hostedOn(s, BLING)).toEqual([]);
    expect(s.runner.discardPile).toContain("corroder-1");
  });

  it("Bling: an install paid with Open Market's hosted credits spends credits, so it hosts nothing (ruling 6; CR 1.10.3c)", () => {
    let s = toRunner(
      game({
        hq: [],
        grip: ["bling", "open-market", "kati-jones", "misdirection"],
      }),
      BLING,
      "open-market-1",
    );
    s = pass(s, atAction);
    const market = (x: GameState) => x.cards["open-market-1"]!.hostedCredits;
    expect(market(s)).toBe(6);
    const { credits } = s.runner;
    let t = runnerInstall(s, "kati-jones-1");
    if (t.pendingChoice && asked(t)?.sourceId !== BLING)
      throw new Error("the payment asks: choose Open Market's credits");
    expect(asked(t)).toBeNull();
    t = pass(t, atAction);
    expect(t.runner.installed).toContain("kati-jones-1");
    expect(market(t)).toBe(4);
    expect(t.runner.credits).toBe(credits);
    expect(hostedOn(t, BLING)).toEqual([]);

    // Control: Misdirection costs 0, and Bling offers to host.
    expect(hostedOn(hostTop(s), BLING)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Capybara
// ---------------------------------------------------------------------------

describe("Capybara (CR 6.5.8a, 6.1.3d, 9.6.5c, 9.2.8b)", () => {
  const CAPYBARA = "capybara-1";

  /** Inside Job on HQ bypasses its rezzed ice; Capybara asks. */
  function bypass(s: GameState, ice: string): GameState {
    s = toRunner(corpInstall(s, `${ice}-1`, { ice: "hq" }), CAPYBARA);
    s = goOn(insideJob(s, "hq"), [`${ice}-1`]);
    expect(s.cards[`${ice}-1`]!.rezzed).toBe(true);
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: CAPYBARA });
    return s;
  }

  function architects(ice: string): GameState {
    let s = game({
      corpIdentity: "haas-bioroid-architects-of-tomorrow",
      hq: [ice, "ansel-1-0"],
      grip: ["capybara", "inside-job"],
    });
    s = corpInstall(s, "ansel-1-0-1", { ice: "rd" });
    s = pick(bypass(s, ice), /derez/);
    expect(s.cards[`${ice}-1`]!.rezzed).toBe(false);
    expect(s.removedFromGame).toContain(CAPYBARA);
    return s;
  }

  it.skip("Capybara: it derezzes the bypassed Fairchild 1.0, and Haas-Bioroid: Architects of Tomorrow may still rez a bioroid for 4 less (ruling 1; filed, area 11, CR 6.5.8a: the identity never asks once the bypassed ice is derezzed)", () => {
    let s = architects("fairchild-1-0");
    expect(asked(s)?.chooser).toBe("corp");
    const { credits } = s.corp;
    s = pick(s, /ansel-1-0-1/);
    expect(s.cards["ansel-1-0-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(credits - 2);
  });

  it("Capybara: control, the bypassed ice is Ice Wall and no bioroid, so Haas-Bioroid: Architects of Tomorrow gets nothing (ruling 1)", () => {
    const s = architects("ice-wall");
    expect(asked(s)).toBeNull();
    expect(s.run?.attackedServerId).toBe("hq");
  });

  it("Capybara: derezzing the bypassed Anansi comes before its encounter-end ability, which then does no damage (ruling 2)", () => {
    const start = bypass(
      game({
        hq: ["anansi", "hedge-fund"],
        grip: ["capybara", "inside-job", "diesel", "diesel", "diesel"],
      }),
      "anansi",
    );
    const { state: s, accessed } = finish(pick(start, /derez/));
    expect(s.cards["anansi-1"]!.rezzed).toBe(false);
    expect(s.removedFromGame).toContain(CAPYBARA);
    expect(s.runner.hand).toHaveLength(3);
    // The run went on into HQ.
    expect(accessed).toEqual(["hedge-fund-1"]);

    // Control: left rezzed, Anansi does 3 net damage.
    let t = pick(start, /decline/);
    if (damageWaits(t)) t = acceptDamage(t);
    expect(t.runner.hand).toEqual([]);
    expect(t.cards["anansi-1"]!.rezzed).toBe(true);
  });
});
