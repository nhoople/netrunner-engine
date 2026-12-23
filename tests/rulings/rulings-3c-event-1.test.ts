/**
 * Official rulings on events, TL-rulings-3c batch event-1 (CR audit tool
 * 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the expected values come
 * from the CR (v26.03) and the printed text, not from the engine. The only
 * things set directly are the players' credit pools (how the credits were
 * earned is not what a test is about) and which cards start in HQ or the
 * stack.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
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
import { anyOrder } from "../helpers/choices.js";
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
  toRunnerAction,
} from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";
import {
  atRunnerAction,
  drive,
  must,
  optionIds,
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

const HEDGE_FUNDS = Array.from({ length: 12 }, () => "hedge-fund");
const SURE_GAMBLES = Array.from({ length: 12 }, () => "sure-gamble");

interface Setup {
  hq?: string[];
  grip: string[];
  /**
   * Cards for the heap: dealt last into a grip filled up to 5 other cards,
   * so the Runner's first discard to hand size discards exactly these.
   */
  heap?: string[];
}

/** A new game at the Corp's first action, with credits for the Corp's costs. */
function game({ hq = [], grip, heap = [] }: Setup): GameState {
  // The default card in the grip is the fifth.
  const filler =
    heap.length > 0 ? SURE_GAMBLES.slice(0, Math.max(0, 4 - grip.length)) : [];
  const s = newGame({
    corpIdentity: PLAIN_CORP,
    runnerIdentity: PLAIN_RUNNER,
    hq,
    rd: HEDGE_FUNDS,
    grip: [...grip, ...filler, ...heap],
    stack: SURE_GAMBLES,
  });
  s.corp.credits = 40;
  return s;
}

/** The Runner's next action, with `credits` in their pool. */
function runnerReady(s: GameState, credits: number): GameState {
  s = toRunnerAction(s);
  s.runner.credits = credits;
  return s;
}

/** The Runner's second turn: their first ended with the discard to hand size. */
const secondRunnerTurn = (s: GameState, credits: number): GameState =>
  runnerReady(endTurn(toRunnerAction(s)), credits);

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

const listed = (s: GameState, match: (a: Action) => boolean): boolean =>
  legalActions(s).some(match);

/** Play the event `cardId`, naming the server when the event offers several. */
function playRun(s: GameState, cardId: string, server?: ServerId): GameState {
  s = toRunnerAction(s);
  return must(
    s,
    find(
      s,
      (a) =>
        a.type === "play_event" &&
        a.cardId === cardId &&
        (server === undefined || a.serverId === server),
    ),
  );
}

/** Go on to the approach of the ice `cardId` and rez it. */
function rezOnApproach(s: GameState, cardId: string): GameState {
  const rezzes = (a: Action) => a.type === "rez_ice" && a.cardId === cardId;
  s = drive(s, (x) => listed(x, rezzes));
  return must(s, find(s, rezzes));
}

/** Go on until an action that matches is listed, and take it. */
function driveAndTake(s: GameState, match: (a: Action) => boolean): GameState {
  s = drive(s, (x) => listed(x, match));
  return must(s, find(s, match));
}

const breaksWith = (breakerId: string) => (a: Action) =>
  a.type === "break_subroutine" && a.breakerId === breakerId;

/** The run is successful, or it is over. */
const succeededOrOver = (s: GameState): boolean =>
  s.run?.phase === "success" || atRunnerAction(s);

const zone = (s: GameState, id: string) => s.cards[id]!.zone;
const counters = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;
const corpPoints = (s: GameState) => getPublicView(s, "corp").self.scorePoints;

// ---------------------------------------------------------------------------
// Privileged Access
// ---------------------------------------------------------------------------

