/**
 * Official rulings on resources, TL-rulings-3b batch resource-1, part 1 of 2
 * (CR audit tool 1.14).
 *
 * Each it() names a card, states what happens in plain words, and ends with
 * the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the only things set
 * directly are the numbers in the players' pools (credits, tags, bad
 * publicity: how they got there is not what a test is about) and which cards
 * each player starts with in HQ, R&D, the grip and the stack. The expected
 * values come from the printed text and the CR (v26.03), not from the engine.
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
import type { ServerId } from "../../src/state/types/servers.js";
import { abilityCost } from "../../src/state/keywordsAndCredits/costs.js";
import { setRng } from "../../src/state/rng.js";
import { anyOrder } from "../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { engineIdView } from "../helpers/seatView.js";
import { setZone } from "../helpers/setup.js";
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

/** Two identities with no ability at all. */
const PLAIN_CORP = "the-syndicate-profit-over-principle";
const PLAIN_RUNNER = "the-catalyst-convention-breaker";

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
}

function listed(s: GameState, match: (a: Action) => boolean): boolean {
  return legalActions(s).some(match);
}

/** The listed action that matches, or a throw naming what is listed. */
function find(s: GameState, match: (a: Action) => boolean): Action {
  const found = legalActions(s).find(match);
  if (!found) {
    throw new Error(
      `not listed at ${s.timingKey}: ${JSON.stringify(legalActions(s))}`,
    );
  }
  return found;
}

const ability = (cardId: string) => (a: Action) =>
  a.type === "use_paid_ability" && a.cardId === cardId;

const rezzes = (cardId: string) => (a: Action) =>
  (a.type === "rez_ice" || a.type === "rez_asset") && a.cardId === cardId;

const optionText = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => `${o.id} (${o.label})`);

/** Whether an open choice has an option whose id or label matches. */
const offered = (s: GameState, want: RegExp): boolean =>
  optionText(s).some((o) => want.test(o));

/** Answer the open choice with the first option whose id or label matches. */
function pick(s: GameState, want: RegExp): GameState {
  const option = (s.pendingChoice?.options ?? []).find(
    (o) => want.test(o.id) || want.test(o.label),
  );
  if (!option) {
    throw new Error(
      `no option ${want} at ${s.timingKey}: ${optionText(s).join(", ")}`,
    );
  }
  return take(s, { type: "choose_option", optionId: option.id });
}

/** The choice is only the breach itself, with nothing to decide. */
const onlyBreach = (s: GameState) =>
  s.pendingChoice?.options.length === 1 &&
  s.pendingChoice.options[0]!.id === "breach";

/**
 * Pass windows and go on with the run until `stop` holds, a choice opens, or
 * a player has to do something else (such as access a card).
 */
function pass(
  s: GameState,
  stop: (s: GameState) => boolean = () => false,
  step: typeof take = take,
): GameState {
  for (let i = 0; i < 60; i++) {
    if (onlyBreach(s)) {
      s = step(s, { type: "choose_option", optionId: "breach" });
      continue;
    }
    if (stop(s) || s.pendingChoice || s.done) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) return s;
    s = step(s, next);
  }
  throw new Error(`pass: no stop at ${s.timingKey}`);
}

const atAction = (s: GameState) =>
  s.timingKey === "runner.takeAction" && !s.run && !s.pendingChoice;

/** The Runner's last click is spent: the turn is at its discard step. */
const turnOver = (s: GameState) =>
  s.timingKey === "runner.discard" && !s.run && !s.pendingChoice;

/** Where `finish` stopped, and what happened on the way. */
interface Walk {
  state: GameState;
  /** The cards accessed, in order. */
  accessed: string[];
  /** How each run that ended on the way ended (CR 6.7.2, 6.8.4). */
  outcomes: RunOutcome[];
}

/**
 * Go on to the Runner's next action, the end of their turn, or a choice,
 * leaving each card accessed.
 */
function finish(s: GameState): Walk {
  const accessed: string[] = [];
  const outcomes: RunOutcome[] = [];
  /** Take the action, noting a card accessed and a run that ended. */
  const step = (state: GameState, action: Action): GameState => {
    const r = applyAction(state, action);
    if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
    if (action.type === "access_card") {
      accessed.push(r.accessedCardId ?? action.cardId);
    }
    for (const e of r.events) {
      if (e.kind === "end_run") outcomes.push(e.outcome);
    }
    return r.state;
  };
  for (let i = 0; i < 40; i++) {
    s = pass(s, atAction, step);
    if (atAction(s) || turnOver(s) || s.pendingChoice) {
      return { state: s, accessed, outcomes };
    }
    const legal = legalActions(s);
    const next = (["finish_access", "access_card", "finish_breach"] as const)
      .map((t) => legal.find((a) => a.type === t))
      .find(Boolean);
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = step(s, next);
  }
  throw new Error("finish: no stop");
}

/** `finish` to the Runner's next action, with no choice on the way. */
function finished(s: GameState): GameState {
  s = finish(s).state;
  if (s.pendingChoice) {
    throw new Error(`a choice is open: ${optionText(s).join(", ")}`);
  }
  return s;
}

/** The server the Runner sees the run is on, or null with no run. */
const attacked = (s: GameState) =>
  getPublicView(s, "runner").run?.attackedServerId ?? null;

/** Pass on to where the Corp may rez `cardId`, and rez it. */
function rezOnApproach(s: GameState, cardId: string): GameState {
  s = pass(s, (x) => listed(x, rezzes(cardId)));
  return take(s, find(s, rezzes(cardId)));
}

