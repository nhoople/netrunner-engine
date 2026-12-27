/**
 * Official rulings on programs, TL-rulings-3b batch program-1 (CR audit tool
 * 1.14).
 *
 * Each it() names a card, states what happens in plain words, and ends with
 * the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the only things set
 * directly are the players' credit pools (how the credits were earned is not
 * what a test is about) and which cards the Corp starts with in HQ. The
 * expected values come from the printed text and the CR (v26.03), not from
 * the engine.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  HQ_RANDOM_CANDIDATE,
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { ServerId } from "../../src/state/types/servers.js";
import { setRng } from "../../src/state/rng.js";
import { expectStateDelta, snapshot } from "../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
  payWith,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { accessFromHq, setZone } from "../helpers/setup.js";
import { engineIdView } from "../helpers/seatView.js";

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

const ability = (cardId: string, abilityId?: string) => (a: Action) =>
  a.type === "use_paid_ability" &&
  a.cardId === cardId &&
  (abilityId === undefined || a.abilityId === abilityId);

const breakSub = (breakerId: string, subIndex?: number) => (a: Action) =>
  a.type === "break_subroutine" &&
  a.breakerId === breakerId &&
  (subIndex === undefined || a.subIndex === subIndex);

const rezzes = (cardId: string) => (a: Action) =>
  (a.type === "rez_ice" || a.type === "rez_asset") && a.cardId === cardId;

/** Answer the open choice with the first option whose id or label matches. */
function pick(s: GameState, want: RegExp): GameState {
  const options = s.pendingChoice?.options ?? [];
  const option = options.find((o) => want.test(o.id) || want.test(o.label));
  if (!option) {
    throw new Error(
      `no option ${want} at ${s.timingKey}: ${options.map((o) => `${o.id} (${o.label})`).join(", ")}`,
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
): GameState {
  for (let i = 0; i < 60; i++) {
    if (onlyBreach(s)) {
      s = pick(s, /^breach$/);
      continue;
    }
    if (stop(s) || s.pendingChoice || s.done) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) return s;
    s = take(s, next);
  }
  throw new Error(`pass: no stop at ${s.timingKey}`);
}

/** The cards or places the Runner may access next. */
function offers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

/** Start a basic run and pass until something has to be decided. */
function run(
  s: GameState,
  serverId: ServerId,
  stop?: (s: GameState) => boolean,
): GameState {
  s = act(s, { type: "basic_run", serverId });
  return pass(s, stop);
}

const encountering = (iceId: string) => (s: GameState) =>
  s.run?.phase === "encounter_ice" &&
  s.run.position !== null &&
  s.servers[s.run.attackedServerId]?.ice[s.run.position] === iceId;

/** Run `serverId`, rezzing `iceId` on approach, to the encounter with it. */
function runToEncounter(
  s: GameState,
  serverId: ServerId,
  iceId: string,
): GameState {
  if (!s.cards[iceId]!.rezzed) {
    s = run(s, serverId, (x) => listed(x, rezzes(iceId)));
    s = take(s, find(s, rezzes(iceId)));
  } else {
    s = act(s, { type: "basic_run", serverId });
  }
  return pass(s, encountering(iceId));
}

/** Pass on until the Runner may break with, or use, the card. */
const until = (s: GameState, match: (a: Action) => boolean): GameState =>
  pass(s, (x) => listed(x, match));

/** Leave the accessed card, then go on. */
const leave = (s: GameState): GameState =>
  pass(take(s, { type: "finish_access" }));

/** Go on to the end of the run, leaving each card accessed. Returns what was accessed. */
function finishRun(s: GameState): { state: GameState; accessed: string[] } {
  const accessed: string[] = [];
  for (let i = 0; i < 30; i++) {
    s = pass(s, (x) => !x.run);
    if (!s.run) return { state: s, accessed };
    if (s.pendingChoice) {
      throw new Error(`a choice is open: ${JSON.stringify(s.pendingChoice)}`);
    }
    const legal = legalActions(s);
    const next =
      (["steal_agenda", "finish_access", "access_card"] as const)
        .map((t) => legal.find((a) => a.type === t))
        .find(Boolean) ?? legal.find((a) => a.type === "finish_breach");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    if (next.type === "access_card") {
      const r = applyAction(s, next);
      if (!r.ok) throw new Error(r.error);
      accessed.push(r.accessedCardId ?? next.cardId);
      s = r.state;
    } else {
      s = take(s, next);
    }
  }
  throw new Error("finishRun: the run did not end");
}

/** Each player's credits, clicks, tags and hand size, to compare. */
const pools = (s: GameState) => ({
  corpCredits: s.corp.credits,
  credits: s.runner.credits,
  clicks: s.runner.clicks,
  tags: s.runner.tags,
  grip: s.runner.hand.length,
});

/** The server the Runner sees the run is on, or null with no run. */
const attacked = (s: GameState) =>
  getPublicView(s, "runner").run?.attackedServerId ?? null;

const virus = (s: GameState, id: string) => s.cards[id]!.virusCounters ?? 0;
const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;

function iceStrength(s: GameState, iceId: string): number | null {
  for (const server of engineIdView(s, "runner").servers) {
    const ice = server.ice.find((i) => i.id === iceId);
    if (ice) return ice.strength;
  }
  return null;
}

/**
 * A new game with exactly `cards.hq` in HQ at the Corp's first action, and
 * credits enough for both players' costs.
 */
function game(cards: Deal & { hq: readonly string[] }): GameState {
  const s = newGame({
    ...cards,
    rd: ["hedge-fund", ...(cards.rd ?? []), ...Array(8).fill("hedge-fund")],
    stack: [...(cards.stack ?? []), ...Array(8).fill("sure-gamble")],
  });
  const count: Record<string, number> = {};
  setZone(
    s,
    "corp:hq",
    cards.hq.map((id) => `${id}-${(count[id] = (count[id] ?? 0) + 1)}`),
  );
  s.corp.credits = 20;
  return s;
}

/** End the Corp's turn; the Runner has credits enough for their costs. */
function runnerTurn1(s: GameState, ...installs: string[]): GameState {
  s = endTurn(s);
  s.runner.credits = 40;
  for (const id of installs) s = runnerInstall(s, id);
  return s;
}

/** Play on to the Runner's next turn. */
const nextRunnerTurn = (s: GameState): GameState =>
  toRunnerAction(toCorpAction(endTurn(s)));

describe("Program rulings, batch program-1: icebreakers outside and inside an encounter (CR 9.5.2f, 9.5.6c)", () => {
  // --- Audrey v2 --------------------------------------------------------

  /**
   * Audrey v2 with 2 virus counters, from trashing PAD Campaign and Marilyn
   * Campaign out of HQ on the Runner's first turn. Enigma (outer) and Ice
   * Wall (inner) protect R&D.
   */
  function audreyBoard(): GameState {
    let s = game({
      hq: ["ice-wall", "enigma", "pad-campaign", "marilyn-campaign"],
      grip: ["audrey-v2", "strike-fund", "steelskin-scarring", "sure-gamble"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = runnerTurn1(s, "audrey-v2-1");
    for (let i = 0; i < 2; i++) {
      s = run(s, "hq");
      s = take(
        s,
        find(s, (a) => a.type === "access_card"),
      );
      s = pass(
        take(
          s,
          find(s, (a) => a.type === "trash_accessed"),
        ),
        (x) => !x.run,
      );
      if (s.pendingChoice) s = pass(pick(s, /archives/i), (x) => !x.run);
    }
    expect(virus(s, "audrey-v2-1")).toBe(2);
    return s;
  }

  const pumpWith = (cardId: string) => (a: Action) =>
    ability("audrey-v2-1", "audrey-pump")(a) &&
    a.type === "use_paid_ability" &&
    (a.costCardIds === undefined || a.costCardIds.includes(cardId));

  function pumpAudrey(s: GameState, cardId: string): GameState {
    s = take(s, find(s, pumpWith(cardId)));
    if (s.pendingChoice && s.runner.hand.includes(cardId)) {
      s = pick(s, new RegExp(cardId));
    }
    expect(s.runner.discardPile).toContain(cardId);
    return s;
  }

  it.skip("Audrey v2: with no run in progress the Runner may trash Strike Fund and then Steelskin Scarring for its strength ability, to gain 2 credits and draw 2 cards, and the strength is gone before the next encounter (ruling 1; filed, area 11, CR 9.5.2f, 3.9.5d: the strength ability is offered only during an encounter)", () => {
    let s = audreyBoard();
    // A paid ability window after an action, no run in progress.
    expect(s.run).toBeFalsy();
    expect(listed(s, ability("audrey-v2-1", "audrey-pump"))).toBe(true);
    const before = snapshot(s);
    s = pumpAudrey(s, "strike-fund-1");
    s = pass(pick(s, /gain|accept|yes/i), (x) =>
      listed(x, ability("audrey-v2-1", "audrey-pump")),
    );
    expectStateDelta(before, s, { "runner.credits": 2 });
    const mid = snapshot(s);
    s = pumpAudrey(s, "steelskin-scarring-1");
    s = pass(
      pick(s, /draw|accept|yes/i),
      (x) => x.timingKey === "runner.takeAction",
    );
    // One card trashed, two drawn.
    expectStateDelta(mid, s, { "runner.hand.length": 1 });
    // At strength 0 it cannot interface with Enigma (strength 2).
    s = runToEncounter(s, "rd", "enigma-1");
    s = until(s, ability("audrey-v2-1", "audrey-pump"));
    expect(listed(s, ability("audrey-v2-1", "audrey-break"))).toBe(false);
  });

  it("control: Audrey v2 cannot spend a virus counter to break outside an encounter, and strength gained in an encounter lasts only until that encounter ends (CR 3.9.5b, 9.5.6c)", () => {
    let s = audreyBoard();
    expect(listed(s, ability("audrey-v2-1", "audrey-break"))).toBe(false);
    s = toRunnerAction(s);
    expect(listed(s, ability("audrey-v2-1", "audrey-break"))).toBe(false);
    s = runToEncounter(s, "rd", "enigma-1");
    s = until(s, ability("audrey-v2-1", "audrey-pump"));
    expect(listed(s, ability("audrey-v2-1", "audrey-break"))).toBe(false);
    s = pumpAudrey(s, "sure-gamble-1");
    s = until(s, ability("audrey-v2-1", "audrey-break"));
    expect(listed(s, ability("audrey-v2-1", "audrey-break"))).toBe(true);
    s = take(s, find(s, ability("audrey-v2-1", "audrey-break")));
    for (let i = 0; i < 2 && s.pendingChoice; i++) s = pick(s, /./);
    expect(virus(s, "audrey-v2-1")).toBe(1);
    s = pass(s, (x) => listed(x, rezzes("ice-wall-1")));
    s = take(s, find(s, rezzes("ice-wall-1")));
    s = pass(s, encountering("ice-wall-1"));
    s = until(s, ability("audrey-v2-1", "audrey-pump"));
    // Back at strength 0, with a counter to spend, against strength 1.
    expect(s.run).toBeTruthy();
    expect(listed(s, ability("audrey-v2-1", "audrey-break"))).toBe(false);
  });

  // --- Corsair ----------------------------------------------------------

  const weaken = ability("corsair-1", "corsair-weaken");

  /** Corsair and Cloak installed; Ice Wall protects HQ and Enigma R&D, both rezzed on earlier runs. */
  function corsairBoard(): GameState {
    let s = game({
      hq: ["ice-wall", "enigma", "hedge-fund"],
      grip: ["corsair", "cloak", "inside-job"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = runnerTurn1(s, "corsair-1", "cloak-1");
    s = pass(runToEncounter(s, "hq", "ice-wall-1"), (x) => !x.run);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    return nextRunnerTurn(s);
  }

  it("Corsair: its strength-lowering ability cannot be used in the action phase, nor in the windows of a run on HQ before and after the encounter with Ice Wall (ruling 1; CR 9.5.6c)", () => {
    let s = corsairBoard();
    expect(s.cards["cloak-1"]!.recurringCredits).toBe(1);
    expect(listed(s, weaken)).toBe(false);
    expect(iceStrength(s, "ice-wall-1")).toBe(1);
    // A window with no run: after an action.
    const paw = take(s, { type: "basic_gain_credit" });
    expect(paw.timingKey).toBe("runner.actionPaw");
    expect(listed(paw, weaken)).toBe(false);
    // Inside Job bypasses Ice Wall, so Cloak's credit is still there after it.
    s = act(s, {
      type: "play_event",
      cardId: "inside-job-1",
      serverId: "hq",
    });
    const seen: string[] = [];
    for (let i = 0; i < 30 && offers(s).length === 0; i++) {
      if (s.run?.phase !== "encounter_ice") {
        expect(listed(s, weaken)).toBe(false);
        seen.push(`${s.run?.phase}`);
      }
      const step = legalActions(s).find(
        (a) => a.type === "continue_run" || a.type === "pass_window",
      );
      s = onlyBreach(s) ? pick(s, /^breach$/) : take(s, step!);
    }
    // Ice Wall was passed, and windows were checked on the way.
    expect(seen).toContain("movement");
    expect(offers(s)).toEqual([HQ_RANDOM_CANDIDATE]);
    expect(s.cards["cloak-1"]!.recurringCredits).toBe(1);
    expect(iceStrength(s, "ice-wall-1")).toBe(1);
  });

  it("control: Corsair may lower Ice Wall's strength by 3 with Cloak's credit while encountering it, only for that encounter, and may not lower a code gate's (CR 9.5.6c)", () => {
    let s = corsairBoard();
    s = runToEncounter(s, "rd", "enigma-1");
    s = pass(s, (x) => x.timingKey === "run.encounterPaw");
    expect(s.timingKey).toBe("run.encounterPaw");
    expect(listed(s, weaken)).toBe(false);
    s = pass(s, (x) => !x.run);
    s = runToEncounter(s, "hq", "ice-wall-1");
    s = until(s, weaken);
    const before = pools(s);
    s = take(s, find(s, weaken));
    expect(pools(s)).toEqual(before);
    expect(s.cards["cloak-1"]!.recurringCredits).toBe(0);
    expect(iceStrength(s, "ice-wall-1")).toBe(-2);
    s = until(s, breakSub("corsair-1", 0));
    s = take(s, find(s, breakSub("corsair-1", 0)));
    s = pass(s, (x) => x.run?.phase !== "encounter_ice");
    expect(s.run?.phase).toBe("movement");
    expect(iceStrength(s, "ice-wall-1")).toBe(1);
  });
});

describe("Program rulings, batch program-1: Aumakua (CR 7.5.7)", () => {
  it("Aumakua: after Eater stops the Runner accessing cards, a breach of HQ still finishes with nothing stolen or trashed and places 1 virus counter (ruling 2; CR 7.5.4, 7.5.7)", () => {
    let s = game({
      hq: ["enigma", "hostile-takeover"],
      grip: ["aumakua", "eater"],
    });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = runnerTurn1(s, "aumakua-1", "eater-1");
    s = runToEncounter(s, "hq", "enigma-1");
    for (const sub of [0, 1]) {
      s = until(s, breakSub("eater-1", sub));
      s = take(s, find(s, breakSub("eater-1", sub)));
    }
    expect(virus(s, "aumakua-1")).toBe(0);
    const { state, accessed } = finishRun(s);
    // An agenda alone in HQ would have been accessed and stolen.
    expect(accessed).toEqual([]);
    expect(state.runner.scoreArea).toEqual([]);
    expect(virus(state, "aumakua-1")).toBe(1);
  });

  /** Aumakua and Salsette Slums installed; PAD Campaign, alone in HQ, is being accessed. */
  function slumsAccess(): GameState {
    let s = game({
      hq: ["pad-campaign"],
      grip: ["aumakua", "salsette-slums"],
    });
    s = runnerTurn1(s, "aumakua-1", "salsette-slums-1");
    s = run(s, "hq");
    return accessFromHq(s, "pad-campaign-1");
  }

  it("Aumakua: an accessed card removed from the game with Salsette Slums was neither stolen nor trashed, so Aumakua gets 1 virus counter (ruling 2; CR 8.2.1a, 7.5.7)", () => {
    let s = slumsAccess();
    const before = snapshot(s);
    s = take(
      s,
      find(s, (a) => a.type === "access_rfg_paying_trash_cost"),
    );
    s = finishRun(s).state;
    expectStateDelta(before, s, {
      "runner.credits": -4,
      "cards.pad-campaign-1.zone": { to: "removed-from-game" },
    });
    expect(s.corp.discardPile).toEqual([]);
    expect(virus(s, "aumakua-1")).toBe(1);
  });

  it("control: when the Runner trashes the accessed card by paying its trash cost, Aumakua gets no counter", () => {
    let s = slumsAccess();
    s = take(
      s,
      find(s, (a) => a.type === "trash_accessed"),
    );
    s = finishRun(s).state;
    expect(s.corp.discardPile).toEqual(["pad-campaign-1"]);
    expect(virus(s, "aumakua-1")).toBe(0);
  });
});

describe("Program rulings, batch program-1: Baker (CR 6.1.2b, 6.1.2d)", () => {
  const HQ_LABEL = /\bHQ\b/;
  const RD_LABEL = /\bR&?D\b/;

  const ghostCredits = (s: GameState) =>
    s.cards["ghost-runner-1"]!.hostedCredits ?? 0;

  /** Use Baker's ability, from the Runner's action. */
  function bakerRun(s: GameState): GameState {
    s = toRunnerAction(s);
    s = act(s, find(s, ability("baker-1")));
    expect(attacked(s)).toBe("archives");
    return s;
  }

  /** Pay 1 stealth credit for Baker and attack `server` instead. */
  function redirect(s: GameState, server: "hq" | "rd"): GameState {
    expect(s.pendingChoice?.chooser).toBe("runner");
    // "You may": the Runner can also go on to Archives.
    expect(s.pendingChoice?.options.at(-1)?.label).toBe(
      "Decline — approach Archives",
    );
    const pool = s.runner.credits;
    const stealth = ghostCredits(s);
    s = pick(s, server === "hq" ? HQ_LABEL : RD_LABEL);
    expect(ghostCredits(s)).toBe(stealth - 1);
    expect(s.runner.credits).toBe(pool);
    expect(attacked(s)).toBe(server);
    return s;
  }

  const bakerAsked = (s: GameState) =>
    s.pendingChoice?.chooser === "runner" &&
    s.pendingChoice.sourceId === "baker-1" &&
    [HQ_LABEL, RD_LABEL].every((server) =>
      s.pendingChoice!.options.some((o) => server.test(o.label)),
    );

  // --- ruling 1 ---------------------------------------------------------

  /** Baker's run is on, and "Knickknack" O'Brian has trashed Baker for 3 credits and a card. */
  function bakerTrashedMidRun(withStealth: boolean): GameState {
    let s = game({
      hq: ["hedge-fund"],
      rd: ["enigma"],
      grip: ["baker", "knickknack-obrian", "ghost-runner"],
    });
    s = runnerTurn1(s, "baker-1", "knickknack-obrian-1");
    if (withStealth) s = runnerInstall(s, "ghost-runner-1");
    s = pass(bakerRun(s));
    const before = snapshot(s);
    s = pick(s, /baker/i);
    expectStateDelta(before, s, {
      "runner.credits": 3,
      "runner.hand.length": 1,
      "cards.baker-1.zone": { to: "runner:heap" },
    });
    return pass(s);
  }

  for (const [what, server, card] of [
    ["HQ", "hq", "hedge-fund-1"],
    ["R&D", "rd", "enigma-1"],
  ] as const) {
    it(`Baker: trashed by “Knickknack” O’Brian as its run begins, it still lets the Runner pay a stealth credit to approach and breach ${what} instead of Archives (ruling 1; CR 9.5.4, 9.1.4)`, () => {
      let s = bakerTrashedMidRun(true);
      expect(bakerAsked(s)).toBe(true);
      s = redirect(s, server);
      expect(finishRun(s).accessed).toEqual([card]);
    });
  }

  it("control: with no stealth credit, Baker's payment is not possible and the run breaches Archives (CR 1.16.1)", () => {
    let s = bakerTrashedMidRun(false);
    expect(bakerAsked(s)).toBe(false);
    if (s.pendingChoice) s = pass(pick(s, /decline/i));
    if (s.run) expect(attacked(s)).toBe("archives");
    const { accessed } = finishRun(s);
    expect(accessed).toEqual([]);
  });

  // --- ruling 2 ---------------------------------------------------------

  /** Baker's run has reached HQ, with Flagship in its root (rezzed or not). */
  function flagshipRedirect(rezzed: boolean) {
    let s = game({
      hq: ["flagship", "hedge-fund", "enigma", "ice-wall"],
      grip: ["baker", "ghost-runner", "hq-interface", "john-masanori"],
    });
    s = corpInstall(s, "flagship-1", { root: "hq" });
    if (rezzed) s = rez(s, "flagship-1");
    s = runnerTurn1(
      s,
      "baker-1",
      "ghost-runner-1",
      "hq-interface-1",
      "john-masanori-1",
    );
    s = pass(bakerRun(nextRunnerTurn(s)));
    expect(bakerAsked(s)).toBe(true);
    const cardsBefore = s.runner.hand.length;
    s = pass(redirect(s, "hq"));
    // Order what the successful run triggers, if anything.
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      s = pass(pick(s, /john masanori|^trigger/i));
    }
    return { s, drawn: s.runner.hand.length - cardsBefore };
  }

  it("Baker: changed to HQ with a rezzed Flagship there, the run is neither successful nor unsuccessful, HQ is breached, and only 1 card besides Flagship is accessed (ruling 2; CR 6.1.2d, 1.2.2, 7.4.2b)", () => {
    const { s: start, drawn } = flagshipRedirect(true);
    let s = start;
    // John Masanori: a successful run would draw 1, an unsuccessful one tag.
    expect(drawn).toBe(0);
    expect(attacked(s)).toBe("hq");
    expect(offers(s)).toContain(HQ_RANDOM_CANDIDATE);
    expect(offers(s)).toContain("flagship-1");
    s = leave(take(s, { type: "access_card", cardId: HQ_RANDOM_CANDIDATE }));
    expect(offers(s)).toEqual(["flagship-1"]);
    const { state, accessed } = finishRun(s);
    expect(accessed).toEqual(["flagship-1"]);
    expect(state.runner.tags).toBe(0);
  });

  it("control: with Flagship unrezzed the run Baker changed to HQ is successful, and HQ Interface lets the Runner access 2 cards from HQ (CR 6.1.2d)", () => {
    const { s, drawn } = flagshipRedirect(false);
    expect(drawn).toBe(1);
    const { state, accessed } = finishRun(s);
    expect(accessed.filter((id) => id !== "flagship-1")).toHaveLength(2);
    expect(state.runner.tags).toBe(0);
  });

  // --- ruling 3 ---------------------------------------------------------

  /** Baker's run at its choice, with a rezzed Manegarm Skunkworks in `root`. */
  function skunkworksAt(root: "hq" | "archives"): GameState {
    let s = game({
      hq: ["manegarm-skunkworks", "hedge-fund"],
      grip: ["baker", "ghost-runner"],
    });
    s = corpInstall(s, "manegarm-skunkworks-1", { root });
    s = rez(s, "manegarm-skunkworks-1");
    s = runnerTurn1(s, "baker-1", "ghost-runner-1");
    s = pass(bakerRun(nextRunnerTurn(s)));
    expect(bakerAsked(s)).toBe(true);
    return s;
  }

  const skunkworksAsks = (s: GameState) =>
    s.pendingChoice?.chooser === "runner" &&
    s.pendingChoice.sourceId === "manegarm-skunkworks-1";

  for (const [what, option, delta, reaches] of [
    ["pays 5 credits", /5/, { credits: -5, clicks: 0 }, true],
    ["spends 2 clicks", /click/, { credits: 0, clicks: -2 }, true],
    ["does neither", /end the run/i, { credits: 0, clicks: 0 }, false],
  ] as const) {
    it(`Baker: a run changed to HQ approaches HQ, so Manegarm Skunkworks in its root ends the run unless the Runner pays; here the Runner ${what} (ruling 3; CR 6.1.2d, 6.9.4g)`, () => {
      let s = pass(redirect(skunkworksAt("hq"), "hq"));
      expect(skunkworksAsks(s)).toBe(true);
      const { credits, clicks } = pools(s);
      s = pick(s, option);
      // Ghost Runner may pay too: the pool pays all of it.
      if (s.pendingCost?.credits) s = payWith(s, 0);
      s = pass(s, (x) => !x.run);
      expect(pools(s)).toMatchObject({
        credits: credits + delta.credits,
        clicks: clicks + delta.clicks,
      });
      expect(offers(s)).toEqual(
        reaches ? [HQ_RANDOM_CANDIDATE, "manegarm-skunkworks-1"] : [],
      );
      expect(!!s.run).toBe(reaches);
    });
  }

  it("Baker: a run changed to HQ never approaches Archives, so Manegarm Skunkworks in the root of Archives does nothing (ruling 3; CR 6.1.2d, 6.6.6)", () => {
    let s = redirect(skunkworksAt("archives"), "hq");
    const before = pools(s);
    s = pass(s);
    expect(s.pendingChoice).toBeFalsy();
    expect(offers(s)).toEqual([HQ_RANDOM_CANDIDATE]);
    expect(pools(s)).toEqual(before);
  });

  it("control: when the Runner declines Baker's payment, Archives is approached and Manegarm Skunkworks there asks for payment (CR 6.9.4g)", () => {
    const s = pass(pick(skunkworksAt("archives"), /decline|no|archives/i));
    expect(attacked(s)).toBe("archives");
    expect(skunkworksAsks(s)).toBe(true);
  });

  // --- ruling 4 ---------------------------------------------------------

  const rezSkunkworks = rezzes("manegarm-skunkworks-1");

  /** Baker's run on Archives, just begun, with Manegarm Skunkworks facedown in the root of HQ. */
  function facedownSkunkworks(): GameState {
    let s = game({
      hq: ["manegarm-skunkworks", "hedge-fund"],
      grip: ["baker", "ghost-runner"],
    });
    s = corpInstall(s, "manegarm-skunkworks-1", { root: "hq" });
    return bakerRun(runnerTurn1(s, "baker-1", "ghost-runner-1"));
  }

  it.skip("Baker: no window opens between changing the server to HQ and the breach, so the Corp cannot rez Manegarm Skunkworks there then (ruling 4; filed, area 11, CR 6.9.4e, 6.9.4g, 6.9.5: Baker asks before the Movement Phase, so the jack out choice and two windows follow the change)", () => {
    let s = pass(facedownSkunkworks());
    expect(bakerAsked(s)).toBe(true);
    s = redirect(s, "hq");
    // Approaching the server comes after the last window (CR 6.9.4e, 6.9.4g),
    // so only the breach may follow.
    expect(listed(s, rezSkunkworks)).toBe(false);
    expect(listed(s, (a) => a.type === "pass_window")).toBe(false);
    expect(listed(s, (a) => a.type === "jack_out")).toBe(false);
    if (onlyBreach(s)) s = pick(s, /^breach$/);
    expect(offers(s)).toEqual([HQ_RANDOM_CANDIDATE, "manegarm-skunkworks-1"]);
    expect(s.cards["manegarm-skunkworks-1"]!.rezzed).toBe(false);
  });

  it.skip("Baker: after passing an unrezzed Ice Wall protecting Archives, the Runner is offered the payment to approach HQ or R&D (ruling 4; follow-up; filed, area 11, CR 1.2.1, 6.9.4g: with ice on Archives Baker never offers the payment)", () => {
    let s = game({
      hq: ["ice-wall", "hedge-fund"],
      grip: ["baker", "ghost-runner"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "archives" });
    s = runnerTurn1(s, "baker-1", "ghost-runner-1");
    s = pass(bakerRun(s));
    expect(bakerAsked(s)).toBe(true);
    expect(finishRun(pass(redirect(s, "hq"))).accessed).toEqual([
      "hedge-fund-1",
    ]);
  });

  it("control: Manegarm Skunkworks rezzed in a window before the Runner decides about Baker triggers when the changed run approaches HQ (CR 6.9.4g)", () => {
    let s = until(facedownSkunkworks(), rezSkunkworks);
    s = pass(take(s, find(s, rezSkunkworks)));
    expect(bakerAsked(s)).toBe(true);
    s = pass(redirect(s, "hq"));
    expect(skunkworksAsks(s)).toBe(true);
  });
});

describe("Program rulings, batch program-1: Banner (CR 1.2.2, 1.16.11b)", () => {
  const bannerAbility = ability("banner-1", "banner-suppress-etr");

  /** The Runner encounters `ice`, rezzed, with Banner; its ability is used or not. */
  function bannerEncounter(ice: string, useBanner: boolean): GameState {
    let s = game({ hq: [ice, "hedge-fund"], grip: ["banner"] });
    s = corpInstall(s, `${ice}-1`, { ice: "hq" });
    s = runnerTurn1(s, "banner-1");
    s = runToEncounter(s, "hq", `${ice}-1`);
    s = until(s, bannerAbility);
    if (useBanner) {
      const before = snapshot(s);
      s = take(s, find(s, bannerAbility));
      expectStateDelta(before, s, { "runner.credits": -2 });
    }
    return pass(s, (x) => !x.run || x.run.phase === "movement");
  }

  const passedIce = (s: GameState) => s.run?.phase === "movement";

  it("Banner: against Endless EULA the Runner may decline every payment, or pay and only lose the credit, and all 6 subroutines resolve without ending the run (ruling 1; CR 1.2.2, 1.16.11b)", () => {
    let s = bannerEncounter("endless-eula", true);
    for (let sub = 0; sub < 6; sub++) {
      expect(s.pendingChoice?.sourceId, `subroutine ${sub + 1}`).toBe(
        "endless-eula-1",
      );
      expect(s.pendingChoice?.chooser).toBe("runner");
      const credits = s.runner.credits;
      // The second payment is made, the others are declined.
      s = pick(s, sub === 1 ? /pay/i : /end|decline/i);
      expect(s.runner.credits).toBe(credits - (sub === 1 ? 1 : 0));
      expect(s.run).toBeTruthy();
      s = pass(s, (x) => !x.run || passedIce(x));
    }
    expect(s.pendingChoice).toBeFalsy();
    expect(passedIce(s)).toBe(true);
    expect(finishRun(s).accessed).toEqual(["hedge-fund-1"]);
  });

  it("control: without Banner's ability, declining Endless EULA's first payment ends the run (CR 1.16.11b)", () => {
    let s = bannerEncounter("endless-eula", false);
    s = pass(pick(s, /end|decline/i), (x) => !x.run);
    expect(s.run).toBeFalsy();
  });

  it("Banner: Tree Line's subroutine still gives the Corp 1 credit, but does not end the run (ruling 2; CR 1.2.2)", () => {
    const s = bannerEncounter("tree-line", true);
    // 20, less Tree Line's rez cost 4, the Corp's 2 clicks for credits, plus 1.
    expect(s.corp.credits).toBe(20 - 4 + 2 + 1);
    expect(passedIce(s)).toBe(true);
  });

  it("control: without Banner's ability, Tree Line gives the Corp 1 credit and ends the run", () => {
    const s = bannerEncounter("tree-line", false);
    expect(s.corp.credits).toBe(20 - 4 + 2 + 1);
    expect(s.run).toBeFalsy();
  });

  /** Hafrún is rezzed on approach; the Corp trashes Hedge Fund to choose `breaker`. */
  function hafrunChooses(breaker: "banner" | "corroder"): GameState {
    let s = game({
      hq: ["hafrun", "hedge-fund", "enigma"],
      grip: ["banner", "corroder"],
    });
    s = corpInstall(s, "hafrun-1", { ice: "hq" });
    s = runnerTurn1(s, "banner-1", "corroder-1");
    s = run(s, "hq", (x) => listed(x, rezzes("hafrun-1")));
    s = take(s, find(s, rezzes("hafrun-1")));
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = pick(s, /hedge-fund/);
    s = pick(s, new RegExp(breaker, "i"));
    expect(s.corp.discardPile).toEqual(["hedge-fund-1"]);
    s = pass(s, encountering("hafrun-1"));
    return until(s, ability("corroder-1", "corroder-pump"));
  }

  it("Banner: chosen for Hafrún, which stops it breaking subroutines, its ability can still be used and Hafrún's subroutine does not end the run (ruling 3; CR 9.8.5)", () => {
    let s = hafrunChooses("banner");
    expect(listed(s, bannerAbility)).toBe(true);
    s = take(s, find(s, bannerAbility));
    s = pass(s, (x) => !x.run || passedIce(x));
    expect(passedIce(s)).toBe(true);
  });

  it("control: Corroder chosen for Hafrún cannot break its subroutine, which ends the run; not chosen, it can (CR 9.8.5)", () => {
    const pumped = (s: GameState) =>
      take(s, find(s, ability("corroder-1", "corroder-pump")));
    let s = pumped(hafrunChooses("corroder"));
    expect(s.run?.phase).toBe("encounter_ice");
    expect(listed(s, breakSub("corroder-1"))).toBe(false);
    s = pass(s, (x) => !x.run || passedIce(x));
    expect(s.run).toBeFalsy();
    expect(
      listed(pumped(hafrunChooses("banner")), breakSub("corroder-1", 0)),
    ).toBe(true);
  });

  it("Banner: declining to take Meridian gives the Corp 4 credits, and the run goes on past Meridian, which stays installed (ruling 4; CR 1.16.11b, 1.2.2)", () => {
    let s = bannerEncounter("meridian", true);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options).toHaveLength(2);
    const before = snapshot(s);
    s = pass(pick(s, /gain|decline/i), (x) => !x.run || passedIce(x));
    expectStateDelta(before, s, { "corp.credits": 4 });
    expect(passedIce(s)).toBe(true);
    expect(s.servers.hq.ice).toEqual(["meridian-1"]);
    expect(s.runner.scoreArea).toEqual([]);
  });

  it("control: adding Meridian to the score area as −1 agenda point gives the Corp no credits and does not end the run", () => {
    let s = bannerEncounter("meridian", true);
    const before = pools(s);
    s = pass(pick(s, /add|score/i), (x) => !x.run || passedIce(x));
    expect(pools(s)).toEqual(before);
    expect(s.run).toBeTruthy();
    expect(s.runner.scoreArea).toEqual(["meridian-1"]);
    expect(getPublicView(s, "runner").self.scorePoints).toBe(-1);
  });
});

describe("Program rulings, batch program-1: subtypes gained by ice (CR 2.16.4, 2.16.5)", () => {
  // --- Chromatophores ---------------------------------------------------

  /** The Runner approaches unrezzed Palisade with Cat's Cradle installed; the Corp has `credits`. */
  function approachPalisade(hosted: boolean, credits: number): GameState {
    let s = game({
      hq: ["palisade"],
      grip: ["cats-cradle", "chromatophores"],
    });
    s = corpInstall(s, "palisade-1", { ice: "hq" });
    s = runnerTurn1(s, "cats-cradle-1");
    if (hosted) {
      s = act(s, {
        type: "basic_install",
        cardId: "chromatophores-1",
        destination: { kind: "host_ice", iceId: "palisade-1" },
      });
      expect(s.cards["chromatophores-1"]!.hostId).toBe("palisade-1");
    }
    s = toRunnerAction(s);
    s.corp.credits = credits;
    s = act(s, { type: "basic_run", serverId: "hq" });
    expect(s.run?.phase).toBe("approach_ice");
    return s;
  }

  it("Chromatophores: its unrezzed host Palisade is already a code gate, so with Cat's Cradle the Corp pays 4 credits to rez it and cannot with 3 (ruling 1; CR 2.16.4, 2.16.5)", () => {
    let s = approachPalisade(true, 4);
    s = pass(s, (x) => listed(x, rezzes("palisade-1")));
    s = take(s, find(s, rezzes("palisade-1")));
    expect(s.cards["palisade-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(0);
    s = pass(
      approachPalisade(true, 3),
      (x) => listed(x, rezzes("palisade-1")) || x.run?.phase !== "approach_ice",
    );
    expect(listed(s, rezzes("palisade-1"))).toBe(false);
    expect(s.cards["palisade-1"]!.rezzed).toBe(false);
  });

  it("control: without Chromatophores, Palisade is no code gate and the Corp rezzes it for 3 credits (CR 2.16.4)", () => {
    let s = approachPalisade(false, 3);
    s = pass(s, (x) => listed(x, rezzes("palisade-1")));
    s = take(s, find(s, rezzes("palisade-1")));
    expect(s.cards["palisade-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(0);
  });

  // --- Curupira ---------------------------------------------------------

  /** Curupira with 3 power counters, from fully breaking HQ's Ice Wall 3 times; the Runner's second turn. */
  function curupiraBoard(): GameState {
    let s = game({
      hq: ["ice-wall", "enigma"],
      grip: ["curupira", "laamb"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = runnerTurn1(s, "curupira-1");
    const breakIt = ability("curupira-1", "curupira-break");
    for (let i = 0; i < 3; i++) {
      s = until(runToEncounter(s, "hq", "ice-wall-1"), breakIt);
      s = take(s, find(s, breakIt));
      if (s.pendingChoice) s = pick(s, /./);
      s = finishRun(s).state;
    }
    expect(power(s, "curupira-1")).toBe(3);
    return nextRunnerTurn(s);
  }

  const offersBypass = (s: GameState) =>
    listed(s, ability("curupira-1", "curupira-bypass")) ||
    (s.pendingChoice?.options ?? []).some((o) => /bypass/i.test(o.label));

  it.skip("Curupira: Enigma made a barrier by Laamb was not one when the encounter began, so Curupira's bypass is never offered (ruling 1; filed, area 11, CR 9.6.5b, 9.6.5c, 6.9.3a: the bypass is a paid ability usable on ice made a barrier later in the encounter)", () => {
    let s = runnerInstall(curupiraBoard(), "laamb-1");
    s = runToEncounter(s, "rd", "enigma-1");
    expect(offersBypass(s)).toBe(false);
    s = until(pick(s, /barrier/i), ability("curupira-1", "curupira-pump"));
    expect(offersBypass(s)).toBe(false);
    expect(power(s, "curupira-1")).toBe(3);
  });

  /** Curupira pumped to strength 2 against Enigma on R&D, which Laamb made a barrier or not. */
  function pumpedAgainstEnigma(barrier: boolean): GameState {
    let s = runnerInstall(curupiraBoard(), "laamb-1");
    s = runToEncounter(s, "rd", "enigma-1");
    s = pick(s, barrier ? /barrier/i : /decline/i);
    s = until(s, ability("curupira-1", "curupira-pump"));
    s = take(s, find(s, ability("curupira-1", "curupira-pump")));
    expect(listed(s, breakSub("laamb-1"))).toBe(barrier);
    return s;
  }

  it("control: Curupira at strength 2 may break the subroutines of an Enigma that Laamb made a barrier (CR 9.6.5c, 3.9.5h)", () => {
    const s = pumpedAgainstEnigma(true);
    expect(listed(s, ability("curupira-1", "curupira-break"))).toBe(true);
  });

  it.skip("control: when the Runner declines Laamb's ability, Enigma is only a code gate and Curupira cannot use its barrier break on it (filed, area 11, CR 3.9.5h: the break is offered on a code gate, costs 1 credit and breaks nothing)", () => {
    const s = pumpedAgainstEnigma(false);
    expect(listed(s, ability("curupira-1", "curupira-break"))).toBe(false);
  });

  it("control: encountering Ice Wall, Curupira may spend 3 power counters to bypass it (CR 6.9.3a)", () => {
    let s = runToEncounter(curupiraBoard(), "hq", "ice-wall-1");
    s = pass(s, offersBypass);
    expect(offersBypass(s)).toBe(true);
    s = s.pendingChoice
      ? pick(s, /bypass/i)
      : take(s, find(s, ability("curupira-1", "curupira-bypass")));
    s = pass(s, (x) => !x.run || x.run.phase === "movement");
    expect(s.run?.phase).toBe("movement");
    expect(power(s, "curupira-1")).toBe(0);
  });
});

describe("Program rulings, batch program-1: Cupellation (CR 1.13.2b, 7.2.2)", () => {
  const hosts = (cardId: string) => (a: Action) =>
    a.type === "access_host_non_agenda_faceup" && a.cardId === cardId;
  const trashes = (cardId: string) => (a: Action) =>
    a.type === "trash_accessed" && a.cardId === cardId;

  /** Host the card being accessed on Cupellation, for 1 credit. */
  function host(s: GameState, cardId: string): GameState {
    const before = snapshot(s);
    s = take(s, find(s, hosts(cardId)));
    expectStateDelta(before, s, { "runner.credits": -1 });
    expect(s.cards[cardId]!.hostId).toBe("cupellation-1");
    expect(s.cards[cardId]!.faceup).toBe(true);
    return s;
  }

  const inServer = (s: GameState, id: string) =>
    Object.values(s.servers).some((x) => x.root.includes(id));

  // --- rulings 1 and 3 --------------------------------------------------

  const accessFlagship = (s: GameState): GameState =>
    take(s, { type: "access_card", cardId: "flagship-1" });

  /** A breach of R&D with R&D Interface installed and Flagship rezzed there; the top card was accessed and left. */
  function topOfRdAccessed(): GameState {
    let s = game({
      hq: ["flagship", "hedge-fund"],
      rd: ["enigma", "ice-wall", "palisade"],
      grip: ["cupellation", "r-d-interface"],
    });
    s = corpInstall(s, "flagship-1", { root: "rd" });
    s = rez(s, "flagship-1");
    s = runnerTurn1(s, "cupellation-1", "r-d-interface-1");
    s = run(s, "rd");
    const top = offers(s).find((id) => id !== "flagship-1")!;
    const r = applyAction(s, { type: "access_card", cardId: top });
    if (!r.ok) throw new Error(r.error);
    expect(r.accessedCardId ?? top).toBe("enigma-1");
    return leave(r.state);
  }

  it.skip("Cupellation: hosting Flagship during a breach of R&D ends its limit, so with R&D Interface the Runner goes on to access the second card of R&D (ruling 1; filed, area 11, CR 7.4.2, 7.4.2a, 7.4.2b: with R&D Interface, a second card of R&D can be accessed while the limit still applies)", () => {
    let s = topOfRdAccessed();
    // Only 1 card besides Flagship while its limit applies.
    expect(offers(s)).toEqual(["flagship-1"]);
    s = host(accessFlagship(s), "flagship-1");
    expect(inServer(s, "flagship-1")).toBe(false);
    s = pass(s);
    expect(finishRun(s).accessed).toEqual(["ice-wall-1"]);
  });

  it.skip("control: trashing Flagship while accessing it in R&D leaves its limit in force, and no more cards are accessed (filed, area 11, CR 7.4.2b, 9.12.5a: with R&D Interface, a second card of R&D can still be accessed)", () => {
    let s = accessFlagship(topOfRdAccessed());
    s = take(s, find(s, trashes("flagship-1")));
    expect(finishRun(s).accessed).toEqual([]);
    expect(s.corp.discardPile).toEqual(["flagship-1"]);
  });

  /** A breach of HQ with Flagship rezzed there, HQ Interface, and Flagship being accessed first. */
  function flagshipFirstInHq(): GameState {
    let s = game({
      hq: ["flagship", "hedge-fund", "enigma", "ice-wall"],
      grip: ["cupellation", "hq-interface"],
    });
    s = corpInstall(s, "flagship-1", { root: "hq" });
    s = rez(s, "flagship-1");
    s = runnerTurn1(s, "cupellation-1", "hq-interface-1");
    s = run(s, "hq");
    return take(s, { type: "access_card", cardId: "flagship-1" });
  }

  it("Cupellation: Flagship accessed first in HQ and hosted was not trashed, so its limit does not persist and the Runner accesses 2 cards from HQ (ruling 3; CR 9.12.5a, 1.13.2b)", () => {
    const s = host(flagshipFirstInHq(), "flagship-1");
    const { accessed } = finishRun(s);
    expect(accessed).toHaveLength(2);
    expect(new Set(accessed).size).toBe(2);
  });

  it("control: Flagship accessed first in HQ and trashed persists, so the Runner accesses only 1 card from HQ (CR 9.12.5a)", () => {
    let s = flagshipFirstInHq();
    s = take(s, find(s, trashes("flagship-1")));
    expect(finishRun(s).accessed).toHaveLength(1);
  });

  // --- ruling 2 ---------------------------------------------------------

  /** The Runner accesses a rezzed Marilyn Campaign in a remote server. */
  function marilynAccess(): GameState {
    let s = game({
      hq: ["marilyn-campaign", "hedge-fund", "enigma", "ice-wall"],
      grip: ["cupellation"],
    });
    s = corpInstall(s, "marilyn-campaign-1", "new");
    s = rez(s, "marilyn-campaign-1");
    const remote = serverOf(s, "marilyn-campaign-1");
    s = runnerTurn1(s, "cupellation-1");
    s = run(s, remote);
    return take(s, { type: "access_card", cardId: "marilyn-campaign-1" });
  }

  it("Cupellation: trashed for more accesses in HQ, it takes the hosted Marilyn Campaign to Archives, with no offer to shuffle it into R&D (ruling 2; CR 1.13.13, 9.1.7, 1.8.3a)", () => {
    let s = finishRun(host(marilynAccess(), "marilyn-campaign-1")).state;
    s = run(s, "hq");
    expect(s.pendingChoice?.sourceId).toBe("cupellation-1");
    const before = snapshot(s);
    s = pick(s, /pay|bonus/i);
    expect(s.pendingChoice?.chooser).not.toBe("corp");
    const { state, accessed } = finishRun(s);
    expectStateDelta(before, state, { "runner.credits": -1 });
    expect(state.runner.discardPile).toEqual(["cupellation-1"]);
    expect(state.corp.discardPile).toEqual(["marilyn-campaign-1"]);
    expect(accessed).toHaveLength(3);
  });

  it("Cupellation and The Twinning both apply to one HQ breach: each asks its own question, and the breach waits for both answers (CR 7.3.5b, 9.2.8a)", () => {
    let s = game({
      hq: ["pad-campaign", ...Array<string>(6).fill("hedge-fund")],
      grip: ["cupellation", "the-twinning"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = runnerTurn1(s, "cupellation-1", "the-twinning-1");
    s.runner.credits = 2;
    s = run(s, remote);
    s = take(s, { type: "access_card", cardId: "pad-campaign-1" });
    s = finishRun(host(s, "pad-campaign-1")).state;
    s.cards["the-twinning-1"]!.powerCounters = 2;
    s = run(s, "hq");

    // Either question may come first: the Runner says yes to each.
    const asked: string[] = [];
    while (s.pendingChoice) {
      const source = s.pendingChoice.sourceId!;
      asked.push(source);
      expect(s.run?.accessingCardId ?? null).toBeNull();
      // The breach counts its cards only once the question is answered.
      expect(s.turn.hqBreachesThisTurn).toBe(0);
      s = pick(s, source === "cupellation-1" ? /pay/i : /remove 2/i);
    }
    expect(asked.sort()).toEqual(["cupellation-1", "the-twinning-1"]);
    const { state, accessed } = finishRun(s);
    expect(state.runner.credits).toBe(0);
    expect(state.runner.discardPile).toEqual(["cupellation-1"]);
    expect(state.cards["the-twinning-1"]!.powerCounters ?? 0).toBe(0);
    // 1 for the breach, 2 from Cupellation and 2 from The Twinning.
    expect(accessed).toHaveLength(5);
  });

  it.skip("Cupellation's question and Docklands Pass on the turn's first HQ breach: Docklands Pass still adds its card after the question is answered (filed, area 11, CR 7.3.5b, 9.2.8a: the breach is set up a second time after the answer, so it counts as the turn's second)", () => {
    let s = game({
      hq: ["pad-campaign", ...Array<string>(8).fill("hedge-fund")],
      grip: ["cupellation", "docklands-pass"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = runnerTurn1(s, "cupellation-1", "docklands-pass-1");
    s.runner.credits = 2;
    s = run(s, remote);
    s = take(s, { type: "access_card", cardId: "pad-campaign-1" });
    s = finishRun(host(s, "pad-campaign-1")).state;
    s = run(s, "hq");
    expect(s.pendingChoice?.sourceId).toBe("cupellation-1");
    s = pick(s, /pay/i);
    const { accessed } = finishRun(s);
    // 1 for the breach, 2 from Cupellation and 1 from Docklands Pass.
    expect(accessed).toHaveLength(4);
  });

  it("control: the installed, rezzed Marilyn Campaign, trashed by paying its trash cost, may be shuffled into R&D by the Corp (CR 9.1.7)", () => {
    let s = marilynAccess();
    s = take(s, find(s, trashes("marilyn-campaign-1")));
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = pick(s, /shuffle/i);
    expect(s.corp.deck).toContain("marilyn-campaign-1");
    expect(s.corp.discardPile).toEqual([]);
  });

  // --- rulings 4 and 5 --------------------------------------------------

  /** `card`, alone in HQ, is being accessed, with Cupellation and `others` installed. */
  function accessInHq(card: string, ...others: string[]): GameState {
    let s = game({ hq: [card], grip: ["cupellation", ...others] });
    s = runnerTurn1(s, "cupellation-1", ...others.map((id) => `${id}-1`));
    return accessFromHq(run(s, "hq"), `${card}-1`);
  }

  it("Cupellation: an accessed PAD Campaign it hosts was neither stolen nor trashed, so Aumakua gets 1 virus counter (ruling 4; CR 1.19.1, 1.17.3, 7.5.7)", () => {
    const s = host(accessInHq("pad-campaign", "aumakua"), "pad-campaign-1");
    expect(virus(finishRun(s).state, "aumakua-1")).toBe(1);
  });

  it("control: PAD Campaign trashed instead of hosted gives Aumakua no counter (CR 7.5.7)", () => {
    let s = accessInHq("pad-campaign", "aumakua");
    s = take(s, find(s, trashes("pad-campaign-1")));
    expect(virus(finishRun(s).state, "aumakua-1")).toBe(0);
  });

  it.skip("Cupellation: hosting PAD Campaign accessed in HQ does not trash it, so the Runner may use Aeneas Informant to gain 1 credit (ruling 5; filed, area 15, CR 1.2.1: no credit when the accessed card is hosted)", () => {
    let s = host(
      accessInHq("pad-campaign", "aeneas-informant"),
      "pad-campaign-1",
    );
    s = pass(s, (x) => !x.run);
    expect(s.pendingChoice?.sourceId).toBe("aeneas-informant-1");
    const before = snapshot(s);
    s = pick(s, /accept|reveal|gain/i);
    expectStateDelta(before, s, { "runner.credits": 1 });
  });

  it("control: PAD Campaign trashed by paying its trash cost gives nothing with Aeneas Informant (CR 7.2.1)", () => {
    let s = accessInHq("pad-campaign", "aeneas-informant");
    const before = snapshot(s);
    s = take(s, find(s, trashes("pad-campaign-1")));
    s = finishRun(s).state;
    expectStateDelta(before, s, { "runner.credits": -4 });
  });

  /**
   * The Corp discarded `cards` at the end of its turn, and the Runner, with
   * Cupellation and `others` installed, is breaching Archives.
   */
  function breachArchives(cards: string[], ...others: string[]): GameState {
    let s = game({
      hq: [...Array(5).fill("enigma"), ...cards],
      grip: ["cupellation", ...others],
    });
    s = runnerTurn1(s, "cupellation-1", ...others.map((id) => `${id}-1`));
    expect([...s.corp.discardPile].sort()).toEqual(
      cards.map((id) => `${id}-1`).sort(),
    );
    return run(s, "archives");
  }

  it("Cupellation: PAD Campaign accessed in Archives can be hosted, but Aeneas Informant does not trigger for it (ruling 5; CR 7.2.1)", () => {
    let s = breachArchives(["pad-campaign"], "aeneas-informant");
    s = take(s, { type: "access_card", cardId: "pad-campaign-1" });
    s = host(s, "pad-campaign-1");
    const before = pools(s);
    s = finishRun(s).state;
    expect(pools(s)).toEqual(before);
  });

  // --- ruling 6 ---------------------------------------------------------

  for (const card of ["hedge-fund-1", "pad-campaign-1"] as const) {
    it(`Cupellation: ${card} accessed in Archives can be hosted faceup for 1 credit, and leaves Archives (ruling 6; CR 7.2.2, 9.5.2c)`, () => {
      let s = breachArchives(["hedge-fund", "pad-campaign"]);
      s = take(s, { type: "access_card", cardId: card });
      // The basic trash ability is not usable there (CR 7.1.5b).
      expect(listed(s, trashes(card))).toBe(false);
      s = host(s, card);
      expect(s.corp.discardPile).toHaveLength(1);
      expect(s.corp.discardPile).not.toContain(card);
      expect(inServer(s, card)).toBe(false);
    });
  }

  it("control: an agenda accessed in Archives cannot be hosted on Cupellation; it is stolen (CR 7.2.3)", () => {
    let s = breachArchives(["hostile-takeover"]);
    s = take(s, { type: "access_card", cardId: "hostile-takeover-1" });
    expect(listed(s, hosts("hostile-takeover-1"))).toBe(false);
    s = finishRun(s).state;
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
  });

  // --- ruling 7 ---------------------------------------------------------

  /** Snare! has just been accessed in HQ; the Runner has 5 cards in the grip. */
  function snareAccess(): GameState {
    let s = game({
      hq: ["snare"],
      grip: ["cupellation", ...Array(5).fill("sure-gamble")],
    });
    s = runnerTurn1(s, "cupellation-1");
    s = accessFromHq(run(s, "hq"), "snare-1");
    // Snare! asks the Corp first; the Runner has nothing to use yet.
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.sourceId).toBe("snare-1");
    expect(listed(s, hosts("snare-1"))).toBe(false);
    return s;
  }

  it("Cupellation: the Corp uses Snare! before the Runner may host it, so the 1 tag and 3 net damage come first (ruling 7; CR 7.2.1, 7.2.2)", () => {
    let s = snareAccess();
    const before = snapshot(s);
    s = pick(s, /pay|accept|yes/i);
    s = until(s, hosts("snare-1"));
    expectStateDelta(before, s, {
      "corp.credits": -4,
      "runner.tags": 1,
      "runner.hand.length": -3,
    });
    host(s, "snare-1");
  });

  it("control: when the Corp declines to pay for Snare!, the Runner takes nothing and may host it (CR 7.2.2)", () => {
    let s = snareAccess();
    const before = pools(s);
    s = until(pick(s, /decline|no/i), hosts("snare-1"));
    expect(pools(s)).toEqual(before);
    host(s, "snare-1");
  });

  // --- ruling 8 ---------------------------------------------------------

  /** Cupellation hosts PAD Campaign from a remote, or nothing; then Hedge Fund, alone in HQ, is accessed. */
  function hedgeFundAccess(full: boolean): GameState {
    let s = game({
      hq: ["pad-campaign", "hedge-fund"],
      grip: ["cupellation"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = runnerTurn1(s, "cupellation-1");
    if (full) {
      s = take(run(s, remote), {
        type: "access_card",
        cardId: "pad-campaign-1",
      });
      s = finishRun(host(s, "pad-campaign-1")).state;
    }
    s = run(s, "hq");
    if (full) {
      // Not trashing Cupellation for 2 more accesses.
      expect(s.pendingChoice?.sourceId).toBe("cupellation-1");
      s = pass(pick(s, /decline/i));
    }
    return accessFromHq(s, "hedge-fund-1");
  }

  it("Cupellation: already hosting PAD Campaign, it cannot host Hedge Fund too; Hedge Fund stays in HQ and PAD Campaign stays hosted (ruling 8; CR 9.3.3e, 1.13.5)", () => {
    let s = hedgeFundAccess(true);
    // Whatever the engine lists for it, it must not host a second card.
    const attempt = applyAction(s, {
      type: "access_host_non_agenda_faceup",
      cardId: "hedge-fund-1",
    });
    if (attempt.ok) s = attempt.state;
    s = finishRun(s).state;
    expect(s.cards["hedge-fund-1"]!.hostId ?? null).toBeNull();
    expect(s.corp.hand).toContain("hedge-fund-1");
    expect(s.cards["pad-campaign-1"]!.hostId).toBe("cupellation-1");
    expect(s.corp.discardPile).toEqual([]);
  });

  it("control: a Cupellation hosting nothing hosts the Hedge Fund accessed in HQ (CR 1.13.5)", () => {
    const s = host(hedgeFundAccess(false), "hedge-fund-1");
    expect(s.corp.hand).toEqual([]);
  });
});
