/**
 * Official rulings on programs, TL-rulings-3b batch program-2 (CR audit tool
 * 1.14).
 *
 * Each it() names a card, states what happens in plain words, and ends with
 * the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the only things set
 * directly are the players' credit pools (how the credits were earned is not
 * what a test is about) and which cards each player starts with in HQ and the
 * grip. The expected values come from the printed text and the CR (v26.03),
 * not from the engine.
 *
 * Gourmand ruling 1 has no test: it says nothing about the game.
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
import { setRng } from "../../src/state/rng.js";
import type { ServerId } from "../../src/state/types/servers.js";
import { expectStateDelta, snapshot } from "../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";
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

const virus = (s: GameState, id: string) => s.cards[id]!.virusCounters ?? 0;
const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;

function iceStrength(s: GameState, iceId: string): number | null {
  for (const server of engineIdView(s, "runner").servers) {
    const ice = server.ice.find((i) => i.id === iceId);
    if (ice) return ice.strength;
  }
  return null;
}

/** The ids `putCard` gives to these cards, dealt in this order. */
function dealtIds(defIds: readonly string[]): string[] {
  const count: Record<string, number> = {};
  return defIds.map((id) => `${id}-${(count[id] = (count[id] ?? 0) + 1)}`);
}

/**
 * A new game with exactly `cards.hq` in HQ and `cards.grip` in the grip, at
 * the Corp's first action, and credits enough for the Corp's costs. The
 * Corp draws `cards.rd` from its second turn on.
 */
function game(
  cards: Deal & { hq: readonly string[]; grip: readonly string[] },
): GameState {
  const s = newGame({
    ...cards,
    rd: ["hedge-fund", ...(cards.rd ?? []), ...Array(8).fill("hedge-fund")],
    stack: [...(cards.stack ?? []), ...Array(8).fill("sure-gamble")],
  });
  setZone(s, "corp:hq", dealtIds(cards.hq));
  setZone(s, "runner:grip", dealtIds(cards.grip));
  s.corp.credits = 30;
  return s;
}

/** End the Corp's turn; the Runner has credits enough for their costs. */
function runnerTurn(s: GameState, ...installs: string[]): GameState {
  s = endTurn(s);
  s.runner.credits = 40;
  for (const id of installs) s = runnerInstall(s, id);
  return s;
}

/** Play on to the Runner's next turn. */
const nextRunnerTurn = (s: GameState): GameState =>
  toRunnerAction(toCorpAction(endTurn(s)));

const installsOn = (cardId: string, iceId: string): Action => ({
  type: "basic_install",
  cardId,
  destination: { kind: "host_ice", iceId },
});

/** Install a trojan on a piece of ice. */
function installOn(s: GameState, cardId: string, iceId: string): GameState {
  s = act(s, installsOn(cardId, iceId));
  expect(s.cards[cardId]!.hostId).toBe(iceId);
  return s;
}

/** May `cardId` break a subroutine right now? */
const mayBreak = (s: GameState, cardId: string): boolean =>
  listed(s, breakSub(cardId)) ||
  listed(
    s,
    (a) =>
      ability(cardId)(a) &&
      a.type === "use_paid_ability" &&
      /break/.test(a.abilityId),
  );

const pumps = (cardId: string) => (a: Action) =>
  ability(cardId)(a) &&
  a.type === "use_paid_ability" &&
  /pump/.test(a.abilityId);

/** Pass on until the Runner may use paid abilities in this encounter. */
function toInterface(s: GameState, iceId: string): GameState {
  s = pass(s, (x) => encountering(iceId)(x) && isPaw(x));
  expect(encountering(iceId)(s)).toBe(true);
  expect(s.pendingChoice).toBeFalsy();
  return s;
}
const isPaw = (s: GameState) => s.timingKey === "run.encounterPaw";

/** Break one subroutine (the first unbroken one, or `sub`) with `cardId`. */
function breakOne(s: GameState, cardId: string, sub?: number): GameState {
  const direct = legalActions(s).find(breakSub(cardId, sub));
  if (direct) return take(s, direct);
  s = take(
    s,
    find(
      s,
      (a) =>
        ability(cardId)(a) &&
        a.type === "use_paid_ability" &&
        /break/.test(a.abilityId),
    ),
  );
  if (s.pendingChoice) {
    s = pick(s, sub === undefined ? /./ : new RegExp(`${sub}`));
  }
  return s;
}

const over = (s: GameState) => !s.run;
const pastIce = (s: GameState) => !s.run || s.run.phase === "movement";

const optionText = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => `${o.id} ${o.label}`);

/** Access the one card of the breached remote. */
const accessOnly = (s: GameState): GameState =>
  take(
    s,
    find(s, (a) => a.type === "access_card"),
  );

