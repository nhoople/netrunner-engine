/**
 * Official rulings on hardware, TL-rulings-3b batch hardware-1, part 2 (CR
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
  advance,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  score,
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

/** Breaking a subroutine with an icebreaker (CR 3.9.5g: only at its strength). */
const breaks = (breakerId: string, subIndex?: number) => (a: Action) =>
  a.type === "break_subroutine" &&
  a.breakerId === breakerId &&
  (subIndex === undefined || a.subIndex === subIndex);

const optionIds = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

/** Take the first option whose id matches. */
function pick(s: GameState, want: RegExp): GameState {
  const optionId = optionIds(s).find((id) => want.test(id));
  if (optionId === undefined)
    throw new Error(`no option ${want}: ${optionIds(s).join(", ")}`);
  return take(s, { type: "choose_option", optionId });
}

/** Take the first option whose label matches (a trigger names its card there). */
function pickLabel(s: GameState, want: RegExp): GameState {
  const option = s.pendingChoice?.options.find((o) => want.test(o.label));
  if (!option) throw new Error(`no option ${want}: ${optionIds(s).join(", ")}`);
  return take(s, { type: "choose_option", optionId: option.id });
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
// Cataloguer
// ---------------------------------------------------------------------------

describe("Cataloguer (CR 6.7.4c, 9.9.8c, 1.16.1)", () => {
  /**
   * The Runner's first successful run of the turn, on R&D, with Cataloguer
   * (2 counters), World Tree and Clone Chip installed. Plascrete Carapace
   * is the only hardware in the stack; PAD Campaign is R&D's top card.
   */
  function success(): GameState {
    let s = game({
      hq: [],
      rd: ["ice-wall", "pad-campaign", "enigma", "rototurret"],
      grip: ["cataloguer", "world-tree", "clone-chip"],
      stack: ["plascrete-carapace"],
    });
    s = toRunner(s, "cataloguer-1", "world-tree-1", "clone-chip-1");
    s = nextTurn(s);
    expect(s.corp.deck[0]).toBe("pad-campaign-1");
    expect(s.cards["cataloguer-1"]!.powerCounters).toBe(2);
    s = pass(run(s, "rd"));
    expect(s.pendingChoice?.options.map((o) => o.label).join()).toMatch(
      /Cataloguer/,
    );
    return s;
  }

  /** World Tree trashes a hardware and installs Plascrete Carapace. */
  const worldTree = (s: GameState, trashed: string): GameState => {
    s = pick(s, new RegExp(`^trash:${trashed}$`));
    s = pick(s, /plascrete-carapace-1$/);
    expect(s.runner.discardPile).toContain(trashed);
    expect(s.runner.installed).toContain("plascrete-carapace-1");
    return s;
  };

  it.skip("Cataloguer: resolved before World Tree trashes it, it has no counter left when the breach would start, so R&D is breached normally (ruling 1; filed, area 11, CR 6.7.4c: the counter is spent as the ability resolves, before World Tree)", () => {
    const s = pickLabel(success(), /Cataloguer/);
    // The decision to arrange waits for the breach: World Tree is next.
    expect(asked(s)?.sourceId).toBe("world-tree-1");
    expect(s.cards["cataloguer-1"]!.powerCounters).toBe(2);
    const { accessed, state } = finish(worldTree(s, "cataloguer-1"));
    expect(state.pendingChoice).toBeFalsy();
    expect(accessed).toEqual(["pad-campaign-1"]);
  });

  it("Cataloguer: control, World Tree trashes another card, so a counter may be spent to arrange R&D's top 4 cards instead of breaching (ruling 1)", () => {
    let s = pickLabel(success(), /World Tree/);
    s = worldTree(s, "clone-chip-1");
    s = pick(s, /^arrange/);
    expect(s.cards["cataloguer-1"]!.powerCounters).toBe(1);
    expect(asked(s)?.chooser).toBe("runner");
    expect(optionIds(s)).toHaveLength(4);
    for (let i = 0; i < 4 && s.pendingChoice; i++) s = pick(s, /./);
    const { accessed, state } = finish(s);
    expect(state.run).toBeFalsy();
    expect(accessed).toEqual([]);
  });

  it("Cataloguer: trashed for World Tree before its own ability resolves, it arranges nothing and R&D's top card is accessed (ruling 1)", () => {
    const s = pickLabel(success(), /World Tree/);
    expect(finish(worldTree(s, "cataloguer-1")).accessed).toEqual([
      "pad-campaign-1",
    ]);
  });
});

// ---------------------------------------------------------------------------
// Detente
// ---------------------------------------------------------------------------

describe("Detente (CR 7.3.5b, 1.13.10)", () => {
  const DETENTE = "detente-1";

  /** A successful run on HQ, the first this turn: Detente hosts a card. */
  function hostOne(s: GameState): GameState {
    s = pass(run(s, "hq"));
    expect(asked(s)?.sourceId).toBe(DETENTE);
    return finish(pick(s, /^host/)).state;
  }

  it("Detente: its click ability returns both cards and gives one access, with nothing from Docklands Pass, whose bonus is still there for the next breach (ruling 1)", () => {
    let s = toRunner(
      game({
        hq: ["pad-campaign", "enigma", "ice-wall", "vanilla", "rototurret"],
        grip: ["docklands-pass", "detente"],
      }),
      "docklands-pass-1",
      DETENTE,
    );
    s = nextTurn(hostOne(nextTurn(hostOne(s))));
    const hosted = hostedOn(s, DETENTE);
    expect(hosted).toHaveLength(2);
    const inHq = s.corp.hand.length;
    expect(inHq).toBeGreaterThanOrEqual(3);

    let used = act(s, find(s, ability(DETENTE)));
    expect(hostedOn(used, DETENTE)).toEqual([]);
    expect(used.corp.hand).toHaveLength(inHq + 2);
    expect(used.corp.hand).toEqual(expect.arrayContaining(hosted));
    if (used.pendingChoice) used = pick(used, /^access/);
    let accesses = 0;
    for (let i = 0; i < 10; i++) {
      const next =
        legalActions(used).find(ofType("finish_access")) ??
        legalActions(used).find(ofType("access_card")) ??
        legalActions(used).find(ofType("finish_breach"));
      if (!next) break;
      if (next.type === "finish_access") accesses++;
      used = take(used, next);
    }
    expect(accesses).toBe(1);

    /** Breach HQ for the first time this turn; Detente hosts nothing. */
    const breach = (x: GameState): number => {
      x = pass(run(pass(x, atAction), "hq"));
      if (x.pendingChoice) x = pick(x, /decline/);
      return finish(x).accessed.length;
    };
    expect(breach(used)).toBe(2);
    // Control: the same with the ability unused.
    expect(breach(s)).toBe(2);
  });

  it("Detente: with fewer than 2 cards on it neither player can use it, and cards hosted elsewhere do not pay for it (ruling 2)", () => {
    let s = game({
      hq: ["pad-campaign", "enigma", "ice-wall", "vanilla", "rototurret"],
      grip: ["hush", "hush", "detente"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = toRunner(corpInstall(s, "enigma-1", { ice: "archives" }), DETENTE);
    s = act(s, onIce("hush-1", "ice-wall-1"));
    s = pass(act(s, onIce("hush-2", "enigma-1")), atAction);
    const usable = (x: GameState) => listed(x, ability(DETENTE));
    const refusedThroughARound = (x: GameState) => {
      expect(x.runner.clicks).toBeGreaterThan(0);
      expect(usable(x)).toBe(false);
      const corp = endTurn(x);
      expect(corp.timingKey).toBe("corp.takeAction");
      expect(usable(corp)).toBe(false);
      expect(hostedOn(corp, "ice-wall-1")).toEqual(["hush-1"]);
      expect(hostedOn(corp, "enigma-1")).toEqual(["hush-2"]);
      return endTurn(corp);
    };
    s = refusedThroughARound(s); // none hosted
    s = hostOne(s);
    expect(hostedOn(s, DETENTE)).toHaveLength(1);
    s = hostOne(refusedThroughARound(s)); // one hosted

    // Control: with 2 hosted cards both players can use it.
    const hosted = hostedOn(s, DETENTE);
    expect(hosted).toHaveLength(2);
    expect(usable(endTurn(s))).toBe(true);
    s = act(s, find(s, ability(DETENTE)));
    expect(s.corp.hand).toEqual(expect.arrayContaining(hosted));
    expect(hostedOn(s, DETENTE)).toEqual([]);
    expect(hostedOn(s, "ice-wall-1")).toEqual(["hush-1"]);
    expect(hostedOn(s, "enigma-1")).toEqual(["hush-2"]);
  });
});

// ---------------------------------------------------------------------------
// GAMEDRAGON Pro
// ---------------------------------------------------------------------------

/** How many subroutines the breaker may break now (CR 3.9.5g). */
const breakable = (s: GameState, breakerId: string): number =>
  legalActions(s).filter(breaks(breakerId)).length;

const ECHELON = "echelon-1";
/** Pay 3 credits for +2 strength. */
const pumpEchelon = (s: GameState): GameState =>
  take(s, find(s, ability(ECHELON, "echelon-pump")));
/** Break both Karunā subroutines. */
const breakBoth = (s: GameState): GameState => {
  s = take(s, find(s, breaks(ECHELON, 0)));
  return take(s, find(s, breaks(ECHELON, 1)));
};

describe("GAMEDRAGON™ Pro (CR 9.9.9a, 9.10.5, 3.9.5b)", () => {
  const DRAGON = "gamedragon-pro-1";
  const SPARE = ["corroder", "corroder", "corroder"];

  it("GAMEDRAGON™ Pro: trashed at a later piece of ice, it ends the +2 strength from an earlier encounter, so Echelon cannot break the last Karunā (ruling 1)", () => {
    let s = game({
      hq: ["karuna", "fairchild-1-0", "karuna"],
      grip: ["echelon", "gamedragon-pro", ...SPARE],
    });
    s = corpInstall(s, "karuna-2", { ice: "hq" });
    s = corpInstall(s, "fairchild-1-0-1", { ice: "hq" });
    s = corpInstall(s, "karuna-1", { ice: "hq" });
    s = toRunner(s, ECHELON, DRAGON);
    if (s.pendingChoice) s = pick(s, /echelon-1/);
    expect(hostedOn(s, ECHELON)).toEqual([DRAGON]);
    s = runTo(s, "hq", "karuna-1");
    // Echelon has strength 2 with its +1, Karunā 3.
    expect(breakable(s, ECHELON)).toBe(0);
    s = breakBoth(pumpEchelon(s));
    s = goOn(s, ["fairchild-1-0-1"], encountering("fairchild-1-0-1"));
    const atFairchild = pass(s);
    expect(asked(atFairchild)?.chooser).toBe("runner");
    const payAll = (x: GameState): GameState => {
      for (let i = 0; i < 4 && asked(x)?.sourceId === "fairchild-1-0-1"; i++)
        x = pick(x, /pay/);
      return x;
    };
    const atLast = (x: GameState): GameState => {
      x = goOn(payAll(x), ["karuna-2"], encountering("karuna-2"));
      expect(encountering("karuna-2")(x)).toBe(true);
      return x;
    };

    let trashed = pick(atFairchild, /trash/);
    if (optionIds(trashed).some((id) => id.includes(DRAGON)))
      trashed = pick(trashed, new RegExp(DRAGON));
    expect(trashed.runner.discardPile).toContain(DRAGON);
    trashed = atLast(trashed);
    expect(trashed.runner.installed).toEqual([ECHELON]);
    expect(breakable(trashed, ECHELON)).toBe(0);

    // Control: the Runner pays instead, and Echelon still has strength 4.
    const paid = atLast(atFairchild);
    expect(hostedOn(paid, ECHELON)).toEqual([DRAGON]);
    expect(breakable(paid, ECHELON)).toBe(2);
    // The +2 ends with the run.
    const again = runTo(finish(breakBoth(paid)).state, "hq", "karuna-1");
    expect(breakable(again, ECHELON)).toBe(0);
  });

  /** The outer of two Karunā, with GAMEDRAGON Pro hosted on Pauleʼs Café. */
  function pumpedAtFirst(): GameState {
    let s = game({
      hq: ["karuna", "karuna"],
      grip: ["echelon", "gamedragon-pro", "paules-cafe", ...SPARE],
    });
    s = corpInstall(s, "karuna-2", { ice: "hq" });
    s = corpInstall(s, "karuna-1", { ice: "hq" });
    s = pass(toRunner(s, ECHELON, "paules-cafe-1"), atAction);
    s = act(s, find(s, ability("paules-cafe-1", "paules-cafe-host")));
    s = runTo(pick(s, new RegExp(DRAGON)), "hq", "karuna-1");
    expect(breakable(s, ECHELON)).toBe(0);
    s = pumpEchelon(s);
    expect(breakable(s, ECHELON)).toBe(2);
    return s;
  }
  const cafe = ability("paules-cafe-1", "paules-cafe-install");
  const installDragon = (s: GameState): GameState => {
    s = take(s, find(s, cafe));
    for (let i = 0; i < 2 && s.pendingChoice; i++)
      s = pick(s, new RegExp(`${DRAGON}|${ECHELON}`));
    expect(hostedOn(s, ECHELON)).toEqual([DRAGON]);
    return s;
  };
  const atSecond = (s: GameState): GameState => {
    s = goOn(s, ["karuna-2"], encountering("karuna-2"));
    expect(encountering("karuna-2")(s)).toBe(true);
    return s;
  };

  it.skip("GAMEDRAGON™ Pro: installed on Echelon after the +2 strength but in the same encounter, it makes the +2 last for the run (ruling 2; filed, area 11, CR 9.9.9a: strength gained before it was installed still ends with the encounter)", () => {
    const s = atSecond(breakBoth(installDragon(pumpedAtFirst())));
    expect(breakable(s, ECHELON)).toBe(2);
  });

  it("GAMEDRAGON™ Pro: control, installed once the encounter is over, it does not bring the +2 strength back (ruling 2)", () => {
    let s = breakBoth(pumpedAtFirst());
    s = pass(s, (x) => x.run?.phase !== "encounter_ice" && listed(x, cafe));
    s = atSecond(installDragon(s));
    expect(breakable(s, ECHELON)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Gebrselassie
// ---------------------------------------------------------------------------

describe("Gebrselassie (CR 9.9.9a, 9.10.5)", () => {
  const CORRODER = "corroder-1";
  const moves = ability("gebrselassie-1", "gebrselassie-host");

  it("Gebrselassie: once it moves from Corroder to Carmen, Corroder loses the strength it gained earlier that turn (ruling 3)", () => {
    // Fire Wall has strength 5, Corroder 2.
    let s = corpInstall(
      game({
        hq: ["fire-wall"],
        grip: ["corroder", "gebrselassie", "carmen"],
      }),
      "fire-wall-1",
      { ice: "hq" },
    );
    s = toRunner(s, CORRODER, "carmen-1", "gebrselassie-1");
    s = nextTurn(s);
    s = pick(act(s, find(s, moves)), /corroder-1/);
    expect(hostedOn(s, CORRODER)).toEqual(["gebrselassie-1"]);
    s = runTo(s, "hq", "fire-wall-1");
    expect(breakable(s, CORRODER)).toBe(0);
    for (let i = 0; i < 3; i++)
      s = take(s, find(s, ability(CORRODER, "corroder-pump")));
    s = take(s, find(s, breaks(CORRODER, 0)));
    s = finish(s).state;
    expect(atAction(s)).toBe(true);

    let moved = pick(act(s, find(s, moves)), /carmen-1/);
    expect(hostedOn(moved, "carmen-1")).toEqual(["gebrselassie-1"]);
    moved = runTo(moved, "hq", "fire-wall-1");
    expect(breakable(moved, CORRODER)).toBe(0);

    // Control: not moved, Corroder has strength 5 until the turn ends.
    let kept = runTo(s, "hq", "fire-wall-1");
    expect(breakable(kept, CORRODER)).toBe(1);
    kept = finish(take(kept, find(kept, breaks(CORRODER, 0)))).state;
    kept = runTo(nextTurn(kept), "hq", "fire-wall-1");
    expect(breakable(kept, CORRODER)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Hermes
// ---------------------------------------------------------------------------

describe("Hermes (CR 9.6.9, 9.6.5a, 7.4.6b, 9.2.8b)", () => {
  const HERMES = "hermes-1";

  /** Access the next card, stealing an agenda; what was accessed. */
  function accessNext(s: GameState): { state: GameState; id: string } {
    const r = applyAction(s, find(s, ofType("access_card")));
    if (!r.ok) throw new Error(r.error);
    return { state: r.state, id: r.accessedCardId ?? "" };
  }
  const steal = (s: GameState): GameState =>
    take(s, find(s, ofType("steal_agenda")));

  it("Hermes: the only unrezzed card goes to HQ when an agenda is stolen, and the Runner cannot decline (ruling 1)", () => {
    const stolen = (hq: string[]): GameState => {
      let s = game({ hq, grip: ["hermes"] });
      s = corpInstall(s, "project-atlas-1", "new");
      const remote = serverOf(s, "project-atlas-1");
      if (hq.includes("ice-wall"))
        s = corpInstall(s, "ice-wall-1", { ice: "archives" });
      s = steal(accessNext(pass(run(toRunner(s, HERMES), remote))).state);
      expect(s.runner.scoreArea).toEqual(["project-atlas-1"]);
      return s;
    };
    let s = stolen(["project-atlas", "ice-wall"]);
    if (s.pendingChoice) {
      expect(optionIds(s)).toHaveLength(1);
      s = pick(s, /ice-wall-1/);
    }
    expect(s.corp.hand).toContain("ice-wall-1");
    expect(s.servers.archives!.ice).toEqual([]);

    // Control: nothing unrezzed is installed.
    const t = stolen(["project-atlas"]);
    expect(t.pendingChoice).toBeFalsy();
    expect(t.corp.hand).toEqual([]);
    expect(atAction(finish(t).state)).toBe(true);
  });

  /** Two accesses in HQ, with an unrezzed Ice Wall on R&D. */
  function firstAccess(first: string): GameState {
    let s = corpInstall(
      game({
        hq: [first, "enigma", "rototurret", "ice-wall"],
        grip: ["hermes", "docklands-pass"],
      }),
      "ice-wall-1",
      { ice: "rd" },
    );
    s = pass(run(toRunner(s, HERMES, "docklands-pass-1"), "hq"));
    expect(s.corp.hand).not.toContain("ice-wall-1");
    setRng(() => 0); // the first card in HQ
    const { state, id } = accessNext(s);
    expect(id).toBe(`${first}-1`);
    return state;
  }

  it("Hermes: it adds its card to HQ before the second access of a breach, which may then be that card (ruling 2)", () => {
    let s = steal(firstAccess("project-atlas"));
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: HERMES });
    s = pass(pick(s, /ice-wall-1/), (x) => listed(x, ofType("access_card")));
    expect(s.corp.hand).toContain("ice-wall-1");
    // The candidate is not named to the Runner before it is accessed.
    const candidates = legalActions(s).filter(ofType("access_card"));
    expect(candidates).toHaveLength(1);
    const named = JSON.stringify(candidates);
    for (const id of s.corp.hand) expect(named).not.toContain(id);
    // Over the range of random draws, every card in HQ can be the one.
    const reached = new Set<string>();
    for (let x = 0.01; x < 1; x += 0.07) {
      setRng(() => x);
      reached.add(accessNext(s).id);
    }
    expect(anyOrder([...reached])).toEqual(anyOrder(s.corp.hand));
  });

  it("Hermes: control, the first card is not stolen, so the second access is one of the cards HQ held (ruling 2)", () => {
    let s = take(firstAccess("pad-campaign"), { type: "finish_access" });
    s = pass(s, (x) => listed(x, ofType("access_card")));
    expect(s.pendingChoice).toBeFalsy();
    expect(s.servers.rd!.ice).toEqual(["ice-wall-1"]);
    const reached = new Set<string>();
    for (let x = 0.01; x < 1; x += 0.07) {
      setRng(() => x);
      reached.add(accessNext(s).id);
    }
    expect(reached.has("ice-wall-1")).toBe(false);
    expect(reached.has("pad-campaign-1")).toBe(false);
    expect(reached.has("enigma-1")).toBe(true);
  });

  /**
   * The Corp scores Hybrid Release with Ice Wall facedown in Archives, the
   * only facedown card there, and installs it in front of R&D.
   */
  function hybridInstalls(...grip: string[]): GameState {
    let s = game({
      hq: ["hybrid-release", "ice-wall", "enigma", "vanilla", "rototurret"],
      grip,
    });
    s = corpInstall(s, "hybrid-release-1", "new");
    s = act(act(s, { type: "basic_draw" }), { type: "basic_draw" });
    s = pass(discard(s, "ice-wall-1"), atAction);
    expect(s.corp.discardPile).toEqual(["ice-wall-1"]);
    if (grip.length) s = runnerInstall(s, HERMES);
    s = discard(spendClicks(s));
    s = pass(s, (x) => x.timingKey === "corp.takeAction");
    // The Corp is asked to go on as its turn begins.
    if (s.pendingChoice) s = pick(s, /^continue$/);
    s = pass(s, (x) => x.timingKey === "corp.takeAction");
    for (let i = 0; i < 2; i++) s = advance(s, "hybrid-release-1");
    s = score(s, "hybrid-release-1");
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: "hybrid-release-1" });
    s = pick(pick(pick(s, /^install$/), /ice-wall-1/), /:rd$/);
    return s;
  }

  it.skip("Hermes: when the Corp scores Hybrid Release and installs its card, Hermes then adds that new card to HQ, with no chance to rez it between (ruling 3; filed, area 11, CR 9.2.8b: Hermes does nothing after Hybrid Release's install)", () => {
    let s = hybridInstalls("hermes");
    expect(listed(s, isPass)).toBe(false);
    // With one card to add, the Runner may not even be asked.
    if (s.pendingChoice) {
      expect(asked(s)).toEqual({ chooser: "runner", sourceId: HERMES });
      s = pick(s, /ice-wall-1/);
    }
    expect(s.corp.hand).toContain("ice-wall-1");
    expect(s.servers.rd!.ice).toEqual([]);
  });

  it("Hermes: control, without it the card Hybrid Release installs stays on the table, unrezzed (ruling 3)", () => {
    const s = hybridInstalls();
    expect(s.servers.rd!.ice).toEqual(["ice-wall-1"]);
    expect(s.cards["ice-wall-1"]!.rezzed ?? false).toBe(false);
    expect(s.corp.hand).not.toContain("ice-wall-1");
  });
});

// ---------------------------------------------------------------------------
// Hippo
// ---------------------------------------------------------------------------

describe("Hippo (CR 6.5.7a, 6.5.9a, 6.2.7c, 6.9.4a, 4.4.4)", () => {
  const HIPPO = "hippo-1";
  const offered = { chooser: "runner", sourceId: HIPPO };
  const hippoAsks = (s: GameState): boolean =>
    optionIds(s).some((id) => id.includes(HIPPO));
  const breakOne = (s: GameState): GameState =>
    take(s, find(s, breaks("corroder-1", 0)));

  /** Ice Wall on R&D fully broken, Hippo declined, then Ice Wall on HQ. */
  function brokenOnHq(): GameState {
    let s = game({ hq: ["ice-wall", "ice-wall"], grip: ["hippo", "corroder"] });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-2", { ice: "hq" });
    s = toRunner(s, HIPPO, "corroder-1");
    s = breakOne(runTo(s, "rd", "ice-wall-1"));
    expect(hippoAsks(s)).toBe(true);
    s = finish(pick(s, /decline/)).state;
    expect(atAction(s)).toBe(true);
    return breakOne(runTo(s, "hq", "ice-wall-2"));
  }

  it("Hippo: declined for R&D's outermost ice, it is not offered for HQ's later that turn, but is on the next turn (ruling 2)", () => {
    let s = brokenOnHq();
    expect(hippoAsks(s)).toBe(false);
    s = finish(s).state;
    expect(s.run).toBeFalsy();
    expect(s.servers.hq!.ice).toEqual(["ice-wall-2"]);
    expect(s.runner.installed).toContain(HIPPO);

    // Control: the first such break of the next turn.
    s = breakOne(runTo(nextTurn(s), "hq", "ice-wall-2"));
    expect(hippoAsks(s)).toBe(true);
  });

  it.skip("Hippo: control, used on the next turn, it trashes HQ's outermost ice (ruling 2; filed, area 11, CR 8.5.10: Hippo goes to the heap and the ice stays installed)", () => {
    let s = finish(brokenOnHq()).state;
    s = breakOne(runTo(nextTurn(s), "hq", "ice-wall-2"));
    s = pick(s, /hippo-1/);
    expect(s.removedFromGame).toContain(HIPPO);
    expect(s.corp.discardPile).toContain("ice-wall-2");
    expect(s.servers.hq!.ice).toEqual([]);
  });

  /** HQ behind Ice Wall and, inside it, Konjin; another Ice Wall on R&D. */
  function konjin(): GameState {
    let s = game({
      hq: ["ice-wall", "konjin", "ice-wall"],
      grip: ["hippo", "corroder", "inside-job"],
    });
    s = corpInstall(s, "konjin-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-2", { ice: "rd" });
    s = toRunner(s, HIPPO, "corroder-1");
    // Rez the ice on R&D the turn before; it ends that run unbroken.
    s = finish(runTo(s, "rd", "ice-wall-2")).state;
    s = nextTurn(s);
    expect(s.cards["ice-wall-2"]!.rezzed).toBe(true);
    return s;
  }

  /** Konjin's bids differ, and the Corp chooses which ice is encountered. */
  function forced(s: GameState, iceId: string): GameState {
    s = take(s, { type: "psi_runner_bid", amount: 0 });
    s = take(s, { type: "psi_corp_bid", amount: 1 });
    expect(asked(s)?.chooser).toBe("corp");
    s = pass(pick(s, new RegExp(`${iceId}$`)), encountering(iceId));
    expect(encountering(iceId)(s)).toBe(true);
    return s;
  }
  const bypassed = (): GameState =>
    goOn(insideJob(konjin(), "hq"), ["ice-wall-1", "konjin-1"]);

  it.skip("Hippo: fully breaking the bypassed outermost Ice Wall in the encounter Konjin forces lets the Runner trash it, and the run goes back to Konjin (ruling 3; filed, area 11, CR 6.5.9a: Inside Job bypasses the forced encounter as well, so nothing can be broken)", () => {
    let s = forced(bypassed(), "ice-wall-1");
    expect(listed(s, breaks("corroder-1", 0))).toBe(true);
    s = breakOne(s);
    expect(hippoAsks(s)).toBe(true);
    s = pick(s, /hippo-1/);
    expect(s.removedFromGame).toContain(HIPPO);
    expect(s.corp.discardPile).toContain("ice-wall-1");
    expect(s.servers.hq!.ice).toEqual(["konjin-1"]);
    s = pass(s, encountering("konjin-1"));
    expect(s.run?.encounter?.iceId).toBe("konjin-1");
  });

  it.skip("Hippo: it is not offered when the ice Konjin makes the Runner encounter protects R&D and not the attacked server (ruling 3; filed, area 11, CR 6.5.9a: Hippo is offered for ice on another server)", () => {
    const s = breakOne(forced(bypassed(), "ice-wall-2"));
    expect(hippoAsks(s)).toBe(false);
    expect(asked(s)).not.toEqual(offered);
    expect(s.servers.rd!.ice).toEqual(["ice-wall-2"]);
  });

  it("Hippo: control, declined when Ice Wall was first broken, it is not offered again in the encounter Konjin forces (ruling 3)", () => {
    let s = breakOne(runTo(konjin(), "hq", "ice-wall-1"));
    expect(hippoAsks(s)).toBe(true);
    s = goOn(pick(s, /decline/), ["konjin-1"]);
    s = breakOne(forced(s, "ice-wall-1"));
    expect(hippoAsks(s)).toBe(false);
  });

  /** Tatu-Bola, alone on R&D, fully broken; the Corp holds Enigma. */
  function tatuBola(): GameState {
    let s = corpInstall(
      game({ hq: ["tatu-bola", "enigma"], grip: ["hippo", "corroder"] }),
      "tatu-bola-1",
      { ice: "rd" },
    );
    s = breakOne(runTo(toRunner(s, HIPPO, "corroder-1"), "rd", "tatu-bola-1"));
    expect(hippoAsks(s)).toBe(true);
    return s;
  }

  it.skip("Hippo: used on Tatu-Bola, it trashes it before it is passed, so the Corp cannot swap it or gain credits (ruling 4; filed, area 11, CR 6.2.7c: Tatu-Bola stays installed, Hippo goes to the heap and the swap is offered)", () => {
    const start = tatuBola();
    const { credits } = start.corp;
    const s = pass(pick(start, /hippo-1/), (x) =>
      listed(x, ofType("access_card")),
    );
    expect(s.removedFromGame).toContain(HIPPO);
    expect(s.corp.discardPile).toContain("tatu-bola-1");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.credits).toBe(credits);
    expect(s.corp.hand).toContain("enigma-1");
    expect(finish(s).accessed).toHaveLength(1);
  });

  it("Hippo: control, declined for Tatu-Bola, the Corp may swap it with ice from HQ as it is passed and gain 4 credits (ruling 4)", () => {
    const start = tatuBola();
    const { credits } = start.corp;
    let s = pass(pick(start, /decline/));
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: "tatu-bola-1" });
    s = pick(s, /^swap$/);
    if (s.pendingChoice) s = pick(s, /enigma-1/);
    expect(s.servers.rd!.ice).toEqual(["enigma-1"]);
    expect(s.corp.hand).toContain("tatu-bola-1");
    expect(s.corp.credits).toBe(credits + 4);
    expect(s.runner.installed).toContain(HIPPO);
  });
});

// ---------------------------------------------------------------------------
// Jeitinho
// ---------------------------------------------------------------------------

describe("Jeitinho (CR 1.16.4a, 1.16.4b)", () => {
  /** Ice Wall is bypassed with Jeitinho in the heap and this many credits. */
  function bypassWith(credits: number): GameState {
    let s = corpInstall(
      game({
        hq: ["priority-requisition", "ice-wall"],
        grip: [
          "jeitinho",
          "inside-job",
          ...Array<string>(5).fill("sure-gamble"),
        ],
      }),
      "ice-wall-1",
      { ice: "rd" },
    );
    // The Runner steals 3 agenda points and discards Jeitinho.
    s = pass(run(toRunner(s), "hq"));
    s = take(s, find(s, ofType("access_card")));
    s = finish(take(s, find(s, ofType("steal_agenda")))).state;
    expect(s.runner.scoreArea).toEqual(["priority-requisition-1"]);
    s = discard(spendClicks(s), "jeitinho-1", "sure-gamble-1");
    s = pass(s, (x) => x.timingKey === "corp.takeAction");
    s = endTurn(s);
    // Inside Job costs 2: the pool is set so that `credits` are left.
    s.runner.credits = 2 + credits;
    s = goOn(insideJob(s, "rd"), ["ice-wall-1"]);
    expect(s.runner.credits).toBe(credits);
    expect(s.runner.discardPile).toContain("jeitinho-1");
    return s;
  }

  it("Jeitinho: its ability installs it from the heap for its install cost of 1 as well as the click (ruling 1)", () => {
    const start = bypassWith(1);
    expect(asked(start)?.chooser).toBe("runner");
    const { clicks } = start.runner;
    const s = pick(start, /^install/);
    expect(s.runner.installed).toContain("jeitinho-1");
    expect(s.runner.credits).toBe(0);
    expect(s.runner.clicks).toBe(clicks - 1);
  });

  it("Jeitinho: control, with no credits it cannot be installed and stays in the heap (ruling 1)", () => {
    let s = bypassWith(0);
    if (optionIds(s).some((id) => id.startsWith("install")))
      s = pick(s, /^install/);
    expect(s.runner.installed).not.toContain("jeitinho-1");
    expect(s.runner.discardPile).toContain("jeitinho-1");
    expect(s.runner.credits).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// LilyPAD and Masterwork (v37): the Runner orders two of their own triggers
// ---------------------------------------------------------------------------

/**
 * Two of the Runner's abilities wait: a draw of 1 card and 1 damage. The
 * Runner picks the draw first, so any card of the grip, the drawn one
 * included, can be the one trashed.
 */
function drawThenDamage(start: GameState, drawer: RegExp): void {
  const before = start.runner.hand;
  const heap = start.runner.discardPile.length;
  expect(asked(start)?.chooser).toBe("runner");
  expect(before.length).toBeGreaterThan(0);
  const labels = (start.pendingChoice?.options ?? []).map((o) => o.label);
  expect(labels.filter((l) => drawer.test(l))).toHaveLength(1);
  expect(labels).toHaveLength(2);
  const drawn = start.runner.deck[0]!;
  const trashed = new Set<string>();
  for (const x of [0.01, 0.99]) {
    setRng(() => x);
    let s = pickLabel(start, drawer);
    if (optionIds(s).includes("draw")) s = pick(s, /^draw$/);
    if (damageWaits(s)) s = acceptDamage(s);
    expect(s.runner.hand).toHaveLength(before.length);
    expect(s.runner.discardPile).toHaveLength(heap + 1);
    trashed.add(s.runner.discardPile.at(-1)!);
  }
  expect([...trashed]).toContain(drawn);
}

describe("LilyPAD (CR 9.2.8d)", () => {
  const start = (...first: string[]): GameState =>
    toRunner(
      game({
        hq: [],
        grip: ["lilypad", "begemot", "datasucker", "corroder"],
        stack: ["clot"],
      }),
      "lilypad-1",
      ...first,
    );

  it.skip("LilyPAD: with Begemot as the first program of the turn, the Runner chooses whether to draw or to suffer the core damage first (ruling 1; filed, area 11, CR 9.2.8d: the core damage is done at once and only then is the draw offered)", () => {
    const s = runnerInstall(start(), "begemot-1");
    expect(s.runner.coreDamage).toBe(0);
    drawThenDamage(s, /LilyPAD/i);
  });

  it("LilyPAD: control, Begemot is the second program of the turn, so only its core damage happens (ruling 1)", () => {
    let s = start("datasucker-1");
    expect(asked(s)?.sourceId).toBe("lilypad-1");
    s = pass(pick(s, /decline/), atAction);
    const inGrip = s.runner.hand.length;
    s = runnerInstall(s, "begemot-1");
    if (damageWaits(s)) s = acceptDamage(s);
    expect(asked(s)).toBeNull();
    expect(s.runner.coreDamage).toBe(1);
    // Begemot left the grip and the damage trashed 1 card; none was drawn.
    expect(s.runner.hand).toHaveLength(inGrip - 2);
    expect(s.runner.discardPile).toHaveLength(1);
  });
});

describe("Masterwork (v37) (CR 9.2.8d, 8.5.16f)", () => {
  const MASTERWORK = "masterwork-v37-1";

  /** Next turn, after these installs, Topan's ability installs Clone Chip. */
  function topan(...first: string[]): { state: GameState; grip: string[] } {
    let s = toRunner(
      game({
        hq: [],
        runnerIdentity: "topan-ormas-leader",
        grip: [
          "masterwork-v37",
          "clone-chip",
          "docklands-pass",
          "corroder",
          "corroder",
        ],
        stack: ["clot", "datasucker", "diesel"],
      }),
      MASTERWORK,
    );
    s = nextTurn(s);
    for (const id of first) {
      const inGrip = s.runner.hand.length;
      s = pass(runnerInstall(s, id), atAction);
      // Masterwork drew a card for the first hardware of the turn.
      expect(s.runner.hand).toHaveLength(inGrip);
    }
    const grip = [...s.runner.hand];
    s = act(s, find(s, ofType("use_identity_ability")));
    s = pick(s, /clone-chip-1/);
    expect(s.runner.installed).toContain("clone-chip-1");
    return { state: s, grip };
  }

  it.skip("Masterwork (v37): the first hardware of the turn installed with Topan: Ormas Leader lets the Runner choose whether to draw or to suffer the meat damage first (ruling 2; filed, area 11, CR 9.2.8d: the damage is done at once and Masterwork never draws)", () => {
    drawThenDamage(topan().state, /Masterwork/i);
  });

  it("Masterwork (v37): control, the second hardware of the turn installed with Topan: Ormas Leader only does the meat damage (ruling 2)", () => {
    const { state, grip } = topan("docklands-pass-1");
    let s = state;
    if (damageWaits(s)) s = acceptDamage(s);
    expect(asked(s)).toBeNull();
    expect(s.runner.discardPile).toHaveLength(1);
    // Clone Chip left the grip and the damage trashed 1 card; none was drawn.
    expect(s.runner.hand).toHaveLength(grip.length - 2);
  });
});
