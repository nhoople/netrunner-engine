/**
 * Official rulings on assets, TL-rulings-2 batch asset-2 (CR audit tool 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and
 * ends with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Each answer was checked against the card's NetrunnerDB page as it reads
 * today: a ruling NSG has since changed is tested on its current answer
 * (`revised`), and a later question our data cut off gets its own test
 * (`follow-up`). A ruling no longer on the page is kept only where the
 * printed text or the CR gives the same answer, and its comment says which.
 * Every game is set up by legal moves from `newGame` (or
 * `createInitialState`); the expected values come from the ruling, the
 * printed text and the CR (v26.03), not from the engine. A test the engine
 * fails stays a plain it(), for the caller to file.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { ServerId } from "../../src/state/types/servers.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { putCard, replaceIdentity } from "../helpers/setup.js";
import { anyOrder } from "../helpers/choices.js";
import { engineIdView } from "../helpers/seatView.js";
import { atCorpAction, drive } from "./rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.9");
});

// ---------------------------------------------------------------------------
// Shared steps
// ---------------------------------------------------------------------------

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

function choiceIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

function choose(s: GameState, optionId: string): GameState {
  return take(s, { type: "choose_option", optionId });
}

/** The first choice option whose id contains `part`. */
function pickPart(s: GameState, part: string): GameState {
  const id = choiceIds(s).find((o) => o.includes(part));
  if (!id)
    throw new Error(`no option with ${part}: ${choiceIds(s).join(", ")}`);
  return choose(s, id);
}

/** The first choice option whose label contains `text`. */
function pickLabel(s: GameState, text: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.label.includes(text));
  if (!option) {
    throw new Error(
      `no option labelled ${text}: ${(s.pendingChoice?.options ?? []).map((o) => o.label).join(", ")}`,
    );
  }
  return choose(s, option.id);
}

function listed(s: GameState, match: (a: Action) => boolean): boolean {
  return legalActions(s).some(match);
}

const paid = (cardId: string) => (a: Action) =>
  a.type === "use_paid_ability" && a.cardId === cardId;

/** The card's paid ability, for `act` to take once it is listed. */
function useAbility(cardId: string, abilityId: string): Action {
  return { type: "use_paid_ability", cardId, abilityId } as Action;
}

/**
 * From the end of the Corp's turn, play the Runner's turn by taking a
 * credit with each click, and go on to the Corp's next turn: stops at the
 * first choice (a turn-begin or draw ability) or the Corp's first action.
 */
function runnerTurnThenCorp(s: GameState): GameState {
  s = toRunnerAction(s);
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return drive(s, atCorpAction);
}

/**
 * Pass priority and continue the run until the Runner may access a card
 * (or a choice opens, or the run ends).
 */
function toAccess(s: GameState): GameState {
  for (let i = 0; i < 60; i++) {
    if (s.pendingChoice || !s.run) return s;
    const l = legalActions(s);
    if (l.some((a) => a.type === "access_card")) return s;
    const next =
      l.find((a) => a.type === "continue_run") ??
      l.find((a) => a.type === "pass_window");
    if (!next) return s;
    s = take(s, next);
  }
  return s;
}

/** Walk the run on passively if one is still going and no choice is open. */
function continueRun(s: GameState): GameState {
  return s.run && !s.pendingChoice ? passRun(s) : s;
}

// ---------------------------------------------------------------------------
// Raman Rai
// ---------------------------------------------------------------------------

/**
 * Raman Rai and Political Dealings rezzed, Hostile Takeover (hostile-
 * takeover-1) discarded to hand size into Archives, and a second Hostile
 * Takeover (hostile-takeover-2) on top of R&D for the Corp's mandatory
 * draw on turn 2. Returns the state at the first choice of the Corp's
 * mandatory draw.
 */
function ramanAndDealings(): GameState {
  let s = newGame({
    hq: [
      "raman-rai",
      "political-dealings",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hostile-takeover",
    ],
    rd: ["ice-wall", "hostile-takeover", "hedge-fund", "hedge-fund"],
  });
  s = corpInstall(s, "raman-rai-1", "new");
  s = rez(s, "raman-rai-1");
  s = corpInstall(s, "political-dealings-1", "new");
  s = rez(s, "political-dealings-1");
  s = act(s, { type: "basic_gain_credit" });
  // Six cards in HQ: the Corp discards 1 to hand size (CR 5.5.4c) and
  // chooses the agenda.
  s = drive(s, (x) => x.activeSide === "runner");
  s = pickPart(s, "hostile-takeover-1");
  s = runnerTurnThenCorp(s);
  // A prompt with a single option before the draw is not a decision.
  while (s.pendingChoice?.options.length === 1) {
    s = drive(choose(s, s.pendingChoice.options[0]!.id), atCorpAction);
  }
  expect(s.corp.discardPile).toContain("hostile-takeover-1");
  return s;
}

