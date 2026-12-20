/**
 * Official rulings on events, TL-rulings-2 batch event-1.
 *
 * Each it() names a card, states the ruling's answer in plain words, and
 * ends with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * These rulings are NetrunnerDB FAQ or release-notes answers, not verified
 * by the NSG rules team; where the source's follow-up question is cut off,
 * the test checks only the answered part and says so. Each game is set up
 * by legal moves from `newGame` (tests/helpers/game.ts); a number in a
 * player's pool is set directly only where how it got there does not
 * matter, with a comment.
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
import type { Action, GameState } from "../../src/index.js";
import type { ServerId } from "../../src/state/types/servers.js";
import { answerBreachOnly } from "../../src/demo/passIdle.js";
import { setZone } from "../helpers/setup.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.9");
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
    const rez = legal.find(
      (a) => a.type === "rez_ice" && options.rez?.includes(a.cardId),
    );
    const next =
      rez ??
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
 * Play on passively past turn boundaries: each choice gets `pick`'s
 * option, each click takes a credit, every window is passed. Stops when
 * `until` holds.
 */
function playOn(
  s: GameState,
  pick: (s: GameState) => string,
  until: (s: GameState) => boolean,
): GameState {
  for (let i = 0; i < 300; i++) {
    if (until(s) || s.done) return s;
    if (s.pendingChoice) {
      s = choose(s, pick(s));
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

/** The first option offered, or "decline" when it is offered. */
const declineOrFirst = (s: GameState) =>
  choiceIds(s).includes("decline") ? "decline" : choiceIds(s)[0]!;

/** The Runner's next action of their own turn, choices made by `pick`. */
const runnerActionAfter = (s: GameState, pick = declineOrFirst) =>
  playOn(
    s,
    pick,
    (x) =>
      x.activeSide === "runner" &&
      x.timingKey === "runner.takeAction" &&
      !x.run &&
      !x.pendingChoice,
  );

/** The Runner may break a subroutine now: an encounter with rezzed ice. */
const canBreak = (s: GameState) => has(s, (a) => a.type === "break_subroutine");

/** The Runner's bad publicity fund, as the Runner's seat sees it (CR 10.6.2). */
const fund = (s: GameState) => getPublicView(s, "runner").badPublicityFund;

// ---------------------------------------------------------------------------
// Account Siphon
// ---------------------------------------------------------------------------

describe("Account Siphon", () => {
  it("Account Siphon: the Runner may decline the replacement and breach HQ, and then takes no tags (ruling 1)", () => {
    let s = newGame({ grip: ["account-siphon"] });
    s = toRunnerAction(s);
    const corpCredits = s.corp.credits;
    s = act(s, {
      type: "play_event",
      cardId: "account-siphon-1",
      serverId: "hq",
    });
    s = walk(s);
    s = choose(s, "breach");
    const accessed: string[] = [];
    s = walk(s, { accessed });
    expect(s.run).toBeNull();
    expect(accessed.length).toBe(1);
    expect(s.runner.tags).toBe(0);
    expect(s.corp.credits).toBe(corpCredits);
  });

  it("Account Siphon: a run moved to Archives by Sand Storm and successful there gives no Account Siphon replacement (ruling 2)", () => {
    let s = newGame({ hq: ["sand-storm"], grip: ["account-siphon"] });
    s = corpInstall(s, "sand-storm-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.corp.credits = 10; // pool for Sand Storm's rez
    s = act(s, {
      type: "play_event",
      cardId: "account-siphon-1",
      serverId: "hq",
    });
    s = walk(s, { rez: ["sand-storm-1"] });
    // Sand Storm's subroutine: the Corp moves it to Archives.
    s = pickPart(s, "archives");
    const corpCredits = s.corp.credits;
    s = walk(s);
    expect(choiceIds(s).some((id) => id.startsWith("siphon"))).toBe(false);
    s = walk(s);
    expect(s.run).toBeNull();
    expect(s.runner.tags).toBe(0);
    expect(s.corp.credits).toBe(corpCredits);
  });
});

// ---------------------------------------------------------------------------
// Bravado
// ---------------------------------------------------------------------------

describe("Bravado", () => {
  it("Bravado: the Runner gains credits when the run ends even if it was unsuccessful (ruling 1; answered part; CR 9.3.7c)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["bravado"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 5; // Bravado's play cost
    s = act(s, { type: "play_event", cardId: "bravado-1", serverId: "hq" });
    const afterPlay = s.runner.credits;
    // Ice Wall is rezzed and its subroutine ends the run: no ice passed.
    s = walk(s, { rez: ["ice-wall-1"] });
    expect(s.run).toBeNull();
    expect(s.runner.credits).toBe(afterPlay + 6);
  });
});

// ---------------------------------------------------------------------------
// By Any Means
// ---------------------------------------------------------------------------

describe("By Any Means", () => {
  it.skip("By Any Means: an accessed Archangel is trashed first, the active player's ability resolving first, so the Corp cannot make the Runner encounter it (ruling 1; answered part; filed, area 11, CR 9.2.8b: the accessed card is not trashed first)", () => {
    let s = newGame({
      hq: ["archangel"],
      grip: ["by-any-means", "sure-gamble", "diesel"],
    });
    // HQ holds only Archangel: the Corp installs its default card.
    s = corpInstall(s, "corp-asset-1", "new");
    s = toRunnerAction(s);
    s.corp.credits = 10; // the Corp can pay Archangel's 3
    s = play(s, "by-any-means-1");
    const corpCredits = s.corp.credits;
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s);
    // If the Corp is offered Archangel's payment, it pays to make the
    // Runner encounter it; any other choice takes its first option.
    for (let i = 0; i < 10 && s.pendingChoice; i++) {
      const accept = choiceIds(s).includes("accept") ? "accept" : undefined;
      s = choose(s, accept ?? choiceIds(s)[0]!);
      s = walk(s);
    }
    expect(s.corp.discardPile).toContain("archangel-1");
    expect(s.corp.credits).toBe(corpCredits);
    expect(s.runner.discardPile.length).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Deep Data Mining
// ---------------------------------------------------------------------------

describe("Deep Data Mining", () => {
  it("Deep Data Mining: with 4 unused MU the Runner accesses 5 cards from R&D (ruling 1)", () => {
    let s = newGame({
      rd: Array<string>(8).fill("hedge-fund"),
      grip: ["deep-data-mining"],
    });
    // The Catalyst with nothing installed: all 4 MU unused (CR 1.3.4).
    s = toRunnerAction(s);
    s = act(s, {
      type: "play_event",
      cardId: "deep-data-mining-1",
      serverId: "rd",
    });
    const accessed: string[] = [];
    s = walk(s, { accessed });
    expect(s.run).toBeNull();
    expect(accessed.length).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// Demolition Run
// ---------------------------------------------------------------------------

describe("Demolition Run", () => {
  it("Demolition Run: the Runner may trash an accessed agenda instead of stealing it (ruling 1)", () => {
    let s = newGame({ hq: ["hostile-takeover"], grip: ["demolition-run"] });
    s = corpInstall(s, "corp-asset-1", "new");
    s = toRunnerAction(s);
    s = act(s, {
      type: "play_event",
      cardId: "demolition-run-1",
      serverId: "hq",
    });
    s = walk(s, {
      stop: (x) => has(x, (a) => a.type === "steal_agenda"),
    });
    const trash = legalActions(s).find(
      (a) =>
        (a.type === "access_trash_free" || a.type === "trash_accessed") &&
        a.cardId === "hostile-takeover-1",
    );
    expect(trash).toBeDefined();
    s = take(s, trash!);
    s = walk(s);
    expect(s.corp.discardPile).toContain("hostile-takeover-1");
    expect(s.runner.scoreArea).not.toContain("hostile-takeover-1");
  });
});

// ---------------------------------------------------------------------------
// Exclusive Party
// ---------------------------------------------------------------------------

describe("Exclusive Party", () => {
  it("Exclusive Party: the copy being played is not yet in the heap, so it does not count (ruling 1; answered part)", () => {
    let s = newGame({ grip: ["exclusive-party", "exclusive-party"] });
    s = toRunnerAction(s);
    const before = s.runner.credits;
    s = play(s, "exclusive-party-1");
    // No copy in the heap while the first resolves.
    expect(s.runner.credits).toBe(before);
    s = play(s, "exclusive-party-2");
    // One copy in the heap while the second resolves.
    expect(s.runner.credits).toBe(before + 1);
  });
});

// ---------------------------------------------------------------------------
// High-Stakes Job
// ---------------------------------------------------------------------------

describe("High-Stakes Job", () => {
  it("High-Stakes Job: the Runner gains 12 as the successful run ends, not before (ruling 1; CR 6.9.6)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["high-stakes-job"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 6; // High-Stakes Job's play cost
    s = act(s, {
      type: "play_event",
      cardId: "high-stakes-job-1",
      serverId: "hq",
    });
    expect(s.runner.credits).toBe(0);
    // Ice Wall stays unrezzed: the Runner passes it, and the run succeeds.
    s = walk(s, { stop: (x) => Boolean(x.run?.breaching) });
    expect(s.runner.credits).toBe(0);
    s = walk(s);
    expect(s.run).toBeNull();
    expect(s.runner.credits).toBe(12);
  });
});

// ---------------------------------------------------------------------------
// Marathon
// ---------------------------------------------------------------------------

describe("Marathon", () => {
  it("Marathon: after an unsuccessful Marathon run the Runner still cannot run that server again this turn (ruling 1; answered part)", () => {
    let s = newGame({ hq: ["pad-campaign", "ice-wall"], grip: ["marathon"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = corpInstall(s, "ice-wall-1", { ice: remote });
    s = toRunnerAction(s);
    s.corp.credits = 5; // pool for Ice Wall's rez
    s = act(s, {
      type: "play_event",
      cardId: "marathon-1",
      serverId: remote,
    });
    // Ice Wall is rezzed and ends the run: unsuccessful.
    s = walk(s, { rez: ["ice-wall-1"] });
    expect(s.run).toBeNull();
    s = toRunnerAction(s);
    expect(s.runner.hand).not.toContain("marathon-1");
    const runs = legalActions(s).filter((a) => a.type === "basic_run");
    expect(
      runs.some((a) => a.type === "basic_run" && a.serverId === "hq"),
    ).toBe(true);
    expect(
      runs.some((a) => a.type === "basic_run" && a.serverId === remote),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Mining Accident
// ---------------------------------------------------------------------------

describe("Mining Accident", () => {
  it("Mining Accident: a Corp with fewer than 5 credits must take the bad publicity (ruling 1)", () => {
    let s = newGame({ grip: ["mining-accident"] });
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = walk(s);
    expect(s.run).toBeNull();
    s.corp.credits = 4; // fewer than 5, however the Corp got there
    s = play(s, "mining-accident-1");
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      // The Corp cannot pay 5: only taking the bad publicity is open.
      expect(
        choiceIds(s).filter((id) => !/bad|decline|no|accept/i.test(id)),
      ).toEqual([]);
      s = choose(s, choiceIds(s)[0]!);
    }
    expect(s.corp.badPublicity).toBe(1);
    expect(s.corp.credits).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// Moshing
// ---------------------------------------------------------------------------

describe("Moshing", () => {
  it("Moshing: it cannot be one of the 3 cards trashed for its own cost, so with 2 other cards in the grip it cannot be played (ruling 1)", () => {
    // The grip: Marjanah (the default card), Moshing and Sure Gamble.
    let s = newGame({ grip: ["moshing", "sure-gamble"] });
    s = toRunnerAction(s);
    expect(s.runner.hand.length).toBe(3);
    expect(
      has(s, (a) => a.type === "play_event" && a.cardId === "moshing-1"),
    ).toBe(false);
    const r = applyAction(s, {
      type: "play_event",
      cardId: "moshing-1",
      costCardIds: ["moshing-1", "sure-gamble-1", "runner-program-1"],
    });
    expect(r.ok).toBe(false);
  });

  it("Moshing: with 3 other cards in the grip it can be played, trashing those 3 (ruling 1)", () => {
    let s = newGame({ grip: ["moshing", "sure-gamble", "diesel"] });
    s = toRunnerAction(s);
    // Exactly 3 other cards: the engine takes them without asking.
    s = play(s, "moshing-1");
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining([
        "runner-program-1",
        "sure-gamble-1",
        "diesel-1",
        "moshing-1",
      ]),
    );
  });
});

// ---------------------------------------------------------------------------
// Glut Cipher
// ---------------------------------------------------------------------------

describe("Glut Cipher", () => {
  it("Glut Cipher: with fewer than 5 cards in Archives the Runner accesses nothing and no card moves (ruling 1; answered part)", () => {
    let s = newGame({
      hq: ["hedge-fund", "hedge-fund"],
      grip: ["glut-cipher"],
    });
    s = play(s, "hedge-fund-1");
    s = play(s, "hedge-fund-2");
    s = toRunnerAction(s);
    const archives = [...s.corp.discardPile];
    const hq = [...s.corp.hand];
    expect(archives.length).toBe(2);
    s = act(s, {
      type: "play_event",
      cardId: "glut-cipher-1",
      serverId: "archives",
    });
    const accessed: string[] = [];
    s = walk(s, { accessed });
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      s = choose(s, choiceIds(s)[0]!);
      s = walk(s, { accessed });
    }
    expect(s.run).toBeNull();
    expect(accessed).toEqual([]);
    expect([...s.corp.discardPile].sort()).toEqual([...archives].sort());
    expect([...s.corp.hand].sort()).toEqual([...hq].sort());
  });
});

// ---------------------------------------------------------------------------
// Corporate Scandal
// ---------------------------------------------------------------------------

describe("Corporate Scandal", () => {
  it.skip("Corporate Scandal: its additional bad publicity cannot be removed, so after Restoring Face the Runner's run still fills the fund with 1 (ruling 1; answered part; filed, area 11, CR 6.9.1b: the extra bad publicity can be removed)", () => {
    let s = newGame({
      hq: ["akitaro-watanabe", "restoring-face"],
      grip: ["corporate-scandal"],
    });
    // Akitaro Watanabe is a sysop for Restoring Face to trash.
    s = corpInstall(s, "akitaro-watanabe-1", { root: "hq" });
    s = toRunnerAction(s);
    s = play(s, "corporate-scandal-1");
    expect(s.corp.badPublicity ?? 0).toBe(0);
    // The Corp is considered to have 1 bad publicity: a run fills the fund.
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = walk(s, { stop: (x) => x.run?.phase === "movement" });
    expect(fund(s)).toBe(1);
    s = walk(s);
    s = toCorpAction(endTurn(s));
    s = act(s, { type: "play_operation", cardId: "restoring-face-1" });
    // Remove as much bad publicity as the Corp is offered.
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      const ids = choiceIds(s);
      s = choose(s, ids[ids.length - 1]!);
    }
    expect(s.corp.discardPile).toContain("akitaro-watanabe-1");
    s = toRunnerAction(endTurn(s));
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = walk(s, { stop: (x) => x.run?.phase === "movement" });
    expect(fund(s)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Credit Kiting
// ---------------------------------------------------------------------------

describe("Credit Kiting", () => {
  it("Credit Kiting: the Runner may avoid its tag with New Angeles City Hall and still install the card (ruling 1)", () => {
    let s = newGame({ grip: ["new-angeles-city-hall", "credit-kiting"] });
    s = toRunnerAction(s);
    s = runnerInstall(s, "new-angeles-city-hall-1");
    s.runner.credits = 5; // pool for City Hall's 2
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = walk(s);
    s = toRunnerAction(s);
    s = act(s, { type: "play_event", cardId: "credit-kiting-1" });
    s = pickPart(s, "runner-program-1");
    const prevent = legalActions(s).find(
      (a) =>
        a.type === "use_paid_ability" && a.cardId === "new-angeles-city-hall-1",
    );
    expect(prevent).toBeDefined();
    s = take(s, prevent!);
    expect(s.runner.tags).toBe(0);
    expect(s.runner.installed).toContain("runner-program-1");
  });
});

// ---------------------------------------------------------------------------
// Data Breach
// ---------------------------------------------------------------------------

describe("Data Breach", () => {
  it.skip("Data Breach: with Doppelgänger the Runner may take Doppelgänger's run first and then Data Breach's run on R&D (ruling 1; filed, area 11, CR 9.2.8d: the runs cannot be taken in the order the Runner chooses)", () => {
    let s = newGame({ grip: ["doppelganger", "data-breach"] });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for Doppelgänger's install
    s = runnerInstall(s, "doppelganger-1");
    s = act(s, {
      type: "play_event",
      cardId: "data-breach-1",
      serverId: "rd",
    });
    const runs: string[] = ["rd"];
    let doppelgangerUsed = false;
    for (let i = 0; i < 20; i++) {
      s = walk(s);
      if (!s.pendingChoice) {
        if (!s.run) break;
        continue;
      }
      const ids = choiceIds(s);
      let pickId: string;
      if (!doppelgangerUsed && s.pendingChoice.sourceId === "doppelganger-1") {
        pickId = "run:hq";
        doppelgangerUsed = true;
      } else {
        // An order choice naming Doppelgänger is taken first; Data Breach's
        // own offer to run R&D is accepted.
        pickId =
          ids.find((id) => id.includes("doppelganger")) ??
          ids.find((id) => id === "run:rd") ??
          ids[0]!;
      }
      s = choose(s, pickId);
      if (pickId.startsWith("run:")) runs.push(pickId.slice(4));
    }
    expect(runs).toEqual(["rd", "hq", "rd"]);
  });
});

// ---------------------------------------------------------------------------
// Deuces Wild
// ---------------------------------------------------------------------------

describe("Deuces Wild", () => {
  it.skip("Deuces Wild: the Runner chooses the second mode only after the first has resolved (ruling 1; answered part; filed, area 11, CR 1.2.1: the second mode is not chosen after the first resolves)", () => {
    let s = newGame({
      grip: ["deuces-wild"],
      stack: ["sure-gamble", "diesel"],
    });
    s = toRunnerAction(s);
    const hand = s.runner.hand.length;
    s = play(s, "deuces-wild-1");
    // The Runner resolves "Draw 2 cards" first.
    const first = s.pendingChoice?.options.find((o) =>
      o.label.startsWith("Draw 2"),
    );
    expect(first).toBeDefined();
    s = choose(s, first!.id);
    // Deuces Wild left the grip: the 2 drawn cards are in it now.
    expect(s.runner.hand.length).toBe(hand - 1 + 2);
    expect(s.runner.hand).toEqual(
      expect.arrayContaining(["sure-gamble-1", "diesel-1"]),
    );
    // The second mode is still to be chosen.
    expect(s.pendingChoice?.sourceId).toBe("deuces-wild-1");
  });
});

// ---------------------------------------------------------------------------
// Diana's Hunt
// ---------------------------------------------------------------------------

describe("Diana's Hunt", () => {
  it("Diana's Hunt: a Femme Fatale installed on encounter and choosing that ice cannot bypass it in that encounter (ruling 1)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["dianas-hunt", "femme-fatale"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for Diana's Hunt and a bypass payment
    s.corp.credits = 10; // pool for Ice Wall's rez
    s = act(s, {
      type: "play_event",
      cardId: "dianas-hunt-1",
      serverId: "hq",
    });
    s = walk(s, { rez: ["ice-wall-1"] });
    s = pickPart(s, "femme-fatale-1");
    // Femme Fatale's install: it chooses Ice Wall.
    s = pickPart(s, "ice-wall-1");
    const credits = s.runner.credits;
    const accessed: string[] = [];
    for (let i = 0; i < 10; i++) {
      s = walk(s, { accessed });
      if (!s.pendingChoice) break;
      // A choice to pay for Femme Fatale's bypass would be taken.
      const pay = choiceIds(s).find((id) => !/decline|no/i.test(id));
      s = choose(s, pay ?? choiceIds(s)[0]!);
    }
    // Ice Wall's subroutine ended the run: nothing accessed, nothing paid.
    expect(s.run).toBeNull();
    expect(accessed).toEqual([]);
    expect(s.runner.credits).toBe(credits);
  });
});

// ---------------------------------------------------------------------------
// Direct Access
// ---------------------------------------------------------------------------

function replicatingPerfectionWithRemote(): {
  s: GameState;
  remote: ServerId;
} {
  let s = newGame({
    corpIdentity: "jinteki-replicating-perfection",
    hq: ["pad-campaign"],
    grip: ["direct-access"],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  const remote = serverOf(s, "pad-campaign-1");
  s = toRunnerAction(s);
  return { s, remote };
}

describe("Direct Access", () => {
  it.skip("Direct Access: against Replicating Perfection the Runner may use it to run a remote server with no central run first (ruling 1; answered part; filed, area 11, CR 1.2.1: a remote run is not allowed without a central run first)", () => {
    const { s: start, remote } = replicatingPerfectionWithRemote();
    let s = start;
    expect(has(s, (a) => a.type === "basic_run" && a.serverId === remote)).toBe(
      false,
    );
    const r = applyAction(s, {
      type: "play_event",
      cardId: "direct-access-1",
      serverId: remote,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    s = r.state;
    expect(s.run?.attackedServerId).toBe(remote);
  });

  it.skip("Direct Access: after its run on a remote, Replicating Perfection again needs a central run before another remote run (ruling 2; filed, area 11, CR 1.2.1: Replicating Perfection does not need a central run again)", () => {
    const { s: start, remote } = replicatingPerfectionWithRemote();
    const r = applyAction(start, {
      type: "play_event",
      cardId: "direct-access-1",
      serverId: remote,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    let s = walk(r.state);
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      s = choose(s, choiceIds(s)[0]!);
      s = walk(s);
    }
    s = toRunnerAction(s);
    expect(has(s, (a) => a.type === "basic_run" && a.serverId === remote)).toBe(
      false,
    );
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = walk(s);
    s = toRunnerAction(s);
    expect(has(s, (a) => a.type === "basic_run" && a.serverId === remote)).toBe(
      true,
    );
  });
});

// ---------------------------------------------------------------------------
// Emergent Creativity
// ---------------------------------------------------------------------------

describe("Emergent Creativity", () => {
  // Ruling 1 is no longer on the card's NetrunnerDB page. The printed text
  // gives the same answer on its own: "Trash any number of programs and/or
  // pieces of hardware from your grip."
  it("Emergent Creativity: the Runner may trash a program and a piece of hardware together (ruling 1)", () => {
    let s = newGame({
      grip: ["emergent-creativity", "corroder", "spy-camera"],
      stack: ["gordian-blade"],
    });
    s = toRunnerAction(s);
    s.runner.credits = 5; // pool for the play and the install
    s = play(s, "emergent-creativity-1");
    for (let i = 0; i < 3 && choiceIds(s).length === 1; i++) {
      s = choose(s, choiceIds(s)[0]!);
    }
    s = pickPart(s, "corroder-1");
    s = pickPart(s, "spy-camera-1");
    s = pickPart(s, "done");
    s = pickPart(s, "gordian-blade-1");
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining(["corroder-1", "spy-camera-1"]),
    );
    expect(s.runner.installed).toContain("gordian-blade-1");
    // 5, less 2 to play, less Gordian Blade's 4 lowered by 2 + 0.
    expect(s.runner.credits).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// En Passant
// ---------------------------------------------------------------------------

describe("En Passant", () => {
  it.skip("En Passant: ice passed while rezzed and then derezzed by Emergency Shutdown can be trashed (ruling 1; filed, area 11, CR 1.2.1: derezzed ice cannot be trashed)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["emergency-shutdown", "en-passant"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for Marjanah's break
    s.corp.credits = 10; // pool for Ice Wall's rez
    s = runnerInstall(s, "runner-program-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, { rez: ["ice-wall-1"], stop: canBreak });
    s = take(s, {
      type: "break_subroutine",
      breakerId: "runner-program-1",
      subIndex: 0,
    });
    s = walk(s);
    expect(s.run).toBeNull();
    s = toRunnerAction(s);
    s = play(s, "emergency-shutdown-1");
    if (s.pendingChoice) s = pickPart(s, "ice-wall-1");
    s = toRunnerAction(s);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    s = play(s, "en-passant-1");
    if (s.pendingChoice) s = pickPart(s, "ice-wall-1");
    expect(s.corp.discardPile).toContain("ice-wall-1");
    expect(s.servers.hq.ice).not.toContain("ice-wall-1");
  });
});

// ---------------------------------------------------------------------------
// Eureka!
// ---------------------------------------------------------------------------

describe("Eureka!", () => {
  it("Eureka!: the Runner may install a card that costs less than 10, which then costs 0 (ruling 1)", () => {
    let s = newGame({ grip: ["eureka"], stack: ["corroder"] });
    s = toRunnerAction(s);
    s.runner.credits = 5; // pool for Eureka!'s 3
    s = play(s, "eureka-1");
    const afterPlay = s.runner.credits;
    expect(afterPlay).toBe(2);
    const install = s.pendingChoice?.options.find((o) => /install/i.test(o.id));
    expect(install).toBeDefined();
    s = choose(s, install!.id);
    expect(s.runner.installed).toContain("corroder-1");
    expect(s.runner.credits).toBe(afterPlay);
  });
});

// ---------------------------------------------------------------------------
// Fear the Masses
// ---------------------------------------------------------------------------

describe("Fear the Masses", () => {
  it("Fear the Masses: the Runner reveals the other copies in the success phase, before any card is trashed, and the Corp trashes 1 plus the number revealed (ruling 1; revised)", () => {
    let s = newGame({
      rd: Array<string>(6).fill("hedge-fund"),
      grip: ["fear-the-masses", "fear-the-masses", "fear-the-masses"],
    });
    s = toRunnerAction(s);
    s = act(s, {
      type: "play_event",
      cardId: "fear-the-masses-1",
      serverId: "hq",
    });
    s = walk(s);
    // The offer to reveal opens after the run is successful, in place of
    // the breach.
    expect(s.pendingChoice?.sourceId).toBe("fear-the-masses-1");
    expect(s.run?.phase).toBe("success");
    expect(s.run?.breaching).toBeFalsy();
    const rd = s.corp.deck.length;
    const archives = s.corp.discardPile.length;
    s = pickPart(s, "fear-the-masses-2");
    s = pickPart(s, "fear-the-masses-3");
    // No card trashed yet while the copies are revealed.
    expect(s.corp.deck.length).toBe(rd);
    s = pickPart(s, "done");
    s = walk(s);
    expect(s.corp.deck.length).toBe(rd - 3);
    expect(s.corp.discardPile.length).toBe(archives + 3);
  });
});

// ---------------------------------------------------------------------------
// Forged Activation Orders
// ---------------------------------------------------------------------------

describe("Forged Activation Orders", () => {
  it("Forged Activation Orders: the Corp pays the rez cost of ice it rezzes this way (ruling 1)", () => {
    let s = newGame({ hq: ["enigma"], grip: ["forged-activation-orders"] });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = toRunnerAction(s);
    const credits = s.corp.credits;
    s = play(s, "forged-activation-orders-1");
    if (choiceIds(s).some((id) => id.includes("enigma-1"))) {
      s = pickPart(s, "enigma-1");
    }
    s = pickPart(s, "rez");
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
    // Enigma's printed rez cost is 3.
    expect(s.corp.credits).toBe(credits - 3);
  });

  it("Forged Activation Orders: the Corp cannot rez Akitaro Watanabe in response, so the ice costs its full rez cost (ruling 2)", () => {
    let s = newGame({
      hq: ["enigma", "akitaro-watanabe"],
      grip: ["forged-activation-orders"],
    });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "akitaro-watanabe-1", { root: "hq" });
    s = toRunnerAction(s);
    s.corp.credits = 10; // the Corp could pay for Akitaro and the ice
    s = take(s, { type: "play_event", cardId: "forged-activation-orders-1" });
    for (let i = 0; i < 5 && !choiceIds(s).some((id) => /rez/.test(id)); i++) {
      expect(
        has(
          s,
          (a) => a.type === "rez_asset" && a.cardId === "akitaro-watanabe-1",
        ),
      ).toBe(false);
      if (s.pendingChoice) s = pickPart(s, "enigma-1");
      else s = take(s, { type: "pass_window" });
    }
    expect(
      has(
        s,
        (a) => a.type === "rez_asset" && a.cardId === "akitaro-watanabe-1",
      ),
    ).toBe(false);
    s = pickPart(s, "rez");
    expect(s.cards["akitaro-watanabe-1"]!.rezzed).toBe(false);
    expect(s.corp.credits).toBe(10 - 3);
  });
});

// ---------------------------------------------------------------------------
// Information Sifting
// ---------------------------------------------------------------------------

describe("Information Sifting", () => {
  it.skip("Information Sifting: the Corp cannot leave a pile empty, so either pile the Runner picks holds a card (ruling 1; answered part; filed, area 11, CR 1.2.1: the Corp can leave a pile empty)", () => {
    let s = newGame({
      hq: ["hedge-fund", "hedge-fund"],
      grip: ["information-sifting"],
    });
    s = toRunnerAction(s);
    s = act(s, {
      type: "play_event",
      cardId: "information-sifting-1",
      serverId: "hq",
    });
    s = walk(s);
    // The Corp puts every card it may in pile A.
    for (let i = 0; i < 10 && s.pendingChoice?.chooser === "corp"; i++) {
      const ids = choiceIds(s);
      s = choose(s, ids.find((id) => id.startsWith("sift-a")) ?? ids[0]!);
    }
    // The Runner picks pile B.
    s = pickPart(s, "pile-b");
    const accessed: string[] = [];
    walk(s, { accessed });
    expect(accessed.length).toBeGreaterThanOrEqual(1);
  });
});

// ---------------------------------------------------------------------------
// Always Have a Backup Plan
// ---------------------------------------------------------------------------

describe("Always Have a Backup Plan", () => {
  it("Always Have a Backup Plan: when the last ice encountered was derezzed, the second run does not encounter it (ruling 1; answered part)", () => {
    let s = newGame({
      hq: ["cell-portal"],
      grip: ["always-have-a-backup-plan"],
    });
    s = corpInstall(s, "cell-portal-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.corp.credits = 10; // pool for Cell Portal's rez
    s = act(s, {
      type: "play_event",
      cardId: "always-have-a-backup-plan-1",
      serverId: "hq",
    });
    s = walk(s, { rez: ["cell-portal-1"] });
    // Cell Portal's subroutine: the Runner jacks out; the ice derezzes.
    s = choose(s, "jack_out");
    s = walk(s);
    expect(s.cards["cell-portal-1"]!.rezzed).toBe(false);
    s = pickPart(s, "rerun");
    // Second run: the Corp leaves Cell Portal unrezzed.
    let encountered = false;
    const accessed: string[] = [];
    for (let i = 0; i < 20 && s.run; i++) {
      s = walk(s, {
        accessed,
        stop: (x) => x.run?.phase === "encounter_ice",
      });
      if (s.run?.phase === "encounter_ice") {
        encountered = true;
        break;
      }
      if (s.pendingChoice) s = choose(s, choiceIds(s)[0]!);
    }
    expect(encountered).toBe(false);
    expect(accessed.length).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Cold Read
// ---------------------------------------------------------------------------

describe("Cold Read", () => {
  it.skip("Cold Read: spending Cloak's credit during the run uses Cloak, so the Runner may trash Cloak (ruling 1; filed, area 15, CR 1.2.1: spending Cloak's credit does not count as using Cloak)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["cloak", "cold-read"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.corp.credits = 10; // pool for Ice Wall's rez
    s = runnerInstall(s, "runner-program-1");
    s.runner.credits = 1; // exactly Cloak's install cost
    s = runnerInstall(s, "cloak-1");
    expect(s.runner.credits).toBe(0);
    s = act(s, { type: "play_event", cardId: "cold-read-1", serverId: "hq" });
    s = walk(s, { rez: ["ice-wall-1"], stop: canBreak });
    // Marjanah's break costs 2: Cloak's credit and one of Cold Read's.
    s = take(s, {
      type: "break_subroutine",
      breakerId: "runner-program-1",
      subIndex: 0,
    });
    expect(s.cards["cloak-1"]!.recurringCredits).toBe(0);
    for (let i = 0; i < 10 && s.run; i++) {
      s = walk(s);
      if (s.pendingChoice) {
        const ids = choiceIds(s);
        s = choose(s, ids.find((id) => id.includes("cloak")) ?? ids[0]!);
      }
    }
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      const ids = choiceIds(s);
      s = choose(s, ids.find((id) => id.includes("cloak")) ?? ids[0]!);
    }
    expect(s.runner.discardPile).toContain("cloak-1");
    expect(s.runner.installed).toContain("runner-program-1");
  });
});

// ---------------------------------------------------------------------------
// Compile
// ---------------------------------------------------------------------------

describe("Compile", () => {
  it("Compile: the stack is shuffled after Compile searches it (ruling 1; CR 1.20.3)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["compile"],
      stack: [
        "corroder",
        "diesel",
        "sure-gamble",
        "easy-mark",
        "dirty-laundry",
        "inside-job",
        "modded",
        "infiltration",
      ],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.corp.credits = 10; // pool for Ice Wall's rez
    const before = s.runner.deck.filter((id) => id !== "corroder-1");
    s = act(s, { type: "play_event", cardId: "compile-1", serverId: "hq" });
    s = walk(s, { rez: ["ice-wall-1"] });
    s = choose(s, "accept");
    s = choose(s, "stack");
    s = pickPart(s, "corroder-1");
    expect(s.runner.installed).toContain("corroder-1");
    // The same cards, in a new order (10 cards: an unchanged order after
    // a fair shuffle is 1 in 3628800).
    expect([...s.runner.deck].sort()).toEqual([...before].sort());
    expect(s.runner.deck).not.toEqual(before);
  });
});

// ---------------------------------------------------------------------------
// Contaminate
// ---------------------------------------------------------------------------

describe("Contaminate", () => {
  it.skip("Contaminate: cannot be played when the only installed cards are virus programs and Hivemind with a virus counter (ruling 1; filed, area 12, CR 1.2.1: it can be played with only virus programs and Hivemind)", () => {
    let s = newGame({ grip: ["hivemind", "datasucker", "contaminate"] });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the installs and the play
    s = runnerInstall(s, "hivemind-1");
    s = runnerInstall(s, "datasucker-1");
    s = toRunnerAction(s);
    expect(s.runner.installed).toEqual(["hivemind-1", "datasucker-1"]);
    expect(
      has(s, (a) => a.type === "play_event" && a.cardId === "contaminate-1"),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Credit Crash
// ---------------------------------------------------------------------------

describe("Credit Crash", () => {
  it.skip("Credit Crash: a card it accesses in R&D is revealed to the Corp (ruling 1; answered part; filed, area 11, CR 1.2.1: the accessed card is not revealed to the Corp)", () => {
    let s = newGame({
      rd: ["hedge-fund", "pad-campaign"],
      grip: ["credit-crash"],
    });
    s = toRunnerAction(s);
    s = act(s, {
      type: "play_event",
      cardId: "credit-crash-1",
      serverId: "rd",
    });
    const accessed: string[] = [];
    s = walk(s, { accessed });
    expect(accessed).toEqual(["pad-campaign-1"]);
    const shown = getPublicView(s, "corp").reveals.flatMap((r) =>
      r.cards.map((c) => c.defId),
    );
    expect(shown).toContain("pad-campaign");
  });
});

// ---------------------------------------------------------------------------
// Encore
// ---------------------------------------------------------------------------

describe("Encore", () => {
  it.skip("Encore: two Encores played in one turn give the Runner two additional turns (ruling 1; filed, area 11, CR 1.2.1: two Encores give one additional turn)", () => {
    let s = newGame({ grip: ["joshua-b", "encore", "encore"] });
    s = toRunnerAction(s);
    s = runnerInstall(s, "joshua-b-1");
    s = toCorpAction(endTurn(s));
    // Joshua B. gives the Runner a fifth click.
    s = runnerActionAfter(s, (x) =>
      choiceIds(x).includes("gain-click") ? "gain-click" : choiceIds(x)[0]!,
    );
    expect(s.runner.clicks).toBe(5);
    for (const serverId of ["hq", "rd", "archives"] as const) {
      s = act(s, { type: "basic_run", serverId });
      s = runnerActionAfter(walk(s));
    }
    s = play(s, "encore-1");
    s = play(s, "encore-2");
    let runnerTurns = 0;
    let last = "";
    playOn(s, declineOrFirst, (x) => {
      if (x.timingKey === "runner.turnBegins" && last !== x.timingKey) {
        runnerTurns++;
      }
      last = x.timingKey;
      return x.timingKey.startsWith("corp.");
    });
    expect(runnerTurns).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Frantic Coding
// ---------------------------------------------------------------------------

describe("Frantic Coding", () => {
  it.skip("Frantic Coding: after Paige Piper searches and shuffles the stack, the rest of the looked-at cards are not trashed (ruling 1; filed, area 13, CR 1.2.1: the looked-at cards are still trashed)", () => {
    let s = newGame({
      grip: ["paige-piper", "frantic-coding"],
      stack: ["sure-gamble", "corroder", "corroder", "diesel", "easy-mark"],
    });
    s = toRunnerAction(s);
    s = runnerInstall(s, "paige-piper-1");
    s = choose(s, "decline");
    s = runnerActionAfter(endTurn(s));
    s.runner.credits = 10; // pool for Frantic Coding's 3
    s = play(s, "frantic-coding-1");
    s = choose(s, "frantic-install:corroder-1");
    // Paige Piper: the other Corroder to the heap; shuffle the stack.
    s = choose(s, "accept");
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      const ids = choiceIds(s);
      s = choose(s, ids.find((id) => id.includes("corroder-2")) ?? ids[0]!);
    }
    expect(s.runner.installed).toContain("corroder-1");
    expect(s.runner.discardPile).toContain("corroder-2");
    expect(s.runner.deck).toEqual(
      expect.arrayContaining(["sure-gamble-1", "diesel-1", "easy-mark-1"]),
    );
  });
});

// ---------------------------------------------------------------------------
// "Freedom Through Equality"
// ---------------------------------------------------------------------------

describe('"Freedom Through Equality"', () => {
  it.skip('"Freedom Through Equality": once in the score area it is not trashed when an agenda is scored (ruling 1; filed, area 10, CR 8.1.4f: a Runner card turned agenda is marked rezzed)', () => {
    let s = newGame({
      hq: ["hostile-takeover", "hostile-takeover"],
      grip: ["freedom-through-equality"],
    });
    s = corpInstall(s, "hostile-takeover-2", "new");
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the play
    s = play(s, "freedom-through-equality-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s);
    s = toRunnerAction(s);
    expect(s.runner.scoreArea).toEqual([
      "hostile-takeover-1",
      "freedom-through-equality-1",
    ]);
    s = toCorpAction(endTurn(s));
    s = act(s, { type: "advance", cardId: "hostile-takeover-2" });
    s = act(s, { type: "advance", cardId: "hostile-takeover-2" });
    s = act(s, { type: "score_agenda", cardId: "hostile-takeover-2" });
    expect(s.corp.scoreArea).toContain("hostile-takeover-2");
    expect(s.runner.scoreArea).toContain("freedom-through-equality-1");
    expect(s.runner.discardPile).not.toContain("freedom-through-equality-1");
  });
});

// ---------------------------------------------------------------------------
// Harmony AR Therapy
// ---------------------------------------------------------------------------

describe("Harmony AR Therapy", () => {
  it("Harmony AR Therapy: can be played with an empty stack; the cards chosen form the new stack (ruling 1; answered part)", () => {
    let s = newGame({ grip: ["harmony-ar-therapy", "sure-gamble"] });
    // The Runner's stack starts the game empty.
    setZone(s, "runner:stack", []);
    s = toRunnerAction(s);
    s = play(s, "sure-gamble-1");
    expect(s.runner.deck).toEqual([]);
    s = play(s, "harmony-ar-therapy-1");
    s = choose(s, "heap-title:sure-gamble-1");
    if (s.pendingChoice) s = choose(s, "heap-titles-done");
    expect(s.runner.deck).toEqual(["sure-gamble-1"]);
    expect(s.removedFromGame).toContain("harmony-ar-therapy-1");
  });
});

// ---------------------------------------------------------------------------
// Isolation
// ---------------------------------------------------------------------------

describe("Isolation", () => {
  it("Isolation: with exactly 2 credits, trashing Dadiana Chacon to play it deals no meat damage (ruling 1)", () => {
    let s = newGame({
      grip: ["dadiana-chacon", "isolation", "sure-gamble", "diesel"],
    });
    s = toRunnerAction(s);
    s = runnerInstall(s, "dadiana-chacon-1");
    s.runner.credits = 2; // exactly Isolation's play cost
    const hand = [...s.runner.hand].filter((id) => id !== "isolation-1");
    s = play(s, "isolation-1");
    if (s.pendingChoice) s = pickPart(s, "dadiana-chacon-1");
    expect(s.runner.discardPile).toContain("dadiana-chacon-1");
    expect(s.runner.credits).toBe(7);
    expect(s.runner.hand).toEqual(hand);
  });
});

// ---------------------------------------------------------------------------
// Itinerant Protesters
// ---------------------------------------------------------------------------

describe("Itinerant Protesters", () => {
  it("Itinerant Protesters: the Corp does not lose the game with a negative maximum hand size (ruling 1)", () => {
    let s = newGame({ grip: ["itinerant-protesters"] });
    s = toRunnerAction(s);
    s.corp.badPublicity = 7; // more than the Corp's hand size of 6
    s = play(s, "itinerant-protesters-1");
    s = endTurn(s);
    s = endTurn(s);
    expect(s.corp.hand).toEqual([]);
    expect(s.done).toBe(false);
    expect(s.winner).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// I've Had Worse
// ---------------------------------------------------------------------------

describe("I've Had Worse", () => {
  it("I've Had Worse: the damage trashes all its cards before I've Had Worse draws 3 (ruling 1)", () => {
    let s = newGame({
      hq: ["neural-katana"],
      grip: ["ive-had-worse", "sure-gamble"],
      stack: ["diesel", "diesel", "diesel", "diesel"],
    });
    s = corpInstall(s, "neural-katana-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.corp.credits = 10; // pool for Neural Katana's rez
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = runnerActionAfter(walk(s, { rez: ["neural-katana-1"] }));
    // 3 net damage trashed the 3 cards in the grip, then 3 were drawn.
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining([
        "ive-had-worse-1",
        "sure-gamble-1",
        "runner-program-1",
      ]),
    );
    expect(s.runner.hand).toEqual(["diesel-1", "diesel-2", "diesel-3"]);
  });

  it("I've Had Worse: it does not save the Runner from flatlining when the damage exceeds the grip (ruling 2)", () => {
    let s = newGame({
      hq: ["neural-katana"],
      grip: ["ive-had-worse"],
      stack: ["diesel", "diesel", "diesel"],
    });
    s = corpInstall(s, "neural-katana-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.corp.credits = 10; // pool for Neural Katana's rez
    expect(s.runner.hand.length).toBe(2);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = playOn(walk(s, { rez: ["neural-katana-1"] }), declineOrFirst, (x) =>
      Boolean(x.done),
    );
    expect(s.done).toBe(true);
    expect(s.winner).toBe("corp");
  });
});

// ---------------------------------------------------------------------------
// Khusyuk
// ---------------------------------------------------------------------------

/** A Khusyuk run on R&D (2 Hostile Takeovers on top), Ash in its root or not. */
function khusyukRun(withAsh: boolean): GameState {
  let s = newGame({
    hq: withAsh ? ["ash-2x3zb9cy"] : [],
    rd: ["hedge-fund", "hostile-takeover", "hostile-takeover"],
    grip: ["khusyuk", "corroder"],
  });
  if (withAsh) {
    s = corpInstall(s, "ash-2x3zb9cy-1", { root: "rd" });
    s.corp.credits = 10; // pool for Ash's rez
    s = act(s, { type: "rez_asset", cardId: "ash-2x3zb9cy-1" });
  }
  s = toRunnerAction(s);
  s.runner.credits = 5; // pool for Corroder and Khusyuk
  s = runnerInstall(s, "corroder-1");
  s.runner.credits = 3; // exactly Khusyuk's play cost: base link 0, no boost
  s = act(s, { type: "play_event", cardId: "khusyuk-1", serverId: "rd" });
  // The Corp boosts the trace as far as it can; the Runner does not.
  for (let i = 0; i < 40 && (s.run || s.pendingChoice); i++) {
    s = walk(s);
    if (s.pendingChoice) {
      const ids = choiceIds(s);
      s = choose(
        s,
        ids.find((id) => id.startsWith("khusyuk-cost")) ??
          ids.find((id) => id.includes("khusyuk")) ??
          ids[0]!,
      );
      continue;
    }
    // Trace[4] against link 0 with no credits to boost: no boost needed.
    const trace = legalActions(s).find(
      (a) => a.type === "boost_trace" || a.type === "resolve_trace",
    );
    if (trace) {
      s = take(
        s,
        trace.type === "boost_trace" ? { ...trace, credits: 0 } : trace,
      );
      continue;
    }
    if (!s.run) break;
  }
  return s;
}

describe("Khusyuk", () => {
  it("Khusyuk: after Ash 2X3ZB9CY's trace succeeds, the Runner accesses none of the set-aside cards (ruling 1; answered part)", () => {
    expect(khusyukRun(true).runner.scoreArea).toEqual([]);
  });

  it("Khusyuk: without Ash 2X3ZB9CY the Runner accesses a set-aside agenda and steals it (control; ruling 1)", () => {
    expect(khusyukRun(false).runner.scoreArea).toEqual(["hostile-takeover-1"]);
  });
});

// ---------------------------------------------------------------------------
// Lean and Mean
// ---------------------------------------------------------------------------

describe("Lean and Mean", () => {
  it("Lean and Mean: with four programs at the start of the run, trashing one during the run gives no +2 strength (ruling 1; answered part)", () => {
    let s = newGame({
      hq: ["wall-of-static"],
      grip: [
        "akamatsu-mem-chip",
        "self-modifying-code",
        "datasucker",
        "cloak",
        "lean-and-mean",
      ],
    });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 20; // pool for the installs, the play, SMC
    s.corp.credits = 10; // pool for Wall of Static's rez
    for (const id of [
      "akamatsu-mem-chip-1",
      "runner-program-1",
      "self-modifying-code-1",
      "datasucker-1",
    ]) {
      s = runnerInstall(s, id);
    }
    s = runnerActionAfter(endTurn(s));
    s = runnerInstall(s, "cloak-1");
    s = act(s, {
      type: "play_event",
      cardId: "lean-and-mean-1",
      serverId: "hq",
    });
    s = walk(s, {
      rez: ["wall-of-static-1"],
      stop: (x) => x.run?.phase === "encounter_ice",
    });
    s = take(s, {
      type: "use_paid_ability",
      cardId: "self-modifying-code-1",
      abilityId: "smc-search",
    });
    s = pickPart(s, "nothing");
    expect(s.runner.discardPile).toContain("self-modifying-code-1");
    // Marjanah (strength 1) cannot break Wall of Static (strength 3)
    // without +2.
    expect(canBreak(s)).toBe(false);
  });

  it("Lean and Mean: with three programs at the start of the run, icebreakers have +2 strength (control; ruling 1)", () => {
    let s = newGame({
      hq: ["wall-of-static"],
      grip: ["self-modifying-code", "datasucker", "lean-and-mean"],
    });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 20; // pool for the installs and the play
    s.corp.credits = 10; // pool for Wall of Static's rez
    for (const id of [
      "runner-program-1",
      "self-modifying-code-1",
      "datasucker-1",
    ]) {
      s = runnerInstall(s, id);
    }
    s = act(s, {
      type: "play_event",
      cardId: "lean-and-mean-1",
      serverId: "hq",
    });
    s = walk(s, {
      rez: ["wall-of-static-1"],
      stop: (x) => x.run?.phase === "encounter_ice",
    });
    expect(canBreak(s)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Möbius
// ---------------------------------------------------------------------------

describe("Möbius", () => {
  it.skip("Möbius: the Runner gains 4 credits as soon as the second run is successful, before breaching R&D (ruling 1; filed, area 11, CR 1.2.1: the credits come after the breach)", () => {
    let s = newGame({
      rd: ["hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["mobius"],
    });
    s = toRunnerAction(s);
    s = act(s, { type: "play_event", cardId: "mobius-1", serverId: "rd" });
    s = walk(s);
    const credits = s.runner.credits;
    s = choose(s, "run-rd");
    s = walk(s, { stop: (x) => Boolean(x.run?.breaching) });
    expect(s.run?.breaching).toBe(true);
    expect(s.runner.credits).toBe(credits + 4);
  });
});

// ---------------------------------------------------------------------------
// Out of the Ashes
// ---------------------------------------------------------------------------

describe("Out of the Ashes", () => {
  it.skip("Out of the Ashes: each copy in the heap makes its own run when the turn begins, the next only after the first run has ended (ruling 1; answered part; filed, area 11, CR 1.2.1: the copies do not run one after the other)", () => {
    let s = newGame({ grip: ["out-of-the-ashes", "out-of-the-ashes"] });
    s = toRunnerAction(s);
    s = act(s, {
      type: "play_event",
      cardId: "out-of-the-ashes-1",
      serverId: "archives",
    });
    s = runnerActionAfter(walk(s));
    s = act(s, {
      type: "play_event",
      cardId: "out-of-the-ashes-2",
      serverId: "archives",
    });
    s = walk(s);
    s = toCorpAction(endTurn(s));
    // A run in progress each time a copy's offer opens.
    const runWhenOffered: boolean[] = [];
    let runs = 0;
    let inRun = false;
    s = playOn(
      s,
      (x) => {
        const ids = choiceIds(x);
        if (
          ids.includes("accept") &&
          x.pendingChoice?.sourceId?.startsWith("out-of-the-ashes")
        ) {
          runWhenOffered.push(Boolean(x.run));
          return "accept";
        }
        return ids.find((id) => id === "run:hq") ?? ids[0]!;
      },
      (x) => {
        if (x.run && !inRun) runs++;
        inRun = Boolean(x.run);
        return (
          x.activeSide === "runner" &&
          x.timingKey === "runner.takeAction" &&
          !x.run &&
          !x.pendingChoice
        );
      },
    );
    expect(s.removedFromGame).toEqual(
      expect.arrayContaining(["out-of-the-ashes-1", "out-of-the-ashes-2"]),
    );
    expect(runWhenOffered).toEqual([false, false]);
    expect(runs).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Follow-up questions (NetrunnerDB pages, rechecked 2026-12-19)
// ---------------------------------------------------------------------------

describe("Always Have a Backup Plan (follow-up)", () => {
  it("Always Have a Backup Plan: when the first run was moved to another server, the second run is on the server attacked when the first run ended (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["sand-storm"],
      grip: ["always-have-a-backup-plan"],
    });
    s = corpInstall(s, "sand-storm-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.corp.credits = 10; // pool for Sand Storm's rez
    s = act(s, {
      type: "play_event",
      cardId: "always-have-a-backup-plan-1",
      serverId: "hq",
    });
    s = walk(s, { rez: ["sand-storm-1"] });
    // Sand Storm moves the run to Archives; the Runner then jacks out.
    s = choose(s, "bullfrog:archives");
    s = walk(s, { stop: (x) => has(x, (a) => a.type === "jack_out") });
    s = take(s, { type: "jack_out" });
    s = walk(s);
    s = pickPart(s, "rerun");
    expect(s.run?.attackedServerId).toBe("archives");
  });
});

describe("Bravado (follow-up)", () => {
  it("Bravado: unrezzed ice the Runner passes counts toward its credits (ruling 1; follow-up)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["bravado"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = act(s, { type: "play_event", cardId: "bravado-1", serverId: "hq" });
    const afterPlay = s.runner.credits;
    // The Corp leaves Ice Wall unrezzed; the Runner passes it.
    s = walk(s);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    expect(s.runner.credits).toBe(afterPlay + 7);
  });
});

describe("By Any Means (follow-up)", () => {
  it.skip("By Any Means: an accessed advanced Project Junebug is trashed before the Corp can pay for its damage (ruling 1; follow-up; filed, area 11, CR 9.2.8b: the accessed card is not trashed before the damage)", () => {
    let s = newGame({
      hq: ["project-junebug"],
      grip: ["by-any-means", "sure-gamble", "diesel"],
    });
    s = corpInstall(s, "project-junebug-1", "new");
    s = act(s, { type: "advance", cardId: "project-junebug-1" });
    const remote = serverOf(s, "project-junebug-1");
    s = toRunnerAction(s);
    s.corp.credits = 10; // the Corp could pay Junebug's 1
    s = play(s, "by-any-means-1");
    const hand = [...s.runner.hand];
    s = act(s, { type: "basic_run", serverId: remote });
    for (let i = 0; i < 10 && (s.run || s.pendingChoice); i++) {
      s = walk(s);
      // If the Corp is offered Junebug's payment, it pays.
      if (s.pendingChoice) {
        const ids = choiceIds(s);
        s = choose(s, ids.includes("pay") ? "pay" : ids[0]!);
      }
    }
    expect(s.corp.discardPile).toContain("project-junebug-1");
    // Only By Any Means' 1 meat damage; Junebug's 2 net damage never comes.
    expect(s.runner.hand.length).toBe(hand.length - 1);
  });
});

describe("Corporate Scandal (follow-up)", () => {
  it("Corporate Scandal: the Runner cannot remove its additional bad publicity to stop The All-Seeing I (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["the-all-seeing-i"],
      grip: ["corporate-scandal", "wasteland"],
    });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the install and the play
    s = runnerInstall(s, "wasteland-1");
    s = play(s, "corporate-scandal-1");
    s.runner.tags = 1; // The All-Seeing I needs a tagged Runner
    s = toCorpAction(endTurn(s));
    expect(s.corp.badPublicity ?? 0).toBe(0);
    s = act(s, { type: "play_operation", cardId: "the-all-seeing-i-1" });
    expect(choiceIds(s).some((id) => /bad|bp|remove/i.test(id))).toBe(false);
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = choose(s, choiceIds(s)[0]!);
    }
    expect(s.runner.discardPile).toContain("wasteland-1");
  });
});

describe("Credit Crash (follow-up)", () => {
  it("Credit Crash: after the Corp pays to prevent its trash, the Runner may still trash the card by paying its trash cost (ruling 1; follow-up)", () => {
    let s = newGame({ hq: ["pad-campaign"], grip: ["credit-crash"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the play and PAD Campaign's trash
    s = act(s, {
      type: "play_event",
      cardId: "credit-crash-1",
      serverId: remote,
    });
    s = walk(s, { stop: (x) => has(x, (a) => a.type === "access_card") });
    s = take(s, { type: "access_card", cardId: "pad-campaign-1" });
    const corpCredits = s.corp.credits;
    // The Corp pays PAD Campaign's rez cost, 2, to prevent the trash.
    s = pickPart(s, "pay");
    expect(s.corp.credits).toBe(corpCredits - 2);
    expect(s.corp.discardPile).not.toContain("pad-campaign-1");
    const runnerCredits = s.runner.credits;
    s = take(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    // PAD Campaign's printed trash cost is 4.
    expect(s.runner.credits).toBe(runnerCredits - 4);
  });
});

describe("Deuces Wild (follow-up)", () => {
  it("Deuces Wild: the Runner cannot choose the same mode twice (ruling 1; follow-up)", () => {
    let s = newGame({ grip: ["deuces-wild"] });
    s = toRunnerAction(s);
    s = play(s, "deuces-wild-1");
    const labels = (s.pendingChoice?.options ?? []).map((o) => o.label);
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      const modes = label.split("; then ");
      expect(new Set(modes).size).toBe(modes.length);
    }
  });
});

describe("Direct Access (follow-up)", () => {
  it("Direct Access: playing as Apex, the Runner may use DaVinci to install a non-virtual resource during its run (ruling 1; follow-up)", () => {
    let s = newGame({
      runnerIdentity: "apex-invasive-predator",
      grip: ["davinci", "paige-piper", "direct-access"],
    });
    s = runnerActionAfter(s);
    // Apex: Paige Piper is not virtual, so it cannot be installed now.
    expect(
      has(s, (a) => a.type === "basic_install" && a.cardId === "paige-piper-1"),
    ).toBe(false);
    s = runnerInstall(s, "davinci-1");
    s = act(s, {
      type: "play_event",
      cardId: "direct-access-1",
      serverId: "archives",
    });
    s = walk(s, {
      stop: (x) =>
        has(
          x,
          (a) => a.type === "use_paid_ability" && a.cardId === "davinci-1",
        ),
    });
    s = take(s, {
      type: "use_paid_ability",
      cardId: "davinci-1",
      abilityId: "davinci-install",
    });
    s = choose(s, "davinci:paige-piper-1");
    expect(s.runner.installed).toContain("paige-piper-1");
  });
});

describe("Glut Cipher (follow-up)", () => {
  it("Glut Cipher: the Corp trashes the HQ cards, so Hostile Infrastructure deals no damage (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: [
        "hostile-infrastructure",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
      ],
      grip: ["glut-cipher", "sure-gamble", "diesel"],
    });
    s = corpInstall(s, "hostile-infrastructure-1", "new");
    s.corp.credits = 10; // pool for Hostile Infrastructure's rez
    s = act(s, { type: "rez_asset", cardId: "hostile-infrastructure-1" });
    // Five Hedge Funds over two turns put 5 cards in Archives.
    s = act(s, { type: "play_operation", cardId: "hedge-fund-1" });
    s = act(s, { type: "play_operation", cardId: "hedge-fund-2" });
    s = toCorpAction(endTurn(toRunnerAction(s)));
    for (const id of ["hedge-fund-3", "hedge-fund-4", "hedge-fund-5"]) {
      s = act(s, { type: "play_operation", cardId: id });
    }
    s = runnerActionAfter(s);
    expect(s.corp.discardPile.length).toBe(5);
    s = act(s, {
      type: "play_event",
      cardId: "glut-cipher-1",
      serverId: "archives",
    });
    const hand = s.runner.hand.filter((id) => id !== "glut-cipher-1");
    s = runnerActionAfter(walk(s));
    expect(s.corp.discardPile.length).toBe(5);
    expect(s.runner.hand).toEqual(hand);
    expect(s.runner.discardPile).toEqual(["glut-cipher-1"]);
  });
});

describe("Harmony AR Therapy (follow-up)", () => {
  it("Harmony AR Therapy: can be played with an empty heap, and then only removes itself from the game (ruling 1; follow-up)", () => {
    let s = newGame({ grip: ["harmony-ar-therapy"] });
    s = toRunnerAction(s);
    expect(s.runner.discardPile).toEqual([]);
    const stack = [...s.runner.deck];
    s = play(s, "harmony-ar-therapy-1");
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = choose(s, choiceIds(s)[0]!);
    }
    expect([...s.runner.deck].sort()).toEqual([...stack].sort());
    expect(s.removedFromGame).toContain("harmony-ar-therapy-1");
  });
});

describe("Information Sifting (follow-up)", () => {
  it("Information Sifting: with too few cards in HQ for two piles, the Runner accesses nothing (ruling 1; follow-up)", () => {
    let s = newGame({ hq: ["pad-campaign"], grip: ["information-sifting"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = toRunnerAction(s);
    expect(s.corp.hand.length).toBe(1);
    s = act(s, {
      type: "play_event",
      cardId: "information-sifting-1",
      serverId: "hq",
    });
    const accessed: string[] = [];
    for (let i = 0; i < 10 && (s.run || s.pendingChoice); i++) {
      s = walk(s, { accessed });
      if (s.pendingChoice) s = choose(s, choiceIds(s)[0]!);
    }
    expect(accessed).toEqual([]);
  });
});

describe("Khusyuk (follow-up)", () => {
  it.skip("Khusyuk: after SYNC BRE's second trace succeeds, the Runner accesses none of the set-aside cards (ruling 1; follow-up; filed, area 11, CR 6.7.4b: question: the engine and the second reader let the Runner access a set-aside card, against the unverified 2019-04-27 ruling)", () => {
    let s = newGame({
      hq: ["sync-bre"],
      rd: ["hedge-fund", "hostile-takeover", "hostile-takeover"],
      grip: ["khusyuk", "corroder"],
    });
    s = corpInstall(s, "sync-bre-1", { ice: "rd" });
    s = toRunnerAction(s);
    s.corp.credits = 10; // pool for SYNC BRE's rez
    s.runner.credits = 5; // pool for Corroder and Khusyuk
    s = runnerInstall(s, "corroder-1");
    s.runner.credits = 3; // exactly Khusyuk's play cost: base link 0, no boost
    s = act(s, { type: "play_event", cardId: "khusyuk-1", serverId: "rd" });
    for (let i = 0; i < 60 && (s.run || s.pendingChoice); i++) {
      s = walk(s, { rez: ["sync-bre-1"] });
      if (s.pendingChoice) {
        const ids = choiceIds(s);
        s = choose(
          s,
          ids.find((id) => id.startsWith("khusyuk-cost")) ??
            ids.find((id) => id.includes("khusyuk")) ??
            ids[0]!,
        );
        continue;
      }
      // Both traces against link 0 with no credits to boost succeed.
      const trace = legalActions(s).find(
        (a) => a.type === "boost_trace" || a.type === "resolve_trace",
      );
      if (trace) {
        s = take(
          s,
          trace.type === "boost_trace" ? { ...trace, credits: 0 } : trace,
        );
        continue;
      }
      const steal = legalActions(s).find((a) => a.type === "steal_agenda");
      if (steal) {
        s = take(s, steal);
        continue;
      }
      if (!s.run) break;
    }
    // The first trace gave its tag; the second leaves nothing to access.
    expect(s.runner.tags).toBe(1);
    expect(s.runner.scoreArea).toEqual([]);
  });
});

describe("Lean and Mean (follow-up)", () => {
  it("Lean and Mean: with three programs at the start of the run, a fourth installed by Clone Chip during the run does not remove the +2 strength (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["wall-of-static"],
      grip: [
        "akamatsu-mem-chip",
        "datasucker",
        "clone-chip",
        "self-modifying-code",
        "cloak",
        "lean-and-mean",
      ],
    });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 20; // pool for the installs, SMC and the play
    s.corp.credits = 10; // pool for Wall of Static's rez
    for (const id of [
      "akamatsu-mem-chip-1",
      "runner-program-1",
      "datasucker-1",
      "clone-chip-1",
    ]) {
      s = runnerInstall(s, id);
    }
    s = runnerActionAfter(endTurn(s));
    // Self-modifying Code trashes itself: a program in the heap.
    s = runnerInstall(s, "self-modifying-code-1");
    s = take(s, {
      type: "use_paid_ability",
      cardId: "self-modifying-code-1",
      abilityId: "smc-search",
    });
    s = pickPart(s, "nothing");
    s = runnerInstall(s, "cloak-1");
    s = act(s, {
      type: "play_event",
      cardId: "lean-and-mean-1",
      serverId: "hq",
    });
    s = walk(s, {
      rez: ["wall-of-static-1"],
      stop: (x) => x.run?.phase === "encounter_ice",
    });
    expect(canBreak(s)).toBe(true);
    s = take(s, {
      type: "use_paid_ability",
      cardId: "clone-chip-1",
      abilityId: "clone-chip-install",
    });
    // Trash no program to make room.
    if (choiceIds(s).includes("choose-cards-done")) {
      s = choose(s, "choose-cards-done");
    }
    if (s.pendingChoice) s = pickPart(s, "self-modifying-code-1");
    expect(s.runner.installed).toContain("self-modifying-code-1");
    expect(canBreak(s)).toBe(true);
  });
});

describe("Marathon (follow-up)", () => {
  it.skip("Marathon: a run moved to another remote and successful there still gives the click and returns Marathon, and the server moved to is the one barred (ruling 1; follow-up; filed, area 13, CR 4.1.2b: a card in both the grip and the play area)", () => {
    let s = newGame({
      hq: ["sand-storm", "pad-campaign", "pad-campaign"],
      grip: ["marathon"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "pad-campaign-2", "new");
    const first = serverOf(s, "pad-campaign-1");
    const second = serverOf(s, "pad-campaign-2");
    s = corpInstall(s, "sand-storm-1", { ice: first });
    s = toRunnerAction(s);
    s.corp.credits = 10; // pool for Sand Storm's rez
    const clicks = s.runner.clicks;
    s = act(s, { type: "play_event", cardId: "marathon-1", serverId: first });
    s = walk(s, { rez: ["sand-storm-1"] });
    s = pickPart(s, second);
    for (let i = 0; i < 10 && (s.run || s.pendingChoice); i++) {
      s = walk(s);
      if (s.pendingChoice) s = choose(s, choiceIds(s)[0]!);
    }
    expect(s.runner.clicks).toBe(clicks);
    expect(s.runner.hand).toContain("marathon-1");
    s = runnerActionAfter(s);
    expect(has(s, (a) => a.type === "basic_run" && a.serverId === second)).toBe(
      false,
    );
    expect(has(s, (a) => a.type === "basic_run" && a.serverId === first)).toBe(
      true,
    );
  });
});

describe("On the Lam", () => {
  it.skip("On the Lam: using its ability does not trigger Wasteland (ruling 1; filed, area 11, CR 1.2.1: the prevention is never offered)", () => {
    let s = newGame({ grip: ["wasteland", "on-the-lam", "account-siphon"] });
    s = toRunnerAction(s);
    s.runner.credits = 20; // pool for the install and the plays
    s = runnerInstall(s, "wasteland-1");
    s = play(s, "on-the-lam-1");
    s = choose(s, "host:wasteland-1");
    s = act(s, {
      type: "play_event",
      cardId: "account-siphon-1",
      serverId: "hq",
    });
    s = walk(s);
    s = choose(s, "siphon:0");
    // Account Siphon's 2 tags: On the Lam's prevention should be offered.
    const prevent = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "on-the-lam-1",
    );
    expect(prevent).toBeDefined();
    const credits = s.runner.credits;
    s = take(s, prevent!);
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = choose(s, choiceIds(s)[0]!);
    }
    expect(s.runner.tags).toBe(0);
    expect(s.runner.discardPile).toContain("on-the-lam-1");
    expect(s.runner.credits).toBe(credits);
  });

  it("On the Lam: Street Peddler cannot install it (ruling 1; follow-up)", () => {
    let s = newGame({
      grip: ["street-peddler"],
      stack: ["on-the-lam", "sure-gamble", "corroder"],
    });
    s = toRunnerAction(s);
    s = runnerInstall(s, "street-peddler-1");
    s = take(s, {
      type: "use_paid_ability",
      cardId: "street-peddler-1",
      abilityId: "street-peddler-install",
    });
    expect(choiceIds(s).some((id) => id.includes("on-the-lam"))).toBe(false);
    expect(choiceIds(s).some((id) => id.includes("corroder-1"))).toBe(true);
  });
});

describe("Out of the Ashes (follow-up)", () => {
  it('Out of the Ashes: making a run with it when the turn begins is not playing it, so Ken "Express" Tenma gains nothing (ruling 1; follow-up)', () => {
    let s = newGame({
      runnerIdentity: "ken-express-tenma-disappeared-clone",
      grip: ["out-of-the-ashes"],
    });
    s = toRunnerAction(s);
    const before = s.runner.credits;
    s = act(s, {
      type: "play_event",
      cardId: "out-of-the-ashes-1",
      serverId: "archives",
    });
    // Control: playing it is a run event played; Ken gives 1 for the 1 paid.
    expect(s.runner.credits).toBe(before);
    s = runnerActionAfter(walk(s));
    s = toCorpAction(endTurn(s));
    const credits = s.runner.credits;
    s = runnerActionAfter(s, (x) => {
      const ids = choiceIds(x);
      if (ids.includes("accept")) return "accept";
      return ids.includes("run:archives") ? "run:archives" : ids[0]!;
    });
    expect(s.removedFromGame).toContain("out-of-the-ashes-1");
    expect(s.runner.credits).toBe(credits);
  });
});

describe("Surge", () => {
  it("Surge: play condition: not playable when no virus counter was placed this turn (Apex's facedown Datasucker gets none from an HQ run)", () => {
    let s = newGame({
      runnerIdentity: "apex-invasive-predator",
      grip: ["datasucker", "surge"],
    });
    // Apex installs Datasucker facedown when the Runner's turn begins.
    s = runnerActionAfter(s, (x) => {
      const ids = choiceIds(x);
      if (ids.includes("apex-fd:datasucker-1")) return "apex-fd:datasucker-1";
      return ids.includes("accept") ? "accept" : declineOrFirst(x);
    });
    expect(s.runner.installed).toEqual(["datasucker-1"]);
    expect(s.cards["datasucker-1"]!.faceup).toBe(false);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = runnerActionAfter(walk(s));
    expect(
      has(s, (a) => a.type === "play_event" && a.cardId === "surge-1"),
    ).toBe(false);
  });

  it("Surge: play condition: playable once a successful HQ run placed a virus counter on a faceup Datasucker (control)", () => {
    // Same position as the facedown case (Apex, Datasucker and Surge in the
    // grip), except Apex's facedown install is declined and Datasucker is
    // installed faceup, so only the faceup status differs.
    let s = newGame({
      runnerIdentity: "apex-invasive-predator",
      grip: ["datasucker", "surge"],
    });
    s = runnerActionAfter(s);
    expect(s.runner.installed).toEqual([]);
    s = runnerInstall(s, "datasucker-1");
    expect(s.cards["datasucker-1"]!.faceup).toBe(true);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = runnerActionAfter(walk(s));
    expect(s.cards["datasucker-1"]!.virusCounters).toBe(1);
    expect(
      has(s, (a) => a.type === "play_event" && a.cardId === "surge-1"),
    ).toBe(true);
  });

  // Decision 2026-11-29 (Nathaniel): CR 2.15.3 "While inactive, a card is
  // still considered a card of the type printed on it, with the exception of
  // facedown installed Runner cards", and CR 8.1.4a "Installed Runner cards
  // that are facedown do not have any characteristics (name, card type, ...)".
  // So virus counters placed on a facedown Datasucker were not placed on "a
  // program", and Surge's "Play only if you placed at least 1 virus counter
  // on a program this turn" is not met.
  it.skip("Surge: cannot be played on a facedown program that got virus counters this turn (decision 2026-11-29, CR 2.15.3; filed, area 12, CR 2.15.3: blocked by the Surge control row, since the faceup control is refused too, so this pass proves nothing; for FX-hidden-sweep-2)", () => {
    let s = newGame({
      runnerIdentity: "apex-invasive-predator",
      grip: ["datasucker", "contaminate", "surge"],
    });
    // Apex: "When your turn begins, you may install 1 card from your grip
    // facedown." It installs Datasucker facedown.
    s = runnerActionAfter(s, (x) => {
      const ids = choiceIds(x);
      if (ids.includes("apex-fd:datasucker-1")) return "apex-fd:datasucker-1";
      return ids.includes("accept") ? "accept" : declineOrFirst(x);
    });
    expect(s.runner.installed).toEqual(["datasucker-1"]);
    expect(s.cards["datasucker-1"]!.faceup).toBe(false);
    // Contaminate: "Place 3 virus counters on an installed Runner card with
    // no hosted virus counters." The facedown Datasucker is such a card.
    s = act(s, { type: "play_event", cardId: "contaminate-1" });
    if (s.pendingChoice) {
      expect(choiceIds(s).some((id) => id.includes("datasucker-1"))).toBe(true);
      const id = choiceIds(s).find((o) => o.includes("datasucker-1"))!;
      s = act(s, { type: "choose_option", optionId: id });
    }
    s = runnerActionAfter(s);
    expect(s.cards["datasucker-1"]!.virusCounters).toBe(3);
    expect(s.cards["datasucker-1"]!.faceup).toBe(false);
    expect(
      has(s, (a) => a.type === "play_event" && a.cardId === "surge-1"),
    ).toBe(false);
  });

  it.skip("Surge: can be played on a faceup program that got virus counters from Contaminate this turn (control; decision 2026-11-29; filed, area 12, CR 1.2.1: Surge does not count virus counters placed by Contaminate)", () => {
    // Same identity and grip as the facedown case; Apex's facedown install is
    // declined and Datasucker is installed faceup, so only the faceup status
    // differs.
    let s = newGame({
      runnerIdentity: "apex-invasive-predator",
      grip: ["datasucker", "contaminate", "surge"],
    });
    s = runnerActionAfter(s);
    expect(s.runner.installed).toEqual([]);
    s = runnerInstall(s, "datasucker-1");
    expect(s.cards["datasucker-1"]!.faceup).toBe(true);
    s = act(s, { type: "play_event", cardId: "contaminate-1" });
    if (s.pendingChoice) {
      const id = choiceIds(s).find((o) => o.includes("datasucker-1"))!;
      s = act(s, { type: "choose_option", optionId: id });
    }
    s = runnerActionAfter(s);
    expect(s.cards["datasucker-1"]!.virusCounters).toBe(3);
    expect(
      has(s, (a) => a.type === "play_event" && a.cardId === "surge-1"),
    ).toBe(true);
  });
});