describe("Privileged Access (CR 9.6.5c, 9.2.8d, 6.7.4)", () => {
  const EVENT = "privileged-access-1";

  /**
   * The Corp has scored one agenda worth `threat` points, and Ping protects
   * Archives if `ping`. Corroder and Daily Casts are in the heap, and the
   * Runner has played Privileged Access with `credits`.
   */
  function played(threat: 2 | 3, credits: number, ping = false): GameState {
    const agenda = threat === 3 ? "global-food-initiative" : "project-atlas";
    let s = game({
      hq: [agenda, "ping"],
      grip: ["privileged-access"],
      heap: ["corroder", "daily-casts"],
    });
    if (ping) s = corpInstall(s, "ping-1", { ice: "archives" });
    s = installAndScore(s, `${agenda}-1`);
    expect(corpPoints(s)).toBe(threat);
    s = runnerReady(s, credits);
    expect(s.runner.tags).toBe(0);
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["corroder-1", "daily-casts-1"]),
    );
    return playRun(s, EVENT);
  }

  it("Privileged Access: a tag from Ping is not a tag taken with the event, so nothing is installed from the heap (ruling 1)", () => {
    let s = rezOnApproach(played(3, 6, true), "ping-1");
    expect(s.runner.tags).toBe(1);
    s = drive(s, succeededOrOver);
    expect(s.pendingChoice).toBeNull();
    expect(s.run).toBeNull();
    expect(s.runner.tags).toBe(1);
    expect(s.runner.credits).toBe(6);
    expect(s.runner.installed).toEqual([]);
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["corroder-1", "daily-casts-1", EVENT]),
    );
  });

  it("control: with Ping left unrezzed the run succeeds, the event gives the tag, and both installs are offered (CR 9.6.5c)", () => {
    let s = drive(played(3, 6, true), atRunnerAction);
    const offers: string[] = [];
    while (s.pendingChoice) {
      expect(s.runner.tags).toBe(1);
      expect(s.pendingChoice.chooser).toBe("runner");
      offers.push(...optionIds(s).filter((id) => id.startsWith("install:")));
      s = drive(pick(s, "decline"), (x) => atRunnerAction(x));
    }
    expect(anyOrder(offers)).toEqual(
      anyOrder(["install:corroder-1", "install:daily-casts-1"]),
    );
    expect(s.runner.tags).toBe(1);
    expect(s.runner.installed).toEqual([]);
  });

  /** Take the open install, then the other one. */
  function installBoth(s: GameState, first: string, second: string): GameState {
    s = drive(pick(s, `install:${first}`), atRunnerAction);
    expect(zone(s, first)).toBe("runner:installed");
    expect(zone(s, second)).toBe("runner:heap");
    return drive(pick(s, `install:${second}`), atRunnerAction);
  }

  /** The heap install each pending ability offers when it is resolved first, with the game there. */
  function firstOffers(s: GameState): Map<string, GameState> {
    const orders = optionIds(s).filter((id) => id.startsWith("trigger:"));
    const starts = orders.length > 0 ? orders.map((id) => pick(s, id)) : [s];
    return new Map(
      starts.map((x) => [
        optionIds(x).find((id) => id.startsWith("install:")) ?? "none",
        x,
      ]),
    );
  }

  it("Privileged Access: with 3 credits the Runner installs the resource, then the program, and has 0 credits (ruling 2)", () => {
    let s = drive(played(3, 3), atRunnerAction);
    expect(s.runner.tags).toBe(1);
    s = firstOffers(s).get("install:daily-casts-1")!;
    s = installBoth(s, "daily-casts-1", "corroder-1");
    expect(zone(s, "corroder-1")).toBe("runner:installed");
    expect(s.runner.credits).toBe(0);
  });

  it.skip("Privileged Access: both installs wait at the same time, so the Runner may resolve the program's first (ruling 2; filed, area 11, CR 9.2.8d: the engine always resolves the resource's install first)", () => {
    let s = drive(played(3, 3), atRunnerAction);
    expect(s.runner.tags).toBe(1);
    const offers = firstOffers(s);
    expect(anyOrder([...offers.keys()])).toEqual(
      anyOrder(["install:corroder-1", "install:daily-casts-1"]),
    );
    s = installBoth(
      offers.get("install:corroder-1")!,
      "corroder-1",
      "daily-casts-1",
    );
    expect(zone(s, "daily-casts-1")).toBe("runner:installed");
    expect(s.runner.credits).toBe(0);
  });

  it("Privileged Access: at threat 3 one play installs both a resource for 2 less and a program at full cost (ruling 3; CR 9.3.6f)", () => {
    let s = drive(played(3, 5), atRunnerAction);
    s = firstOffers(s).get("install:daily-casts-1")!;
    s = installBoth(s, "daily-casts-1", "corroder-1");
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["corroder-1", "daily-casts-1"]),
    );
    // Daily Casts for 3 - 2, Corroder for 2.
    expect(s.runner.credits).toBe(5 - 1 - 2);
    expect(s.runner.tags).toBe(1);
    expect(s.runner.discardPile).toEqual([EVENT]);
  });

  it("control: at threat 2 only the resource is offered, and Corroder stays in the heap (CR 9.3.6f)", () => {
    let s = drive(played(2, 5), atRunnerAction);
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["install:daily-casts-1", "decline"]),
    );
    s = drive(pick(s, "install:daily-casts-1"), atRunnerAction);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toEqual(["daily-casts-1"]);
    expect(zone(s, "corroder-1")).toBe("runner:heap");
    expect(s.runner.credits).toBe(4);
    expect(s.runner.tags).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Raindrops Cut Stone