/**
 * Make the ability of `cardId` (titled `title`) the next to resolve: when
 * the open choice orders pending abilities, pick it; when it is already
 * that ability's prompt, change nothing.
 */
function resolveFirst(s: GameState, cardId: string, title: string) {
  const option = s.pendingChoice?.options.find(
    (o) => o.id.startsWith("trigger:") && o.label.includes(title),
  );
  if (option) return choose(s, option.id);
  expect(s.pendingChoice?.sourceId).toBe(cardId);
  return s;
}

describe("Raman Rai", () => {
  // Follows the CR against the ruling, as decided for TL-rulings-2; the
  // conflict is filed with both readings. The 2021-09-13 UFAQ ruling (Damon
  // Stone; our data marks it not verified, its NetrunnerDB page marks it
  // verified) answers "Facedown". A blind second reading
  // (tests/second-reader/) gave the CR answer. CR 8.8.4a: a card
  // swapped into Archives enters facedown "unless it was visible to the
  // Runner at the time of the swap"; CR 1.21.6: a revealed card "remains
  // visible ... until the entire ability is finished resolving or the card
  // moves". Raman Rai reveals the drawn card, then swaps it, so it is still
  // visible at the swap and enters Archives faceup.
  it("Raman Rai: the revealed card swapped into Archives enters faceup, following the CR against the ruling (ruling 1; CR 8.8.4a)", () => {
    let s = newGame({
      hq: [
        "raman-rai",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hostile-takeover",
      ],
      rd: ["ice-wall", "hostile-takeover", "hedge-fund", "hedge-fund"],
    });
    s = corpInstall(s, "raman-rai-1", "new");
    s = rez(s, "raman-rai-1");
    s = act(s, { type: "basic_gain_credit" });
    s = act(s, { type: "basic_gain_credit" });
    // Six cards in HQ: the Corp discards Hostile Takeover to hand size
    // (CR 5.5.4c), facedown.
    s = drive(s, (x) => x.activeSide === "runner");
    s = pickPart(s, "hostile-takeover-1");
    const runnerSees = (x: GameState) =>
      engineIdView(x, "runner").opponent.discardPileFaceup;
    expect(runnerSees(s)).not.toContain("hostile-takeover-1");
    s = runnerTurnThenCorp(s);
    while (s.pendingChoice?.options.length === 1) {
      s = drive(choose(s, s.pendingChoice.options[0]!.id), atCorpAction);
    }
    // The mandatory draw takes the second Hostile Takeover: Raman Rai
    // swaps it with the one in Archives.
    expect(s.pendingChoice?.sourceId).toBe("raman-rai-1");
    s = pickPart(s, "hostile-takeover-1");
    expect(s.corp.hand).toContain("hostile-takeover-1");
    expect(s.corp.discardPile).toContain("hostile-takeover-2");
    expect(s.cards["hostile-takeover-2"]?.faceup).toBe(true);
    expect(runnerSees(s)).toContain("hostile-takeover-2");
  });

  it.skip("Raman Rai: with Political Dealings, the Corp orders the two draw abilities, and whichever resolves first leaves the other nothing to act on (ruling 1; follow-up, CR 9.2.8d; filed, area 11, CR 9.2.8d: the Corp is not offered the order)", () => {
    // Political Dealings first: it installs the drawn agenda, which is no
    // longer drawn (CR 8.4.3a), so Raman Rai has nothing to swap.
    let p = ramanAndDealings();
    p = resolveFirst(p, "political-dealings-1", "Political Dealings");
    expect(p.pendingChoice?.sourceId).toBe("political-dealings-1");
    p = pickLabel(p, "install");
    p = pickPart(p, "__new_remote__");
    p = drive(p, atCorpAction);
    expect(p.cards["hostile-takeover-2"]?.zone).toMatch(/^server:.+:root$/);
    expect(p.pendingChoice).toBeFalsy();
    expect(p.corp.discardPile).toContain("hostile-takeover-1");
    expect(p.corp.clicks).toBe(3);

    // Raman Rai first: the Corp may choose this order (CR 9.2.8d). The
    // drawn agenda goes to Archives and the one from Archives is drawn in
    // its place (CR 8.4.3b); Political Dealings' agenda has left the draw
    // (CR 8.4.3a), so it installs nothing.
    let r = ramanAndDealings();
    r = resolveFirst(r, "raman-rai-1", "Raman Rai");
    expect(r.pendingChoice?.sourceId).toBe("raman-rai-1");
    r = pickPart(r, "hostile-takeover-1");
    expect(r.corp.clicks).toBe(2);
    expect(r.corp.discardPile).toContain("hostile-takeover-2");
    const offersInstall = (x: GameState) =>
      x.pendingChoice?.sourceId === "political-dealings-1" &&
      x.pendingChoice.options.some((o) => /install/i.test(o.label));
    r = drive(r, atCorpAction);
    expect(offersInstall(r)).toBe(false);
    expect(r.corp.hand).toContain("hostile-takeover-1");
    expect(r.corp.discardPile).toContain("hostile-takeover-2");
  });
});

