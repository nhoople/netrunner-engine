/**
 * Official rulings on events, TL-rulings-2 batch event-2.
 *
 * Each it() names a card, states the ruling's answer in plain words, and
 * ends with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * A ruling's follow-up question, cut off in our data, is a separate test
 * marked `follow-up`, checked against the answer the card's NetrunnerDB page
 * gives today. Each game is set up by legal moves from `newGame`
 * (tests/helpers/game.ts); a number in a player's pool is set directly only
 * where how it got there does not matter, with a comment.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState, ServerId } from "../../src/index.js";
import { answerBreachOnly } from "../../src/demo/passIdle.js";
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

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
}

function choiceIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

function choose(s: GameState, optionId: string): GameState {
  return take(s, { type: "choose_option", optionId });
}

/** Choose the first option whose id contains `part`. */
function pickPart(s: GameState, part: string): GameState {
  const id = choiceIds(s).find((o) => o.includes(part));
  if (!id) throw new Error(`no option "${part}": ${choiceIds(s).join(", ")}`);
  return choose(s, id);
}

function has(s: GameState, match: (a: Action) => boolean): boolean {
  return legalActions(s).some(match);
}

interface WalkOptions {
  /** Ice the Corp rezzes when the Runner approaches it. */
  rez?: readonly string[];
  /** Stop here. */
  stop?: (s: GameState) => boolean;
  /** Cards accessed on the way are pushed here. */
  accessed?: string[];
}

/**
 * Walk the run in progress passively: every window passed, no jack out,
 * each card offered accessed and each agenda stolen. Stops at `stop`, a
 * choice, or the end of the run.
 */
function walk(s: GameState, options: WalkOptions = {}): GameState {
  for (let i = 0; i < 300; i++) {
    if (s.done) return s;
    s = answerBreachOnly(s);
    if (options.stop?.(s) || s.pendingChoice || !s.run) return s;
    const legal = legalActions(s);
    const of = (t: Action["type"]) => legal.find((a) => a.type === t);
    const rezIce = legal.find(
      (a) => a.type === "rez_ice" && options.rez?.includes(a.cardId),
    );
    const next =
      rezIce ??
      of("access_card") ??
      of("steal_agenda") ??
      of("finish_access") ??
      of("finish_breach") ??
      of("continue_run") ??
      of("pass_window");
    if (!next) return s;
    const r = applyAction(s, next);
    if (!r.ok) throw new Error(`${next.type}: ${r.error}`);
    if (next.type === "access_card") {
      options.accessed?.push(r.accessedCardId ?? next.cardId);
    }
    s = r.state;
  }
  throw new Error(`walk: no end at ${s.timingKey}`);
}

/**
 * Play on passively past turn boundaries: each choice gets `pickFn`'s
 * option, each click takes a credit, every window is passed. Stops when
 * `until` holds.
 */
function playOn(
  s: GameState,
  pickFn: (s: GameState) => string,
  until: (s: GameState) => boolean,
): GameState {
  for (let i = 0; i < 400; i++) {
    if (until(s) || s.done) return s;
    if (s.pendingChoice) {
      s = choose(s, pickFn(s));
      continue;
    }
    s = answerBreachOnly(s);
    if (until(s)) return s;
    const legal = legalActions(s);
    const of = (t: Action["type"]) => legal.find((a) => a.type === t);
    const next =
      of("basic_gain_credit") ??
      of("discard_to_hand_size") ??
      of("access_card") ??
      of("steal_agenda") ??
      of("finish_access") ??
      of("finish_breach") ??
      of("continue_run") ??
      of("pass_window");
    if (!next) return s;
    s = take(s, next);
  }
  throw new Error(`playOn: no end at ${s.timingKey}`);
}

/** The Corp's agenda points, as the Corp's seat sees them. */
const corpPoints = (s: GameState) => getPublicView(s, "corp").self.scorePoints;

/** The Runner may break a subroutine of `iceId`'s with `breakerId` now. */
const canBreakWith = (s: GameState, breakerId: string) =>
  has(s, (a) => a.type === "break_subroutine" && a.breakerId === breakerId);

// ---------------------------------------------------------------------------
// Peace in Our Time
// ---------------------------------------------------------------------------