// ---------------------------------------------------------------------------

describe("Raindrops Cut Stone (CR 9.6.6, 9.8.7, 9.8.10h)", () => {
  const EVENT = "raindrops-cut-stone-1";
  const RAVANA = "ravana-1-0-1";

  /** The Runner has passed the ice, or the run is over. */
  const pastIce = (s: GameState): boolean =>
    s.run?.phase === "movement" || atRunnerAction(s);

  /** What the run's end gave: cards drawn and credits gained since `before`. */
  const gained = (before: GameState, after: GameState) => ({
    cards: after.runner.hand.length - before.runner.hand.length,
    offStack: before.runner.deck.length - after.runner.deck.length,
    credits: after.runner.credits - before.runner.credits,
  });

  /** Ice Wall protects a remote with a rezzed ZATO City Grid; the Runner runs it with the event, and the Corp is asked about Ice Wall. */
  function atZato(): GameState {
    let s = game({
      hq: ["zato-city-grid", "ice-wall"],
      grip: ["raindrops-cut-stone", "corroder"],
    });
    s = corpInstall(s, "zato-city-grid-1", "new");
    const remote = serverOf(s, "zato-city-grid-1");
    s = corpInstall(s, "ice-wall-1", { ice: remote });
    s = rez(s, "zato-city-grid-1");
    s = runnerInstall(runnerReady(s, 10), "corroder-1");
    s = rezOnApproach(playRun(s, EVENT, remote), "ice-wall-1");
    s = drive(s, pastIce);
    expect(s.pendingChoice?.chooser).toBe("corp");
    return s;
  }

  it.skip("Raindrops Cut Stone: a subroutine resolved by trashing Ice Wall for ZATO City Grid counts, so the Runner draws 1 card (ruling 1; filed, area 11, CR 9.6.6: a subroutine resolved by another card's ability places no counter)", () => {
    const before = atZato();
    const s = drive(pick(before, "zato:0"), succeededOrOver);
    expect(s.run).toBeNull();
    expect(zone(s, "ice-wall-1")).toBe("corp:archives");
    expect(gained(before, s)).toEqual({ cards: 1, offStack: 1, credits: 3 });
  });

  it("control: with Ice Wall kept and its subroutine broken, no subroutine resolves and no card is drawn (CR 9.6.6)", () => {
    let s = pick(atZato(), "decline");
    s = drive(driveAndTake(s, breaksWith("corroder-1")), pastIce);
    expect(s.run).not.toBeNull();
    expect(zone(s, "ice-wall-1")).toMatch(/:ice$/);
    expect(counters(s, EVENT)).toBe(0);
    const end = drive(s, atRunnerAction);
    expect(gained(s, end)).toEqual({ cards: 0, offStack: 0, credits: 3 });
  });

  /**
   * Ravana 1.0 on HQ and `other` on R&D are the only rezzed bioroid ice:
   * the Runner ran R&D first, and now runs HQ with the event, up to the
   * encounter with Ravana 1.0. The stack holds 8 cards.
   */
  function atRavana(other: "ravana-1-0" | "hudson-1-0"): GameState {
    const onRd = other === "ravana-1-0" ? "ravana-1-0-2" : "hudson-1-0-1";
    let s = game({ hq: ["ravana-1-0", other], grip: ["raindrops-cut-stone"] });
    setZone(s, "runner:stack", s.runner.deck.slice(0, 8));
    s = corpInstall(s, RAVANA, { ice: "hq" });
    s = corpInstall(s, onRd, { ice: "rd" });
    s = act(runnerReady(s, 10), { type: "basic_run", serverId: "rd" });
    s = drive(rezOnApproach(s, onRd), atRunnerAction);
    expect(s.cards[onRd]!.rezzed).toBe(true);
    s = rezOnApproach(playRun(s, EVENT, "hq"), RAVANA);
    s = drive(s, (x) =>
      listed(x, (a) => a.type === "break_bioroid_subroutine"),
    );
    expect(s.runner.deck).toHaveLength(8);
    return s;
  }

  /** Go on past Ravana 1.0; each of its subroutines resolves one on Hudson 1.0. */
  function throughHudson(s: GameState): GameState {
    s = drive(s, pastIce);
    while (s.pendingChoice) {
      expect(s.pendingChoice.chooser).toBe("corp");
      s = drive(pick(s, "hudson-1-0-1"), pastIce);
    }
    expect(s.run?.phase).toBe("movement");
    return s;
  }

  /** The Corp names how many times the loop happens. */
  function nameTimes(s: GameState, times: number): GameState {
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.loopCount).toBe(true);
    return must(s, {
      type: "choose_option",
      optionId: `loop-times:${times}`,
    });
  }

  it.skip("Raindrops Cut Stone: two Ravana 1.0 make a loop, and each subroutine of the times the Corp names counts, so the Runner draws the whole stack (ruling 2; filed, area 11, CR 10.1.6a, 9.6.6: a subroutine resolved by another card's ability places no counter, so only Ravana 1.0's own 2 count)", () => {
    let s = drive(atRavana("ravana-1-0"), pastIce);
    s = drive(nameTimes(s, 8), pastIce);
    // The second subroutine makes the loop again.
    s = drive(nameTimes(s, 8), pastIce);
    expect(s.run?.phase).toBe("movement");
    expect(counters(s, EVENT)).toBeGreaterThanOrEqual(8);
    const end = drive(s, atRunnerAction);
    expect(gained(s, end)).toEqual({ cards: 8, offStack: 8, credits: 3 });
    expect(end.runner.deck).toEqual([]);
    expect(end.done).toBeFalsy();
  });

  it("control: with Hudson 1.0 as the only other bioroid ice there is no loop, and at most 4 counters are placed (CR 10.1.6a)", () => {
    const s = throughHudson(atRavana("hudson-1-0"));
    expect(counters(s, EVENT)).toBeGreaterThan(0);
    expect(counters(s, EVENT)).toBeLessThanOrEqual(4);
  });

  it.skip("Raindrops Cut Stone: a subroutine Ravana 1.0 resolves on Hudson 1.0 counts as well as Ravana 1.0's own, 4 in all (ruling 3; filed, area 11, CR 9.6.6: a subroutine resolved by another card's ability places no counter, so 2 are counted)", () => {
    const s = throughHudson(atRavana("hudson-1-0"));
    expect(counters(s, EVENT)).toBe(4);
    const end = drive(s, atRunnerAction);
    expect(gained(s, end)).toEqual({ cards: 4, offStack: 4, credits: 3 });
  });

  it.skip("control: with one Ravana 1.0 subroutine broken for a click, 2 subroutines resolve and 2 cards are drawn (filed, area 11, CR 9.6.6, 9.8.7b: a subroutine resolved by another card's ability places no counter, so 1 is counted)", () => {
    let s = atRavana("hudson-1-0");
    const clicks = s.runner.clicks;
    s = driveAndTake(s, (a) => a.type === "break_bioroid_subroutine");
    expect(s.runner.clicks).toBe(clicks - 1);
    s = throughHudson(s);
    expect(counters(s, EVENT)).toBe(2);
    const end = drive(s, atRunnerAction);
    expect(gained(s, end)).toEqual({ cards: 2, offStack: 2, credits: 3 });
  });

  /** The Runner runs HQ with the event, and `ice`, the only ice there, is rezzed on approach. */
  function onHq(ice: string): GameState {
    let s = game({ hq: [ice], grip: ["raindrops-cut-stone"] });
    s = corpInstall(s, `${ice}-1`, { ice: "hq" });
    s = playRun(runnerReady(s, 10), EVENT, "hq");
    return rezOnApproach(s, `${ice}-1`);
  }

  it("Raindrops Cut Stone: a run in which no subroutine resolves still gives 3 credits, and no card (ruling 4; CR 9.12.2b)", () => {
    let s = playRun(
      runnerReady(game({ grip: ["raindrops-cut-stone"] }), 10),
      EVENT,
      "archives",
    );
    expect(s.runner.credits).toBe(9);
    s = drive(s, (x) => x.run?.phase === "movement");
    expect(counters(s, EVENT)).toBe(0);
    const end = drive(s, atRunnerAction);
    expect(gained(s, end)).toEqual({ cards: 0, offStack: 0, credits: 3 });
  });

  it("control: Ice Wall's unbroken subroutine gives 1 card and the same 3 credits (CR 9.12.2b)", () => {
    const s = onHq("ice-wall");
    const end = drive(s, succeededOrOver);
    expect(end.run).toBeNull();
    expect(gained(s, end)).toEqual({ cards: 1, offStack: 1, credits: 3 });
  });

  it("Raindrops Cut Stone: Enigma's two subroutines give 2 cards, but the 3 credits come once (ruling 5; CR 9.12.2b)", () => {
    const s = onHq("enigma");
    const end = drive(s, succeededOrOver);
    expect(end.run).toBeNull();
    expect(end.runner.clicks).toBe(s.runner.clicks - 1);
    expect(gained(s, end)).toEqual({ cards: 2, offStack: 2, credits: 3 });
  });

  it("Raindrops Cut Stone: Eli 1.0's first subroutine ends the run, so its second never resolves and 1 card is drawn (ruling 6; CR 9.8.7c)", () => {
    const s = onHq("eli-1-0");
    // Enigma, whose first subroutine does not end the run, gives 2 above.
    const end = drive(s, succeededOrOver);
    expect(end.run).toBeNull();
    expect(gained(s, end)).toEqual({ cards: 1, offStack: 1, credits: 3 });
  });
});