describe("Program rulings, batch program-2: charging and accesses (CR 10.10.2, 9.6.5a, 2.3.3)", () => {
  // --- Flux Capacitor ---------------------------------------------------

  /** Flux Capacitor on Ice Wall; Corroder has just broken its subroutine. */
  function fluxBreak(withHotel: boolean): GameState {
    let s = game({
      hq: ["ice-wall"],
      grip: ["corroder", "flux-capacitor", "earthrise-hotel"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = runnerTurn(s, "corroder-1");
    if (withHotel) s = runnerInstall(s, "earthrise-hotel-1");
    s = installOn(s, "flux-capacitor-1", "ice-wall-1");
    s = runToEncounter(s, "hq", "ice-wall-1");
    s = breakOne(toInterface(s, "ice-wall-1"), "corroder-1", 0);
    return pass(s, pastIce);
  }

  it("Flux Capacitor: breaking a subroutine on its host ice lets the Runner charge Earthrise Hotel, which has power counters, and not Corroder, which has none (ruling 1; CR 10.10.1, 10.10.2)", () => {
    let s = fluxBreak(true);
    expect(s.pendingChoice?.chooser).toBe("runner");
    const before = snapshot(s);
    expect(power(s, "earthrise-hotel-1")).toBe(3);
    s = pick(s, /^charge$/);
    // With one card to charge the Runner may not be asked which.
    if (s.pendingChoice) {
      expect(optionText(s).filter((o) => /corroder|flux/i.test(o))).toEqual([]);
      s = pick(s, /earthrise/i);
    }
    expectStateDelta(before, s, { "cards.earthrise-hotel-1.powerCounters": 1 });
    expect(power(s, "corroder-1")).toBe(0);
    expect(power(s, "flux-capacitor-1")).toBe(0);
  });

  it("control: with no power counter on any installed card, Flux Capacitor charges nothing (CR 10.10.1)", () => {
    let s = fluxBreak(false);
    if (s.pendingChoice) s = pick(s, /^charge$/);
    s = finishRun(s).state;
    expect(power(s, "corroder-1")).toBe(0);
    expect(power(s, "flux-capacitor-1")).toBe(0);
  });

  // --- Gourmand ---------------------------------------------------------

  /** The Runner uses Gourmand on the rezzed asset, with `sure-gamble`s in the grip. */
  function gourmandOn(asset: string, gambles: number): GameState {
    let s = game({
      hq: [asset],
      grip: ["gourmand", ...Array(gambles).fill("sure-gamble")],
      stack: ["corroder"],
    });
    s = corpInstall(s, `${asset}-1`, "new");
    s = rez(s, `${asset}-1`);
    s = runnerTurn(s, "gourmand-1");
    expect(s.runner.hand).toHaveLength(gambles);
    s = accessOnly(run(s, serverOf(s, `${asset}-1`)));
    s = take(
      s,
      find(s, (a) => a.type === "access_trash_self_non_agenda_draw"),
    );
    return pass(s, over);
  }

  it("Gourmand: trashing Hostile Architecture, the Runner takes its 2 meat damage before drawing, so both cards in the grip are lost and the drawn card is kept (ruling 2; CR 9.11.3, 9.6.5a, 9.1.8g)", () => {
    const s = gourmandOn("hostile-architecture", 2);
    expect(s.corp.discardPile).toEqual(["hostile-architecture-1"]);
    expect([...s.runner.discardPile].sort()).toEqual([
      "gourmand-1",
      "sure-gamble-1",
      "sure-gamble-2",
    ]);
    expect(s.runner.hand).toEqual(["corroder-1"]);
    expect(s.done).toBe(false);
  });

  it("Gourmand: with 1 card in the grip, trashing Hostile Architecture flatlines the Runner before they draw (ruling 2; CR 9.11.3, 9.6.5a)", () => {
    const s = gourmandOn("hostile-architecture", 1);
    expect(s.done).toBe(true);
    expect(getPublicView(s, "runner").winner).toBe("corp");
  });

  it.skip("Gourmand: with 1 card in the grip, the game ends on the flatline and the Runner draws nothing (ruling 2; filed, area 11, CR 1.7.1, 1.7.2b: the Runner still draws the card after the flatline)", () => {
    const s = gourmandOn("hostile-architecture", 1);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.deck).toContain("corroder-1");
  });

  it("control: Gourmand used on PAD Campaign does no damage and draws 1 card", () => {
    const s = gourmandOn("pad-campaign", 2);
    expect(s.corp.discardPile).toEqual(["pad-campaign-1"]);
    expect(s.runner.discardPile).toEqual(["gourmand-1"]);
    expect([...s.runner.hand].sort()).toEqual([
      "corroder-1",
      "sure-gamble-1",
      "sure-gamble-2",
    ]);
  });

  // --- Lampades ---------------------------------------------------------

  const lampadesTrash = (a: Action) =>
    a.type === "access_trash_paying_printed_cost_from_stealth";

  /** The Runner accesses `card` in a remote, with Lampades and Ghost Runner. */
  function lampadesAccess(card: string): GameState {
    let s = game({ hq: [card], grip: ["lampades", "ghost-runner"] });
    s = corpInstall(s, `${card}-1`, "new");
    s = runnerTurn(s, "lampades-1", "ghost-runner-1");
    s = accessOnly(run(s, serverOf(s, `${card}-1`)));
    expect(power(s, "lampades-1")).toBe(3);
    expect(s.cards["ghost-runner-1"]!.hostedCredits).toBe(3);
    return s;
  }

  it("Lampades: an agenda has no rez or play cost, so it cannot be trashed with Lampades and is stolen as normal (ruling 1; CR 2.3.3, 2.3.5)", () => {
    let s = lampadesAccess("hostile-takeover");
    expect(listed(s, lampadesTrash)).toBe(false);
    expect(
      applyAction(s, {
        type: "access_trash_paying_printed_cost_from_stealth",
        cardId: "hostile-takeover-1",
        lampadesId: "lampades-1",
      }).ok,
    ).toBe(false);
    s = finishRun(s).state;
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(power(s, "lampades-1")).toBe(3);
    expect(s.cards["ghost-runner-1"]!.hostedCredits).toBe(3);
  });

  it("control: Lampades trashes PAD Campaign for 1 power counter and 2 stealth credits (CR 2.3.5)", () => {
    let s = lampadesAccess("pad-campaign");
    const before = snapshot(s);
    const credits = s.runner.credits;
    s = take(s, find(s, lampadesTrash));
    expect(s.corp.discardPile).toEqual(["pad-campaign-1"]);
    expectStateDelta(before, s, {
      "cards.lampades-1.powerCounters": -1,
      "cards.ghost-runner-1.hostedCredits": -2,
    });
    expect(s.runner.credits).toBe(credits);
  });

  // --- Matryoshka -------------------------------------------------------

  /** The Runner accesses Degree Mill; Matryoshka hosts its 2 other copies. */
  function degreeMillAccess(...others: string[]): GameState {
    let s = game({
      hq: ["degree-mill"],
      grip: ["matryoshka", "matryoshka", "matryoshka", ...others],
    });
    s = corpInstall(s, "degree-mill-1", "new");
    s = runnerTurn(s, "matryoshka-1");
    for (let i = 0; i < 2; i++) {
      s = act(s, {
        type: "use_paid_ability",
        cardId: "matryoshka-1",
        abilityId: "matryoshka-host",
      });
      if (s.pendingChoice) s = pick(s, /matryoshka/i);
    }
    for (const id of ["matryoshka-2", "matryoshka-3"]) {
      expect(s.cards[id]!.hostId).toBe("matryoshka-1");
    }
    if (others.length > 0) {
      s = nextRunnerTurn(s);
      for (const id of others) s = runnerInstall(s, `${id}-1`);
    }
    return accessOnly(run(s, serverOf(s, "degree-mill-1")));
  }

  it("Matryoshka: the copies it hosts are not installed, so with only it installed the Runner cannot shuffle 2 installed cards into the stack to steal Degree Mill (ruling 1; CR 1.13.2a, 4.6.5h)", () => {
    let s = degreeMillAccess();
    expect(listed(s, (a) => a.type === "steal_agenda")).toBe(false);
    expect(
      applyAction(s, { type: "steal_agenda", cardId: "degree-mill-1" }).ok,
    ).toBe(false);
    s = finishRun(s).state;
    expect(s.runner.scoreArea).toEqual([]);
    expect(serverOf(s, "degree-mill-1")).toMatch(/remote/);
    expect(s.runner.installed).toContain("matryoshka-1");
    for (const id of ["matryoshka-2", "matryoshka-3"]) {
      expect(s.cards[id]!.hostId).toBe("matryoshka-1");
    }
  });

  it("control: with Corroder installed too, the Runner shuffles it and the installed Matryoshka into the stack to steal Degree Mill, and the hosted copies are trashed (CR 1.13.2a)", () => {
    let s = degreeMillAccess("corroder");
    s = take(
      s,
      find(s, (a) => a.type === "steal_agenda"),
    );
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      expect(optionText(s).filter((o) => /matryoshka-[23]/.test(o))).toEqual(
        [],
      );
      s = pick(
        s,
        optionText(s).some((o) => /corroder/i.test(o))
          ? /corroder/i
          : /matryoshka/i,
      );
    }
    s = finishRun(s).state;
    expect(s.runner.scoreArea).toEqual(["degree-mill-1"]);
    expect(s.runner.deck).toContain("corroder-1");
    expect(s.runner.deck).toContain("matryoshka-1");
    expect([...s.runner.discardPile].sort()).toEqual([
      "matryoshka-2",
      "matryoshka-3",
    ]);
  });
});

describe("Program rulings, batch program-2: Heliamphora (CR 7.3.2a, 1.2.4)", () => {
  // --- ruling 1 ---------------------------------------------------------

  /**
   * The Runner has just started a breach of Archives, where Bacterial
   * Programming and Enigma were discarded facedown, with Heliamphora
   * installed.
   */
  function archivesBreach(): GameState {
    // 7 cards in HQ: the 2 last ones are discarded (CR 5.5.4c).
    let s = game({
      hq: [...Array(5).fill("hedge-fund"), "enigma", "bacterial-programming"],
      rd: ["ice-wall", "wraparound", "vanilla", "quandary"],
      grip: ["heliamphora"],
    });
    s = runnerTurn(s, "heliamphora-1");
    expect([...s.corp.discardPile].sort()).toEqual([
      "bacterial-programming-1",
      "enigma-1",
    ]);
    expect(faceupInArchives(s)).toEqual([]);
    return run(s, "archives");
  }

  /** The cards of Archives the Runner can see. */
  const faceupInArchives = (s: GameState): string[] =>
    [...engineIdView(s, "runner").opponent.discardPileFaceup].sort();

  const heliamphoraAsks = (s: GameState) =>
    s.pendingChoice?.chooser === "runner" &&
    optionText(s).some((o) => /host|heliamphora/i.test(o));

  /** Choose `cardId` as the next candidate, up to Heliamphora's question. */
  function choose(s: GameState, cardId: string): GameState {
    s = take(s, { type: "access_card", cardId });
    expect(heliamphoraAsks(s)).toBe(true);
    return s;
  }

  /** Bacterial Programming is stolen first, and the Corp trashes Ice Wall from R&D. */
  function trashedMidBreach(): GameState {
    let s = pick(choose(archivesBreach(), "bacterial-programming-1"), DECLINE);
    s = pass(
      take(
        s,
        find(s, (a) => a.type === "steal_agenda"),
      ),
    );
    for (let i = 0; i < 20 && s.pendingChoice; i++) {
      expect(s.pendingChoice.chooser).toBe("corp");
      const want = [/^accept/, /^begin/, /^trash:ice-wall-1/, /^keep-order/];
      const next = want.find((w) =>
        s.pendingChoice!.options.some((o) => w.test(o.id)),
      );
      s = pick(s, next ?? /./);
    }
    expect(s.corp.discardPile).toContain("ice-wall-1");
    return s;
  }
  const DECLINE = /decline|access/i;

  it.skip("Heliamphora: a card trashed facedown into Archives during the breach is a candidate the Runner cannot look at before deciding, and using Heliamphora then hosts it faceup (ruling 1; filed, area 13, CR 4.1.2b: Bacterial Programming leaves the cards it rearranges in no zone)", () => {
    let s = trashedMidBreach();
    expect(offers(s)).toContain("ice-wall-1");
    expect(faceupInArchives(s)).toEqual(["enigma-1"]);
    s = choose(s, "ice-wall-1");
    // Still unknown to the Runner while they decide.
    expect(faceupInArchives(s)).toEqual(["enigma-1"]);
    expect(JSON.stringify(getPublicView(s, "runner"))).not.toMatch(/ice wall/i);
    s = pick(s, /host/i);
    expect(s.cards["ice-wall-1"]!.hostId).toBe("heliamphora-1");
    expect(s.cards["ice-wall-1"]!.faceup).toBe(true);
    expect(s.corp.discardPile).not.toContain("ice-wall-1");
  });

  it.skip("Heliamphora: declining it for a card trashed facedown during the breach, the Runner accesses that card and it stays facedown in Archives (ruling 1; filed, area 13, CR 4.1.2b: Bacterial Programming leaves the cards it rearranges in no zone)", () => {
    let s = pick(choose(trashedMidBreach(), "ice-wall-1"), DECLINE);
    // While accessing it the Runner sees what it is.
    expect(engineIdView(s, "runner").run?.accessingCardId).toBe("ice-wall-1");
    s = leave(s);
    expect(s.corp.discardPile).toContain("ice-wall-1");
    expect(faceupInArchives(s)).toEqual(["enigma-1"]);
  });

  it("control: a card facedown in Archives when the breach begins is turned faceup first, so the Runner knows it is Enigma when choosing to host it on Heliamphora (CR 7.3.2)", () => {
    let s = archivesBreach();
    expect(faceupInArchives(s)).toEqual([
      "bacterial-programming-1",
      "enigma-1",
    ]);
    s = choose(s, "enigma-1");
    expect(faceupInArchives(s)).toContain("enigma-1");
    s = pick(s, /host/i);
    expect(s.cards["enigma-1"]!.hostId).toBe("heliamphora-1");
    expect(s.cards["enigma-1"]!.faceup).toBe(true);
    expect(s.corp.discardPile).toEqual(["bacterial-programming-1"]);
    // Not an access: the Runner still accesses the other card.
    expect(offers(s)).toEqual(["bacterial-programming-1"]);
  });

  // --- ruling 2 ---------------------------------------------------------

  /**
   * The Corp purges on its second turn, with Heliamphora and Botulus
   * installed. `kept` cards stay in HQ from the first turn; the Corp draws
   * `drawn` and plays it first when it is Biotic Labor.
   */
  function purge(kept: number, drawn: string): GameState {
    let s = game({
      hq: ["ice-wall", ...Array(kept).fill("hedge-fund")],
      rd: [drawn],
      grip: ["heliamphora", "botulus"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = runnerTurn(s, "heliamphora-1");
    s = installOn(s, "botulus-1", "ice-wall-1");
    expect(virus(s, "botulus-1")).toBe(1);
    s = toCorpAction(s);
    if (drawn === "biotic-labor") {
      s = toCorpTakeAction(play(s, "biotic-labor-1"));
    }
    return s;
  }
  const toCorpTakeAction = (s: GameState) =>
    pass(s, (x) => x.timingKey === "corp.takeAction");

  for (const [what, kept, drawn, inHq, left] of [
    ["1 card in HQ trashes that card", 0, "enigma", 1, 0],
    ["no card in HQ trashes none", 0, "biotic-labor", 0, 0],
  ] as const) {
    it(`Heliamphora: the Corp may purge with fewer than 2 cards in HQ; ${what}, and Heliamphora is trashed (ruling 2; CR 1.2.4, 10.1.2)`, () => {
      let s = purge(kept, drawn);
      expect(s.corp.hand).toHaveLength(inHq);
      const discarded = s.corp.discardPile.length;
      const clicks = s.corp.clicks;
      s = take(s, { type: "basic_purge_virus" });
      s = pass(s, (x) => x.runner.discardPile.includes("heliamphora-1"));
      expect(s.corp.clicks).toBe(clicks - 3);
      expect(virus(s, "botulus-1")).toBe(0);
      expect(s.corp.hand).toHaveLength(left);
      expect(s.corp.discardPile).toHaveLength(discarded + inHq);
      expect(s.runner.discardPile).toEqual(["heliamphora-1"]);
    });
  }

  it("control: with 3 cards in HQ, purging trashes exactly 2 of them for Heliamphora", () => {
    let s = purge(2, "enigma");
    expect(s.corp.hand).toHaveLength(3);
    s = take(s, { type: "basic_purge_virus" });
    s = pass(s, (x) => x.runner.discardPile.includes("heliamphora-1"));
    expect(s.corp.hand).toHaveLength(1);
    expect(s.corp.discardPile).toHaveLength(2);
  });
});

describe("Program rulings, batch program-2: Hush (CR 9.1.9a, 9.1.8d)", () => {
  // --- ruling 1 ---------------------------------------------------------

  /** The Runner approaches unrezzed Archer on HQ; the Corp has 4 credits. */
  function approachArcher(withHush: boolean, withAgenda: boolean): GameState {
    let s = game({ hq: ["archer", "hostile-takeover"], grip: ["hush"] });
    if (withAgenda) {
      s = installAndScore(s, "hostile-takeover-1");
      // The identity's offer to take a card back from Archives.
      if (s.pendingChoice) s = pick(s, /decline/);
      s = toCorpAction(endTurn(s));
    }
    s = corpInstall(s, "archer-1", { ice: "hq" });
    s = runnerTurn(s);
    if (withHush) s = installOn(s, "hush-1", "archer-1");
    s = toRunnerAction(s);
    s.corp.credits = 4;
    return run(
      s,
      "hq",
      (x) => listed(x, rezzes("archer-1")) || x.run?.phase !== "approach_ice",
    );
  }

  /** The Corp rezzes Archer with Hush on it: 4 credits, and nothing forfeited. */
  function rezzesForCreditsOnly(withAgenda: boolean): void {
    let s = approachArcher(true, withAgenda);
    const scored = withAgenda ? ["hostile-takeover-1"] : [];
    expect(s.corp.scoreArea).toEqual(scored);
    expect(listed(s, rezzes("archer-1"))).toBe(true);
    s = take(s, find(s, rezzes("archer-1")));
    expect(s.pendingChoice).toBeFalsy();
    expect(s.cards["archer-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(0);
    expect(s.corp.scoreArea).toEqual(scored);
  }

  it.skip("Hush: with Hush on Archer, rezzing Archer costs just 4 credits and the Corp's agenda stays in the score area (ruling 1; filed, area 10, CR 9.1.8d, 9.1.9a: the agenda is still forfeited)", () => {
    rezzesForCreditsOnly(true);
  });

  it.skip("Hush: with Hush on Archer, the Corp may rez Archer for 4 credits with no agenda in the score area (ruling 1; filed, area 10, CR 9.1.8d, 9.1.9a: the rez is refused without an agenda to forfeit)", () => {
    rezzesForCreditsOnly(false);
  });

  it("control: without Hush, rezzing Archer also forfeits an agenda and is illegal with none (CR 9.1.8d)", () => {
    let s = approachArcher(false, true);
    s = take(s, find(s, rezzes("archer-1")));
    if (s.pendingChoice) s = pick(s, /hostile/i);
    expect(s.cards["archer-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(0);
    expect(s.corp.scoreArea).toEqual([]);
    s = approachArcher(false, false);
    expect(listed(s, rezzes("archer-1"))).toBe(false);
    expect(s.cards["archer-1"]!.rezzed).toBe(false);
  });

  // --- ruling 2 ---------------------------------------------------------

  /**
   * The Runner, with `link` link, encounters Surveyor (outer of 2 ice on
   * HQ) and breaks nothing. Returns the state after that encounter.
   */
  function surveyorEncounter(withHush: boolean, link: 0 | 3 | 4) {
    let s = game({
      hq: ["ice-wall", "surveyor", "hedge-fund"],
      grip: [
        "hush",
        "the-toolbox",
        "access-to-globalsec",
        "access-to-globalsec",
      ],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "surveyor-1", { ice: "hq" });
    s = runnerTurn(s);
    if (withHush) s = installOn(s, "hush-1", "surveyor-1");
    if (link > 0) {
      s = runnerInstall(s, "the-toolbox-1");
      s = runnerInstall(s, "access-to-globalsec-1");
      if (link > 3) s = runnerInstall(s, "access-to-globalsec-2");
    }
    expect(getPublicView(s, "runner").self.link).toBe(link);
    s = runToEncounter(s, "hq", "surveyor-1");
    const strength = iceStrength(s, "surveyor-1");
    return { strength, s: resolveTraces(s, pastIce) };
  }

  /** Pass on with neither player raising a trace. */
  function resolveTraces(
    s: GameState,
    stop: (s: GameState) => boolean,
  ): GameState {
    for (let i = 0; i < 10; i++) {
      s = pass(s, stop);
      const trace = legalActions(s).find(
        (a) =>
          a.type === "resolve_trace" ||
          (a.type === "boost_trace" && a.credits === 0) ||
          (a.type === "spend_link" && a.amount === 0),
      );
      if (stop(s) || !trace) return s;
      s = take(s, trace);
    }
    return s;
  }

  it("Hush: on Surveyor nothing defines X, so it has strength 0 and its traces have base strength 0, which do not beat a Runner with 0 link (ruling 2; CR 9.12.2e, 9.1.9a)", () => {
    const { s, strength } = surveyorEncounter(true, 0);
    expect(strength).toBe(0);
    expect(s.runner.tags).toBe(0);
    expect(s.run?.phase).toBe("movement");
  });

  it("control: without Hush, Surveyor second on HQ has strength 4 and traces of 4, which beat 3 link and not 4 (CR 10.8.4)", () => {
    const three = surveyorEncounter(false, 3);
    expect(three.strength).toBe(4);
    expect(three.s.runner.tags).toBe(2);
    expect(three.s.run).toBeFalsy();
    const four = surveyorEncounter(false, 4);
    expect(four.s.runner.tags).toBe(0);
    expect(four.s.run?.phase).toBe("movement");
  });

  // --- ruling 3 ---------------------------------------------------------

  /** The Runner encounters Pop-up Window hosting Eavesdrop, with `link` link. */
  function eavesdropEncounter(withHush: boolean, link: 0 | 3) {
    let s = game({
      hq: ["pop-up-window", "eavesdrop", "hedge-fund"],
      grip: ["hush", "the-toolbox", "access-to-globalsec"],
    });
    s = corpInstall(s, "pop-up-window-1", { ice: "hq" });
    s = play(s, "eavesdrop-1");
    if (s.pendingChoice) s = pick(s, /pop-up/i);
    expect(s.cards["eavesdrop-1"]!.hostId).toBe("pop-up-window-1");
    s = runnerTurn(s);
    if (withHush) s = installOn(s, "hush-1", "pop-up-window-1");
    if (link > 0) {
      s = runnerInstall(s, "the-toolbox-1");
      s = runnerInstall(s, "access-to-globalsec-1");
    }
    s = run(s, "hq", (x) => listed(x, rezzes("pop-up-window-1")));
    s = take(s, find(s, rezzes("pop-up-window-1")));
    const before = s.corp.credits;
    for (let i = 0; i < 6 && !isPaw(s); i++) {
      s = resolveTraces(s, isPaw);
      if (s.pendingChoice) s = pick(s, /./);
    }
    expect(encountering("pop-up-window-1")(s)).toBe(true);
    return { gained: s.corp.credits - before, tags: s.runner.tags };
  }

  it("Hush: on Pop-up Window it leaves Eavesdrop's ability working, a trace of 3 that gives 1 tag, but the Corp gains no credit from Pop-up Window (ruling 3; CR 9.1.3b, 1.9.5j)", () => {
    expect(eavesdropEncounter(true, 0)).toEqual({ gained: 0, tags: 1 });
    // 3 link matches the trace, so it fails.
    expect(eavesdropEncounter(true, 3)).toEqual({ gained: 0, tags: 0 });
  });

  it("control: without Hush, the Corp gains 1 credit from Pop-up Window and Eavesdrop's trace gives 1 tag (CR 1.9.5j)", () => {
    expect(eavesdropEncounter(false, 0)).toEqual({ gained: 1, tags: 1 });
  });

  // --- ruling 4 ---------------------------------------------------------

  /** Tithonium rezzed on HQ, and Ice Wall on R&D, at the Runner's action with Hush in the grip. */
  function besideTithonium(withIceWall: boolean): GameState {
    let s = game({ hq: ["tithonium", "ice-wall"], grip: ["hush"] });
    s = corpInstall(s, "tithonium-1", { ice: "hq" });
    if (withIceWall) s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = runnerTurn(s);
    s = pass(runToEncounter(s, "hq", "tithonium-1"), over);
    if (withIceWall) s = pass(runToEncounter(s, "rd", "ice-wall-1"), over);
    s = toRunnerAction(s);
    expect(s.cards["tithonium-1"]!.rezzed).toBe(true);
    return s;
  }

  const hushHosts = (s: GameState) =>
    legalActions(s).flatMap((a) =>
      a.type === "basic_install" && a.cardId === "hush-1"
        ? [a.destination.kind === "host_ice" ? a.destination.iceId : "other"]
        : [],
    );

  it.skip("Hush: it cannot be installed on Tithonium, which cannot host cards, and not at all when that is the only ice (ruling 4; filed, area 10, CR 8.5.16b, 1.13.5: Tithonium is listed as a host)", () => {
    const s = besideTithonium(true);
    expect(hushHosts(s)).toEqual(["ice-wall-1"]);
    expect(applyAction(s, installsOn("hush-1", "tithonium-1")).ok).toBe(false);
    const alone = besideTithonium(false);
    expect(hushHosts(alone)).toEqual([]);
    expect(applyAction(alone, installsOn("hush-1", "tithonium-1")).ok).toBe(
      false,
    );
  });

  it("control: Hush installs on Ice Wall beside Tithonium", () => {
    const s = installOn(besideTithonium(true), "hush-1", "ice-wall-1");
    expect(s.runner.hand).toEqual([]);
  });

  // --- ruling 5 ---------------------------------------------------------

  const magnetGame = (): GameState => {
    let s = game({
      hq: ["ice-wall", "magnet", "hedge-fund"],
      grip: ["hush", "botulus"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "magnet-1", { ice: "hq" });
    return runnerTurn(s);
  };

  /** Magnet, rezzed as the Runner approached it, has taken Hush from Ice Wall. */
  function hushOnMagnet(): GameState {
    let s = installOn(magnetGame(), "hush-1", "ice-wall-1");
    s = run(s, "hq", (x) => listed(x, rezzes("magnet-1")));
    s = pass(take(s, find(s, rezzes("magnet-1"))), encountering("magnet-1"));
    if (s.pendingChoice) s = pick(s, /hush/i);
    expect(s.cards["hush-1"]!.hostId).toBe("magnet-1");
    s = pass(s, over);
    // Magnet's subroutine, still there, ended the run.
    expect(s.run).toBeFalsy();
    return s;
  }

  const botulusBreaks = ability("botulus-1");

  it("Hush: moved onto Magnet by Magnet's own ability, it keeps its abilities and blanks Magnet, so Botulus on Magnet works until Hush leaves with its own ability (ruling 5; CR 9.12.1d, 9.12.1e)", () => {
    let s = installOn(hushOnMagnet(), "botulus-1", "magnet-1");
    expect(virus(s, "botulus-1")).toBe(1);
    s = toInterface(runToEncounter(s, "hq", "magnet-1"), "magnet-1");
    s = take(s, find(s, botulusBreaks));
    if (s.pendingChoice) s = pick(s, /./);
    expect(virus(s, "botulus-1")).toBe(0);
    s = pass(s, pastIce);
    expect(s.run?.phase).toBe("movement");
    // Botulus's own turn-begin ability still works too.
    s = nextRunnerTurn(finishRun(s).state);
    expect(virus(s, "botulus-1")).toBe(1);
    s = act(
      s,
      find(s, (a) => ability("hush-1")(a)),
    );
    if (s.pendingChoice) s = pick(s, /ice-wall/i);
    expect(s.cards["hush-1"]!.hostId).toBe("ice-wall-1");
    s = toInterface(runToEncounter(s, "hq", "magnet-1"), "magnet-1");
    expect(virus(s, "botulus-1")).toBe(1);
    expect(listed(s, botulusBreaks)).toBe(false);
    s = pass(s, over);
    expect(s.run).toBeFalsy();
  });

  it("control: with no Hush on it, Magnet blanks a hosted Botulus, which gets no counter and cannot break (CR 9.1.9a)", () => {
    let s = pass(runToEncounter(magnetGame(), "hq", "magnet-1"), over);
    s = installOn(s, "botulus-1", "magnet-1");
    expect(virus(s, "botulus-1")).toBe(0);
    s = toInterface(runToEncounter(s, "hq", "magnet-1"), "magnet-1");
    expect(listed(s, botulusBreaks)).toBe(false);
  });
});

describe("Program rulings, batch program-2: passing and encountering ice (CR 6.9.4a, 6.9.3a, 9.6.5b)", () => {
  // --- Inversificator ---------------------------------------------------

  /**
   * The Runner has fully broken `ice` on HQ with Inversificator, passed it,
   * and swapped it with the Enigma on R&D. Ice Wall protects Archives.
   */
  function inversificatorSwap(ice: "thimblerig" | "quandary"): GameState {
    let s = game({
      hq: [ice, "enigma", "ice-wall", "hedge-fund"],
      grip: ["inversificator"],
    });
    s = corpInstall(s, `${ice}-1`, { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "archives" });
    s = runnerTurn(s, "inversificator-1");
    s = toInterface(runToEncounter(s, "hq", `${ice}-1`), `${ice}-1`);
    s = pass(breakOne(s, "inversificator-1", 0));
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = pass(pick(s, /enigma/i), (x) => offers(x).length > 0);
    expect(s.servers.rd.ice).toEqual([`${ice}-1`]);
    expect(s.servers.hq.ice).toEqual(["enigma-1"]);
    return s;
  }

  it("Inversificator: after it swaps the passed Thimblerig away from HQ, the Corp may still use Thimblerig's ability for that pass, and the Runner does not encounter the ice now protecting HQ (ruling 2; CR 6.9.4a, 9.2.8a, 8.8.3)", () => {
    let s = inversificatorSwap("thimblerig");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.sourceId).toBe("thimblerig-1");
    s = pick(s, /ice-wall/i);
    expect(s.servers.hq.ice).toEqual(["enigma-1"]);
    expect(s.servers.rd.ice).toEqual(["ice-wall-1"]);
    expect(s.servers.archives.ice).toEqual(["thimblerig-1"]);
    let encountered = false;
    s = pass(s, (x) => {
      encountered ||= x.run?.phase === "encounter_ice";
      return offers(x).length > 0;
    });
    expect(encountered).toBe(false);
    expect(offers(s)).toEqual([HQ_RANDOM_CANDIDATE]);
  });

  it("control: when Inversificator swaps away a passed Quandary, the Corp gets no swap", () => {
    const s = inversificatorSwap("quandary");
    expect(s.pendingChoice).toBeFalsy();
    expect(offers(s)).toEqual([HQ_RANDOM_CANDIDATE]);
    expect(s.servers.archives.ice).toEqual(["ice-wall-1"]);
  });

  // --- Laamb ------------------------------------------------------------

  /** Curupira with 3 power counters, from fully breaking Ice Wall on HQ, and Laamb; the Runner's second turn. */
  function laambBoard(): GameState {
    let s = game({
      hq: ["ice-wall", "enigma"],
      grip: ["curupira", "laamb"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = runnerTurn(s, "curupira-1");
    for (let i = 0; i < 3; i++) {
      s = toInterface(runToEncounter(s, "hq", "ice-wall-1"), "ice-wall-1");
      s = finishRun(breakOne(s, "curupira-1", 0)).state;
    }
    expect(power(s, "curupira-1")).toBe(3);
    return runnerInstall(nextRunnerTurn(s), "laamb-1");
  }

  /** The Runner has paid 2 credits to make Enigma a barrier with Laamb. */
  function enigmaMadeBarrier(): GameState {
    let s = runToEncounter(laambBoard(), "rd", "enigma-1");
    expect(offersBypass(s)).toBe(false);
    const before = s.runner.credits;
    s = pick(s, /barrier/i);
    expect(s.runner.credits).toBe(before - 2);
    return s;
  }

  const offersBypass = (s: GameState) =>
    listed(s, ability("curupira-1", "curupira-bypass")) ||
    optionText(s).some((o) => /bypass/i.test(o));

  it.skip("Laamb: Enigma was no barrier when the encounter began, so making it one with Laamb does not let Curupira bypass it (ruling 2; filed, area 11, CR 9.6.5b, 9.6.5c, 6.9.3a: Curupira's bypass is a paid ability usable on ice made a barrier later in the encounter)", () => {
    let s = enigmaMadeBarrier();
    for (let i = 0; i < 10 && encountering("enigma-1")(s); i++) {
      expect(offersBypass(s)).toBe(false);
      expect(power(s, "curupira-1")).toBe(3);
      if (isPaw(s)) return;
      s = pass(s, isPaw);
    }
    expect(isPaw(s)).toBe(true);
  });

  it("Laamb: an Enigma it made a barrier can have its subroutines broken as barrier subroutines, and the Runner passes it (ruling 2; CR 9.6.5c)", () => {
    let s = toInterface(enigmaMadeBarrier(), "enigma-1");
    const before = pools(s);
    for (let i = 0; i < 2 && mayBreak(s, "laamb-1"); i++) {
      s = breakOne(s, "laamb-1");
    }
    s = pass(s, pastIce);
    expect(s.run?.phase).toBe("movement");
    expect(s.runner.clicks).toBe(before.clicks);
    expect(power(s, "curupira-1")).toBe(3);
  });

  it("control: Ice Wall is a barrier when the encounter begins, so Curupira may bypass it for 3 power counters (CR 6.9.3a)", () => {
    let s = runToEncounter(laambBoard(), "hq", "ice-wall-1");
    if (
      optionText(s).some((o) => /gain|barrier/i.test(o)) &&
      !offersBypass(s)
    ) {
      s = pick(s, /decline/i);
    }
    s = pass(s, offersBypass);
    expect(offersBypass(s)).toBe(true);
    s = s.pendingChoice
      ? pick(s, /bypass/i)
      : take(s, find(s, ability("curupira-1", "curupira-bypass")));
    s = pass(s, pastIce);
    expect(s.run?.phase).toBe("movement");
    expect(power(s, "curupira-1")).toBe(0);
  });

  // --- Malandragem ------------------------------------------------------

  const malandragemOffered = (s: GameState) =>
    listed(s, ability("malandragem-1", "malandragem-bypass")) ||
    (s.pendingChoice?.chooser === "runner" &&
      optionText(s).some((o) => /bypass|malandragem/i.test(o)));

  /** The Runner encounters Bastion on HQ with Malandragem. */
  function bastionEncounter(withCarver: boolean): GameState {
    let s = game({
      hq: ["bastion", "hedge-fund"],
      grip: ["malandragem", "ice-carver"],
    });
    s = corpInstall(s, "bastion-1", { ice: "hq" });
    s = runnerTurn(s, "malandragem-1");
    if (withCarver) s = runnerInstall(s, "ice-carver-1");
    expect(power(s, "malandragem-1")).toBe(2);
    return runToEncounter(s, "hq", "bastion-1");
  }

  it("Malandragem: Ice Carver has already lowered Bastion to strength 3 when it is encountered, so the Runner may bypass it for 1 power counter (ruling 1; CR 9.4.1, 6.9.3a)", () => {
    let s = bastionEncounter(true);
    expect(iceStrength(s, "bastion-1")).toBe(3);
    s = pass(s, malandragemOffered);
    expect(malandragemOffered(s)).toBe(true);
    s = s.pendingChoice
      ? pick(s, /bypass|malandragem/i)
      : take(s, find(s, ability("malandragem-1", "malandragem-bypass")));
    expect(power(s, "malandragem-1")).toBe(1);
    s = pass(s, pastIce);
    expect(s.run?.phase).toBe("movement");
    expect(finishRun(s).accessed).toEqual(["hedge-fund-1"]);
  });

  it("control: without Ice Carver, Bastion has strength 4, Malandragem offers no bypass and the run ends", () => {
    let s = bastionEncounter(false);
    expect(iceStrength(s, "bastion-1")).toBe(4);
    s = pass(s, (x) => malandragemOffered(x) || !x.run);
    expect(malandragemOffered(s)).toBe(false);
    expect(s.run).toBeFalsy();
    expect(power(s, "malandragem-1")).toBe(2);
  });
});

describe("Program rulings, batch program-2: Living Mural (CR 9.10.1, 3.9.5g, 3.9.5f, 4.6.6k)", () => {
  const MURAL = "living-mural-1";
  const pumpMural = (s: GameState) => {
    const credits = s.runner.credits;
    s = take(s, find(s, pumps(MURAL)));
    expect(s.runner.credits).toBe(credits - 1);
    return s;
  };

  /** Break one subroutine with Living Mural, for exactly 1 credit. */
  const breakWithMural = (s: GameState, sub: number) => {
    const credits = s.runner.credits;
    s = breakOne(s, MURAL, sub);
    expect(s.runner.credits).toBe(credits - 1);
    return s;
  };

  // --- ruling 1 ---------------------------------------------------------

  /**
   * The Runner stole two Project Atlas from R&D (4 points) and has Data
   * Dealer; Enigma (inner) and Ichi 1.0 (outer) protect HQ. Living Mural is
   * installed on Enigma, and Data Dealer forfeits one agenda, in the order
   * given. Returns the state at the interface step against Ichi 1.0.
   */
  function threatBoard(order: "install first" | "forfeit first"): GameState {
    let s = game({
      hq: ["enigma", "ichi-1-0", "hedge-fund"],
      rd: ["project-atlas", "project-atlas"],
      grip: ["living-mural", "data-dealer"],
    });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "ichi-1-0-1", { ice: "hq" });
    s = runnerTurn(s, "data-dealer-1");
    for (let i = 0; i < 2; i++) s = finishRun(run(s, "rd")).state;
    expect(points(s)).toBe(4);
    s = nextRunnerTurn(s);
    s.runner.credits = 40;
    const install = (x: GameState) => installOn(x, MURAL, "enigma-1");
    const forfeit = (x: GameState) => {
      x = act(
        x,
        find(toRunnerAction(x), (a) => ability("data-dealer-1")(a)),
      );
      if (x.pendingChoice) x = pick(x, /atlas/i);
      expect(points(x)).toBe(2);
      return x;
    };
    s = order === "install first" ? forfeit(install(s)) : install(forfeit(s));
    s = runToEncounter(s, "hq", "ichi-1-0-1");
    return toInterface(s, "ichi-1-0-1");
  }
  const points = (s: GameState) => getPublicView(s, "runner").self.scorePoints;

  it("Living Mural: strength from installing it at threat 4 stays for the turn after the threat level falls to 2, so it breaks Ichi 1.0 (strength 4) without paying for strength, and is gone next turn (ruling 1; CR 9.1.5a, 9.10.1)", () => {
    let s = threatBoard("install first");
    expect(iceStrength(s, "ichi-1-0-1")).toBe(4);
    for (const sub of [0, 1, 2]) s = breakWithMural(s, sub);
    s = pass(s, (x) => x.run?.phase === "movement" || !x.run);
    expect(s.runner.installed).toContain(MURAL);
    s = nextRunnerTurn(finishRun(s).state);
    s = toInterface(runToEncounter(s, "hq", "ichi-1-0-1"), "ichi-1-0-1");
    // Strength 1, then 3, then 5.
    expect(mayBreak(s, MURAL)).toBe(false);
    s = pumpMural(s);
    expect(mayBreak(s, MURAL)).toBe(false);
    s = pumpMural(s);
    expect(mayBreak(s, MURAL)).toBe(true);
  });

  it("control: installed after the threat level fell to 2, Living Mural gets no strength and needs 2 credits to match Ichi 1.0 (CR 9.3.6f)", () => {
    let s = threatBoard("forfeit first");
    expect(mayBreak(s, MURAL)).toBe(false);
    s = pumpMural(s);
    expect(mayBreak(s, MURAL)).toBe(false);
    s = pumpMural(s);
    expect(mayBreak(s, MURAL)).toBe(true);
  });

  // --- rulings 2, 3 and 4 -----------------------------------------------

  /**
   * The Runner's second turn: `inner` protects HQ, rezzed on the first turn;
   * Living Mural is on it; `outer` was then installed outside it, on `server`.
   * Returns the state at the interface step against `outer`.
   */
  function muralAgainst(
    outer: string,
    inner: string,
    server: "hq" | "rd" = "hq",
  ): GameState {
    let s = game({
      hq: [inner, outer, "hedge-fund"],
      grip: ["living-mural", ...Array(4).fill("sure-gamble")],
    });
    s = corpInstall(s, `${inner}-1`, { ice: "hq" });
    s = runnerTurn(s);
    s = pass(runToEncounter(s, "hq", `${inner}-1`), over);
    s = toCorpAction(s);
    s = corpInstall(s, `${outer}-1`, { ice: server });
    s = toRunnerAction(s);
    s = installOn(s, MURAL, `${inner}-1`);
    s = runToEncounter(s, server, `${outer}-1`);
    return toInterface(s, `${outer}-1`);
  }

  for (const [what, host, hostStrength] of [
    ["Curtain Wall, stronger than it", "curtain-wall", 6],
    ["Quandary, weaker than it", "quandary", 0],
  ] as const) {
    it(`Living Mural: hosted on ${what}, it still has to match the strength of the Neural Katana being encountered, 1 credit for strength 3, before it can break (ruling 2; CR 3.9.5g, 9.3.6c)`, () => {
      let s = muralAgainst("neural-katana", host);
      expect(iceStrength(s, `${host}-1`)).toBe(hostStrength);
      expect(iceStrength(s, "neural-katana-1")).toBe(3);
      expect(mayBreak(s, MURAL)).toBe(false);
      s = pumpMural(s);
      expect(mayBreak(s, MURAL)).toBe(true);
      const grip = s.runner.hand.length;
      s = pass(breakWithMural(s, 0), pastIce);
      expect(s.run?.phase).toBe("movement");
      expect(s.runner.hand).toHaveLength(grip);
    });
  }

  it("control: against Rototurret, strength 0, Living Mural on Curtain Wall breaks without paying for strength (CR 3.9.5g)", () => {
    const s = muralAgainst("rototurret", "curtain-wall");
    expect(iceStrength(s, "rototurret-1")).toBe(0);
    expect(mayBreak(s, MURAL)).toBe(true);
    breakWithMural(s, 0);
  });

  it("Living Mural: at strength 3 it may break Neural Katana while the Runner is encountering it, and nothing outside an encounter (ruling 3; CR 3.9.5f, 9.3.6c)", () => {
    let s = muralAgainst("neural-katana", "enigma");
    s = pumpMural(s);
    // Neural Katana's one subroutine is left to resolve: 3 net damage.
    expect(mayBreak(s, MURAL)).toBe(true);
    s = pass(s, (x) => {
      if (x.run?.phase !== "encounter_ice")
        expect(mayBreak(x, MURAL)).toBe(false);
      return encountering("enigma-1")(x);
    });
    s = toRunnerAction(pass(s, over));
    expect(mayBreak(s, MURAL)).toBe(false);
  });

  it.skip("Living Mural: encountering its host Enigma, a code gate, it can break nothing, whatever its strength (ruling 3; filed, area 11, CR 3.9.5h: its break ability is offered on a code gate)", () => {
    let s = pumpMural(muralAgainst("neural-katana", "enigma"));
    s = pass(breakWithMural(s, 0), encountering("enigma-1"));
    s = toInterface(s, "enigma-1");
    expect(mayBreak(s, MURAL)).toBe(false);
    s = pumpMural(s);
    // Strength 3 against Enigma's 2.
    expect(mayBreak(s, MURAL)).toBe(false);
  });

  it("control: at strength 3 Living Mural breaks Neural Katana's subroutine while the Runner is encountering it (CR 3.9.5f)", () => {
    let s = pumpMural(muralAgainst("neural-katana", "enigma"));
    s = pass(breakWithMural(s, 0), encountering("enigma-1"));
    expect(encountering("enigma-1")(s)).toBe(true);
    expect(s.runner.hand).toHaveLength(4);
  });

  it("Living Mural: it may be installed on Enigma, not a sentry, and break Neural Katana protecting the same server (ruling 4; CR 4.6.6k)", () => {
    let s = game({
      hq: ["enigma", "neural-katana"],
      grip: ["living-mural", ...Array(4).fill("sure-gamble")],
    });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "neural-katana-1", { ice: "hq" });
    s = installOn(runnerTurn(s), MURAL, "enigma-1");
    s = runToEncounter(s, "hq", "neural-katana-1");
    s = pumpMural(toInterface(s, "neural-katana-1"));
    s = pass(breakWithMural(s, 0), pastIce);
    expect(s.run?.phase).toBe("movement");
    expect(s.runner.discardPile).toEqual([]);
    expect(s.runner.hand).toHaveLength(4);
  });

  it("control: hosted on ice protecting HQ, Living Mural at strength 3 cannot break Neural Katana protecting R&D, and 3 net damage is done (CR 4.6.6k)", () => {
    let s = pumpMural(muralAgainst("neural-katana", "enigma", "rd"));
    expect(mayBreak(s, MURAL)).toBe(false);
    const grip = s.runner.hand.length;
    s = pass(s, pastIce);
    expect(s.runner.hand).toHaveLength(grip - 3);
  });
});

describe("Program rulings, batch program-2: Lobisomem (CR 1.16.2c)", () => {
  const breaksBarrier = ability("lobisomem-1", "lobisomem-break-barrier");

  /** Lobisomem, with 1 power counter, at strength 6 against Brân 1.0 on HQ. */
  function againstBran(): GameState {
    let s = game({ hq: ["bran-1-0", "hedge-fund"], grip: ["lobisomem"] });
    s = corpInstall(s, "bran-1-0-1", { ice: "hq" });
    s = runnerTurn(s, "lobisomem-1");
    expect(power(s, "lobisomem-1")).toBe(1);
    return pumpedEncounter(s);
  }

  function pumpedEncounter(s: GameState): GameState {
    s = toInterface(runToEncounter(s, "hq", "bran-1-0-1"), "bran-1-0-1");
    expect(listed(s, breaksBarrier)).toBe(false);
    const credits = s.runner.credits;
    for (let i = 0; i < 2; i++) s = take(s, find(s, pumps("lobisomem-1")));
    expect(s.runner.credits).toBe(credits - 2);
    return s;
  }

  /** Use the barrier ability once, with X as given. */
  function breakX(s: GameState, x: number): GameState {
    const credits = s.runner.credits;
    s = take(
      s,
      find(
        s,
        (a) =>
          breaksBarrier(a) &&
          a.type === "use_paid_ability" &&
          (a.costX === undefined || a.costX === x),
      ),
    );
    if (s.pendingChoice) s = pick(s, new RegExp(`(^|\\D)${x}(\\D|$)`));
    for (let i = 0; i < x && s.pendingChoice; i++) s = pick(s, /./);
    expect(s.runner.credits).toBe(credits - x);
    return s;
  }

  it("Lobisomem: with 1 power counter, X = 3 breaks all 3 subroutines of Brân 1.0 in one use for 3 credits (ruling 1; CR 1.16.2c)", () => {
    const s = pass(breakX(againstBran(), 3), pastIce);
    expect(s.run?.phase).toBe("movement");
    expect(finishRun(s).accessed).toEqual(["hedge-fund-1"]);
  });

  it.skip("Lobisomem: X = 3 on Brân 1.0 spends its only power counter, and with none left the barrier ability cannot be used next turn (ruling 1; filed, area 11, CR 1.2.1: fully breaking a barrier gives it a counter, as only a code gate should)", () => {
    let s = pass(breakX(againstBran(), 3), pastIce);
    expect(power(s, "lobisomem-1")).toBe(0);
    s = pumpedEncounter(nextRunnerTurn(finishRun(s).state));
    expect(listed(s, breaksBarrier)).toBe(false);
  });

  it.skip("Lobisomem: the Runner may choose X = 1 with all 3 subroutines of Brân 1.0 unbroken, for 1 credit and the counter (ruling 1; filed, area 11, CR 1.16.2c: X is never asked and is always every unbroken subroutine)", () => {
    const s = breakX(againstBran(), 1);
    expect(power(s, "lobisomem-1")).toBe(0);
  });

  it("control: with 2 subroutines of Brân 1.0 broken for clicks, the barrier ability breaks the last one for 1 credit (CR 1.16.2c)", () => {
    let s = againstBran();
    for (const subIndex of [1, 2]) {
      s = take(s, { type: "break_bioroid_subroutine", subIndex });
    }
    s = pass(breakX(s, 1), pastIce);
    expect(s.run?.phase).toBe("movement");
  });
});

describe("Program rulings, batch program-2: Mayfly (CR 9.2.8d, 9.1.4, 1.12.1)", () => {
  /** Beta Build's run on HQ, with Mayfly, at the encounter with Ice Wall. */
  function betaBuildRun(): GameState {
    let s = game({
      hq: ["ice-wall", "hedge-fund"],
      grip: ["beta-build"],
      stack: ["mayfly"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = runnerTurn(s);
    s = act(
      s,
      find(
        s,
        (a) =>
          a.type === "play_event" &&
          a.cardId === "beta-build-1" &&
          (a.serverId === undefined || a.serverId === "hq"),
      ),
    );
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      s = pick(
        s,
        optionText(s).some((o) => /mayfly/i.test(o)) ? /mayfly/i : /hq/i,
      );
    }
    expect(s.runner.installed).toContain("mayfly-1");
    s = pass(s, (x) => listed(x, rezzes("ice-wall-1")));
    s = take(s, find(s, rezzes("ice-wall-1")));
    return toInterface(s, "ice-wall-1");
  }

  /** The run has ended after Mayfly broke Ice Wall; the Runner is asked which ability comes first. */
  function bothWaiting(): GameState {
    let s = breakOne(betaBuildRun(), "mayfly-1", 0);
    s = endOfRun(s);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(optionText(s).some((o) => /beta/i.test(o))).toBe(true);
    expect(optionText(s).some((o) => /mayfly/i.test(o))).toBe(true);
    expect(s.runner.installed).toContain("mayfly-1");
    return s;
  }

  /** Go on past the accesses to the end of the run or a choice there. */
  function endOfRun(s: GameState): GameState {
    for (let i = 0; i < 10; i++) {
      s = pass(s, over);
      if (!s.run || s.pendingChoice) return s;
      s = take(
        s,
        find(s, (a) => a.type === "access_card" || a.type === "finish_access"),
      );
    }
    return s;
  }

  const settled = (s: GameState) => {
    for (let i = 0; i < 4 && s.pendingChoice; i++) s = pick(s, /./);
    return toRunnerAction(s);
  };

  it.skip("Mayfly: with the Runner resolving Beta Build first, Mayfly goes on top of the stack and its own ability no longer trashes it (ruling 2; filed, area 11, CR 9.2.8d: the Runner is not asked for the order and Mayfly is trashed)", () => {
    const s = settled(pick(bothWaiting(), /beta/i));
    expect(s.runner.deck[0]).toBe("mayfly-1");
    expect(s.runner.discardPile).not.toContain("mayfly-1");
  });

  it.skip("Mayfly: with the Runner resolving Mayfly's ability first, it is trashed and Beta Build does not move it from the heap (ruling 2; filed, area 11, CR 9.2.8d: the Runner is not asked for the order)", () => {
    const s = settled(pick(bothWaiting(), /mayfly/i));
    expect(s.runner.discardPile).toContain("mayfly-1");
    expect(s.runner.deck).not.toContain("mayfly-1");
  });

  it("control: when Mayfly broke nothing, only Beta Build's ability waits and Mayfly goes on top of the stack", () => {
    const s = endOfRun(betaBuildRun());
    expect(s.pendingChoice).toBeFalsy();
    expect(toRunnerAction(s).runner.deck[0]).toBe("mayfly-1");
  });
});