describe("Peace in Our Time", () => {
  it("Peace in Our Time: a run made at the start of the turn, before any click is spent, does not stop the Runner playing it with their first click (ruling 1; CR 1.11.4)", () => {
    let s = newGame({
      grip: ["out-of-the-ashes", "peace-in-our-time"],
      stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(s);
    s = act(s, {
      type: "play_event",
      cardId: "out-of-the-ashes-1",
      serverId: "archives",
    });
    s = walk(s);
    expect(s.runner.discardPile).toContain("out-of-the-ashes-1");
    s = toCorpAction(endTurn(s));
    // The Corp scores nothing this turn. When the Runner's turn begins,
    // Out of the Ashes is removed from the heap to make a run on Archives.
    let ran = false;
    s = playOn(
      s,
      (x) => {
        const ids = choiceIds(x);
        const yes =
          ids.find((id) => /archives/.test(id)) ??
          ids.find((id) => /accept|yes|use|run/.test(id));
        if (yes) ran = true;
        return yes ?? ids[0]!;
      },
      (x) =>
        x.activeSide === "runner" &&
        x.timingKey === "runner.takeAction" &&
        !x.run &&
        !x.pendingChoice,
    );
    expect(ran).toBe(true);
    expect(s.runner.discardPile).not.toContain("out-of-the-ashes-1");
    expect(s.runner.clicks).toBe(4);
    const credits = s.runner.credits;
    s = take(s, { type: "play_event", cardId: "peace-in-our-time-1" });
    expect(s.runner.credits).toBe(credits - 1 + 10);
  });
});

/** Walk the run to its end, taking the first option of each choice. */
function walkOut(s: GameState, options: WalkOptions = {}): GameState {
  for (let i = 0; i < 30; i++) {
    s = walk(s, options);
    if (!s.pendingChoice) return s;
    s = choose(s, choiceIds(s)[0]!);
  }
  throw new Error(`walkOut: no end at ${s.timingKey}`);
}

/**
 * Play the Runner's Political Graffiti on Archives and host it on the
 * Corp's one scored agenda.
 */
function graffiti(s: GameState): GameState {
  s = toRunnerAction(s);
  s = act(s, {
    type: "play_event",
    cardId: "political-graffiti-1",
    serverId: "archives",
  });
  return walkOut(s);
}

// ---------------------------------------------------------------------------
// Political Graffiti
// ---------------------------------------------------------------------------

describe("Political Graffiti", () => {
  it("Political Graffiti: hosted on AstroScript Pilot Program, the agenda is worth 1 agenda point (ruling 1)", () => {
    let s = newGame({
      hq: ["astroscript-pilot-program"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["political-graffiti"],
    });
    s.corp.credits = 10; // pool for the advances
    s = installAndScore(s, "astroscript-pilot-program-1");
    // Haas-Bioroid: Precision Design's offer when scoring: declined.
    s = act(s, { type: "choose_option", optionId: "decline" });
    expect(corpPoints(s)).toBe(2);
    s = graffiti(s);
    expect(s.cards["political-graffiti-1"]!.zone).toBe(
      "hosted:astroscript-pilot-program-1",
    );
    expect(corpPoints(s)).toBe(1);
  });

  it("Political Graffiti: hosted on Project Beale with 1 agenda counter, the agenda is worth 2 agenda points (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["project-beale"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["political-graffiti"],
    });
    s.corp.credits = 10; // pool for the advances
    s = corpInstall(s, "project-beale-1", "new");
    s = advance(s, "project-beale-1");
    s = advance(s, "project-beale-1");
    s = toCorpAction(endTurn(s));
    s = advance(s, "project-beale-1");
    s = advance(s, "project-beale-1");
    s = advance(s, "project-beale-1");
    // 5 advancement counters: 2 past 3, so 1 agenda counter when scored.
    expect(s.cards["project-beale-1"]!.advancementCounters).toBe(5);
    s = score(s, "project-beale-1");
    s = act(s, { type: "choose_option", optionId: "decline" });
    expect(corpPoints(s)).toBe(3);
    s = graffiti(s);
    expect(s.cards["political-graffiti-1"]!.zone).toBe(
      "hosted:project-beale-1",
    );
    expect(corpPoints(s)).toBe(2);
  });
});

/** At the Runner's next action of their own turn, no run, no choice open. */
const atRunnerTakeAction = (x: GameState) =>
  x.activeSide === "runner" &&
  x.timingKey === "runner.takeAction" &&
  !x.run &&
  !x.pendingChoice;

// ---------------------------------------------------------------------------
// Populist Rally
// ---------------------------------------------------------------------------

describe("Populist Rally", () => {
  /**
   * The Runner installs Wyldside (a seedy card) and Joshua B. on turn 1.
   * On turn 2 Joshua B.'s extra click makes up for Wyldside's lost one: 4
   * clicks, enough to play 3 Populist Rally and try a fourth. Four copies is
   * past the deck limit, a deckbuilding rule, not one the play checks.
   */
  function turnTwo(): GameState {
    let s = newGame({
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      grip: [
        "wyldside",
        "joshua-b",
        "populist-rally",
        "populist-rally",
        "populist-rally",
        "populist-rally",
      ],
    });
    s = toRunnerAction(s);
    s = runnerInstall(s, "wyldside-1");
    s = runnerInstall(s, "joshua-b-1");
    s = toCorpAction(endTurn(s));
    s = playOn(
      s,
      (x) =>
        choiceIds(x).includes("gain-click") ? "gain-click" : choiceIds(x)[0]!,
      atRunnerTakeAction,
    );
    expect(s.runner.clicks).toBe(4);
    s.runner.credits = 10; // pool for four plays at 2 each
    return s;
  }

  const canRally = (s: GameState, n: number) =>
    has(
      s,
      (a) => a.type === "play_event" && a.cardId === `populist-rally-${n}`,
    );

  it("Populist Rally: it can be played when the Corp already has 0 clicks to spend on their next turn (ruling 1; outdated, docs/cr-removed-rules.md: CR version 25.04 removed the rule it rests on)", () => {
    let s = turnTwo();
    for (const n of [1, 2, 3]) s = play(s, `populist-rally-${n}`);
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(1);
    expect(canRally(s, 4)).toBe(true);
    expect(
      applyAction(s, { type: "play_event", cardId: "populist-rally-4" }).ok,
    ).toBe(true);
  });

  it("Populist Rally: it can be played while the Corp still has a click to lose on their next turn (ruling 1; control)", () => {
    let s = turnTwo();
    for (const n of [1, 2]) s = play(s, `populist-rally-${n}`);
    s = toRunnerAction(s);
    expect(canRally(s, 3)).toBe(true);
    s = play(s, "populist-rally-3");
    // The Corp's next turn begins with no clicks.
    s = playOn(
      s,
      (x) => choiceIds(x)[0]!,
      (x) => x.activeSide === "corp" && x.timingKey === "corp.drawPaw",
    );
    expect(s.corp.clicks).toBe(0);
  });
});

/** The run is at an encounter with ice. */
const encountering = (x: GameState) => x.run?.phase === "encounter_ice";

/** The Runner's paid ability on `cardId`, as `legalActions` lists it. */
function paid(s: GameState, cardId: string): Action {
  const a = legalActions(s).find(
    (x) => x.type === "use_paid_ability" && x.cardId === cardId,
  );
  if (!a) throw new Error(`no paid ability on ${cardId} at ${s.timingKey}`);
  return a;
}