// ---------------------------------------------------------------------------
// Rip Deal
// ---------------------------------------------------------------------------

describe("Rip Deal (CR 7.3.5, 7.3.5b, 7.5.3)", () => {
  const HEAP = ["corroder", "daily-casts", "cleaver", "rezeki"];

  /**
   * HQ holds 1 card, 4 cards are in the heap, and Rip Deal's run on HQ has
   * come to the point where the number of accesses is set. `extra` installs
   * Docklands Pass and HQ Interface first.
   */
  function atTheLimit(extra: boolean): GameState {
    let s = game({
      grip: ["docklands-pass", "hq-interface", "rip-deal"],
      heap: HEAP,
    });
    // Hedge Fund leaves HQ empty; the next mandatory draw is its 1 card.
    while (s.corp.hand.length > 0) s = play(s, s.corp.hand[0]!);
    s = secondRunnerTurn(s, 20);
    expect(s.corp.hand).toHaveLength(1);
    expect(s.runner.discardPile).toHaveLength(4);
    if (extra) {
      s = runnerInstall(s, "docklands-pass-1");
      s = runnerInstall(s, "hq-interface-1");
    }
    s = drive(playRun(s, "rip-deal-1"), atRunnerAction);
    if (optionIds(s).includes("breach")) {
      s = drive(pick(s, "breach"), atRunnerAction);
    }
    expect(s.pendingChoice?.chooser).toBe("runner");
    return s;
  }

  /** Use Rip Deal's effect for `ids` and end the run, accessing nothing. */
  function addToGrip(s: GameState, ids: string[]): GameState {
    s = pick(s, "decl:rip");
    for (const id of ids) {
      expect(optionIds(s)).toContain(`choose-card:${id}`);
      s = pick(s, `choose-card:${id}`);
    }
    s = drive(
      s,
      (x) => atRunnerAction(x) || listed(x, (a) => a.type === "access_card"),
    );
    expect(s.run).toBeNull();
    for (const id of ids) expect(zone(s, id)).toBe("runner:grip");
    expect(s.runner.discardPile).toHaveLength(HEAP.length - ids.length);
    expect(zone(s, "rip-deal-1")).toBe("removed-from-game");
    return s;
  }

  it.skip("Rip Deal: with 3 accesses allowed the Runner adds 3 cards, although HQ holds 1 (ruling 2; filed, area 11, CR 7.3.5b: the engine adds no more cards than HQ holds)", () => {
    const s = atTheLimit(true);
    addToGrip(s, ["corroder-1", "daily-casts-1", "cleaver-1"]);
  });

  it("control: with nothing that adds accesses, Rip Deal adds 1 card (CR 7.3.5a)", () => {
    const s = atTheLimit(false);
    addToGrip(s, ["daily-casts-1"]);
  });
});