/** Pass on to the encounter, and break the ice's one subroutine with `breakerId`. */
function breakWith(s: GameState, breakerId: string): GameState {
  const breaks = (a: Action) =>
    a.type === "break_subroutine" && a.breakerId === breakerId;
  s = pass(s, (x) => listed(x, breaks));
  return take(s, find(s, breaks));
}

/** Access the next card, whichever the breach offers first. */
function accessNext(s: GameState): GameState {
  s = pass(s);
  return take(
    s,
    find(s, (a) => a.type === "access_card"),
  );
}

const zone = (s: GameState, id: string) => s.cards[id]!.zone;

/**
 * A new game with exactly `cards.hq` in HQ and `cards.grip` in the grip at
 * the Corp's first action, and credits enough for the Corp's costs.
 */
function game(
  cards: Deal & { hq: readonly string[]; grip: readonly string[] },
): GameState {
  const s = newGame({
    corpIdentity: PLAIN_CORP,
    runnerIdentity: PLAIN_RUNNER,
    ...cards,
    rd: ["hedge-fund", ...(cards.rd ?? []), ...Array(8).fill("hedge-fund")],
    stack: [...(cards.stack ?? []), ...Array(8).fill("sure-gamble")],
  });
  for (const [zone, ids] of [
    ["corp:hq", cards.hq],
    ["runner:grip", cards.grip],
  ] as const) {
    const count: Record<string, number> = {};
    setZone(
      s,
      zone,
      ids.map((id) => `${id}-${(count[id] = (count[id] ?? 0) + 1)}`),
    );
  }
  s.corp.credits = 20;
  return s;
}

/** End the Corp's turn; the Runner has `credits`, then installs. */
function runnerTurn(
  s: GameState,
  credits: number,
  ...installs: string[]
): GameState {
  s = endTurn(s);
  s.runner.credits = credits;
  for (const id of installs) s = runnerInstall(s, id);
  return s;
}

/** Start a run on `serverId` with the basic action. */
const run = (s: GameState, serverId: ServerId) =>
  take(pass(s, atAction), { type: "basic_run", serverId });

/** Use a card's paid ability, passing nothing first. */
const use = (s: GameState, cardId: string, abilityId?: string) =>
  take(
    s,
    find(
      s,
      (a) =>
        ability(cardId)(a) &&
        (abilityId === undefined ||
          (a.type === "use_paid_ability" && a.abilityId === abilityId)),
    ),
  );

/** Take a credit with each click the Runner has left. */
function spend(s: GameState): GameState {
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return s;
}

const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;

/** Steal the agenda alone in the root of `serverId`. */
function steal(s: GameState, agendaId: string): GameState {
  s = accessNext(run(s, serverOf(s, agendaId)));
  return take(s, { type: "steal_agenda", cardId: agendaId });
}

const AMELIA = "amelia-earhart-1";
const BEATRIZ = "beatriz-friere-gonzalez-1";
const WAKE = "wake-implant-v2a-jrj-1";
const CACOPHONY = "cacophony-1";

/** Trash the PAD Campaign being accessed, paying its trash cost. */
const trashAccessed = (s: GameState, cardId: string) =>
  take(s, { type: "trash_accessed", cardId });

/** Go to the Corp's next action, then to the Runner's, with no choice on the way. */
const nextRunnerTurn = (s: GameState) => toRunnerAction(toCorpAction(s));