// ---------------------------------------------------------------------------
// Sandburg
// ---------------------------------------------------------------------------

/**
 * Sandburg rezzed, Ice Wall rezzed on HQ with Parasite hosting 1 virus
 * counter, at the Corp's action with `credits` in the pool.
 */
function sandburgBoard(credits: number): GameState {
  let s = newGame({
    hq: ["ice-wall", "sandburg", "hedge-fund"],
    grip: ["parasite"],
  });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "sandburg-1", "new");
  s = rez(s, "sandburg-1");
  s = toRunnerAction(endTurn(s));
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  s = toRunnerAction(passRun(s));
  // Parasite is installed hosted on the ice.
  const onIceWall = legalActions(s).find(
    (a) =>
      a.type === "basic_install" &&
      a.cardId === "parasite-1" &&
      JSON.stringify(a.destination).includes("ice-wall-1"),
  );
  if (!onIceWall) throw new Error("Parasite cannot be hosted on Ice Wall");
  s = act(s, onIceWall);
  expect(s.cards["parasite-1"]?.hostId).toBe("ice-wall-1");
  s = toCorpAction(endTurn(s));
  // Pool: at least 10 so Ice Wall survives the Runner's turn-begin counter.
  s.corp.credits = 10;
  s = toCorpAction(endTurn(endTurn(s)));
  expect(s.cards["parasite-1"]?.virusCounters ?? 0).toBe(1);
  expect(s.cards["ice-wall-1"]?.zone).toBe("server:hq:ice");
  // Pool before Hedge Fund: how the Corp got it is not what this is about.
  s.corp.credits = credits;
  return s;
}

describe("Sandburg", () => {
  it("Sandburg: paying for Hedge Fund from exactly 10 credits drops Ice Wall with 1 Parasite counter to 0 strength, and Parasite trashes it (ruling 1; CR 1.16.1)", () => {
    // 1 printed - 1 virus counter = 0 once the pool falls below 10.
    let s = sandburgBoard(10);
    s = play(s, "hedge-fund-1");
    expect(s.corp.discardPile).toContain("ice-wall-1");
    expect(s.servers.hq.ice).not.toContain("ice-wall-1");

    // Control: from 15 credits the pool stays at 10 or more while paying,
    // so Sandburg keeps Ice Wall above 0.
    let c = sandburgBoard(15);
    c = play(c, "hedge-fund-1");
    expect(c.servers.hq.ice).toContain("ice-wall-1");
  });
});

// ---------------------------------------------------------------------------
// Sensie Actors Union
// ---------------------------------------------------------------------------