// ---------------------------------------------------------------------------
// Ritual
// ---------------------------------------------------------------------------

describe("Ritual (CR 5.2.2, 9.12.2b)", () => {
  /** The Runner with `clicks` clicks left of the turn's 4, and Ritual in the grip. */
  function withClicks(clicks: number): GameState {
    let s = runnerReady(game({ grip: ["ritual"] }), 5);
    expect(s.runner.clicks).toBe(4);
    while (s.runner.clicks > clicks) {
      s = toRunnerAction(must(s, { type: "basic_gain_credit" }));
    }
    return s;
  }

  /** Play Ritual; the clicks left and the cards drawn. */
  function ritual(s: GameState) {
    const after = play(s, "ritual-1");
    expect(zone(after, "ritual-1")).toBe("runner:heap");
    const drawn = s.runner.deck.length - after.runner.deck.length;
    // Ritual left the grip.
    expect(after.runner.hand).toHaveLength(s.runner.hand.length - 1 + drawn);
    return { clicks: after.runner.clicks, drawn };
  }

  it.skip("Ritual: it may be played with the last click, which is spent first, so it draws nothing (ruling 1; filed, area 11, CR 5.2.2: the engine counts the click spent to play it and draws 1)", () => {
    expect(ritual(withClicks(1))).toEqual({ clicks: 0, drawn: 0 });
    // Control: with 2 clicks, 1 is left to draw for.
    expect(ritual(withClicks(2))).toEqual({ clicks: 1, drawn: 1 });
  });

  it.skip("Ritual: played with the first of 4 clicks it draws 3 cards and leaves the 3 clicks (ruling 2; filed, area 11, CR 5.2.2: the engine counts the click spent to play it and draws 4)", () => {
    expect(ritual(withClicks(4))).toEqual({ clicks: 3, drawn: 3 });
    // Control: as the second click of the turn.
    expect(ritual(withClicks(3))).toEqual({ clicks: 2, drawn: 2 });
  });
});