describe("Resource rulings, batch resource-1: runs that breach another server (CR 6.1.2, 6.3.4, 7.3.5b, 7.4.1)", () => {
  // --- Amelia Earhart ---------------------------------------------------

  /**
   * A run on HQ, behind Otoroshi and with an upgrade in its root. The Corp
   * places counters on PAD Campaign, and the Runner pays 3 credits or
   * accesses it, then goes on to breach HQ.
   */
  function ameliaPastOtoroshi(pays: boolean) {
    let s = game({
      hq: ["otoroshi", "pad-campaign", "perfect-recall", "enigma"],
      grip: ["amelia-earhart"],
    });
    s = corpInstall(s, "otoroshi-1", { ice: "hq" });
    s = corpInstall(s, "perfect-recall-1", { root: "hq" });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = runnerTurn(s, 10, AMELIA);
    s = rezOnApproach(run(s, "hq"), "otoroshi-1");
    // The Corp answers the subroutine: which card, and how many counters.
    s = pass(s);
    s = pick(s, /^otoroshi:pad-campaign-1:3$/);
    expect(s.cards["pad-campaign-1"]!.advancementCounters).toBe(3);
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = pick(s, pays ? /^pay-avoid-access$/ : /^access-card$/);
    expect(s.runner.credits).toBe(pays ? 7 : 10);
    const { state, accessed, outcomes } = finish(s);
    expect(outcomes).toEqual(["successful"]);
    return { state, accessed };
  }

  it("Amelia Earhart: a card in a remote server that is accessed during the run on HQ counts, so with 2 accesses in the breach she gets 1 power counter (ruling 1; CR 6.1.2, 6.3.4)", () => {
    const { state } = ameliaPastOtoroshi(false);
    expect(power(state, AMELIA)).toBe(1);
  });

  it("Amelia Earhart: control, when the Runner pays Otoroshi's 3 credits only 2 cards are accessed during the run and she gets no counter (ruling 1; CR 6.3.4)", () => {
    const { state, accessed } = ameliaPastOtoroshi(true);
    expect([...accessed].sort()).toEqual(["enigma-1", "perfect-recall-1"]);
    expect(power(state, AMELIA)).toBe(0);
  });

  it("Amelia Earhart: a run on HQ in which Beatriz Friere Gonzalez breaches R&D instead, for 2 cards and 1 upgrade, gives 1 power counter (ruling 1; CR 6.1.2, 6.3.4)", () => {
    let s = game({
      hq: ["perfect-recall", "enigma"],
      grip: ["amelia-earhart", "beatriz-friere-gonzalez"],
    });
    s = corpInstall(s, "perfect-recall-1", { root: "rd" });
    s = pass(runnerTurn(s, 10, AMELIA, BEATRIZ), atAction);
    const top = s.corp.deck.slice(0, 2);
    s = use(s, BEATRIZ);
    expect(attacked(s)).toBe("hq");
    const { state, accessed } = finish(s);
    expect([...accessed].sort()).toEqual([...top, "perfect-recall-1"].sort());
    expect(power(state, AMELIA)).toBe(1);
  });

  /** A successful run on R&D with these upgrades in its root. */
  function ameliaOnRd(upgrades: string[]) {
    let s = game({ hq: upgrades, grip: ["amelia-earhart"] });
    for (const id of upgrades) s = corpInstall(s, `${id}-1`, { root: "rd" });
    s = runnerTurn(s, 10, AMELIA);
    const top = s.corp.deck[0]!;
    const { state, accessed } = finish(run(s, "rd"));
    expect([...accessed].sort()).toEqual(
      [top, ...upgrades.map((id) => `${id}-1`)].sort(),
    );
    return power(state, AMELIA);
  }

  it("Amelia Earhart: the top card of R&D and 2 upgrades in its root are 3 accesses, so she gets 1 power counter (ruling 2; CR 7.4.1a, 7.4.1c)", () => {
    expect(ameliaOnRd(["perfect-recall", "flagship"])).toBe(1);
  });

  it("Amelia Earhart: control, the top card of R&D and 1 upgrade in its root are 2 accesses, so she gets no counter (ruling 2; CR 7.4.1a, 7.4.1c)", () => {
    expect(ameliaOnRd(["perfect-recall"])).toBe(0);
  });

  // --- Beatriz Friere Gonzalez ------------------------------------------

  /** The Runner's second turn, with Beatriz and one other card installed. */
  function beatrizReady(other: string): GameState {
    let s = game({
      hq: ["enigma"],
      grip: ["beatriz-friere-gonzalez", other, "diesel", "diesel"],
    });
    s = runnerTurn(s, 15, BEATRIZ, `${other}-1`);
    expect(zone(s, BEATRIZ)).toBe("runner:installed");
    return nextRunnerTurn(s);
  }

  it.skip("Beatriz Friere Gonzalez: the run she starts stays a run on HQ after it succeeds, although R&D is breached (ruling 1; filed, area 11, CR 6.1.2, 6.9.5b: the run becomes a run on R&D)", () => {
    let s = use(beatrizReady("wake-implant-v2a-jrj"), BEATRIZ);
    const seen = new Set([attacked(s)]);
    s = pass(s, (x) => {
      if (x.run) seen.add(attacked(x));
      return listed(x, (a) => a.type === "access_card");
    });
    if (s.pendingChoice) s = accessNext(pick(s, /^decline$/));
    seen.add(attacked(s));
    expect([...seen]).toEqual(["hq"]);
  });

  it.skip("Beatriz Friere Gonzalez: WAKE Implant v2A-JRJ gets 1 power counter from her successful run on HQ, and removing it makes 3 cards accessed from R&D (ruling 1; filed, area 11, CR 6.1.2, 6.9.5a: the run is treated as a run on R&D, so WAKE gets no counter)", () => {
    let s = beatrizReady("wake-implant-v2a-jrj");
    const top = s.corp.deck.slice(0, 3);
    s = pass(use(s, BEATRIZ));
    expect(power(s, WAKE)).toBe(1);
    expect(s.pendingChoice?.chooser).toBe("runner");
    const { state, accessed } = finish(pick(s, /^wake-access:1$/));
    expect(accessed).toEqual(top);
    expect(power(state, WAKE)).toBe(0);
  });

  it.skip("Beatriz Friere Gonzalez: control, when the Runner removes no counter from WAKE Implant v2A-JRJ they access 2 cards from R&D and it keeps the counter (ruling 1; filed, area 11, CR 6.1.2, 7.3.5b: the run is treated as a run on R&D, so WAKE gets no counter)", () => {
    let s = beatrizReady("wake-implant-v2a-jrj");
    const top = s.corp.deck.slice(0, 2);
    s = pass(use(s, BEATRIZ));
    expect(power(s, WAKE)).toBe(1);
    const { state, accessed } = finish(pick(s, /^decline$/));
    expect(accessed).toEqual(top);
    expect(power(state, WAKE)).toBe(1);
  });

  it("Beatriz Friere Gonzalez: 2 cards are accessed from R&D and none from HQ after her successful run on HQ (ruling 1; CR 6.9.5b, 7.3.5b)", () => {
    const s = beatrizReady("wake-implant-v2a-jrj");
    const top = s.corp.deck.slice(0, 2);
    const { accessed, outcomes } = finish(use(s, BEATRIZ));
    expect(accessed).toEqual(top);
    expect(outcomes).toEqual(["successful"]);
  });

  it.skip("Beatriz Friere Gonzalez: Conduit is not offered a virus counter when her run ends, because it was a run on HQ (ruling 2; filed, area 11, CR 6.1.2: the run is treated as a run on R&D, so the counter is offered)", () => {
    const { state, outcomes } = finish(use(beatrizReady("conduit"), BEATRIZ));
    expect(outcomes).toEqual(["successful"]);
    expect(state.pendingChoice).toBeNull();
    expect(state.cards["conduit-1"]!.virusCounters ?? 0).toBe(0);
  });

  it("Beatriz Friere Gonzalez: control, when a successful run on R&D itself ends the Runner may place 1 virus counter on Conduit (ruling 2; CR 6.1.2)", () => {
    const { state } = finish(run(beatrizReady("conduit"), "rd"));
    expect(state.pendingChoice?.sourceId).toBe("conduit-1");
    const placed = pick(state, /^virus$/);
    expect(placed.cards["conduit-1"]!.virusCounters).toBe(1);
  });
});