// ---------------------------------------------------------------------------
// Pushing the Envelope
// ---------------------------------------------------------------------------

describe("Pushing the Envelope", () => {
  /**
   * Wall of Static (barrier, strength 3) protects HQ. The Runner installs
   * Corroder (strength 2) and `other`, leaving Marjanah and Pushing the
   * Envelope in the grip.
   */
  function board(other: string, stack: string[] = []): GameState {
    let s = newGame({
      hq: ["wall-of-static"],
      grip: ["corroder", other, "pushing-the-envelope"],
      stack,
    });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 15; // pool for the installs and the event
    s = runnerInstall(s, "corroder-1");
    s = runnerInstall(s, `${other}-1`);
    return toRunnerAction(s);
  }

  it("Pushing the Envelope: Corroder at strength 2 cannot break Wall of Static's subroutine in a plain run (control)", () => {
    let s = board("sports-hopper");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, { rez: ["wall-of-static-1"], stop: encountering });
    expect(encountering(s)).toBe(true);
    expect(canBreakWith(s, "corroder-1")).toBe(false);
  });

  it("Pushing the Envelope: drawing up to 3 or more cards during the run does not take away the +2 strength, fixed when the event was played (ruling 1)", () => {
    let s = board("sports-hopper", [
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
    ]);
    s = act(s, {
      type: "play_event",
      cardId: "pushing-the-envelope-1",
      serverId: "hq",
    });
    expect(s.runner.hand.length).toBe(1);
    s = walk(s, { rez: ["wall-of-static-1"], stop: encountering });
    expect(encountering(s)).toBe(true);
    expect(canBreakWith(s, "corroder-1")).toBe(true);
    // Sports Hopper: trash it to draw 3 cards.
    s = take(s, paid(s, "sports-hopper-1"));
    s = walk(s, { stop: (x) => x.runner.hand.length >= 4 || !x.run });
    expect(s.runner.hand.length).toBe(4);
    expect(encountering(s)).toBe(true);
    expect(canBreakWith(s, "corroder-1")).toBe(true);
  });

  it("Pushing the Envelope: an icebreaker installed during the run does not get the +2 strength (ruling 1; follow-up)", () => {
    let s = board("self-modifying-code", ["corroder"]);
    s = act(s, {
      type: "play_event",
      cardId: "pushing-the-envelope-1",
      serverId: "hq",
    });
    s = walk(s, { rez: ["wall-of-static-1"], stop: encountering });
    expect(encountering(s)).toBe(true);
    // Self-modifying Code: search the stack for the second Corroder and install it.
    s = take(s, paid(s, "self-modifying-code-1"));
    s = choose(s, "stack-install:corroder-2");
    // The offer to trash programs first (CR 8.5.6c): none trashed.
    if (choiceIds(s).includes("choose-cards-done")) {
      s = choose(s, "choose-cards-done");
    }
    s = walk(s, { stop: (x) => x.runner.installed.includes("corroder-2") });
    expect(s.runner.installed).toContain("corroder-2");
    s = walk(s, { stop: encountering });
    expect(encountering(s)).toBe(true);
    expect(canBreakWith(s, "corroder-1")).toBe(true);
    expect(canBreakWith(s, "corroder-2")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Rebirth
// ---------------------------------------------------------------------------

describe("Rebirth", () => {
  it("Rebirth: Apex, Adam and Sunny Lebeau, with no other identity in their factions, can still play it (ruling 1; follow-up; outdated, docs/cr-removed-rules.md: CR version 25.04 removed the rule it seems to rest on)", () => {
    for (const identity of [
      "apex-invasive-predator",
      "sunny-lebeau-security-specialist",
      "adam-compulsive-hacker",
    ]) {
      let s = newGame({ grip: ["rebirth"], runnerIdentity: identity });
      // The Corp clicks for credits; Apex declines its turn-start install.
      s = playOn(
        s,
        (x) =>
          choiceIds(x).includes("decline") ? "decline" : choiceIds(x)[0]!,
        atRunnerTakeAction,
      );
      expect(
        has(s, (a) => a.type === "play_event" && a.cardId === "rebirth-1"),
        identity,
      ).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// Recon
// ---------------------------------------------------------------------------

describe("Recon", () => {
  /**
   * HQ: Wall of Static innermost, Ice Wall outermost. The Corp leaves Ice
   * Wall unrezzed and rezzes Wall of Static as the Runner approaches it.
   */
  function toInnerEncounter(run: Action): GameState {
    let s = newGame({ hq: ["wall-of-static", "ice-wall"], grip: ["recon"] });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = act(s, run);
    s = walk(s, { rez: ["wall-of-static-1"], stop: encountering });
    expect(s.run?.encounter?.iceId).toBe("wall-of-static-1");
    return s;
  }

  it("Recon: the Runner may jack out at the first encounter even when it is with the inner ice, the outer ice having been left unrezzed (ruling 2)", () => {
    const s = toInnerEncounter({
      type: "play_event",
      cardId: "recon-1",
      serverId: "hq",
    });
    // The engine offers the jack out as a choice when the encounter begins.
    expect(choiceIds(s)).toContain("jack_out");
    const after = choose(s, "jack_out");
    expect(after.run).toBeNull();
    expect(after.runner.discardPile).toContain("recon-1");
  });

  it("Recon: without Recon the Runner cannot jack out during that encounter (ruling 2; control)", () => {
    const s = toInnerEncounter({ type: "basic_run", serverId: "hq" });
    expect(choiceIds(s)).not.toContain("jack_out");
    expect(has(s, (a) => a.type === "jack_out")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Rejig
// ---------------------------------------------------------------------------

describe("Rejig", () => {
  it.skip("Rejig: bouncing Astrolabe with programs filling the memory limit makes the Runner trash programs down to the lower limit, and Rejig then goes on to install the other console (ruling 1; filed, area 11, CR 3.9.3c: Rejig does not go on to install after the trash)", () => {
    let s = newGame({
      rd: ["hedge-fund", "hedge-fund", "hedge-fund"],
      grip: [
        "astrolabe",
        "self-modifying-code",
        "corroder",
        "corroder",
        "rejig",
        "desperado",
      ],
    });
    s = toRunnerAction(s);
    s.runner.credits = 20; // pool for the installs
    for (const c of [
      "astrolabe-1",
      "self-modifying-code-1",
      "corroder-1",
      "runner-program-1",
    ]) {
      s = runnerInstall(s, c);
    }
    s = toRunnerAction(toCorpAction(endTurn(s)));
    s = runnerInstall(s, "corroder-2");
    s = toRunnerAction(s);
    // 2 + 1 + 1 + 1 MU of programs: Astrolabe's +1 fills the limit of 5.
    const programs = [
      "self-modifying-code-1",
      "corroder-1",
      "runner-program-1",
      "corroder-2",
    ];
    s = act(s, { type: "play_event", cardId: "rejig-1" });
    s = pickPart(s, "astrolabe-1");
    expect(s.runner.hand).toContain("astrolabe-1");
    // Down to 4 MU: the Runner trashes Self-modifying Code (2 MU).
    s = pickPart(s, "self-modifying-code-1");
    expect(s.runner.discardPile).toContain("self-modifying-code-1");
    expect(programs.filter((p) => s.runner.installed.includes(p)).length).toBe(
      3,
    );
    // Rejig goes on: Desperado is installed from the grip.
    const credits = s.runner.credits;
    expect(choiceIds(s)).toContain("install-desperado-1");
    s = choose(s, "install-desperado-1");
    expect(s.runner.installed).toContain("desperado-1");
    expect(s.runner.credits).toBe(credits - (3 - 1));
  });

  it("Rejig: the discount is the install cost of the card added to the grip, so Desperado (3) costs 2 after bouncing Astrolabe (1) (ruling 1; follow-up)", () => {
    let s = newGame({ grip: ["astrolabe", "rejig", "desperado"] });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the installs
    s = runnerInstall(s, "astrolabe-1");
    s = toRunnerAction(s);
    const credits = s.runner.credits;
    // Astrolabe is the only installed card that can be added to the grip.
    s = act(s, { type: "play_event", cardId: "rejig-1" });
    expect(s.runner.hand).toContain("astrolabe-1");
    s = pickPart(s, "install-desperado-1");
    expect(s.runner.installed).toContain("desperado-1");
    expect(s.runner.credits).toBe(credits - (3 - 1));
  });
});

/**
 * Walk the run on to the breach, making each choice that is not Rip
 * Deal's with `other`, and return at Rip Deal's offer (or the run's end).
 */
function toRipDealOffer(
  s: GameState,
  other: (s: GameState) => string = (x) => choiceIds(x)[0]!,
): GameState {
  for (let i = 0; i < 10; i++) {
    s = walk(s);
    if (!s.pendingChoice) return s;
    if (choiceIds(s).some((id) => id.startsWith("decl:rip"))) return s;
    s = choose(s, other(s));
  }
  return s;
}

// ---------------------------------------------------------------------------
// Rip Deal
// ---------------------------------------------------------------------------

describe("Rip Deal", () => {
  it("Rip Deal: cards in the root of HQ are still accessed but do not add to the number of heap cards added to the grip (ruling 1)", () => {
    let s = newGame({
      hq: ["akitaro-watanabe", "hedge-fund"],
      grip: ["rip-deal", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "akitaro-watanabe-1", { root: "hq" });
    s = toRunnerAction(s);
    // Two events played put two cards in the heap.
    s = play(s, "sure-gamble-1");
    s = play(s, "sure-gamble-2");
    s = toRunnerAction(s);
    const grip = s.runner.hand.length;
    s = act(s, {
      type: "play_event",
      cardId: "rip-deal-1",
      serverId: "hq",
    });
    s = toRipDealOffer(s, (x) =>
      choiceIds(x).includes("breach") ? "breach" : choiceIds(x)[0]!,
    );
    // 1 card from HQ may be accessed: Rip Deal offers 1, not 2.
    expect(choiceIds(s).filter((id) => id.startsWith("decl:rip"))).toEqual([
      "decl:rip:rip-deal-1:1",
    ]);
    s = choose(s, "decl:rip:rip-deal-1:1");
    const accessed: string[] = [];
    s = walkOut(s, { accessed });
    expect(s.run).toBeNull();
    expect(accessed).toEqual(["akitaro-watanabe-1"]);
    // Rip Deal left the grip; 1 Sure Gamble came back from the heap.
    expect(s.runner.hand.length).toBe(grip - 1 + 1);
    expect(
      s.runner.discardPile.filter((c) => c.startsWith("sure-gamble")).length,
    ).toBe(1);
  });

  it.skip("Rip Deal: with fewer cards in the heap than it adds, it cannot be used (ruling 1; follow-up; outdated in that part; filed, area 11, CR 1.16.11a, 1.16.1: a cost must be paid in full, but the engine adds what the heap has)", () => {
    let s = newGame({
      hq: ["hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["hq-interface", "rip-deal", "sure-gamble"],
    });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for HQ Interface and the events
    s = runnerInstall(s, "hq-interface-1");
    s = play(s, "sure-gamble-1");
    expect(s.runner.discardPile).toEqual(["sure-gamble-1"]);
    s = act(s, {
      type: "play_event",
      cardId: "rip-deal-1",
      serverId: "hq",
    });
    // The Runner may access 2 cards in HQ, and the heap has only 1 to add.
    const offers: string[] = [];
    const accessed: string[] = [];
    for (let i = 0; i < 20 && s.run; i++) {
      s = walk(s);
      if (!s.pendingChoice) break;
      const ids = choiceIds(s);
      offers.push(...ids.filter((id) => /^decl:rip:.*:[1-9]/.test(id)));
      if (ids.includes("breach")) s = choose(s, "breach");
      else s = walkOut(s, { accessed });
    }
    expect(offers).toEqual([]);
    // The breach goes on as usual, and the heap keeps its card.
    expect(accessed.length).toBe(2);
    expect(s.runner.discardPile).toContain("sure-gamble-1");
  });

  it.skip("Rip Deal: Nerve Agent gets its counter for the successful run before the Runner decides on Rip Deal, so it counts toward the cards added (ruling 1; follow-up; filed, area 11, CR 1.2.1: blocked by the Nerve Agent and Medium row)", () => {
    let s = newGame({
      hq: ["hedge-fund", "hedge-fund", "hedge-fund"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      grip: [
        "nerve-agent",
        "account-siphon",
        "rip-deal",
        "sure-gamble",
        "sure-gamble",
      ],
    });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for Nerve Agent and the events
    s = runnerInstall(s, "nerve-agent-1");
    s = play(s, "sure-gamble-1");
    s = play(s, "sure-gamble-2");
    // Account Siphon's successful HQ run gives Nerve Agent its first counter;
    // the Runner takes the siphon, so HQ is not breached.
    s = act(s, {
      type: "play_event",
      cardId: "account-siphon-1",
      serverId: "hq",
    });
    s = walk(s);
    s = pickPart(s, "siphon:");
    s = walkOut(s);
    expect(s.cards["nerve-agent-1"]!.virusCounters).toBe(1);
    s = toRunnerAction(toCorpAction(endTurn(s)));
    expect(s.runner.discardPile.length).toBe(3);
    const grip = s.runner.hand.length;
    s = act(s, {
      type: "play_event",
      cardId: "rip-deal-1",
      serverId: "hq",
    });
    // Nerve Agent now has 2 counters: the Runner accesses 1 additional card.
    s = toRipDealOffer(s, (x) => {
      const ids = choiceIds(x);
      return ids.includes("medium-bonus:1")
        ? "medium-bonus:1"
        : ids.includes("breach")
          ? "breach"
          : ids[0]!;
    });
    expect(choiceIds(s)).toContain("decl:rip:rip-deal-1:2");
    s = choose(s, "decl:rip:rip-deal-1:2");
    s = walkOut(s);
    expect(s.run).toBeNull();
    expect(s.runner.hand.length).toBe(grip - 1 + 2);
  });
});

/**
 * From the Corp's action, take a credit and look through the windows
 * before the Corp's next action: may the Corp rez `cardId` in one?
 */
function corpMayRezAfterAction(s: GameState, cardId: string): boolean {
  s = act(s, { type: "basic_gain_credit" });
  for (let i = 0; i < 20; i++) {
    const legal = legalActions(s);
    if (legal.some((a) => a.type === "rez_asset" && a.cardId === cardId)) {
      return true;
    }
    const pass = legal.find((a) => a.type === "pass_window");
    if (!pass || s.timingKey === "corp.takeAction") return false;
    s = take(s, pass);
  }
  return false;
}

// ---------------------------------------------------------------------------
// Rumor Mill
// ---------------------------------------------------------------------------

describe("Rumor Mill", () => {
  function ibrahim(withRumorMill: boolean): GameState {
    let s = newGame({
      hq: ["ibrahim-salem"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["rumor-mill"],
    });
    s = corpInstall(s, "ibrahim-salem-1", "new");
    s = toRunnerAction(s);
    if (withRumorMill) s = play(s, "rumor-mill-1");
    s = toCorpAction(endTurn(s));
    expect(s.corp.scoreArea).toEqual([]);
    return s;
  }

  it.skip("Rumor Mill: while it is active the Corp may rez Ibrahim Salem without forfeiting an agenda (ruling 1; filed, area 11, CR 1.2.1: Ibrahim Salem cannot be rezzed without an agenda to forfeit)", () => {
    const s = ibrahim(true);
    expect(corpMayRezAfterAction(s, "ibrahim-salem-1")).toBe(true);
  });

  it("Rumor Mill: without it the Corp, with no agenda to forfeit, cannot rez Ibrahim Salem (ruling 1; control)", () => {
    const s = ibrahim(false);
    expect(corpMayRezAfterAction(s, "ibrahim-salem-1")).toBe(false);
  });

  function haas(withRumorMill: boolean): GameState {
    let s = newGame({
      rd: ["hedge-fund", "director-haas", "hedge-fund", "hedge-fund"],
      grip: ["rumor-mill"],
    });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the trash cost of 5
    if (withRumorMill) s = play(s, "rumor-mill-1");
    expect(s.corp.deck[0]).toBe("director-haas-1");
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = walk(s, {
      stop: (x) =>
        has(
          x,
          (a) => a.type === "trash_accessed" && a.cardId === "director-haas-1",
        ),
    });
    s = take(s, { type: "trash_accessed", cardId: "director-haas-1" });
    return walkOut(s);
  }

  it.skip("Rumor Mill: while it is active, Director Haas trashed on access from R&D goes to Archives, not the Runner's score area (ruling 1; follow-up; filed, area 11, CR 1.2.1: Director Haas goes to the score area)", () => {
    const s = haas(true);
    expect(s.run).toBeNull();
    expect(s.runner.scoreArea).not.toContain("director-haas-1");
    expect(s.corp.discardPile).toContain("director-haas-1");
    expect(getPublicView(s, "runner").self.scorePoints).toBe(0);
  });

  it("Rumor Mill: without it, Director Haas trashed on access from R&D is added to the Runner's score area (ruling 1; control)", () => {
    const s = haas(false);
    expect(s.runner.scoreArea).toContain("director-haas-1");
    expect(getPublicView(s, "runner").self.scorePoints).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Run Amok
// ---------------------------------------------------------------------------

/** The rezzed state of each piece of ice protecting HQ, as the Runner sees it. */
const hqIceRezzed = (s: GameState) =>
  getPublicView(s, "runner")
    .servers.find((x) => x.id === "hq")
    ?.ice.map((i) => i.rezzed);

describe("Run Amok", () => {
  it("Run Amok: as soon as the run ends, the ice rezzed during it is trashed, before the Runner's next action (ruling 1)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["run-amok"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = act(s, { type: "play_event", cardId: "run-amok-1", serverId: "hq" });
    // The Corp rezzes Ice Wall on approach; its subroutine ends the run.
    s = walkOut(s, { rez: ["ice-wall-1"] });
    expect(s.run).toBeNull();
    expect(s.corp.discardPile).toContain("ice-wall-1");
    expect(s.timingKey).not.toBe("corp.takeAction");
  });

  it("Run Amok: ice rezzed on an earlier run is not trashed (ruling 1; control)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["run-amok"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    // A first run, on which the Corp rezzes Ice Wall and it ends the run.
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkOut(s, { rez: ["ice-wall-1"] });
    s = toRunnerAction(s);
    expect(hqIceRezzed(s)).toEqual([true]);
    s = act(s, { type: "play_event", cardId: "run-amok-1", serverId: "hq" });
    s = walkOut(s);
    expect(s.run).toBeNull();
    expect(serverOf(s, "ice-wall-1")).toBe("hq");
  });

  it("Run Amok: ice rezzed during the run and derezzed again before it ends (Cell Portal derezzes itself) can still be trashed (ruling 1; follow-up)", () => {
    let s = newGame({ hq: ["cell-portal"], grip: ["run-amok"] });
    s = corpInstall(s, "cell-portal-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = act(s, { type: "play_event", cardId: "run-amok-1", serverId: "hq" });
    s = walk(s, { rez: ["cell-portal-1"] });
    // Cell Portal's subroutine offers the Runner a jack out: continue.
    s = choose(s, "continue");
    expect(hqIceRezzed(s)).toEqual([false]);
    s = walkOut(s);
    expect(s.run).toBeNull();
    expect(s.corp.discardPile).toContain("cell-portal-1");
  });

  it.skip("Run Amok: ice rezzed during the run and derezzed by Test Ground before it ends can still be trashed (ruling 1; follow-up; filed, area 10, CR 1.2.1: blocked by the Test Ground row: its trash ability does not derez)", () => {
    let s = newGame({ hq: ["test-ground", "ice-wall"], grip: ["run-amok"] });
    s = corpInstall(s, "test-ground-1", "new");
    s = rez(s, "test-ground-1");
    s = advance(s, "test-ground-1");
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = act(s, { type: "play_event", cardId: "run-amok-1", serverId: "hq" });
    s = walk(s, {
      rez: ["ice-wall-1"],
      stop: (x) => hqIceRezzed(x)?.[0] === true,
    });
    // Test Ground has 1 advancement token: it derezzes Ice Wall.
    s = take(s, {
      type: "use_paid_ability",
      cardId: "test-ground-1",
      abilityId: "test-ground-derez",
    });
    if (choiceIds(s).some((id) => id.includes("ice-wall-1"))) {
      s = pickPart(s, "ice-wall-1");
    }
    expect(hqIceRezzed(s)).toEqual([false]);
    s = walkOut(s);
    expect(s.run).toBeNull();
    expect(s.corp.discardPile).toContain("ice-wall-1");
  });
});

// ---------------------------------------------------------------------------
// Scavenge
// ---------------------------------------------------------------------------

describe("Scavenge", () => {
  /** Turn 1: install Marjanah, Devadatta Drone, Corroder and Gordian Blade (4 MU). */
  function rig(): GameState {
    let s = newGame({
      grip: [
        "devadatta-drone",
        "corroder",
        "gordian-blade",
        "scavenge",
        "self-modifying-code",
      ],
    });
    s = toRunnerAction(s);
    s.runner.credits = 20; // pool for the installs
    for (const c of [
      "runner-program-1",
      "devadatta-drone-1",
      "corroder-1",
      "gordian-blade-1",
    ]) {
      s = runnerInstall(s, c);
    }
    s = toRunnerAction(toCorpAction(endTurn(s)));
    s = act(s, { type: "play_event", cardId: "scavenge-1" });
    return s;
  }

  it("Scavenge: the program trashed to play it can be reinstalled from the heap, and Devadatta Drone's when-installed ability places its 2 power counters again (ruling 3)", () => {
    let s = rig();
    const credits = s.runner.credits;
    s = choose(s, "trash-own-program:devadatta-drone-1");
    expect(choiceIds(s)).toContain("scavenge-heap:devadatta-drone-1");
    s = choose(s, "scavenge-heap:devadatta-drone-1");
    // Installing a program may first trash others (CR 8.5.6c): trash none.
    while (choiceIds(s).includes("choose-cards-done")) {
      s = choose(s, "choose-cards-done");
    }
    expect(s.cards["devadatta-drone-1"]!.zone).toBe("runner:installed");
    expect(s.cards["devadatta-drone-1"]!.powerCounters).toBe(2);
    // Install cost 1, paying 1 less (the trashed program's install cost).
    expect(s.runner.credits).toBe(credits);
  });

  // Ruling 2 is no longer on the card's NetrunnerDB page. The answer kept
  // here comes from the CR on its own: "When installing a program, the
  // Runner may first trash any number of programs already installed. They
  // must do so if installing the new program would exceed their memory
  // limit." (CR 8.5.6c; also CR 3.9.3b.)
  it("Scavenge: as part of the install, the Runner trashes installed programs to make room for the program it installs (ruling 2; CR 8.5.6c)", () => {
    let s = rig();
    s = choose(s, "trash-own-program:corroder-1");
    s = choose(s, "scavenge-grip:self-modifying-code-1");
    // 3 MU in use; Self-modifying Code needs 2 of the 4: 1 more must go.
    expect(choiceIds(s)).toContain("choose-card:gordian-blade-1");
    expect(choiceIds(s)).not.toContain("choose-cards-done");
    s = choose(s, "choose-card:gordian-blade-1");
    while (choiceIds(s).includes("choose-cards-done")) {
      s = choose(s, "choose-cards-done");
    }
    expect(s.cards["self-modifying-code-1"]!.zone).toBe("runner:installed");
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining(["corroder-1", "gordian-blade-1"]),
    );
    expect(s.cards["runner-program-1"]!.zone).toBe("runner:installed");
    expect(s.cards["devadatta-drone-1"]!.zone).toBe("runner:installed");
  });
});

// ---------------------------------------------------------------------------
// Spear Phishing
// ---------------------------------------------------------------------------

describe("Spear Phishing", () => {
  /**
   * The Twins rezzed in a remote behind an Ice Wall, with a second Ice Wall
   * in HQ; the Runner runs the remote with `run`.
   */
  function twins(run: (s: GameState, server: ServerId) => GameState): {
    s: GameState;
    accessed: string[];
  } {
    let s = newGame({
      hq: ["the-twins", "ice-wall", "ice-wall"],
      grip: ["spear-phishing"],
    });
    s = corpInstall(s, "the-twins-1", "new");
    const server = serverOf(s, "the-twins-1")!;
    s = corpInstall(s, "ice-wall-1", { ice: server });
    s = rez(s, "the-twins-1");
    s = toRunnerAction(s);
    s = run(s, server);
    const accessed: string[] = [];
    let twinsUsed = false;
    for (let i = 0; i < 10; i++) {
      s = walk(s, { rez: ["ice-wall-1"], accessed });
      if (!s.pendingChoice) break;
      const ids = choiceIds(s);
      // The Corp uses The Twins once, trashing the Ice Wall from HQ.
      if (ids.includes("twins:ice-wall-2")) {
        s = choose(s, "twins:ice-wall-2");
        twinsUsed = true;
      } else if (ids.includes("accept") && ids.includes("decline")) {
        s = choose(s, twinsUsed ? "decline" : "accept");
      } else {
        s = choose(s, ids[0]!);
      }
    }
    return { s, accessed };
  }

  it("Spear Phishing: the innermost ice is bypassed each time it is encountered, including again after The Twins (ruling 1)", () => {
    const { s, accessed } = twins((x, server) =>
      act(x, {
        type: "play_event",
        cardId: "spear-phishing-1",
        serverId: server,
      }),
    );
    expect(s.corp.discardPile).toContain("ice-wall-2");
    expect(s.run).toBeNull();
    // Ice Wall's "End the run." never resolved: the run reached the server.
    expect(accessed).toContain("the-twins-1");
  });

  it("Spear Phishing: without it, the same Ice Wall ends the run (ruling 1; control)", () => {
    const { s, accessed } = twins((x, server) =>
      act(x, { type: "basic_run", serverId: server }),
    );
    expect(s.run).toBeNull();
    expect(accessed).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// SYN Attack
// ---------------------------------------------------------------------------

describe("SYN Attack", () => {
  /** The Runner plays SYN Attack with `hq` dealt to HQ before the Corp's draw. */
  function synAttack(hq: string[]): GameState {
    let s = newGame({
      hq,
      rd: [
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
      ],
      grip: ["syn-attack"],
    });
    s = toRunnerAction(s);
    return act(s, { type: "play_event", cardId: "syn-attack-1" });
  }

  it("SYN Attack: with 1 card in HQ the Corp cannot choose to discard 2 cards and must draw 4 (ruling 1)", () => {
    let s = synAttack([]);
    expect(s.corp.hand).toHaveLength(1);
    expect(choiceIds(s)).toEqual(["draw4"]);
    s = choose(s, "draw4");
    expect(s.corp.hand).toHaveLength(5);
  });

  it("SYN Attack: with 2 cards in HQ the Corp may choose to discard 2 cards (ruling 1; control)", () => {
    const s = synAttack(["hedge-fund"]);
    expect(s.corp.hand).toHaveLength(2);
    expect(choiceIds(s)).toContain("discard2");
  });
});

// ---------------------------------------------------------------------------
// System Seizure
// ---------------------------------------------------------------------------

describe("System Seizure", () => {
  /**
   * Two Wall of Static protect HQ; the Runner installs Corroder and plays
   * System Seizure.
   */
  function seized(): GameState {
    let s = newGame({
      hq: ["wall-of-static", "wall-of-static"],
      grip: ["corroder", "system-seizure"],
    });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = corpInstall(s, "wall-of-static-2", { ice: "hq" });
    s.corp.credits = 20; // pool for rezzing the ice
    s = toRunnerAction(s);
    s.runner.credits = 15; // pool for Corroder and its abilities
    s = runnerInstall(s, "corroder-1");
    s = play(s, "system-seizure-1");
    return s;
  }

  const meets = (iceId: string) => (x: GameState) =>
    x.run?.phase === "encounter_ice" && x.run.encounter?.iceId === iceId;

  const breakFirst = (s: GameState) =>
    take(s, { type: "break_subroutine", breakerId: "corroder-1", subIndex: 0 });

  it("System Seizure: the boost lasts for the rest of the run it was used in, but not into the next run that turn (ruling 1)", () => {
    let s = seized();
    s = act(s, { type: "basic_run", serverId: "hq" });
    const rez = ["wall-of-static-1", "wall-of-static-2"];
    s = walk(s, { rez, stop: meets("wall-of-static-2") });
    expect(canBreakWith(s, "corroder-1")).toBe(false);
    s = take(s, paid(s, "corroder-1"));
    expect(canBreakWith(s, "corroder-1")).toBe(true);
    s = breakFirst(s);
    s = walk(s, { rez, stop: meets("wall-of-static-1") });
    // Still the same run: the boost holds at the next ice.
    expect(canBreakWith(s, "corroder-1")).toBe(true);
    s = breakFirst(s);
    s = walkOut(s);
    expect(s.run).toBeNull();
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, { stop: meets("wall-of-static-2") });
    expect(canBreakWith(s, "corroder-1")).toBe(false);
  });

  it.skip("System Seizure: a boost made outside a run resets at once (ruling 1; follow-up; filed, area 11, CR 3.9.5d: a boost made outside a run does not reset at once)", () => {
    let s = seized();
    // Corroder's "+1 strength." is not an interface ability (CR 3.9.5f), so
    // the Runner may use it in a paid ability window outside an encounter:
    // look through the windows before the Runner's next action.
    const pump = (a: Action) =>
      a.type === "use_paid_ability" && a.cardId === "corroder-1";
    for (let i = 0; i < 5 && !has(s, pump); i++) {
      if (s.timingKey === "runner.takeAction") break;
      s = take(s, { type: "pass_window" });
    }
    expect(has(s, pump)).toBe(true);
    s = take(s, paid(s, "corroder-1"));
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, {
      rez: ["wall-of-static-1", "wall-of-static-2"],
      stop: meets("wall-of-static-2"),
    });
    expect(canBreakWith(s, "corroder-1")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The Noble Path
// ---------------------------------------------------------------------------

describe("The Noble Path", () => {
  it("The Noble Path: it can be played when it is the only card in the grip (ruling 1)", () => {
    let s = newGame({ grip: ["the-noble-path"] });
    s = toRunnerAction(s);
    s = runnerInstall(s, "runner-program-1");
    s = toRunnerAction(s);
    expect(s.runner.hand).toEqual(["the-noble-path-1"]);
    expect(
      has(s, (a) => a.type === "play_event" && a.cardId === "the-noble-path-1"),
    ).toBe(true);
    s = act(s, {
      type: "play_event",
      cardId: "the-noble-path-1",
      serverId: "archives",
    });
    expect(s.run).not.toBeNull();
  });

  /**
   * Dedicated Response Team rezzed in a remote; the Runner, with Sports
   * Hopper installed and `tags` tags, plays The Noble Path on Archives and
   * draws 3 with Sports Hopper during the run.
   */
  function drt(tags: number): GameState {
    let s = newGame({
      hq: ["dedicated-response-team"],
      grip: ["sports-hopper", "the-noble-path"],
      stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "dedicated-response-team-1", "new");
    s = rez(s, "dedicated-response-team-1");
    s = toRunnerAction(s);
    s = runnerInstall(s, "runner-program-1");
    s = runnerInstall(s, "sports-hopper-1");
    s = toRunnerAction(s);
    // How the Runner got tagged is not what this test is about.
    s.runner.tags = tags;
    s = act(s, {
      type: "play_event",
      cardId: "the-noble-path-1",
      serverId: "archives",
    });
    s = walk(s, {
      stop: (x) =>
        has(
          x,
          (a) =>
            a.type === "use_paid_ability" && a.cardId === "sports-hopper-1",
        ),
    });
    s = take(s, paid(s, "sports-hopper-1"));
    expect(s.runner.hand).toHaveLength(3);
    return walkOut(s);
  }

  it("The Noble Path: it does not prevent Dedicated Response Team's meat damage, dealt when the successful run ends (ruling 1; follow-up)", () => {
    const s = drt(1);
    expect(s.run).toBeNull();
    expect(s.runner.hand).toHaveLength(1);
    expect(
      s.runner.discardPile.filter((c) => c.startsWith("sure-gamble")),
    ).toHaveLength(2);
  });

  it("The Noble Path: with the Runner untagged, Dedicated Response Team deals no damage (ruling 1; control)", () => {
    const s = drt(0);
    expect(s.run).toBeNull();
    expect(s.runner.hand).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// The Price of Freedom
// ---------------------------------------------------------------------------

describe("The Price of Freedom", () => {
  /**
   * Project Beale installed in a remote; the Runner installs Professional
   * Contacts and, if `freedom`, plays The Price of Freedom trashing it.
   * Returns at the Corp's next action.
   */
  function nextCorpTurn(freedom: boolean): GameState {
    let s = newGame({
      hq: ["project-beale", "shipment-from-sansan"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["professional-contacts", "the-price-of-freedom"],
    });
    s = corpInstall(s, "project-beale-1", "new");
    s = toRunnerAction(s);
    s = runnerInstall(s, "professional-contacts-1");
    if (freedom) {
      s = act(s, { type: "play_event", cardId: "the-price-of-freedom-1" });
      expect(s.runner.discardPile).toContain("professional-contacts-1");
    }
    return toCorpAction(endTurn(s));
  }

  const advanceBeale = (a: Action) =>
    a.type === "advance" && a.cardId === "project-beale-1";

  it("The Price of Freedom: the Corp cannot take the advance action, but Shipment from SanSan still places advancement tokens (ruling 1)", () => {
    let s = nextCorpTurn(true);
    expect(has(s, advanceBeale)).toBe(false);
    s = act(s, { type: "play_operation", cardId: "shipment-from-sansan-1" });
    s = choose(s, "adv:project-beale-1");
    while (s.pendingChoice) s = choose(s, choiceIds(s)[0]!);
    expect(s.cards["project-beale-1"]!.advancementCounters).toBe(2);
  });

  it("The Price of Freedom: without it, the Corp may take the advance action (ruling 1; control)", () => {
    const s = nextCorpTurn(false);
    expect(has(s, advanceBeale)).toBe(true);
  });
});