// ---------------------------------------------------------------------------
// S-Dobrado
// ---------------------------------------------------------------------------

describe("S-Dobrado (CR 9.3.6f, 1.17.1a)", () => {
  const EVENT = "s-dobrado-1";
  const ATLASES = ["project-atlas-1", "project-atlas-2"];

  /**
   * The Corp has scored `agendas`; Wall of Static protects HQ with Archer
   * behind it. S-Dobrado's run has bypassed Wall of Static, and the Corp has
   * rezzed Archer by forfeiting `forfeit`. Corroder and Rezeki are installed.
   */
  function atArcher(agendas: string[], forfeit: string): GameState {
    let s = game({
      hq: [
        "project-atlas",
        "project-atlas",
        "hostile-takeover",
        "archer",
        "wall-of-static",
      ],
      grip: ["s-dobrado", "corroder", "rezeki"],
    });
    s = corpInstall(s, "archer-1", { ice: "hq" });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    for (const id of agendas) s = installAndScore(s, id);
    s = runnerReady(s, 10);
    s = runnerInstall(runnerInstall(s, "corroder-1"), "rezeki-1");
    s = rezOnApproach(playRun(s, EVENT, "hq"), "wall-of-static-1");
    s = rezOnApproach(s, "archer-1");
    if (s.pendingChoice) s = pick(s, forfeit);
    expect(s.cards["archer-1"]!.rezzed).toBe(true);
    expect(s.corp.scoreArea).toEqual(agendas.filter((id) => id !== forfeit));
    return drive(s, (x) => x.timingKey === "run.encounterPaw");
  }

  /** Archer's subroutines all resolve: 2 credits, 2 programs trashed, the run ended. */
  function archerResolves(s: GameState): void {
    expect(s.pendingChoice).toBeNull();
    expect(s.run?.phase).toBe("encounter_ice");
    const before = snapshot(s);
    // The last program left may be trashed with no question.
    const trashes = (a: Action) => a.type === "choose_trash_program";
    while (!atRunnerAction(s)) {
      s = drive(s, (x) => atRunnerAction(x) || listed(x, trashes));
      if (listed(s, trashes)) s = must(s, find(s, trashes));
    }
    const after = s;
    expectStateDelta(before, after, {
      "corp.credits": 2,
      "runner.installed": { to: [] },
      run: { to: null },
    });
    expect(after.runner.clicks).toBe(before.runner.clicks);
    expect(before.runner.clicks).toBeGreaterThan(0);
  }

  it.skip("S-Dobrado: forfeiting an agenda to rez Archer lowers the threat level from 4 to 2, so no bypass is offered (ruling 1; filed, area 10, CR 9.3.6f: the threat level is read before the forfeit, so the bypass is offered)", () => {
    archerResolves(atArcher(ATLASES, "project-atlas-1"));
  });

  it("control: with 4 points left after the forfeit, 1 click bypasses Archer (CR 9.3.6f)", () => {
    let s = atArcher([...ATLASES, "hostile-takeover-1"], "hostile-takeover-1");
    expect(corpPoints(s)).toBe(4);
    expect(s.pendingChoice?.chooser).toBe("runner");
    const { clicks } = s.runner;
    const credits = s.corp.credits;
    s = drive(pick(s, "bypass"), (x) => x.run?.phase === "movement");
    expect(s.runner.clicks).toBe(clicks - 1);
    expect(s.corp.credits).toBe(credits);
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["corroder-1", "rezeki-1"]),
    );
  });

  /**
   * The Corp has scored `agendas`, and Wall of Static protects HQ with
   * Ganked! in the root. S-Dobrado's run bypassed Wall of Static, and the
   * Corp has trashed the accessed Ganked! to force an encounter with it.
   */
  function forcedEncounter(agendas: string[]): GameState {
    let s = game({
      hq: ["project-atlas", "project-atlas", "wall-of-static", "ganked"],
      grip: ["s-dobrado"],
    });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = corpInstall(s, "ganked-1", { root: "hq" });
    for (const id of agendas) s = installAndScore(s, id);
    s = playRun(runnerReady(s, 10), EVENT, "hq");
    s = rezOnApproach(s, "wall-of-static-1");
    s = driveAndTake(
      s,
      (a) => a.type === "access_card" && a.cardId === "ganked-1",
    );
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.runner.clicks).toBe(3);
    s = pick(s, "trash-encounter");
    expect(zone(s, "ganked-1")).toBe("corp:archives");
    return drive(
      s,
      (x) => atRunnerAction(x) || listed(x, (a) => a.type === "access_card"),
    );
  }

  it.skip("S-Dobrado: the encounter Ganked! forces is the run's second, so 1 click bypasses it and the breach goes on (ruling 2; filed, area 11, CR 6.5.9a: the engine passes the forced encounter with ice bypassed earlier, with no bypass offered and no subroutine resolved)", () => {
    let s = forcedEncounter(ATLASES);
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = drive(pick(s, "bypass"), (x) =>
      listed(x, (a) => a.type === "access_card"),
    );
    expect(s.runner.clicks).toBe(2);
    // The card in HQ can still be accessed.
    expect(s.run?.attackedServerId).toBe("hq");
    expect(listed(s, (a) => a.type === "access_card")).toBe(true);
  });

  it.skip("control: with 2 agenda points no bypass is offered, and Wall of Static ends the run and the breach (filed, area 11, CR 6.5.9a: the engine passes the forced encounter with ice bypassed earlier, with no bypass offered and no subroutine resolved)", () => {
    const s = forcedEncounter(["project-atlas-1"]);
    expect(s.pendingChoice).toBeNull();
    expect(s.run).toBeNull();
    expect(s.runner.clicks).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Scrounge
// ---------------------------------------------------------------------------

describe("Scrounge (CR 1.16.4b, 8.5.6c, 9.11.3)", () => {
  const RIG = ["corroder-1", "cleaver-1", "bukhgalter-1", "rezeki-1"];

  /**
   * `heap` is in the heap, and four 1-memory programs fill the Runner's 4
   * memory (none is installed with `rig` false). The Runner has 2 clicks
   * and `credits`, and plays Scrounge.
   */
  function scrounge(heap: string[], credits: number, rig = true): GameState {
    let s = game({
      grip: rig
        ? ["corroder", "cleaver", "bukhgalter", "rezeki", "scrounge"]
        : ["scrounge"],
      // In the rig's game, one more card keeps the grip at 5 after two installs.
      heap: rig ? ["sure-gamble", ...heap] : heap,
    });
    if (rig) {
      s = runnerInstall(runnerInstall(runnerReady(s, 20), RIG[0]!), RIG[1]!);
      s = secondRunnerTurn(s, 20);
      s = runnerInstall(runnerInstall(s, RIG[2]!), RIG[3]!);
      s = toRunnerAction(s);
      expect(s.runner.memoryLimit).toBe(4);
    } else {
      s = secondRunnerTurn(s, 20);
      while (s.runner.clicks > 2) {
        s = toRunnerAction(must(s, { type: "basic_gain_credit" }));
      }
    }
    expect(s.runner.clicks).toBe(2);
    expect(anyOrder(s.runner.installed)).toEqual(anyOrder(rig ? RIG : []));
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(heap.map((id) => `${id}-1`)),
    );
    s.runner.credits = credits;
    s = play(s, "scrounge-1");
    expect(s.runner.clicks).toBe(0);
    return s;
  }

  /** The programs offered to install; "decline" would show too. */
  const installs = (...ids: string[]) =>
    anyOrder(ids.map((id) => `install:${id}`));

  /** What the second part offers: each program in the heap, or none of them. */
  const toBottom = (...ids: string[]) =>
    anyOrder([...ids.map((id) => `heap-stack:${id}`), "decline"]);

  /** Fermenter goes in, and Rezeki alone is trashed to make room for it. */
  function fermenterForRezeki(s: GameState): GameState {
    // The only program to install may go in with no question.
    if (optionIds(s).includes("install:fermenter-1")) {
      s = pick(s, "install:fermenter-1");
    }
    // At least one program must go: there is no way to stop yet.
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(RIG.map((id) => `choose-card:${id}`)),
    );
    s = pick(pick(s, "choose-card:rezeki-1"), "choose-cards-done");
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["corroder-1", "cleaver-1", "bukhgalter-1", "fermenter-1"]),
    );
    expect(zone(s, "rezeki-1")).toBe("runner:heap");
    // Scrounge for 1 and Fermenter for 1.
    expect(s.runner.credits).toBe(3);
    return s;
  }

  /** Put `id` on the bottom of the stack with the second part. */
  function bottom(s: GameState, id: string): GameState {
    const size = s.runner.deck.length;
    s = pick(s, `heap-stack:${id}`);
    expect(s.pendingChoice).toBeNull();
    expect(zone(s, id)).toBe("runner:stack");
    expect(s.runner.deck).toHaveLength(size + 1);
    expect(s.runner.deck.at(-1)).toBe(id);
    return s;
  }

  it("Scrounge: with memory full a program must still be installed, trashing one to fit it, before one may go under the stack (ruling 1)", () => {
    let s = scrounge(["fermenter", "aumakua"], 5);
    expect(anyOrder(optionIds(s))).toEqual(
      installs("fermenter-1", "aumakua-1"),
    );
    s = fermenterForRezeki(s);
    expect(anyOrder(optionIds(s))).toEqual(toBottom("aumakua-1", "rezeki-1"));
    bottom(s, "aumakua-1");
  });

  it("control: with too few credits for either program nothing is installed or trashed, and one may still go under the stack (CR 1.16.4b)", () => {
    let s = scrounge(["fermenter", "aumakua"], 1);
    expect(s.runner.credits).toBe(0);
    expect(anyOrder(optionIds(s))).toEqual(
      toBottom("fermenter-1", "aumakua-1"),
    );
    s = bottom(s, "fermenter-1");
    expect(anyOrder(s.runner.installed)).toEqual(anyOrder(RIG));
  });

  it("Scrounge: it can be played with no credits left for an install, only to put a program under the stack (ruling 2; CR 1.2.4)", () => {
    const s = scrounge(["corroder", "aumakua"], 1, false);
    expect(s.runner.credits).toBe(0);
    expect(s.runner.installed).toEqual([]);
    expect(anyOrder(optionIds(s))).toEqual(toBottom("corroder-1", "aumakua-1"));
    expect(zone(bottom(s, "corroder-1"), "aumakua-1")).toBe("runner:heap");
    expect(zone(bottom(s, "aumakua-1"), "corroder-1")).toBe("runner:heap");
  });

  it("control: with 2 credits left Corroder must be installed first (CR 1.16.4b)", () => {
    let s = scrounge(["corroder", "aumakua"], 3, false);
    // The one program the Runner can pay for may be installed with no question.
    if (optionIds(s).some((id) => id.startsWith("install:"))) {
      expect(anyOrder(optionIds(s))).toEqual(installs("corroder-1"));
      s = pick(s, "install:corroder-1");
    }
    expect(s.runner.installed).toEqual(["corroder-1"]);
    expect(s.runner.credits).toBe(0);
    expect(anyOrder(optionIds(s))).toEqual(toBottom("aumakua-1"));
  });

  it("Scrounge: the only program in the heap must be installed when the Runner can pay, and cannot go under the stack instead (ruling 3)", () => {
    let s = scrounge(["corroder"], 5, false);
    const deck = [...s.runner.deck];
    if (s.pendingChoice) {
      expect(anyOrder(optionIds(s))).toEqual(installs("corroder-1"));
      s = pick(s, "install:corroder-1");
    }
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toEqual(["corroder-1"]);
    expect(s.runner.credits).toBe(2);
    expect(s.runner.deck).toEqual(deck);
    expect(s.runner.discardPile).toEqual(["scrounge-1"]);
  });

  it("control: a Corroder the Runner cannot pay for stays in the heap, and may go under the stack (CR 1.16.4b)", () => {
    const s = scrounge(["corroder"], 1, false);
    expect(s.runner.installed).toEqual([]);
    expect(anyOrder(optionIds(s))).toEqual(toBottom("corroder-1"));
    bottom(s, "corroder-1");
  });

  it("Scrounge: a program trashed to make room for the install is in the heap in time to go under the stack (ruling 4; CR 8.5.16c)", () => {
    let s = scrounge(["fermenter"], 5);
    s = fermenterForRezeki(s);
    expect(anyOrder(optionIds(s))).toEqual(toBottom("rezeki-1"));
    s = bottom(s, "rezeki-1");
    expect(zone(s, "fermenter-1")).toBe("runner:installed");
    expect(s.runner.credits).toBe(3);
  });

  it("control: with memory free nothing is trashed, so no program is left to go under the stack (CR 9.11.3)", () => {
    let s = scrounge(["fermenter"], 5, false);
    const deck = [...s.runner.deck];
    if (s.pendingChoice) s = pick(s, "install:fermenter-1");
    expect(s.runner.installed).toEqual(["fermenter-1"]);
    expect(s.runner.credits).toBe(3);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.deck).toEqual(deck);
  });
});