describe("Resource rulings, batch resource-1: X in a cost, and what is hosted (CR 1.16.2a, 1.16.2c, 1.2.4, 8.7.4)", () => {
  // --- Angel Arena ------------------------------------------------------

  const ANGEL = "angel-arena-1";
  const angelReady = (credits: number) =>
    pass(
      runnerTurn(
        game({ hq: ["enigma"], grip: ["angel-arena", "career-fair"] }),
        credits,
      ),
      atAction,
    );

  it.skip("Angel Arena: with 2 credits, Career Fair lets the Runner choose 5 for X, pay 2 and place 5 power counters (ruling 1; filed, area 11, CR 1.16.2a, 1.16.2c, 8.5.11b: only values of X up to the Runner's credits are offered, before the discount)", () => {
    let s = play(angelReady(2), "career-fair-1");
    if (offered(s, /^angel-arena-1$|Angel Arena/) && !offered(s, /^angel-x:/)) {
      s = pick(s, /^angel-arena-1$|Angel Arena/);
    }
    s = pick(s, /^angel-x:5$/);
    expect(zone(s, ANGEL)).toBe("runner:installed");
    expect(power(s, ANGEL)).toBe(5);
    expect(s.runner.credits).toBe(0);
  });

  it("Angel Arena: control, installed with the basic action and 2 credits, X may be 0, 1 or 2 but not 5; X = 2 costs 2 credits and places 2 power counters (ruling 1; CR 1.16.2c, 8.5.11b)", () => {
    let s = runnerInstall(angelReady(2), ANGEL);
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["angel-x:0", "angel-x:1", "angel-x:2"]),
    );
    s = pick(s, /^angel-x:2$/);
    expect(zone(s, ANGEL)).toBe("runner:installed");
    expect(power(s, ANGEL)).toBe(2);
    expect(s.runner.credits).toBe(0);
  });

  // --- Asmund Pudlat ----------------------------------------------------

  const ASMUND = "asmund-pudlat-1";
  const hostedOn = (s: GameState, id: string) =>
    s.cards[id]!.hostedCardIds ?? [];

  /** Asmund Pudlat is installed; the search of `stack` is open or over. */
  function asmund(stack: string[]): GameState {
    const s = game({ hq: ["enigma"], grip: ["asmund-pudlat"], stack });
    return runnerTurn(s, 10, ASMUND);
  }

  it("Asmund Pudlat: with nothing found, he stays installed with no card on him until the Runner's next turn begins, and is then trashed with no card added to the grip (ruling 1; CR 8.7.4, 9.11.3)", () => {
    const before = game({
      hq: ["enigma"],
      grip: ["asmund-pudlat"],
      stack: ["diesel", "corroder", "dirty-laundry"],
    });
    const order = [...before.runner.deck];
    setRng(() => 0);
    let s = runnerTurn(before, 10, ASMUND);
    setRng(null);
    if (s.pendingChoice) s = pick(s, /done|none|decline/i);
    // Searched and shuffled: the same cards, in another order.
    expect([...s.runner.deck].sort()).toEqual([...order].sort());
    expect(s.runner.deck).not.toEqual(order);
    expect(zone(s, ASMUND)).toBe("runner:installed");
    expect(hostedOn(s, ASMUND)).toEqual([]);
    s = toCorpAction(s);
    expect(zone(s, ASMUND)).toBe("runner:installed");
    const grip = [...s.runner.hand];
    s = toRunnerAction(s);
    expect(zone(s, ASMUND)).toBe("runner:heap");
    expect(s.runner.hand).toEqual(grip);
  });

  it("Asmund Pudlat: control, with 1 hosted card that the Runner declines to add to the grip, he stays installed (ruling 1; CR 9.11.3)", () => {
    let s = pick(asmund(["fermenter"]), /^choose-card:fermenter-1$/);
    if (s.pendingChoice) s = pick(s, /^choose-cards-done$/);
    s = toCorpAction(s);
    const grip = [...s.runner.hand];
    while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    s = drive(s, atAction);
    expect(s.pendingChoice?.sourceId).toBe(ASMUND);
    s = pass(pick(s, /^decline$/), atAction);
    expect(atAction(s)).toBe(true);
    expect(zone(s, ASMUND)).toBe("runner:installed");
    expect(hostedOn(s, ASMUND)).toEqual(["fermenter-1"]);
    expect(s.runner.hand).toEqual(grip);
  });

  const ASMUND_STACK = [
    "fermenter",
    "fermenter",
    "botulus",
    "maglectric-rapid-748-mod",
  ];

  for (const [what, found] of [
    [
      "a virus and a weapon card",
      ["fermenter-1", "maglectric-rapid-748-mod-1"],
    ],
    ["2 virus cards", ["fermenter-1", "botulus-1"]],
    ["only 1 card although others qualify", ["fermenter-1"]],
  ] as const) {
    it(`Asmund Pudlat: may find ${what} and host them faceup, not installed (ruling 2; CR 2.1.5, 8.7.2e)`, () => {
      let s = asmund(ASMUND_STACK);
      for (const id of found) s = pick(s, new RegExp(`^choose-card:${id}$`));
      if (s.pendingChoice) s = pick(s, /^choose-cards-done$/);
      expect(s.pendingChoice).toBeNull();
      expect(anyOrder(hostedOn(s, ASMUND))).toEqual(anyOrder(found));
      for (const id of found) {
        expect(s.cards[id]!.faceup).toBe(true);
        expect(zone(s, id)).toBe(`hosted:${ASMUND}`);
        expect(s.runner.installed).not.toContain(id);
      }
    });
  }

  it("Asmund Pudlat: control, once 1 copy of Fermenter is found the other copy cannot be, as the names must differ (ruling 2; CR 2.1.5)", () => {
    let s = asmund(ASMUND_STACK);
    expect(offered(s, /^choose-card:fermenter-2 /)).toBe(true);
    s = pick(s, /^choose-card:fermenter-1$/);
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder([
        "choose-card:botulus-1",
        "choose-card:maglectric-rapid-748-mod-1",
        "choose-cards-done",
      ]),
    );
    expect(
      applyAction(s, {
        type: "choose_option",
        optionId: "choose-card:fermenter-2",
      }).ok,
    ).toBe(false);
  });

  // --- "Baklan" Bochkin -------------------------------------------------

  const BAKLAN = "baklan-bochkin-1";

  /** The encounter with Enigma, the first ice of the turn's `nth` run. */
  function baklanMeetsEnigma(nth: 1 | 2): GameState {
    let s = game({ hq: ["enigma"], grip: ["baklan-bochkin"] });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = runnerTurn(s, 10, BAKLAN);
    s = rezOnApproach(run(s, "hq"), "enigma-1");
    if (nth === 2) {
      s = finished(s);
      expect(power(s, BAKLAN)).toBe(1);
      s = run(s, "hq");
    }
    s = pass(s, (x) => x.timingKey === "run.encounterPaw");
    expect(power(s, BAKLAN)).toBe(nth);
    expect(s.runner.tags).toBe(0);
    return s;
  }

  /** Use the ability for all of its counters, answering a question about X. */
  function useBaklan(s: GameState, x: number): GameState {
    s = use(s, BAKLAN);
    return s.pendingChoice ? pick(s, new RegExp(`\\b${x}$`)) : s;
  }

  it.skip('"Baklan" Bochkin: with 1 power counter the Runner may use his ability on Enigma, strength 2, only for the tag: he is trashed and Enigma stays rezzed (ruling 2; filed, area 11, CR 1.2.4, 1.16.2c: the ability is not offered while the ice\'s strength is above his counters)', () => {
    const s = useBaklan(baklanMeetsEnigma(1), 1);
    expect(zone(s, BAKLAN)).toBe("runner:heap");
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
    expect(s.runner.tags).toBe(1);
  });

  it('"Baklan" Bochkin: control, with 2 power counters Enigma is derezzed and the Runner takes 1 tag (ruling 2; CR 9.11.3, 1.16.2c)', () => {
    const met = baklanMeetsEnigma(2);
    // X is Enigma's strength: 2 of his counters pay for it (CR 1.16.1).
    const baklan = met.cards[BAKLAN]!;
    expect(
      abilityCost(baklan.paidAbilities![0]!, met, baklan).powerCounters,
    ).toBe(2);
    const s = useBaklan(met, 2);
    expect(zone(s, BAKLAN)).toBe("runner:heap");
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
    expect(s.runner.tags).toBe(1);
  });

  // --- Clan Vengeance ---------------------------------------------------

  const CLAN = "clan-vengeance-1";

  /**
   * Clan Vengeance with 2 power counters is used during a run on Archives,
   * with 2 copies of PAD Campaign as the only cards in HQ.
   */
  function clanVengeance(perfectRecall: boolean): GameState {
    let s = game({
      hq: ["perfect-recall", "pad-campaign", "pad-campaign"],
      grip: [
        "clan-vengeance",
        "wake-implant-v2a-jrj",
        "wake-implant-v2a-jrj",
        "diesel",
        "diesel",
      ],
    });
    s = corpInstall(s, "perfect-recall-1", "new");
    s = rez(s, "perfect-recall-1");
    s = endTurn(s);
    s.runner.credits = 10;
    // The 2 WAKE Implants do 1 meat damage each, to a copy of Diesel.
    setRng(() => 0.99);
    for (const id of [CLAN, WAKE, "wake-implant-v2a-jrj-2"]) {
      s = runnerInstall(s, id);
    }
    setRng(null);
    expect(power(s, CLAN)).toBe(2);
    s = run(s, "archives");
    if (perfectRecall) {
      s = pass(s, (x) => listed(x, ability("perfect-recall-1")));
      s = pick(use(s, "perfect-recall-1"), /pad-campaign-1/);
      expect(power(s, "perfect-recall-1")).toBe(0);
    }
    s = pass(s, (x) => listed(x, ability(CLAN)));
    expect(s.run).not.toBeNull();
    expect(anyOrder(s.corp.hand)).toEqual(
      anyOrder(["pad-campaign-1", "pad-campaign-2"]),
    );
    s = use(s, CLAN);
    expect(zone(s, CLAN)).toBe("runner:heap");
    return s;
  }

  /** Both copies were trashed from HQ, facedown. */
  function bothPadsTrashed(s: GameState) {
    expect(s.corp.hand).toEqual([]);
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder(["pad-campaign-1", "pad-campaign-2"]),
    );
    for (const id of s.corp.discardPile) {
      expect(s.cards[id]!.faceup).toBe(false);
    }
  }

  it.skip("Clan Vengeance: trashes both copies of PAD Campaign from HQ, facedown, although Perfect Recall revealed one of them, because the Runner cannot see that they are copies (ruling 1; filed, area 12, CR 1.12.6: its counters are counted after it is trashed for the cost, so it trashes nothing; followed, CR 1.2.2)", () => {
    bothPadsTrashed(clanVengeance(true));
  });

  it.skip("Clan Vengeance: control, without Perfect Recall's ability it trashes 1 random card from HQ for each of its 2 power counters (ruling 1; filed, area 12, CR 1.12.6: its counters are counted after it is trashed for the cost, so it trashes nothing)", () => {
    bothPadsTrashed(clanVengeance(false));
  });
});