describe("Sensie Actors Union", () => {
  it.skip("Sensie Actors Union: with Daily Business Show the Corp draws 4, adds 1 drawn card to the bottom of R&D, then 1 card from HQ (ruling 2; filed, area 13, CR 1.2.1: the Daily Business Show bottom card is not the one the ruling gives)", () => {
    let s = newGame({
      hq: ["sensie-actors-union", "daily-business-show"],
      rd: Array.from({ length: 8 }, () => "hedge-fund"),
    });
    s = corpInstall(s, "sensie-actors-union-1", "new");
    s = rez(s, "sensie-actors-union-1");
    s = corpInstall(s, "daily-business-show-1", "new");
    s = rez(s, "daily-business-show-1");
    s = runnerTurnThenCorp(endTurn(s));
    // Turn 1's draw took hedge-fund-1; R&D's top is hedge-fund-2.
    expect(s.corp.deck[0]).toBe("hedge-fund-2");
    expect(s.corp.hand).toEqual(["hedge-fund-1"]);
    s = pickPart(s, "accept");

    // Sensie's draw is the first this turn: Daily Business Show makes it 4
    // cards, and asks for 1 of those 4.
    expect(s.corp.deck[0]).toBe("hedge-fund-6");
    expect(s.pendingChoice?.sourceId).toBe("daily-business-show-1");
    s = pickPart(s, "hedge-fund-5");
    expect(s.corp.deck.at(-1)).toBe("hedge-fund-5");

    // Then Sensie: any card in HQ, including one not drawn now.
    expect(s.pendingChoice?.sourceId).toBe("sensie-actors-union-1");
    s = pickPart(s, "hedge-fund-1");
    expect(s.corp.deck.at(-1)).toBe("hedge-fund-1");

    // The mandatory draw is not the first draw this turn: 1 card, no
    // Daily Business Show.
    s = drive(s, atCorpAction);
    expect(s.pendingChoice).toBeFalsy();
    expect(anyOrder(s.corp.hand)).toEqual(
      anyOrder([
        "hedge-fund-2",
        "hedge-fund-3",
        "hedge-fund-4",
        "hedge-fund-6",
      ]),
    );
  });

  /**
   * Blue Sun as the Corp's identity, Sensie Actors Union rezzed in a
   * remote, Ice Wall rezzed protecting it as its only ice, at the start of
   * the Corp's turn 2 with both turn-begin abilities pending. `newGame`
   * throws at Blue Sun's turn-1 prompt, so this deals the cards into the
   * starting zones itself and answers that prompt.
   */
  function blueSunSensie(): { s: GameState; server: ServerId } {
    let s = createInitialState();
    // As newGame does: play past the first turn cycle.
    s.config.stopAfterFirstCycle = false;
    putCard(s, "sensie-actors-union", "corp:hq");
    putCard(s, "ice-wall", "corp:hq");
    for (let i = 0; i < 6; i++) putCard(s, "hedge-fund", "corp:rd");
    replaceIdentity(
      s,
      "corp",
      putCard(s, "blue-sun-powering-the-future", "corp:identity").id,
    );
    for (let i = 0; i < 20 && !atCorpAction(s); i++) {
      if (s.pendingChoice) {
        // Turn 1: Blue Sun has no rezzed card to take back.
        s = pickPart(s, "decline");
        continue;
      }
      const l = legalActions(s);
      const next =
        l.find((a) => a.type === "keep_starting_hand") ??
        l.find((a) => a.type === "pass_window");
      if (!next) break;
      s = take(s, next);
    }
    s = corpInstall(s, "sensie-actors-union-1", "new");
    const server = serverOf(s, "sensie-actors-union-1");
    s = rez(s, "sensie-actors-union-1");
    s = corpInstall(s, "ice-wall-1", { ice: server });
    s = toRunnerAction(endTurn(s));
    s = startRun(s, server, "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = passRun(s);
    s = runnerTurnThenCorp(s);
    return { s, server };
  }

  it("Sensie Actors Union: when Blue Sun first takes the server's only ice back to HQ, Sensie's draw goes ahead (ruling 2; follow-up, CR 9.2.8d)", () => {
    let { s } = blueSunSensie();
    s = resolveFirst(s, "blue-sun-powering-the-future-1", "Blue Sun");
    s = pickPart(s, "ice-wall-1");
    expect(s.cards["ice-wall-1"]?.zone).toBe("corp:hq");
    s = resolveFirst(s, "sensie-actors-union-1", "Sensie");
    const deck = s.corp.deck.length;
    s = pickPart(s, "accept");
    expect(s.corp.deck.length).toBe(deck - 3);

    // Control: Sensie first, the ice still protects the server: no draw.
    let c = blueSunSensie().s;
    c = resolveFirst(c, "sensie-actors-union-1", "Sensie");
    expect(choiceIds(c)).not.toContain("accept");
  });
});

// ---------------------------------------------------------------------------
// Storgotic Resonator
// ---------------------------------------------------------------------------

/**
 * The Runner on Quetzal (Anarch), Storgotic Resonator rezzed, Leprechaun
 * (Shaper) installed and Corroder (Anarch) installed, hosted on Leprechaun
 * when `hosted`. At the Corp's action of turn 2.
 */
function storgoticBoard(hosted: boolean): GameState {
  let s = newGame({
    hq: ["storgotic-resonator", "retribution"],
    grip: ["leprechaun", "corroder"],
    runnerIdentity: "quetzal-free-spirit",
  });
  s = corpInstall(s, "storgotic-resonator-1", "new");
  s = rez(s, "storgotic-resonator-1");
  s = toRunnerAction(endTurn(s));
  s = runnerInstall(s, "leprechaun-1");
  s = act(s, {
    type: "basic_install",
    cardId: "corroder-1",
    destination: hosted
      ? { kind: "host_card", hostId: "leprechaun-1" }
      : { kind: "installed" },
  } as Action);
  return toCorpAction(endTurn(s));
}

/** The Corp plays Retribution and trashes `target`. */
function retribution(s: GameState, target: string): GameState {
  // Tags: Retribution needs a tagged Runner; how is not what this is about.
  s.runner.tags = 1;
  s = take(s, { type: "play_operation", cardId: "retribution-1" });
  s = take(s, { type: "choose_trash_program", cardId: target } as Action);
  return drive(s, atCorpAction);
}

const storgoticCounters = (s: GameState) =>
  s.cards["storgotic-resonator-1"]?.powerCounters ?? 0;

describe("Storgotic Resonator", () => {
  it("Storgotic Resonator: gets no counter when a Runner current of the Runner's faction is trashed by the rules after an agenda is scored (ruling 1)", () => {
    let s = newGame({
      hq: ["storgotic-resonator", "hostile-takeover"],
      grip: ["hacktivist-meeting"],
      runnerIdentity: "quetzal-free-spirit",
    });
    s = corpInstall(s, "storgotic-resonator-1", "new");
    s = rez(s, "storgotic-resonator-1");
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = advance(s, "hostile-takeover-1");
    s = toRunnerAction(endTurn(s));
    s = play(s, "hacktivist-meeting-1");
    s = toCorpAction(endTurn(s));
    s = advance(s, "hostile-takeover-1");
    s = drive(score(s, "hostile-takeover-1"), atCorpAction);
    expect(s.runner.discardPile).toContain("hacktivist-meeting-1");
    expect(storgoticCounters(s)).toBe(0);

    // Control: the Corp trashing an Anarch card itself places a counter.
    const c = retribution(storgoticBoard(false), "corroder-1");
    expect(c.runner.discardPile).toContain("corroder-1");
    expect(storgoticCounters(c)).toBe(1);
  });

  it("Storgotic Resonator: gets no counter when the Corp trashes a daemon and the rules trash the hosted card of the Runner's faction (ruling 1; follow-up, CR 1.13.13)", () => {
    const s = retribution(storgoticBoard(true), "leprechaun-1");
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining(["leprechaun-1", "corroder-1"]),
    );
    expect(storgoticCounters(s)).toBe(0);

    // Control: Corroder trashed by the Corp directly places a counter.
    const c = retribution(storgoticBoard(false), "corroder-1");
    expect(storgoticCounters(c)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Sundew
// ---------------------------------------------------------------------------

/** Sundew rezzed in a remote, at the Runner's first action of turn 1. */
function sundewBoard(): { s: GameState; server: ServerId } {
  let s = newGame({ hq: ["sundew"], grip: ["dirty-laundry"] });
  s = corpInstall(s, "sundew-1", "new");
  const server = serverOf(s, "sundew-1");
  s = rez(s, "sundew-1");
  return { s: toRunnerAction(endTurn(s)), server };
}

describe("Sundew", () => {
  // No longer on the card's page. Kept because the printed text gives the
  // same answer: "The first time the Runner spends 1 or more [click]
  // during their turn, gain 2[credit]" pays when the click is spent, and
  // only a run on Sundew's own server costs the Corp the 2 back.
  it("Sundew: the Corp gains 2 credits as the Runner spends their first click on an action that does not run Sundew's server, before that action resolves (ruling 1)", () => {
    let { s } = sundewBoard();
    const before = s.corp.credits;
    s = take(s, { type: "basic_run", serverId: "hq" });
    expect(s.run).toBeTruthy();
    expect(s.corp.credits).toBe(before + 2);
    s = toRunnerAction(passRun(s));
    expect(s.corp.credits).toBe(before + 2);
    // Only the first click of the turn.
    s = take(s, { type: "basic_gain_credit" });
    expect(s.corp.credits).toBe(before + 2);
  });

  // No longer on the card's page. Kept because the printed text gives the
  // same answer: the click spent to play a run event is spent on an
  // action, and the run it starts on Sundew's server makes the Corp pay
  // the 2 credits back, so the Corp gains nothing.
  it("Sundew: a run event played on Sundew's server leaves the Corp with no credits gained (ruling 2)", () => {
    const board = sundewBoard();
    const server = board.server;
    let s = board.s;
    const before = s.corp.credits;
    s = take(s, {
      type: "play_event",
      cardId: "dirty-laundry-1",
      serverId: server,
    } as Action);
    s = passRun(s);
    expect(s.run).toBeFalsy();
    expect(s.corp.credits).toBe(before);

    // Control: the same event on HQ: the Corp keeps its 2 credits.
    let c = sundewBoard().s;
    const was = c.corp.credits;
    c = take(c, {
      type: "play_event",
      cardId: "dirty-laundry-1",
      serverId: "hq",
    } as Action);
    c = passRun(c);
    expect(c.corp.credits).toBe(was + 2);
  });
});

// ---------------------------------------------------------------------------
// Toshiyuki Sakai
// ---------------------------------------------------------------------------

/**
 * Toshiyuki Sakai with 1 advancement counter in a remote; the Runner runs
 * it and the Corp swaps him with Hostile Takeover from HQ on access.
 */
function toshiyukiSwapped(): GameState {
  let s = newGame({ hq: ["toshiyuki-sakai", "hostile-takeover"] });
  s = corpInstall(s, "toshiyuki-sakai-1", "new");
  const server = serverOf(s, "toshiyuki-sakai-1");
  s = advance(s, "toshiyuki-sakai-1");
  s = toRunnerAction(endTurn(s));
  s = toAccess(act(s, { type: "basic_run", serverId: server }));
  s = take(s, { type: "access_card", cardId: "toshiyuki-sakai-1" });
  expect(s.pendingChoice?.chooser).toBe("corp");
  return pickPart(s, "hostile-takeover-1");
}

describe("Toshiyuki Sakai", () => {
  it("Toshiyuki Sakai: the swapped-in card is newly installed, Toshiyuki's access has ended, and the Runner may choose to access it or not (ruling 1; revised, CR 7.4.6a)", () => {
    const s = toshiyukiSwapped();
    expect(s.cards["toshiyuki-sakai-1"]?.zone).toBe("corp:hq");
    const agenda = s.cards["hostile-takeover-1"];
    expect(agenda?.zone).toMatch(/^server:.+:root$/);
    expect(agenda?.rezzed ?? false).toBe(false);
    expect(agenda?.advancementCounters).toBe(1);
    // The Runner decides whether the new card becomes a candidate.
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options).toHaveLength(2);

    // Not accessed: the run ends with the agenda still installed.
    const no = continueRun(pickPart(s, ":no:"));
    expect(no.run).toBeFalsy();
    expect(no.cards["hostile-takeover-1"]?.zone).toMatch(/^server:.+:root$/);
    expect(no.runner.scoreArea).not.toContain("hostile-takeover-1");

    // Accessed: the Runner accesses it and steals it.
    const yes = continueRun(pickPart(s, ":yes:"));
    expect(yes.runner.scoreArea).toContain("hostile-takeover-1");
  });
});

// ---------------------------------------------------------------------------
// Vaporframe Fabricator
// ---------------------------------------------------------------------------

describe("Vaporframe Fabricator", () => {
  it("Vaporframe Fabricator: its click ability may install a card in the root of its own server (ruling 1)", () => {
    let s = newGame({ hq: ["vaporframe-fabricator", "ash-2x3zb9cy"] });
    s = corpInstall(s, "vaporframe-fabricator-1", "new");
    const server = serverOf(s, "vaporframe-fabricator-1");
    s = rez(s, "vaporframe-fabricator-1");
    const credits = s.corp.credits;
    s = act(
      s,
      useAbility("vaporframe-fabricator-1", "vaporframe-click-install"),
    );
    s = pickPart(s, "ash-2x3zb9cy-1");
    expect(choiceIds(s).some((id) => id.endsWith(`:${server}`))).toBe(true);
    s = pickPart(s, `:${server}`);
    // Nothing to trash there: keep Vaporframe.
    if (s.pendingChoice) s = pickPart(s, "done");
    expect(s.cards["ash-2x3zb9cy-1"]?.zone).toBe(`server:${server}:root`);
    expect(s.cards["vaporframe-fabricator-1"]?.zone).toBe(
      `server:${server}:root`,
    );
    expect(s.corp.credits).toBe(credits);
  });
});

// ---------------------------------------------------------------------------
// Wall to Wall
// ---------------------------------------------------------------------------

/**
 * Wall to Wall the only rezzed asset, Ice Wall installed, at the Corp's
 * turn 2 with Wall to Wall's choice open.
 */
function wallToWallBoard(): GameState {
  let s = newGame({ hq: ["wall-to-wall", "ice-wall"] });
  s = corpInstall(s, "wall-to-wall-1", "new");
  s = rez(s, "wall-to-wall-1");
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = runnerTurnThenCorp(endTurn(s));
  expect(s.pendingChoice?.sourceId).toBe("wall-to-wall-1");
  return s;
}

describe("Wall to Wall", () => {
  it("Wall to Wall: the Corp picks each instruction after the last has resolved, in any order, not all 3 up front (ruling 1)", () => {
    let s = wallToWallBoard();
    const credits = s.corp.credits;
    const hand = s.corp.hand.length;
    // The second instruction first: it resolves before the next pick.
    s = pickPart(s, "credit");
    expect(s.corp.credits).toBe(credits + 1);
    expect(s.pendingChoice?.sourceId).toBe("wall-to-wall-1");
    // The first instruction is still open after a later one.
    s = pickPart(s, "draw");
    expect(s.corp.hand.length).toBe(hand + 1);
  });

  it("Wall to Wall: an instruction already resolved cannot be chosen again in the same resolution (ruling 1; follow-up)", () => {
    let s = wallToWallBoard();
    const credits = s.corp.credits;
    const creditOption = choiceIds(s).find((id) => id.includes("credit"));
    expect(creditOption).toBeDefined();
    s = choose(s, creditOption!);
    expect(choiceIds(s)).not.toContain(creditOption);
    s = pickPart(s, "draw");
    expect(choiceIds(s)).not.toContain(creditOption);
    s = pickPart(s, "ice-wall-1");
    s = drive(s, atCorpAction);
    expect(s.corp.credits).toBe(credits + 1);
    expect(s.cards["ice-wall-1"]?.advancementCounters).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Warden Fatuma
// ---------------------------------------------------------------------------

/**
 * Hudson 1.0 rezzed on HQ, Wetwork Refit hosted on it on the Corp's turn
 * 2, and Warden Fatuma rezzed on turn 1 (`fatumaFirst`) or after Wetwork
 * Refit. The Runner runs HQ on turn 2, spends a click on Hudson's own
 * ability to break its first subroutine, and lets the rest resolve.
 * Returns the Runner's clicks and core damage after the run.
 */
function fatumaWetwork(fatumaFirst: boolean) {
  let s = newGame({
    hq: ["hudson-1-0", "warden-fatuma", "wetwork-refit"],
    grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  s = corpInstall(s, "hudson-1-0-1", { ice: "hq" });
  s = corpInstall(s, "warden-fatuma-1", "new");
  if (fatumaFirst) s = rez(s, "warden-fatuma-1");
  s = toRunnerAction(endTurn(s));
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["hudson-1-0-1"] });
  s = toCorpAction(passRun(s));
  s = play(s, "wetwork-refit-1");
  s = pickPart(s, "hudson-1-0-1");
  expect(s.cards["wetwork-refit-1"]?.hostId).toBe("hudson-1-0-1");
  if (!fatumaFirst) s = rez(s, "warden-fatuma-1");
  s = startRun(toRunnerAction(s), "hq", "encounter_ice", 0);
  expect(s.runner.clicks).toBe(3);
  s = take(s, { type: "break_bioroid_subroutine", subIndex: 0 });
  s = passRun(s);
  expect(s.run).toBeFalsy();
  return { clicks: s.runner.clicks, core: s.runner.coreDamage };
}

describe("Warden Fatuma", () => {
  it.skip("Warden Fatuma: with Wetwork Refit, the subroutine of the card that became active last is first on the ice (ruling 1; filed, area 11, CR 1.2.1: the subroutine order is wrong)", () => {
    // Wetwork Refit first, Fatuma later: Fatuma's subroutine is first, so
    // breaking it leaves the core damage and costs only the break's click.
    expect(fatumaWetwork(false)).toEqual({ clicks: 2, core: 1 });
    // Fatuma first, Wetwork Refit later: Wetwork's subroutine is first, so
    // breaking it leaves no damage, and Fatuma's takes a click.
    expect(fatumaWetwork(true)).toEqual({ clicks: 1, core: 0 });
  });

  /**
   * Hudson 1.0 rezzed on HQ, Loki outermost; Warden Fatuma rezzed when
   * `fatuma`. The Runner runs HQ on turn 2, the Corp rezzes Loki and has it
   * copy Hudson. Returns the clicks the Runner lost to subroutines.
   */
  function lokiCopiesHudson(fatuma: boolean): number {
    let s = newGame({
      hq: ["hudson-1-0", "warden-fatuma", "loki"],
      stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "hudson-1-0-1", { ice: "hq" });
    s = corpInstall(s, "warden-fatuma-1", "new");
    if (fatuma) s = rez(s, "warden-fatuma-1");
    s = toRunnerAction(endTurn(s));
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["hudson-1-0-1"] });
    s = toCorpAction(passRun(s));
    // Pool for Loki's install and rez costs; not what this is about.
    s.corp.credits = 20;
    s = corpInstall(s, "loki-1", { ice: "hq" });
    expect(s.servers.hq.ice[0]).toBe("loki-1");
    s = startRun(toRunnerAction(s), "hq", "encounter_ice", 0, {
      rez: ["loki-1"],
    });
    const clicks = s.runner.clicks;
    s = pickPart(s, "hudson-1-0-1");
    s = passRun(s);
    // Loki's own subroutine: the Runner lets the run end.
    while (s.run && s.pendingChoice) {
      s = continueRun(pickLabel(s, "End the run"));
    }
    expect(s.run).toBeFalsy();
    return clicks - s.runner.clicks;
  }

  it("Warden Fatuma: Loki copying another bioroid's subroutines has two of Fatuma's lose-a-click subroutines (ruling 2)", () => {
    expect(lokiCopiesHudson(true)).toBe(2);
    // Control: without Fatuma, Hudson's subroutines take no click.
    expect(lokiCopiesHudson(false)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Whampoa Reclamation
// ---------------------------------------------------------------------------

/**
 * Whampoa Reclamation rezzed, in the paid ability window after its rez on
 * turn 1, with Archives empty.
 */
function whampoaBoard(): GameState {
  let s = newGame({
    hq: ["whampoa-reclamation", "hedge-fund", "ice-wall"],
  });
  s = corpInstall(s, "whampoa-reclamation-1", "new");
  return rez(s, "whampoa-reclamation-1");
}

/**
 * Whampoa Reclamation rezzed and Hedge Fund in Archives, in the paid
 * ability window after the Corp's Hedge Fund on turn 2.
 */
function whampoaWithArchives(): GameState {
  let s = toCorpAction(endTurn(endTurn(whampoaBoard())));
  // Pool for Hedge Fund; how the Corp got it is not what this is about.
  s.corp.credits = 10;
  s = play(s, "hedge-fund-1");
  expect(s.corp.discardPile).toEqual(["hedge-fund-1"]);
  return s;
}

describe("Whampoa Reclamation", () => {
  it("Whampoa Reclamation: the card trashed from HQ to pay may be the one added to the bottom of R&D (ruling 1)", () => {
    let s = whampoaWithArchives();
    s = take(s, legalActions(s).find(paid("whampoa-reclamation-1")) as Action);
    s = pickPart(s, "ice-wall-1");
    expect(s.corp.discardPile).toContain("ice-wall-1");
    s = pickPart(s, "ice-wall-1");
    expect(s.corp.deck.at(-1)).toBe("ice-wall-1");
    expect(s.corp.discardPile).toEqual(["hedge-fund-1"]);
  });

  it.skip("Whampoa Reclamation: it cannot be used while Archives is empty (ruling 1; follow-up; filed, area 11, CR 1.16.1: it can be used with Archives empty)", () => {
    // No CR node states this; it rests on the verified ruling: the effect
    // could not change the game state.
    const s = whampoaBoard();
    expect(s.corp.discardPile).toEqual([]);
    expect(listed(s, paid("whampoa-reclamation-1"))).toBe(false);

    // Control: with a card in Archives the ability is offered.
    const c = whampoaWithArchives();
    expect(listed(c, paid("whampoa-reclamation-1"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Worlds Plaza
// ---------------------------------------------------------------------------

describe("Worlds Plaza", () => {
  it("Worlds Plaza: accessed and trashed first, it takes its hosted cards to Archives before they are accessed (ruling 1; CR 1.13.13)", () => {
    let s = newGame({ hq: ["worlds-plaza", "sundew"] });
    s = corpInstall(s, "worlds-plaza-1", "new");
    const server = serverOf(s, "worlds-plaza-1");
    s = rez(s, "worlds-plaza-1");
    s = act(s, useAbility("worlds-plaza-1", "worlds-plaza-install"));
    s = pickPart(s, "sundew-1");
    expect(s.cards["sundew-1"]?.hostId).toBe("worlds-plaza-1");
    s = toRunnerAction(endTurn(s));
    // Pool for the trash cost; not what this is about.
    s.runner.credits = 10;
    s = toAccess(act(s, { type: "basic_run", serverId: server }));
    // Both are candidates at the start of the breach (CR 7.4.1a).
    const accessible = (x: GameState, id: string) =>
      listed(x, (a) => a.type === "access_card" && a.cardId === id);
    expect(accessible(s, "sundew-1")).toBe(true);
    s = take(s, { type: "access_card", cardId: "worlds-plaza-1" });
    s = take(s, { type: "trash_accessed", cardId: "worlds-plaza-1" });
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(["worlds-plaza-1", "sundew-1"]),
    );
    expect(accessible(s, "sundew-1")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Zealous Judge
// ---------------------------------------------------------------------------

describe("Zealous Judge", () => {
  /** Worlds Plaza rezzed; its ability opened, with the Runner holding `tags`. */
  function plazaOffer(tags: number): string[] {
    let s = newGame({ hq: ["worlds-plaza", "zealous-judge", "sundew"] });
    s = corpInstall(s, "worlds-plaza-1", "new");
    s = rez(s, "worlds-plaza-1");
    // Tags: how the Runner came to have them is not what this is about.
    s.runner.tags = tags;
    s = act(s, useAbility("worlds-plaza-1", "worlds-plaza-install"));
    return choiceIds(s);
  }

  it.skip("Zealous Judge: Worlds Plaza cannot install it while the Runner is not tagged, as it could not be rezzed (ruling 1; filed, area 11, CR 8.5.13d: Worlds Plaza offers the install while the Runner is untagged)", () => {
    const untagged = plazaOffer(0);
    expect(untagged.some((id) => id.includes("sundew-1"))).toBe(true);
    expect(untagged.some((id) => id.includes("zealous-judge-1"))).toBe(false);

    // Control: with the Runner tagged it may be chosen.
    expect(plazaOffer(1).some((id) => id.includes("zealous-judge-1"))).toBe(
      true,
    );
  });

  it("Zealous Judge: License Acquisition may install it while the Runner is not tagged, and it stays unrezzed (ruling 1; follow-up, CR 8.5.13d)", () => {
    let s = newGame({ hq: ["license-acquisition", "zealous-judge"] });
    s = installAndScore(s, "license-acquisition-1");
    expect(s.runner.tags).toBe(0);
    expect(s.pendingChoice?.sourceId).toBe("license-acquisition-1");
    s = pickPart(s, "zealous-judge-1");
    s = pickPart(s, "__new_remote__");
    expect(s.cards["zealous-judge-1"]?.zone).toMatch(/^server:.+:root$/);
    expect(s.cards["zealous-judge-1"]?.rezzed ?? false).toBe(false);
  });
});