describe("Resource rulings, batch resource-1: abilities tied to an encounter, to credits, and charging (CR 9.5.6c, 10.3.4, 10.10.1)", () => {
  // --- Arruaceiras Crew -------------------------------------------------

  const CREW = "arruaceiras-crew-1";
  const WEAKEN = "arruaceiras-weaken";
  const weakens = (a: Action) =>
    a.type === "use_paid_ability" &&
    a.cardId === CREW &&
    a.abilityId === WEAKEN;
  const iceStrength = (s: GameState, serverId: string) =>
    engineIdView(s, "runner").servers.find((x) => x.id === serverId)!.ice[0]!
      .strength;

  it("Arruaceiras Crew: the tag ability cannot be used outside an encounter: not between actions, not while ice is approached, and not after the ice is passed; during the encounter with Ice Wall it costs 1 tag for -2 strength (ruling 1; CR 9.5.6c)", () => {
    let s = game({ hq: ["ice-wall"], grip: ["arruaceiras-crew", "corroder"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = runnerTurn(s, 10, CREW, "corroder-1");
    /** Where the ability is offered, and where it is not, on the way. */
    const offeredAt = new Set<string>();
    const refusedAt = new Set<string>();
    const watch = (x: GameState) => {
      const at = x.run ? `run ${x.run.phase}` : "no run";
      if (listed(x, weakens)) offeredAt.add(at);
      else refusedAt.add(at);
      return false;
    };
    const allowed = (x: GameState) =>
      applyAction(x, {
        type: "use_paid_ability",
        cardId: CREW,
        abilityId: WEAKEN,
      }).ok;

    // (a) The paid ability window after an install, with no run.
    expect(s.timingKey).toBe("runner.actionPaw");
    watch(s);
    expect(allowed(s)).toBe(false);
    // (b) While the ice is approached.
    s = run(s, "hq");
    s = pass(s, (x) => watch(x) || listed(x, rezzes("ice-wall-1")));
    expect(s.run?.phase).toBe("approach_ice");
    expect(allowed(s)).toBe(false);
    s = take(s, find(s, rezzes("ice-wall-1")));
    // The encounter: the control.
    s = pass(s, (x) => x.timingKey === "run.encounterPaw");
    expect(iceStrength(s, "hq")).toBe(1);
    const weakened = take(s, find(s, weakens));
    expect(weakened.runner.tags).toBe(1);
    expect(iceStrength(weakened, "hq")).toBe(-1);
    // (c) The ice is broken and passed without the ability.
    s = breakWith(s, "corroder-1");
    s = pass(s, (x) => x.run?.phase === "movement");
    expect(s.run?.phase).toBe("movement");
    expect(allowed(s)).toBe(false);
    s = pass(s, (x) => watch(x) || !x.run);
    expect([...offeredAt]).toEqual([]);
    expect([...refusedAt]).toEqual(
      expect.arrayContaining(["no run", "run approach_ice", "run movement"]),
    );
    expect(s.runner.tags).toBe(0);
  });

  // --- Dadiana Chacon ---------------------------------------------------

  const DADIANA = "dadiana-chacon-1";

  /** Sure Gamble is played with exactly 5 credits and `others` more cards. */
  function dadianaGamble(others: string[]): GameState {
    let s = game({
      hq: ["enigma"],
      grip: ["dadiana-chacon", "sure-gamble", ...others],
    });
    s = pass(runnerTurn(s, 5, DADIANA), atAction);
    expect(s.runner.hand).toHaveLength(1 + others.length);
    expect(s.runner.credits).toBe(5);
    return pass(play(s, "sure-gamble-1"), atAction);
  }

  it("Dadiana Chacon: paying Sure Gamble's 5 credits with the last 5 trashes her for 3 meat damage before the event resolves, so a Runner with 2 other cards in the grip is flatlined (ruling 2; CR 1.16.3, 9.6.7a)", () => {
    const s = dadianaGamble(["diesel", "corroder"]);
    expect(s.done).toBe(true);
    expect(s.winner).toBe("corp");
    expect(s.runner.credits).toBe(0);
  });

  it("Dadiana Chacon: control, with 3 other cards in the grip the Runner loses them all, survives and gains Sure Gamble's 9 credits (ruling 2; CR 1.16.3)", () => {
    const s = dadianaGamble(["diesel", "corroder", "dirty-laundry"]);
    expect(s.done).toBe(false);
    expect(s.runner.hand).toEqual([]);
    expect(zone(s, DADIANA)).toBe("runner:heap");
    expect(s.runner.credits).toBe(9);
  });

  // --- Daeg, First Net-Cat ----------------------------------------------

  it("Daeg, First Net-Cat: after a steal, Angel Arena with 2 power counters may be charged to 3, and WAKE Implant v2A-JRJ with none may not (ruling 1; CR 10.10.1)", () => {
    let s = game({
      hq: ["vulnerability-audit"],
      grip: [
        "daeg-first-net-cat",
        "wake-implant-v2a-jrj",
        "angel-arena",
        "diesel",
      ],
    });
    s = corpInstall(s, "vulnerability-audit-1", "new");
    // The damage from WAKE Implant hits Diesel, the last card in the grip.
    setRng(() => 0.99);
    s = runnerTurn(s, 10, "daeg-first-net-cat-1", WAKE);
    setRng(null);
    s = pick(runnerInstall(s, "angel-arena-1"), /^angel-x:2$/);
    expect(power(s, "angel-arena-1")).toBe(2);
    expect(power(s, WAKE)).toBe(0);
    s = steal(s, "vulnerability-audit-1");
    s = pass(s);
    expect(s.pendingChoice?.sourceId).toBe("daeg-first-net-cat-1");
    s = pick(s, /^charge/);
    if (s.pendingChoice) {
      expect(offered(s, /angel-arena-1/)).toBe(true);
      expect(offered(s, /wake-implant/i)).toBe(false);
      s = pick(s, /angel-arena-1/);
    }
    expect(power(s, "angel-arena-1")).toBe(3);
    expect(power(s, WAKE)).toBe(0);
  });
});

describe("Cacophony and sabotage (CR 10.12.1, 10.12.2, 10.12.3)", () => {
  const PADS = ["pad-campaign-1", "pad-campaign-2"] as const;

  /** Trash the PAD Campaign alone in its remote server. */
  function trashPad(s: GameState, id: string): GameState {
    s = accessNext(run(s, serverOf(s, id)));
    s = trashAccessed(s, id);
    // Two abilities may trigger together: the order does not matter here.
    s = finish(s).state;
    while (s.pendingChoice && s.run) s = finish(pick(s, /./)).state;
    return s;
  }

  /** Spend the turn's clicks; at the end of the action phase Cacophony asks. */
  function actionPhaseEnds(s: GameState): GameState {
    return drive(spend(s), (x) => x.timingKey === "corp.takeAction");
  }

  /** Decline to sabotage, if asked, and go on to the Corp's action. */
  function noSabotage(s: GameState): GameState {
    if (s.pendingChoice) s = pick(s, /^decline$/);
    return toCorpAction(s);
  }

  interface Setup {
    /** Cards kept in HQ besides 2 copies of PAD Campaign. */
    hq?: string[];
    /** All of R&D at the Corp's first action, the top card first. */
    rd?: string[];
    demolisher?: boolean;
    /** The Corp's second turn. */
    corp?: (s: GameState) => GameState;
  }

  /**
   * The Runner's second turn: Cacophony got its second power counter from
   * the second copy of PAD Campaign, and the Runner has clicks left.
   */
  function twoCounters({ hq = [], rd, demolisher, corp }: Setup): GameState {
    let s = game({
      hq: [...PADS.map(() => "pad-campaign"), ...hq],
      ...(rd ? { rd } : {}),
      grip: ["cacophony", "demolisher"],
    });
    if (rd) {
      const count: Record<string, number> = {};
      const left = s.corp.deck.filter((id) => {
        const def = id.replace(/-\d+$/, "");
        const n = (count[def] = (count[def] ?? 0) + 1);
        return n <= rd.filter((x) => x === def).length;
      });
      // R&D is exactly the cards named.
      const order = rd.map((def) => {
        const i = left.findIndex((id) => id.startsWith(`${def}-`));
        return left.splice(i, 1)[0]!;
      });
      setZone(s, "corp:rd", order);
    }
    for (const id of PADS) s = corpInstall(s, id, "new");
    s = runnerTurn(s, 20, CACOPHONY);
    if (demolisher) s = runnerInstall(s, "demolisher-1");
    s = trashPad(s, PADS[0]);
    expect(power(s, CACOPHONY)).toBe(1);
    s = noSabotage(actionPhaseEnds(s));
    s = toRunnerAction(corp ? corp(s) : s);
    s = trashPad(s, PADS[1]);
    expect(power(s, CACOPHONY)).toBe(2);
    return s;
  }

  /** Remove 2 counters to sabotage 3: the Corp is asked which HQ cards. */
  function sabotage(s: GameState): GameState {
    s = pick(actionPhaseEnds(s), /^sabotage$/);
    expect(power(s, CACOPHONY)).toBe(0);
    return s;
  }

  const answer = (hqCardIds: string[]): Action => ({
    type: "resolve_sabotage",
    hqCardIds,
  });

  /** The cards in Archives besides the 2 copies of PAD Campaign. */
  const sabotaged = (s: GameState) =>
    s.corp.discardPile.filter((id) => !PADS.includes(id as (typeof PADS)[0]));

  it("Cacophony: the Corp cards trashed by the sabotage are trashed by the Corp, so Demolisher gives the Runner no credit (ruling 1; CR 10.12.1, 1.14.5a)", () => {
    let s = twoCounters({ hq: ["enigma", "ice-wall"], demolisher: true });
    // A turn in which the Runner trashes no Corp card.
    s = toRunnerAction(noSabotage(actionPhaseEnds(s)));
    s = sabotage(s);
    const credits = s.runner.credits;
    s = take(s, answer(["enigma-1"]));
    expect(sabotaged(s)).toHaveLength(3);
    s = drive(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.runner.credits).toBe(credits);
  });

  it("Cacophony: control, Demolisher gives 1 credit when the Runner trashes an accessed PAD Campaign for 3 credits (ruling 1; CR 1.14.5a)", () => {
    let s = game({ hq: ["pad-campaign"], grip: ["demolisher"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = accessNext(run(runnerTurn(s, 10, "demolisher-1"), "remote-1"));
    expect(s.runner.credits).toBe(6);
    s = finished(trashAccessed(s, "pad-campaign-1"));
    // PAD Campaign's trash cost is 4, lowered by 1; then 1 credit gained.
    expect(s.runner.credits).toBe(4);
  });

  /** The Corp plays the Hedge Fund it drew, so its HQ is the size it was. */
  const playHedge = (s: GameState) =>
    play(
      s,
      s.corp.hand.find((id) => id.startsWith("hedge-fund-"))!,
    );

  for (const [what, rd, corp, inHq, inRd] of [
    ["1 card in HQ and none in R&D", ["enigma"], undefined, 1, 0],
    ["none in HQ and 1 card in R&D", ["hedge-fund", "enigma"], playHedge, 0, 1],
  ] as const) {
    it(`Cacophony: with ${what}, the sabotage of 3 trashes that 1 card facedown and the game goes on until the Corp must draw (ruling 2; CR 10.12.3b)`, () => {
      let s = twoCounters({ rd: [...rd], ...(corp ? { corp } : {}) });
      expect(s.corp.hand).toHaveLength(inHq);
      expect(s.corp.deck).toHaveLength(inRd);
      s = sabotage(s);
      if (listed(s, (a) => a.type === "resolve_sabotage")) {
        s = take(s, answer(s.corp.hand.slice()));
      }
      expect(s.corp.discardPile).toContain("enigma-1");
      expect(s.cards["enigma-1"]!.faceup).toBe(false);
      expect(s.corp.hand).toEqual([]);
      expect(s.corp.deck).toEqual([]);
      expect(s.done).toBe(false);
      s = drive(s, (x) => x.done);
      expect(s.winner).toBe("runner");
      expect(s.activeSide).toBe("corp");
    });
  }

  it("Cacophony: with 5 cards in HQ and 1 in R&D the Corp must choose 2 or 3 cards from HQ; 0 or 1 is refused, and 3 cards are trashed either way (ruling 3; CR 10.12.3a)", () => {
    let s = twoCounters({
      hq: ["enigma", "ice-wall", "wall-of-static", "flagship"],
      rd: ["hedge-fund", "otoroshi"],
    });
    expect(s.corp.hand).toHaveLength(5);
    expect(s.corp.deck).toEqual(["otoroshi-1"]);
    s = sabotage(s);
    expect(applyAction(s, answer([])).ok).toBe(false);
    expect(applyAction(s, answer(["enigma-1"])).ok).toBe(false);
    const two = take(s, answer(["enigma-1", "ice-wall-1"]));
    expect(anyOrder(sabotaged(two))).toEqual(
      anyOrder(["enigma-1", "ice-wall-1", "otoroshi-1"]),
    );
    const three = take(s, answer(["enigma-1", "ice-wall-1", "flagship-1"]));
    expect(anyOrder(sabotaged(three))).toEqual(
      anyOrder(["enigma-1", "ice-wall-1", "flagship-1"]),
    );
    expect(three.corp.deck).toEqual(["otoroshi-1"]);
  });

  it("Cacophony: with 1 card in HQ and 10 in R&D, 3 cards are trashed whether or not the Corp chooses the HQ card (ruling 4; CR 10.12.1, 10.12.2)", () => {
    let s = twoCounters({
      rd: ["enigma", ...Array<string>(10).fill("hedge-fund")],
    });
    expect(s.corp.hand).toEqual(["enigma-1"]);
    expect(s.corp.deck).toHaveLength(10);
    const top = s.corp.deck.slice(0, 3);
    s = sabotage(s);
    const withHq = take(s, answer(["enigma-1"]));
    expect(anyOrder(sabotaged(withHq))).toEqual(
      anyOrder(["enigma-1", ...top.slice(0, 2)]),
    );
    expect(withHq.corp.deck).toHaveLength(8);
    const rdOnly = take(s, answer([]));
    expect(anyOrder(sabotaged(rdOnly))).toEqual(anyOrder(top));
    expect(rdOnly.corp.hand).toEqual(["enigma-1"]);
  });

  it("Cacophony: control, with 3 or more cards in both, the Corp may take all 3 from HQ, or none, but not 4 (rulings 2, 3 and 4; CR 10.12.2)", () => {
    let s = twoCounters({ hq: ["enigma", "ice-wall", "wall-of-static"] });
    const inHq = [...s.corp.hand];
    expect(inHq).toHaveLength(4);
    const deck = [...s.corp.deck];
    s = sabotage(s);
    expect(applyAction(s, answer(inHq)).ok).toBe(false);
    const fromHq = take(s, answer(inHq.slice(0, 3)));
    expect(anyOrder(sabotaged(fromHq))).toEqual(anyOrder(inHq.slice(0, 3)));
    expect(fromHq.corp.deck).toEqual(deck);
    const fromRd = take(s, answer([]));
    expect(anyOrder(sabotaged(fromRd))).toEqual(anyOrder(deck.slice(0, 3)));
    expect(fromRd.corp.hand).toEqual(inHq);
  });

  it("Cacophony: the Corp chooses the HQ cards without seeing the top of R&D; then all 3 are trashed facedown, seen by the Corp and not by the Runner (ruling 5; CR 10.12.2, 10.12.2a, 10.12.2b, 4.4.6c)", () => {
    let s = twoCounters({
      hq: ["enigma", "ice-wall"],
      rd: [
        "hedge-fund",
        "otoroshi",
        "flagship",
        ...Array<string>(5).fill("hedge-fund"),
      ],
    });
    expect(s.corp.deck.slice(0, 2)).toEqual(["otoroshi-1", "flagship-1"]);
    s = sabotage(s);
    /** Whether the seat is shown which card this is, anywhere in its view. */
    const sees = (x: GameState, seat: "corp" | "runner", cardId: string) =>
      JSON.stringify(engineIdView(x, seat)).includes(cardId);
    expect(sees(s, "corp", "enigma-1")).toBe(true);
    for (const id of ["otoroshi-1", "flagship-1"]) {
      expect(sees(s, "corp", id)).toBe(false);
      expect(sees(s, "runner", id)).toBe(false);
    }
    s = take(s, answer(["enigma-1"]));
    const trashed = ["enigma-1", "otoroshi-1", "flagship-1"];
    expect(anyOrder(sabotaged(s))).toEqual(anyOrder(trashed));
    for (const id of trashed) {
      expect(s.cards[id]!.faceup).toBe(false);
      expect(sees(s, "corp", id)).toBe(true);
      expect(sees(s, "runner", id)).toBe(false);
    }
  });
});
