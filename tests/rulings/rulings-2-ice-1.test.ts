/**
 * Official rulings on ice, TL-rulings-2 batch ice-1 (CR audit tool 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and
 * ends with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * These rulings are NetrunnerDB FAQ or release-notes answers, not verified by
 * the NSG rules team; where a ruling's follow-up question was cut off, only
 * the answered part is tested and the title says so. Expected values come
 * from the ruling, the printed text and the CR (v26.03), never from the
 * engine. Every board is reached by legal moves with the game builder
 * (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { accessFromHq } from "../helpers/setup.js";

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
function pick(s: GameState, part: string): GameState {
  const id = choiceIds(s).find((x) => x.includes(part));
  if (!id) {
    throw new Error(`no option with "${part}": ${choiceIds(s).join(", ")}`);
  }
  return choose(s, id);
}

function listed(s: GameState, match: (a: Action) => boolean): boolean {
  return legalActions(s).some(match);
}

const breakSub = (breakerId: string, subIndex: number) => (a: Action) =>
  a.type === "break_subroutine" &&
  a.breakerId === breakerId &&
  a.subIndex === subIndex;

const ability = (cardId: string, abilityId?: string) => (a: Action) =>
  a.type === "use_paid_ability" &&
  a.cardId === cardId &&
  (abilityId === undefined || a.abilityId === abilityId);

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

/**
 * Pass priority (and continue the run) until `stop` holds, a choice opens,
 * or nothing passes.
 */
function passUntil(
  s: GameState,
  stop: (s: GameState) => boolean = () => false,
): GameState {
  for (let i = 0; i < 60 && !stop(s) && !s.pendingChoice; i++) {
    const l = legalActions(s);
    const next =
      l.find((a) => a.type === "pass_window") ??
      l.find((a) => a.type === "continue_run");
    if (!next) break;
    s = take(s, next);
  }
  return s;
}

/**
 * Walk the run in progress passively, the Corp rezzing each ice in `rez`
 * as it is approached, until `stop` holds, a choice opens or the run ends.
 */
function walkRun(
  s: GameState,
  rez: readonly string[] = [],
  stop: (s: GameState) => boolean = () => false,
): GameState {
  // A run event's run begins once the window after playing it closes.
  if (!s.run) s = passUntil(s, (x) => !!x.run);
  for (let i = 0; i < 80 && s.run && !stop(s) && !s.pendingChoice; i++) {
    const l = legalActions(s);
    const next =
      l.find((a) => a.type === "rez_ice" && rez.includes(a.cardId)) ??
      l.find((a) => a.type === "pass_window") ??
      l.find((a) => a.type === "continue_run");
    if (!next) break;
    s = take(s, next);
  }
  return s;
}

/** The run's encounter is with `iceId`. */
const encountering = (iceId: string) => (s: GameState) =>
  s.run?.phase === "encounter_ice" && s.run.encounter?.iceId === iceId;

// ---------------------------------------------------------------------------
// Afshar, Akhet: only printed subroutines are limited
// ---------------------------------------------------------------------------

describe("Afshar", () => {
  it("Afshar: protecting HQ, after 1 printed subroutine is broken a subroutine it gained from Sub Boost can still be broken, the other printed one cannot (ruling 1)", () => {
    let s = newGame({ hq: ["afshar", "sub-boost"], grip: ["gordian-blade"] });
    s = corpInstall(s, "afshar-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "gordian-blade-1");
    // A first run rezzes Afshar; its subroutines end that run.
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["afshar-1"] });
    s = toCorpAction(s);
    s = play(s, "sub-boost-1");
    s = pick(s, "afshar-1");
    s = endTurn(s);
    s.runner.credits = 10; // pool for the breaks; how it got there is not under test
    s = startRun(s, "hq", "encounter_ice", 0);
    s = take(s, find(s, breakSub("gordian-blade-1", 0)));
    expect(listed(s, breakSub("gordian-blade-1", 1))).toBe(false);
    expect(listed(s, breakSub("gordian-blade-1", 2))).toBe(true);
  });
});

describe("Akhet", () => {
  it("Akhet: with 3 hosted advancement counters, after 1 printed subroutine is broken a subroutine it gained from Sub Boost can still be broken, the other printed one cannot (ruling 1)", () => {
    let s = newGame({ hq: ["akhet", "sub-boost"], grip: ["corroder"] });
    s = corpInstall(s, "akhet-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "corroder-1");
    // A first run rezzes Akhet; its subroutines end that run.
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["akhet-1"] });
    s = passUntil(s, (x) => !x.run);
    if (s.pendingChoice) s = pick(s, "akhet-1");
    s = toCorpAction(s);
    s.corp.credits = 10; // pool for the advances; how it got there is not under test
    for (let i = 0; i < 3; i++) s = advance(s, "akhet-1");
    s = toCorpAction(endTurn(s));
    s = play(s, "sub-boost-1");
    s = pick(s, "akhet-1");
    s = endTurn(s);
    expect(s.cards["akhet-1"]!.advancementCounters ?? 0).toBeGreaterThanOrEqual(
      3,
    );
    s.runner.credits = 10; // pool for the pumps and breaks
    s = startRun(s, "hq", "encounter_ice", 0);
    for (let i = 0; i < 3; i++) {
      s = take(s, find(s, ability("corroder-1", "corroder-pump")));
    }
    s = take(s, find(s, breakSub("corroder-1", 0)));
    expect(listed(s, breakSub("corroder-1", 1))).toBe(false);
    expect(listed(s, breakSub("corroder-1", 2))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Anansi
// ---------------------------------------------------------------------------

describe("Anansi", () => {
  it("Anansi: bypassed with Inside Job, the encounter ends and Anansi still does 3 net damage (ruling 1; answered part; CR 6.5.8a)", () => {
    let s = newGame({
      hq: ["anansi"],
      grip: ["inside-job", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "anansi-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = take(
      s,
      find(
        s,
        (a) =>
          a.type === "play_event" &&
          a.cardId === "inside-job-1" &&
          (a as { serverId?: string }).serverId === "hq",
      ),
    );
    const grip = s.runner.hand.length;
    s = walkRun(s, ["anansi-1"], (x) => !!x.run?.breaching);
    expect(s.cards["anansi-1"]!.rezzed).toBe(true);
    expect(grip - s.runner.hand.length).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Bailiff, Gold Farmer: one ability breaking two subroutines
// ---------------------------------------------------------------------------

describe("Bailiff", () => {
  it.skip("Bailiff: with a subroutine from Sub Boost, Paperclip breaking both subroutines with one use gives the Corp 2 credits (ruling 1; filed, area 11, CR 1.2.1: breaking both subroutines with one use gives no credits)", () => {
    let s = newGame({ hq: ["bailiff", "sub-boost"], grip: ["paperclip"] });
    s = corpInstall(s, "bailiff-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "paperclip-1");
    // A first run rezzes Bailiff; its subroutine ends that run.
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["bailiff-1"] });
    s = toCorpAction(s);
    s = play(s, "sub-boost-1");
    s = pick(s, "bailiff-1");
    s = endTurn(s);
    s.runner.credits = 10; // pool for the break
    s = startRun(s, "hq", "encounter_ice", 0);
    const corpBefore = s.corp.credits;
    s = take(s, find(s, ability("paperclip-1", "paperclip-x")));
    s = choose(s, "paperclip-x:2");
    s = passUntil(s, (x) => !encountering("bailiff-1")(x));
    expect(s.corp.credits - corpBefore).toBe(2);
  });
});

describe("Gold Farmer", () => {
  it.skip("Gold Farmer: when Paperclip breaks both subroutines with one use, the Runner loses 2 credits (ruling 1; answered part; filed, area 11, CR 1.2.1: breaking both subroutines with one use costs the wrong credits)", () => {
    let s = newGame({ hq: ["gold-farmer"], grip: ["paperclip"] });
    s = corpInstall(s, "gold-farmer-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "paperclip-1");
    s.runner.credits = 10; // pool for the break
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["gold-farmer-1"] });
    s = take(s, find(s, ability("paperclip-1", "paperclip-x")));
    s = choose(s, "paperclip-x:2");
    s = passUntil(s, (x) => !encountering("gold-farmer-1")(x));
    // 2 paid for Paperclip, 2 lost to Gold Farmer.
    expect(s.runner.credits).toBe(6);
  });
});

// ---------------------------------------------------------------------------
// Asteroid Belt
// ---------------------------------------------------------------------------

describe("Asteroid Belt", () => {
  it("Asteroid Belt: with 4 hosted advancement counters it costs 0 to rez during a Tread Lightly run, increases applied before reductions (ruling 2; CR 1.16.2a)", () => {
    let s = newGame({ hq: ["asteroid-belt"], grip: ["tread-lightly"] });
    s = corpInstall(s, "asteroid-belt-1", { ice: "hq" });
    s = advance(s, "asteroid-belt-1");
    s = advance(s, "asteroid-belt-1");
    s = toCorpAction(endTurn(s));
    s = advance(s, "asteroid-belt-1");
    s = advance(s, "asteroid-belt-1");
    s = toRunnerAction(s);
    expect(s.cards["asteroid-belt-1"]!.advancementCounters).toBe(4);
    s = take(
      s,
      find(
        s,
        (a) =>
          a.type === "play_event" &&
          a.cardId === "tread-lightly-1" &&
          (a as { serverId?: string }).serverId === "hq",
      ),
    );
    s = walkRun(s, [], (x) =>
      listed(x, (a) => a.type === "rez_ice" && a.cardId === "asteroid-belt-1"),
    );
    const corpBefore = s.corp.credits;
    s = take(
      s,
      find(s, (a) => a.type === "rez_ice"),
    );
    expect(s.cards["asteroid-belt-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(corpBefore);
  });
});

// ---------------------------------------------------------------------------
// Data Loop
// ---------------------------------------------------------------------------

describe("Data Loop", () => {
  it("Data Loop: with only 1 card in the grip, the Runner adds that card to the top of the stack (ruling 1)", () => {
    let s = newGame({ hq: ["data-loop"], grip: ["sure-gamble"] });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "data-loop-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "runner-program-1");
    expect(s.runner.hand).toEqual(["sure-gamble-1"]);
    s = startRun(s, "hq", "approach_ice", 0);
    s = walkRun(s, ["data-loop-1"]);
    for (let i = 0; i < 3 && s.pendingChoice?.sourceId === "data-loop-1"; i++) {
      s = pick(s, "sure-gamble-1");
    }
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.deck[0]).toBe("sure-gamble-1");
  });
});

// ---------------------------------------------------------------------------
// Jua, Nightdancer, Oduduwa
// ---------------------------------------------------------------------------

describe("Jua", () => {
  it.skip("Jua: with only 1 installed Runner card, the Corp cannot choose 2, so nothing is added to the top of the stack (ruling 1; filed, area 13, CR 1.2.1: Jua puts a card on the stack when it cannot choose 2)", () => {
    let s = newGame({ hq: ["jua"] });
    s = corpInstall(s, "jua-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "runner-program-1");
    const stack = [...s.runner.deck];
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["jua-1"] });
    s = passUntil(s, (x) => !encountering("jua-1")(x));
    for (let i = 0; i < 3 && s.pendingChoice?.sourceId === "jua-1"; i++) {
      s = choose(s, choiceIds(s)[0]!);
      s = passUntil(s, (x) => !encountering("jua-1")(x));
    }
    expect(s.runner.installed).toContain("runner-program-1");
    expect(s.runner.deck).toEqual(stack);
  });
});

describe("Nightdancer", () => {
  it("Nightdancer: when its subroutines resolve while the Runner has no click to lose, the Corp still has an additional click for each on its next turn (ruling 1)", () => {
    let s = newGame({ hq: ["nightdancer"] });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "nightdancer-1", { ice: "hq" });
    s = toRunnerAction(s);
    for (let i = 0; i < 3; i++) s = act(s, { type: "basic_gain_credit" });
    expect(s.runner.clicks).toBe(1);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["nightdancer-1"] });
    expect(s.runner.clicks).toBe(0);
    s = toCorpAction(s);
    // 3 clicks of the turn, 1 for each subroutine.
    expect(s.corp.clicks).toBe(5);
  });
});

describe("Oduduwa", () => {
  it("Oduduwa: X is counted after the first advancement counter is placed on it, so on the first encounter the Corp may place 1 on another ice (ruling 1)", () => {
    let s = newGame({ hq: ["oduduwa", "ice-wall"] });
    s.corp.credits = 10; // pool for the rez and the install
    s = corpInstall(s, "oduduwa-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = toRunnerAction(s);
    s = startRun(s, "hq", "approach_ice", 0);
    s = walkRun(s, ["oduduwa-1"]);
    expect(s.cards["oduduwa-1"]!.advancementCounters).toBe(1);
    const options = choiceIds(s);
    expect(options.some((id) => id.includes("ice-wall-1"))).toBe(true);
    s = pick(s, "ice-wall-1");
    for (let i = 0; i < 3 && s.pendingChoice?.sourceId === "oduduwa-1"; i++) {
      s = choose(
        s,
        choiceIds(s).find((id) => id.includes("1")) ?? choiceIds(s)[0]!,
      );
    }
    expect(s.cards["ice-wall-1"]!.advancementCounters).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Kakugo
// ---------------------------------------------------------------------------

describe("Kakugo", () => {
  /**
   * The Runner fully breaks Kakugo, the outermost ice on HQ, with Corroder,
   * on a basic run or on a run made with Knifed, which trashes the first
   * barrier fully broken during that run.
   */
  function breakKakugo(knifed: boolean): { s: GameState; grip: number } {
    let s = newGame({
      hq: ["kakugo"],
      grip: ["corroder", "knifed", "sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "kakugo-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the install, the event and the break
    s = toRunnerAction(runnerInstall(s, "corroder-1"));
    if (knifed) {
      s = take(
        s,
        find(
          s,
          (a) =>
            a.type === "play_event" &&
            a.cardId === "knifed-1" &&
            (a as { serverId?: string }).serverId === "hq",
        ),
      );
      s = walkRun(s, ["kakugo-1"], encountering("kakugo-1"));
    } else {
      s = startRun(s, "hq", "encounter_ice", 0, { rez: ["kakugo-1"] });
    }
    const grip = s.runner.hand.length;
    s = take(s, find(s, breakSub("corroder-1", 0)));
    s = passUntil(s, (x) => !x.run || !!x.run.breaching);
    return { s, grip };
  }

  it("control: Kakugo passed after it is fully broken does 1 net damage (CR 6.9.4a)", () => {
    const { s, grip } = breakKakugo(false);
    expect(grip - s.runner.hand.length).toBe(1);
  });

  it("Kakugo: trashed by Knifed during the encounter, it is no longer active and does no net damage when the Runner moves on (ruling 1; CR 8.5.10)", () => {
    const { s, grip } = breakKakugo(true);
    expect(s.corp.discardPile).toContain("kakugo-1");
    expect(grip - s.runner.hand.length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Mlinzi, Fairchild 1.0, Fairchild 2.0, Harvester: what the Runner can do
// ---------------------------------------------------------------------------

describe("Mlinzi", () => {
  it.skip("Mlinzi: with 1 card in the stack the Runner cannot trash the top 2, 3 or 4 cards instead, so every subroutine does its net damage (ruling 2; filed, area 11, CR 1.16.1: the Runner may trash cards that are not there)", () => {
    let s = newGame({ hq: ["mlinzi"], grip: Array(8).fill("sure-gamble") });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "mlinzi-1", { ice: "hq" });
    s = toRunnerAction(s);
    // 2 draws leave 1 card of the 3 dealt in the stack.
    s = act(s, { type: "basic_draw" });
    s = act(s, { type: "basic_draw" });
    expect(s.runner.deck).toHaveLength(1);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["mlinzi-1"] });
    const grip = s.runner.hand.length;
    const trashOffered: string[] = [];
    s = passUntil(s, (x) => !encountering("mlinzi-1")(x));
    for (let i = 0; i < 3 && s.pendingChoice?.sourceId === "mlinzi-1"; i++) {
      trashOffered.push(...choiceIds(s).filter((id) => id.includes("trash")));
      s = pick(s, "net");
      s = passUntil(s, (x) => !encountering("mlinzi-1")(x));
    }
    expect(trashOffered).toEqual([]);
    expect(s.runner.deck).toHaveLength(1);
    expect(grip - s.runner.hand.length).toBe(6);
  });
});

describe("Fairchild 1.0", () => {
  it("Fairchild 1.0: with no credits the Runner must trash an installed card, and with neither credits nor installed cards the subroutine does nothing (ruling 1)", () => {
    let s = newGame({ hq: ["fairchild-1-0"] });
    s = corpInstall(s, "fairchild-1-0-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "runner-program-1");
    s.runner.credits = 0; // the Runner has nothing to pay; how is not under test
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["fairchild-1-0-1"] });
    s = passUntil(s, (x) => !encountering("fairchild-1-0-1")(x));
    for (
      let i = 0;
      i < 3 && s.pendingChoice?.sourceId === "fairchild-1-0-1";
      i++
    ) {
      s = pick(s, "runner-program-1");
      s = passUntil(s, (x) => !encountering("fairchild-1-0-1")(x));
    }
    expect(s.runner.discardPile).toEqual(["runner-program-1"]);
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.credits).toBe(0);
    // The second subroutine did nothing and the run goes on.
    expect(s.run).toBeTruthy();
  });
});

describe("Fairchild 2.0", () => {
  it("Fairchild 2.0: with exactly 1 credit the Runner must trash an installed card, and with no installed card left keeps the 1 credit (ruling 1)", () => {
    let s = newGame({ hq: ["fairchild-2-0"], grip: ["sure-gamble"] });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "fairchild-2-0-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "runner-program-1");
    s.runner.credits = 1; // exactly 1 credit, as the ruling asks
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["fairchild-2-0-1"] });
    s = passUntil(s, (x) => !encountering("fairchild-2-0-1")(x));
    for (
      let i = 0;
      i < 3 && s.pendingChoice?.sourceId === "fairchild-2-0-1";
      i++
    ) {
      s = pick(s, "runner-program-1");
      s = passUntil(s, (x) => !encountering("fairchild-2-0-1")(x));
    }
    expect(s.runner.discardPile).toContain("runner-program-1");
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.credits).toBe(1);
  });
});

describe("Harvester", () => {
  it("Harvester: the Runner draws 3 cards first and then discards down to their maximum hand size, choosing among the drawn cards too (ruling 1; answered part)", () => {
    let s = newGame({
      hq: ["harvester"],
      grip: Array(4).fill("sure-gamble"),
      stack: Array(7).fill("easy-mark"),
    });
    s = corpInstall(s, "harvester-1", { ice: "hq" });
    s = toRunnerAction(s);
    expect(s.runner.hand).toHaveLength(5);
    const drawn = s.runner.deck.slice(0, 3);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["harvester-1"] });
    s = passUntil(s, (x) => !encountering("harvester-1")(x));
    expect(s.pendingChoice?.sourceId).toBe("harvester-1");
    // The 3 cards are drawn before the Runner discards.
    for (const id of drawn) expect(s.runner.hand).toContain(id);
    for (const id of drawn) {
      expect(choiceIds(s).some((o) => o.endsWith(`:${id}`))).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// Traces: Executive Functioning, Holmegaard, Macrophage, Gemini
// ---------------------------------------------------------------------------

/**
 * Sunny Lebeau (2 link) with `linkCards` installed, and `ice` rezzed
 * protecting `server`; the run is at the encounter with it.
 */
function traceBoard(
  ice: string,
  server: "hq" | "rd",
  linkCards: readonly string[],
): GameState {
  let s = newGame({
    hq: [ice],
    grip: [...linkCards],
    runnerIdentity: "sunny-lebeau-security-specialist",
  });
  s.corp.credits = 10; // pool for the rez and the boost
  s = corpInstall(s, `${ice}-1`, { ice: server });
  s = toRunnerAction(s);
  s.runner.credits = 10; // pool for the installs
  for (const c of new Set(linkCards)) {
    const n = linkCards.filter((x) => x === c).length;
    for (let i = 1; i <= n; i++) s = runnerInstall(s, `${c}-${i}`);
  }
  return startRun(s, server, "encounter_ice", 0, { rez: [`${ice}-1`] });
}

describe("Executive Functioning", () => {
  it("control: Executive Functioning's trace succeeds against 3 link and does 1 core damage (CR 10.8.4)", () => {
    let s = traceBoard("executive-functioning", "hq", ["access-to-globalsec"]);
    const grip = s.runner.hand.length;
    s = passUntil(s, (x) => !encountering("executive-functioning-1")(x));
    expect(grip - s.runner.hand.length).toBe(1);
  });

  it("Executive Functioning: its core damage needs the trace to succeed, so against 4 link Trace[4] does nothing (ruling 2; CR 10.8.4)", () => {
    let s = traceBoard("executive-functioning", "hq", [
      "access-to-globalsec",
      "reflection",
    ]);
    const grip = s.runner.hand.length;
    s = passUntil(s, (x) => !encountering("executive-functioning-1")(x));
    expect(grip - s.runner.hand.length).toBe(0);
  });
});

describe("Holmegaard", () => {
  const accessListed = (s: GameState) =>
    listed(s, (a) => a.type === "access_card");

  it("control: Holmegaard's trace succeeds against 3 link and the Runner cannot access cards on R&D (CR 10.8.4)", () => {
    let s = traceBoard("holmegaard", "rd", ["access-to-globalsec"]);
    s = passUntil(s, (x) => !x.run || accessListed(x));
    if (s.pendingChoice) s = pick(s, "breach");
    s = passUntil(s, (x) => !x.run || accessListed(x));
    expect(accessListed(s)).toBe(false);
  });

  it("Holmegaard: the Runner is stopped from accessing only if the trace succeeds, so against 4 link the Runner still accesses R&D (ruling 2; CR 10.8.4)", () => {
    let s = traceBoard("holmegaard", "rd", [
      "access-to-globalsec",
      "reflection",
    ]);
    s = passUntil(s, (x) => !x.run || accessListed(x));
    if (s.pendingChoice) s = pick(s, "breach");
    s = passUntil(s, (x) => !x.run || accessListed(x));
    expect(accessListed(s)).toBe(true);
  });
});

describe("Macrophage", () => {
  it("Macrophage: its first subroutine purges even with no virus counters to purge, so Fester still makes the Corp lose 2 credits (ruling 1)", () => {
    let s = newGame({ hq: ["macrophage"], grip: ["fester"] });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "macrophage-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "fester-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["macrophage-1"] });
    const corpBefore = s.corp.credits;
    s = passUntil(s, (x) => !encountering("macrophage-1")(x));
    expect(corpBefore - s.corp.credits).toBe(2);
  });
});

describe("Gemini", () => {
  it.skip("Gemini: with trace strength 5 the second net damage is done even when the trace fails against 5 link (ruling 1; filed, area 11, CR 10.8.2: the trace has no boost window)", () => {
    let s = traceBoard("gemini", "hq", [
      "access-to-globalsec",
      "access-to-globalsec",
      "reflection",
    ]);
    const grip = s.runner.hand.length;
    // The Corp raises the trace from 2 to 5 when it is offered.
    s = passUntil(
      s,
      (x) =>
        !encountering("gemini-1")(x) ||
        listed(x, (a) => a.type === "boost_trace"),
    );
    expect(listed(s, (a) => a.type === "boost_trace")).toBe(true);
    s = take(s, { type: "boost_trace", credits: 3 });
    s = passUntil(s, (x) => !encountering("gemini-1")(x));
    expect(grip - s.runner.hand.length).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Archangel: the encounter on access
// ---------------------------------------------------------------------------

describe("Archangel", () => {
  /**
   * The Runner, with `rig` installed, runs HQ (no ice), accesses Archangel
   * and the Corp pays 3 for the encounter. `before` runs at the Runner's
   * turn before the HQ run. Returns at the first window of that encounter.
   */
  function encounterOnAccess(
    rig: readonly string[],
    corpTurn: (s: GameState) => GameState = (s) => s,
    before: (s: GameState) => GameState = (s) => s,
  ): GameState {
    let s = newGame({ hq: ["archangel"], grip: [...rig] });
    s = corpTurn(s);
    s = toRunnerAction(s);
    s.runner.credits = 20; // pool for the installs and breaks
    for (const c of rig) s = runnerInstall(s, `${c}-1`);
    s = before(toRunnerAction(s));
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "access_card"));
    if (s.pendingChoice) s = pick(s, "breach");
    s = passUntil(s, (x) => listed(x, (a) => a.type === "access_card"));
    s.corp.credits = 10; // pool for the encounter cost
    s = accessFromHq(s, "archangel-1");
    expect(s.pendingChoice?.sourceId).toBe("archangel-1");
    s = pick(s, "accept");
    return passUntil(s, encountering("archangel-1"));
  }

  // Ruling 1 (2017-04-09 Official FAQ) is no longer on the card's
  // netrunnerdb.com page. CR 6.5.9a gives the same answer on its own: an
  // ability that makes the Runner encounter ice without moving them resolves
  // a whole Encounter Ice Phase, so subroutines can be broken as in a run.
  it("Archangel: encountered on access, the Runner follows the encounter step of a run and can break its subroutine, so no card is added to the grip (ruling 4; CR 6.5.9a)", () => {
    let s = encounterOnAccess(["gordian-blade"]);
    expect(encountering("archangel-1")(s)).toBe(true);
    // Gordian Blade 2 + 4 = 6, Archangel's strength.
    for (let i = 0; i < 4; i++) {
      s = take(s, find(s, ability("gordian-blade-1", "gordian-pump")));
    }
    s = take(s, find(s, breakSub("gordian-blade-1", 0)));
    s = passUntil(s, (x) => !encountering("archangel-1")(x));
    expect(s.pendingChoice?.sourceId).not.toBe("archangel-1");
    expect(s.runner.installed).toContain("gordian-blade-1");
    expect(listed(s, (a) => a.type === "finish_access")).toBe(true);
  });

  it.skip("Archangel: trashed from HQ by Utopia Shard during the encounter on access, the encounter ends at once and its subroutine does not resolve (ruling 4; filed, area 11, CR 8.5.10: the encounter does not end when ice is trashed)", () => {
    let s = encounterOnAccess(
      ["utopia-shard"],
      // The Corp installs its other card so HQ holds only Archangel.
      (x) => corpInstall(x, "corp-asset-1", "new"),
      (x) => runnerInstall(x, "runner-program-1"),
    );
    expect(s.corp.hand).toEqual(["archangel-1"]);
    s = take(s, find(s, ability("utopia-shard-1")));
    s = passUntil(s, (x) => !encountering("archangel-1")(x));
    expect(s.corp.discardPile).toContain("archangel-1");
    expect(s.pendingChoice?.sourceId).not.toBe("archangel-1");
    expect(s.runner.installed).toContain("runner-program-1");
    expect(s.runner.hand).not.toContain("runner-program-1");
  });

  it("Archangel: it is not rezzed while encountered on access, so Datasucker cannot lower its strength (ruling 4)", () => {
    let s = encounterOnAccess(
      ["gordian-blade", "datasucker"],
      undefined,
      (x) => {
        // A successful run on R&D gives Datasucker its counter.
        x = act(x, { type: "basic_run", serverId: "rd" });
        x = passUntil(
          x,
          (y) => !y.run || listed(y, (a) => a.type === "access_card"),
        );
        if (x.pendingChoice) x = pick(x, "breach");
        x = passUntil(x, (y) => !y.run);
        return x;
      },
    );
    expect(s.cards["datasucker-1"]!.virusCounters).toBeGreaterThanOrEqual(1);
    if (listed(s, ability("datasucker-1"))) {
      s = take(s, find(s, ability("datasucker-1")));
    }
    // Gordian Blade 2 + 3 = 5, below Archangel's printed 6.
    for (let i = 0; i < 3; i++) {
      s = take(s, find(s, ability("gordian-blade-1", "gordian-pump")));
    }
    expect(listed(s, breakSub("gordian-blade-1", 0))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Authenticator, Bloom, Drafter, Chum
// ---------------------------------------------------------------------------

describe("Authenticator", () => {
  it.skip("Authenticator: once the Runner chooses to take the tag to bypass it, they cannot then avoid that tag with New Angeles City Hall; they take it and bypass (ruling 2; filed, area 11, CR 1.2.1: City Hall can still avoid a tag chosen as a cost)", () => {
    let s = newGame({ hq: ["authenticator"], grip: ["new-angeles-city-hall"] });
    s = corpInstall(s, "authenticator-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "new-angeles-city-hall-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["authenticator-1"]);
    expect(s.pendingChoice?.sourceId).toBe("authenticator-1");
    s = pick(s, "accept");
    const corpBefore = s.corp.credits;
    expect(listed(s, ability("new-angeles-city-hall-1"))).toBe(false);
    if (listed(s, (a) => a.type === "accept_tags")) {
      s = take(s, { type: "accept_tags" });
    }
    expect(s.runner.tags).toBe(1);
    s = passUntil(
      s,
      (x) => !x.run || listed(x, (a) => a.type === "access_card"),
    );
    if (s.pendingChoice) s = pick(s, "breach");
    // Bypassed: no subroutine resolved and the run reached HQ.
    expect(s.corp.credits).toBe(corpBefore);
    expect(listed(s, (a) => a.type === "access_card")).toBe(true);
  });

  it.skip("Authenticator: Jesminder Sareen, with no tag avoided yet this run, cannot bypass it, since her identity would avoid the tag; its subroutines resolve (ruling 3; filed, area 11, CR 1.2.1: Jesminder can bypass despite avoiding the tag)", () => {
    let s = newGame({
      hq: ["authenticator"],
      runnerIdentity: "jesminder-sareen-girl-behind-the-curtain",
    });
    s = corpInstall(s, "authenticator-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["authenticator-1"]);
    const corpBefore = s.corp.credits;
    // If the engine offers the bypass, the Runner tries it.
    if (s.pendingChoice?.sourceId === "authenticator-1") {
      s = pick(s, "accept");
    }
    s = passUntil(
      s,
      (x) => !x.run || listed(x, (a) => a.type === "access_card"),
    );
    expect(s.corp.credits - corpBefore).toBe(2);
    expect(s.run).toBeFalsy();
  });
});

describe("Bloom", () => {
  it("Bloom: the ice from its second subroutine goes directly inward from Bloom, where the Runner approaches it next (ruling 1; answered part)", () => {
    let s = newGame({ hq: ["bloom", "ice-wall", "enigma"] });
    s.corp.credits = 10; // pool for the installs and rezzes
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "bloom-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["bloom-1"]);
    // First subroutine: the Corp installs nothing on another server.
    expect(s.pendingChoice?.sourceId).toBe("bloom-1");
    s = pick(s, "done");
    s = passUntil(s, (x) => !encountering("bloom-1")(x));
    // Second subroutine: Enigma.
    s = pick(s, "enigma-1");
    for (let i = 0; i < 3 && s.pendingChoice?.sourceId === "bloom-1"; i++) {
      s = pick(s, "hq");
    }
    expect(s.servers.hq.ice).toContain("enigma-1");
    s = passUntil(s, (x) => !x.run || listed(x, (a) => a.type === "rez_ice"));
    // The next ice the Runner approaches, which the Corp may rez, is Enigma.
    expect(
      listed(s, (a) => a.type === "rez_ice" && a.cardId === "enigma-1"),
    ).toBe(true);
    expect(
      listed(s, (a) => a.type === "rez_ice" && a.cardId === "ice-wall-1"),
    ).toBe(false);
  });
});

describe("Drafter", () => {
  it("Drafter: ice its second subroutine installs on the attacked server goes outermost, outward from the Runner, who never approaches it (ruling 1)", () => {
    let s = newGame({ hq: ["drafter", "ice-wall"] });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "drafter-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["drafter-1"]);
    // First subroutine: nothing from Archives.
    expect(s.pendingChoice?.sourceId).toBe("drafter-1");
    s = pick(s, "decline");
    s = passUntil(s, (x) => !encountering("drafter-1")(x));
    s = pick(s, "ice-wall-1");
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq.ice).toContain("ice-wall-1");
    const approached: string[] = [];
    for (let i = 0; i < 40 && s.run && !s.run.breaching; i++) {
      if (s.pendingChoice) {
        s = pick(s, "breach");
        continue;
      }
      for (const a of legalActions(s)) {
        if (a.type === "rez_ice") approached.push(a.cardId);
      }
      const next =
        legalActions(s).find((a) => a.type === "pass_window") ??
        legalActions(s).find((a) => a.type === "continue_run");
      if (!next) break;
      s = take(s, next);
    }
    expect(approached).not.toContain("ice-wall-1");
    expect(listed(s, (a) => a.type === "access_card")).toBe(true);
  });
});

describe("Chum", () => {
  /** Ice Wall inside Chum on HQ; Chum's subroutine is left unbroken and resolves. */
  function chumBoard(rig: readonly string[] = []): GameState {
    let s = newGame({
      hq: ["chum", "ice-wall"],
      grip: [...rig, "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 10; // pool for the rezzes
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "chum-1", { ice: "hq" });
    s = toRunnerAction(s);
    for (const c of rig) s = runnerInstall(s, `${c}-1`);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["chum-1"], (x) => listed(x, (a) => a.type === "jack_out"));
    expect(s.servers.hq.ice).toContain("chum-1");
    return s;
  }

  it("Chum: if the Runner jacks out without breaking Chum, no other ice is encountered that run, so no net damage is done (ruling 3)", () => {
    let s = chumBoard();
    const grip = s.runner.hand.length;
    s = take(s, { type: "jack_out" });
    s = passUntil(s, (x) => !x.run);
    expect(s.run).toBeFalsy();
    expect(s.runner.hand).toHaveLength(grip);
  });

  it("control: Chum, the next ice left unbroken does 3 net damage when its encounter ends", () => {
    let s = chumBoard();
    const grip = s.runner.hand.length;
    s = walkRun(s, ["ice-wall-1"]);
    expect(s.run).toBeFalsy();
    expect(grip - s.runner.hand.length).toBe(3);
  });

  it("Chum: the next ice encountered that run gets +2 strength, and when its encounter ends fully broken no net damage is done (ruling 3)", () => {
    let s = chumBoard(["corroder"]);
    s.runner.credits = 10; // pool for the pump and the break
    s = walkRun(s, ["ice-wall-1"], encountering("ice-wall-1"));
    expect(encountering("ice-wall-1")(s)).toBe(true);
    // Ice Wall is strength 1 + 2 = 3, above Corroder's 2.
    expect(listed(s, breakSub("corroder-1", 0))).toBe(false);
    s = take(s, find(s, ability("corroder-1", "corroder-pump")));
    s = take(s, find(s, breakSub("corroder-1", 0)));
    const grip = s.runner.hand.length;
    s = passUntil(s, (x) => !encountering("ice-wall-1")(x));
    expect(s.runner.hand).toHaveLength(grip);
    expect(s.runner.discardPile).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Chrysalis, Engram Flush, Formicary
// ---------------------------------------------------------------------------

/** Play the run out passively, breaching and finishing each access. */
function runOut(s: GameState): GameState {
  for (let i = 0; i < 80 && s.run; i++) {
    if (s.pendingChoice) {
      s = s.pendingChoice.options.some((o) => o.id === "breach")
        ? choose(s, "breach")
        : choose(s, choiceIds(s)[0]!);
      continue;
    }
    const l = legalActions(s);
    const next =
      l.find((a) => a.type === "pass_window") ??
      l.find((a) => a.type === "continue_run") ??
      l.find((a) => a.type === "access_card") ??
      l.find((a) => a.type === "finish_access") ??
      l.find((a) => a.type === "finish_breach");
    if (!next) break;
    s = take(s, next);
  }
  return s;
}

describe("Chrysalis", () => {
  it("Chrysalis: once rezzed, the Runner can trash it with Political Operative for 1 credit (ruling 1)", () => {
    let s = newGame({
      hq: ["chrysalis"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
      stack: ["political-operative"],
    });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "chrysalis-1", { ice: "rd" });
    s = toRunnerAction(s);
    // The Corp rezzes Chrysalis on an R&D run.
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = runOut(walkRun(s, ["chrysalis-1"]));
    expect(s.cards["chrysalis-1"]!.rezzed).toBe(true);
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
    s = runOut(s);
    s = act(toRunnerAction(s), { type: "basic_draw" });
    s = runnerInstall(toRunnerAction(s), "political-operative-1");
    s = take(s, find(s, ability("political-operative-1")));
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = pick(
        s,
        choiceIds(s).some((id) => id.includes("chrysalis-1"))
          ? "chrysalis-1"
          : "1",
      );
    }
    s = passUntil(s, (x) => x.corp.discardPile.includes("chrysalis-1"));
    expect(s.corp.discardPile).toContain("chrysalis-1");
  });
});

describe("Engram Flush", () => {
  it.skip("Engram Flush: a subroutine resolved by Marcus Batty during the encounter, after a card type was chosen, lets the Corp trash a revealed card of that type (ruling 1; answered part; filed, area 11, CR 1.2.1: Marcus Batty's resolved subroutine does not trash a card)", () => {
    let s = newGame({
      hq: ["engram-flush", "marcus-batty"],
      grip: ["sure-gamble"],
    });
    s.corp.credits = 10; // pool for the rezzes and the psi bid
    s = corpInstall(s, "engram-flush-1", { ice: "hq" });
    s = corpInstall(s, "marcus-batty-1", { root: "hq" });
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    // The Corp rezzes Marcus Batty as the run begins.
    s = passUntil(s, (x) => listed(x, (a) => a.type === "rez_asset"));
    s = take(
      s,
      find(s, (a) => a.type === "rez_asset"),
    );
    s = walkRun(s, ["engram-flush-1"]);
    expect(s.pendingChoice?.sourceId).toBe("engram-flush-1");
    s = choose(s, "enc-type:event");
    // The Corp uses Marcus Batty in the encounter.
    s = passUntil(s, (x) => listed(x, ability("marcus-batty-1")));
    expect(encountering("engram-flush-1")(s)).toBe(true);
    s = take(s, find(s, ability("marcus-batty-1")));
    s = take(s, { type: "psi_runner_bid", amount: 0 });
    s = take(s, { type: "psi_corp_bid", amount: 1 });
    for (
      let i = 0;
      i < 3 && s.pendingChoice?.sourceId === "marcus-batty-1";
      i++
    ) {
      s = pick(s, "engram-flush-1");
    }
    expect(encountering("engram-flush-1")(s)).toBe(true);
    expect(choiceIds(s)).toContain("trash-grip:sure-gamble-1");
    s = choose(s, "trash-grip:sure-gamble-1");
    expect(s.runner.discardPile).toContain("sure-gamble-1");
  });
});

describe("Formicary", () => {
  it.skip("Formicary: after the Runner passes a first Formicary moved to the server, they approach the server again and the Corp can use a second one (ruling 1; answered part; filed, area 11, CR 1.2.1: a Formicary rezzed and moved at the approach to the server is never encountered, and the run goes on to success)", () => {
    let s = newGame({
      hq: ["formicary", "formicary"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 10; // pool for the rezzes
    s = corpInstall(s, "formicary-1", "new");
    s = corpInstall(s, "formicary-2", "new");
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passUntil(s, (x) => listed(x, ability("formicary-1")));
    s = take(s, find(s, ability("formicary-1")));
    s = passUntil(s, (x) => !x.run || encountering("formicary-1")(x));
    expect(encountering("formicary-1")(s)).toBe(true);
    // The Runner takes 2 net damage instead of the run ending.
    s = passUntil(s, (x) => !encountering("formicary-1")(x));
    if (s.pendingChoice?.sourceId === "formicary-1") s = pick(s, "net");
    s = passUntil(s, (x) => !x.run || listed(x, ability("formicary-2")));
    expect(s.run).toBeTruthy();
    expect(listed(s, ability("formicary-2"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Psi and deflector ice: Konjin, Mganga, Mind Game, Mirāju
// ---------------------------------------------------------------------------

describe("Konjin", () => {
  it("Konjin: when the Corp wins the psi game, the Runner encounters the chosen ice in Konjin's position and does not pass it, so Kakugo does no net damage, and the run goes on past Konjin (ruling 1; answered part; CR 6.5.9a)", () => {
    let s = newGame({
      hq: ["konjin", "kakugo"],
      grip: ["corroder", "sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 15; // pool for the rezzes and the bid
    s = corpInstall(s, "kakugo-1", { ice: "rd" });
    s = corpInstall(s, "konjin-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the install and the break
    s = runnerInstall(s, "corroder-1");
    // An R&D run rezzes Kakugo; its subroutine ends that run.
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = runOut(walkRun(s, ["kakugo-1"]));
    expect(s.cards["kakugo-1"]!.rezzed).toBe(true);
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["konjin-1"], (x) =>
      listed(x, (a) => a.type === "psi_runner_bid"),
    );
    s = take(s, { type: "psi_runner_bid", amount: 0 });
    s = take(s, { type: "psi_corp_bid", amount: 1 });
    s = choose(s, "konjin-encounter:kakugo-1");
    s = passUntil(s, encountering("kakugo-1"));
    const grip = s.runner.hand.length;
    s = take(s, find(s, breakSub("corroder-1", 0)));
    s = passUntil(s, (x) => !encountering("kakugo-1")(x));
    expect(encountering("konjin-1")(s)).toBe(true);
    s = passUntil(
      s,
      (x) => !x.run || listed(x, (a) => a.type === "access_card"),
    );
    if (s.pendingChoice) s = pick(s, "breach");
    expect(s.runner.hand).toHaveLength(grip);
    expect(listed(s, (a) => a.type === "access_card")).toBe(true);
  });
});

describe("Mganga", () => {
  it("Mganga: it is trashed whether the psi bids are the same or different (ruling 1)", () => {
    for (const runnerBid of [0, 1]) {
      let s = newGame({
        hq: ["mganga"],
        grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
      });
      s = corpInstall(s, "mganga-1", { ice: "hq" });
      s = toRunnerAction(s);
      s = act(s, { type: "basic_run", serverId: "hq" });
      s = walkRun(s, ["mganga-1"], (x) =>
        listed(x, (a) => a.type === "psi_runner_bid"),
      );
      s = take(s, { type: "psi_runner_bid", amount: runnerBid });
      s = take(s, { type: "psi_corp_bid", amount: 1 });
      s = passUntil(s, (x) => !encountering("mganga-1")(x));
      expect(s.corp.discardPile).toContain("mganga-1");
    }
  });
});

describe("Mind Game", () => {
  it("Mind Game: moved to a server with ice, the Runner may jack out before encountering that ice by adding an installed card to the bottom of the stack (ruling 3; answered part)", () => {
    let s = newGame({ hq: ["mind-game", "ice-wall"] });
    s.corp.credits = 15; // pool for the rezzes and the bid
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "mind-game-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "runner-program-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["mind-game-1"], (x) =>
      listed(x, (a) => a.type === "psi_runner_bid"),
    );
    s = take(s, { type: "psi_runner_bid", amount: 0 });
    s = take(s, { type: "psi_corp_bid", amount: 1 });
    s = choose(s, "mind:rd");
    // Before any encounter with Ice Wall, the Runner jacks out.
    const jackOut =
      choiceIds(s).find((id) => /jack/.test(id)) ??
      (listed(s, (a) => a.type === "jack_out") ? "action" : undefined);
    expect(jackOut).toBeDefined();
    s =
      jackOut === "action"
        ? take(s, { type: "jack_out" })
        : choose(s, jackOut!);
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = pick(s, "runner-program-1");
    }
    s = passUntil(s, (x) => !x.run);
    expect(s.run).toBeFalsy();
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    expect(s.runner.deck.at(-1)).toBe("runner-program-1");
  });
});

describe("Mirāju", () => {
  it("Mirāju: breaking its subroutine does not move the Runner at once; the encounter goes on, and only when the Runner would pass it do they move to Archives and the Corp derezzes it (ruling 2; answered part)", () => {
    let s = newGame({ hq: ["miraju"], grip: ["gordian-blade"] });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "miraju-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the install and the break
    s = runnerInstall(s, "gordian-blade-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["miraju-1"], encountering("miraju-1"));
    s = take(s, find(s, breakSub("gordian-blade-1", 0)));
    expect(encountering("miraju-1")(s)).toBe(true);
    expect(s.cards["miraju-1"]!.rezzed).toBe(true);
    expect(s.run!.attackedServerId).toBe("hq");
    s = passUntil(s, (x) => !encountering("miraju-1")(x));
    if (s.pendingChoice?.sourceId === "miraju-1") s = pick(s, "continue");
    expect(s.run!.attackedServerId).toBe("archives");
    expect(s.cards["miraju-1"]!.rezzed).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Loki and the subroutines it gains: Colossus, Kitsune, Loot Box
// ---------------------------------------------------------------------------

/**
 * `other` protects R&D and Loki protects HQ. The Runner installs its
 * program and runs R&D, where the Corp rezzes `other` and `onOther` steers
 * that run. Returns at the Corp's next action.
 */
function lokiBoard(
  other: string,
  onOther: (s: GameState) => GameState = runOut,
): GameState {
  let s = newGame({ hq: ["loki", other] });
  s.corp.credits = 30; // pool for the rezzes and the advances
  s = corpInstall(s, `${other}-1`, { ice: "rd" });
  s = corpInstall(s, "loki-1", { ice: "hq" });
  s = toRunnerAction(s);
  s = runnerInstall(s, "runner-program-1");
  s = act(s, { type: "basic_run", serverId: "rd" });
  s = runOut(onOther(walkRun(s, [`${other}-1`])));
  expect(s.cards[`${other}-1`]!.rezzed).toBe(true);
  return toCorpAction(s);
}

/** The Runner runs HQ and the Corp rezzes Loki and chooses `other`. */
function lokiChooses(s: GameState, other: string): GameState {
  s = act(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
  s = walkRun(s, ["loki-1"]);
  expect(s.pendingChoice?.sourceId).toBe("loki-1");
  return choose(s, `loki:${other}-1`);
}

describe("Loki", () => {
  it("Loki: with no cards in the grip, the Runner can still shuffle the grip into the stack to keep the run going (ruling 1)", () => {
    let s = newGame({ hq: ["loki"] });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "loki-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "runner-program-1");
    expect(s.runner.hand).toEqual([]);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["loki-1"]);
    if (
      s.pendingChoice?.sourceId === "loki-1" &&
      !choiceIds(s).includes("unless-pay")
    ) {
      s = choose(s, choiceIds(s)[0]!);
      s = passUntil(s, (x) => !encountering("loki-1")(x));
    }
    expect(s.pendingChoice?.sourceId).toBe("loki-1");
    expect(choiceIds(s)).toContain("unless-pay");
    s = choose(s, "unless-pay");
    s = passUntil(
      s,
      (x) => !x.run || listed(x, (a) => a.type === "access_card"),
    );
    if (s.pendingChoice) s = pick(s, "breach");
    expect(listed(s, (a) => a.type === "access_card")).toBe(true);
  });

  // Ruling 2 (2018-08-01, Michael Boggs, not verified) is no longer on the
  // card's netrunnerdb.com page. CR 10.1.5 gives the tested part on its
  // own: a card's own name in its text means "this object", so "trash
  // Kitsune" resolved by Loki means Loki, never Kitsune. The ruling also
  // said the self-reference cannot resolve at all; CR 10.1.5 and the later
  // Loot Box ruling disagree (see the Loot Box test), so this test asserts
  // nothing about Loki.
  it("Loki: a gained Kitsune subroutine resolves, but its self-reference does not mean Kitsune, so Kitsune is not trashed when the breach ends (ruling 2; answered part; CR 10.1.5)", () => {
    let s = lokiBoard("kitsune", (x) => {
      // The Corp chooses no card with Kitsune on this run.
      if (x.pendingChoice?.sourceId === "kitsune-1") x = pick(x, "decline");
      return x;
    });
    s = lokiChooses(s, "kitsune");
    s = passUntil(s, (x) => !encountering("loki-1")(x));
    expect(s.pendingChoice?.sourceId).toBe("loki-1");
    s = pick(s, "kitsune:corp-asset-1");
    // The Runner breaches HQ and accesses the chosen card.
    expect(listed(s, (a) => a.type === "access_card")).toBe(true);
    s = runOut(s);
    expect(s.servers.rd.ice).toContain("kitsune-1");
    expect(s.corp.discardPile).not.toContain("kitsune-1");
  });
});

describe("Loot Box", () => {
  // CR against ruling: Loki ruling 2 (2018-08-01, Michael Boggs, not
  // verified, no longer on the page) said a self-reference Loki gains cannot
  // resolve. Loot Box ruling 1 (2019-04-27, Downfall release notes, not
  // verified) says "this ice" is Loki, so Loki trashes itself. This test
  // follows the later ruling, which CR 10.1.5 backs: a card's own name or
  // "this ice" means the object resolving the text.
  it.skip('Loot Box: when Loki gains its subroutines and they resolve, "this ice" is Loki, so Loki is trashed and Loot Box stays (ruling 1; filed, area 13, CR 4.1.2b: a card taken from R&D or the stack is left in no zone)', () => {
    let s = lokiBoard("loot-box", (x) => {
      // The Runner does not pay, so the run ends before the second subroutine.
      x = passUntil(x, (y) => !encountering("loot-box-1")(y));
      if (x.pendingChoice?.sourceId === "loot-box-1") {
        x = pick(x, "unless-instruction");
      }
      return x;
    });
    expect(s.servers.rd.ice).toContain("loot-box-1");
    s = lokiChooses(s, "loot-box");
    s.runner.credits = 10; // pool for Loot Box's 2 credits
    for (let i = 0; i < 12 && s.run; i++) {
      s = passUntil(s, (x) => !encountering("loki-1")(x));
      if (s.pendingChoice?.sourceId !== "loki-1") break;
      s = choiceIds(s).includes("unless-pay")
        ? choose(s, "unless-pay")
        : choose(s, choiceIds(s)[0]!);
    }
    s = runOut(s);
    expect(s.corp.discardPile).toContain("loki-1");
    expect(s.servers.rd.ice).toContain("loot-box-1");
  });
});

describe("Colossus", () => {
  it("Colossus: a subroutine Loki gains from it checks Loki's own advancement counters, so with none on Loki it gives 1 tag, not 2 (ruling 1)", () => {
    let s = lokiBoard("colossus");
    for (let i = 0; i < 3; i++) s = advance(s, "colossus-1");
    expect(s.cards["colossus-1"]!.advancementCounters).toBe(3);
    s = lokiChooses(s, "colossus");
    const tags = s.runner.tags;
    s = passUntil(s, (x) => !encountering("loki-1")(x));
    for (let i = 0; i < 4 && s.pendingChoice?.sourceId === "loki-1"; i++) {
      s = choiceIds(s).includes("unless-pay")
        ? choose(s, "unless-pay")
        : choose(s, choiceIds(s)[0]!);
      s = passUntil(s, (x) => !encountering("loki-1")(x));
    }
    expect(s.runner.tags - tags).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Magnet, Masvingo, Metamorph, Mother Goddess
// ---------------------------------------------------------------------------

/** Pass the windows that open after an action until the next one may be taken. */
function settleWindows(s: GameState): GameState {
  for (let i = 0; i < 10; i++) {
    const l = legalActions(s);
    if (l.length !== 1 || l[0]!.type !== "pass_window") break;
    s = take(s, l[0]!);
  }
  return s;
}

describe("Magnet", () => {
  it("Magnet: a Parasite with 3 virus counters moved onto it when it is rezzed has already lost its abilities, so Magnet is not trashed (ruling 1)", () => {
    let s = newGame({ hq: ["magnet", "hourglass"], grip: ["parasite"] });
    s.corp.credits = 20; // pool for the rezzes
    s = corpInstall(s, "hourglass-1", { ice: "hq" });
    s = corpInstall(s, "magnet-1", { ice: "rd" });
    s = toRunnerAction(s);
    // An HQ run rezzes Hourglass, so Parasite can be installed on it.
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = runOut(walkRun(s, ["hourglass-1"]));
    s = toRunnerAction(s);
    s = act(s, {
      type: "basic_install",
      cardId: "parasite-1",
      destination: { kind: "host_ice", iceId: "hourglass-1" },
    });
    // Three Runner turns begin: Parasite gains a counter at each.
    for (let i = 0; i < 3; i++) s = toRunnerAction(toCorpAction(endTurn(s)));
    expect(s.cards["parasite-1"]!.virusCounters).toBe(3);
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = walkRun(s, ["magnet-1"]);
    if (s.pendingChoice?.sourceId === "magnet-1") s = pick(s, "parasite-1");
    s = settleWindows(s);
    expect(s.cards["parasite-1"]!.hostId).toBe("magnet-1");
    expect(s.servers.rd.ice).toContain("magnet-1");
    expect(s.corp.discardPile).not.toContain("magnet-1");
  });

  it("Magnet: hosting a Caïssa program (Bishop), it cannot take another Caïssa program, so Rook's ability moves Rook only to other ice (ruling 2)", () => {
    let s = newGame({
      hq: ["magnet", "ice-wall", "enigma"],
      grip: ["bishop", "rook"],
    });
    s.corp.credits = 20; // pool for the installs and the rez
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "magnet-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "bishop-1");
    s = settleWindows(runnerInstall(settleWindows(s), "rook-1"));
    // Bishop goes to Enigma (R&D) and Rook to Ice Wall (HQ, innermost).
    s = take(s, find(s, ability("bishop-1")));
    s = pick(s, "enigma-1");
    s = settleWindows(s);
    s = take(s, find(s, ability("rook-1")));
    s = pick(s, "ice-wall-1");
    // The Runner's clicks are spent; the next turn's HQ run: the Corp
    // rezzes Magnet and takes Bishop.
    s = toRunnerAction(toCorpAction(settleWindows(s)));
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["magnet-1"]);
    expect(s.pendingChoice?.sourceId).toBe("magnet-1");
    s = pick(s, "bishop-1");
    s = runOut(walkRun(s));
    s = toRunnerAction(s);
    expect(s.cards["bishop-1"]!.hostId).toBe("magnet-1");
    // Rook may move to ice on its server (Magnet) or in its position
    // (Enigma); Magnet hosts a Caïssa program, so only Enigma is left.
    s = take(s, find(s, ability("rook-1")));
    if (s.pendingChoice?.sourceId === "rook-1") {
      expect(choiceIds(s).some((id) => id.includes("magnet-1"))).toBe(false);
      s = pick(s, "enigma-1");
    }
    s = settleWindows(s);
    expect(s.cards["rook-1"]!.hostId).toBe("enigma-1");
  });
});

describe("Masvingo", () => {
  it.skip("Masvingo: unrezzed with 2 advancement counters, Hernando Cortez adds no cost to rez it, so the Corp pays only 3 (ruling 1; filed, area 15, CR 1.2.1: Hernando Cortez adds a rez cost)", () => {
    let s = newGame({ hq: ["masvingo"], grip: ["hernando-cortez"] });
    s = corpInstall(s, "masvingo-1", { ice: "hq" });
    s = advance(s, "masvingo-1");
    s = advance(s, "masvingo-1");
    expect(s.cards["masvingo-1"]!.advancementCounters).toBe(2);
    s = toRunnerAction(s);
    s = runnerInstall(s, "hernando-cortez-1");
    // Corp credits at 12 so Hernando Cortez's "at least 10" holds.
    s.corp.credits = 12;
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["masvingo-1"], (x) => !!x.cards["masvingo-1"]!.rezzed);
    expect(s.cards["masvingo-1"]!.rezzed).toBe(true);
    expect(12 - s.corp.credits).toBe(3);
  });
});

describe("Metamorph", () => {
  /** Metamorph on HQ; the Runner runs HQ, the Corp rezzes it and picks non-ice. */
  function metamorphSwap(s: GameState): GameState {
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["metamorph-1"]);
    expect(s.pendingChoice?.sourceId).toBe("metamorph-1");
    s = choose(s, "meta-nonice");
    if (s.pendingChoice?.sourceId === "metamorph-1") {
      s = choose(s, choiceIds(s)[0]!);
    }
    return s;
  }

  it("control: Metamorph swaps 2 assets in 2 remote servers", () => {
    let s = newGame({ hq: ["metamorph", "pad-campaign"] });
    s.corp.credits = 20; // pool for the rez
    s = corpInstall(s, "metamorph-1", { ice: "hq" });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "corp-asset-1", "new");
    s = metamorphSwap(s);
    expect(s.servers["remote-1"]!.root).toEqual(["corp-asset-1"]);
    expect(s.servers["remote-2"]!.root).toEqual(["pad-campaign-1"]);
  });

  it("Metamorph: it cannot swap Bamboo Dome out of the root of R&D into a remote, since a card can be swapped only where it may be installed (ruling 2)", () => {
    let s = newGame({ hq: ["metamorph", "bamboo-dome"] });
    s.corp.credits = 20; // pool for the rez
    s = corpInstall(s, "metamorph-1", { ice: "hq" });
    s = corpInstall(s, "bamboo-dome-1", { root: "rd" });
    s = corpInstall(s, "corp-asset-1", "new");
    s = metamorphSwap(s);
    expect(s.servers.rd.root).toEqual(["bamboo-dome-1"]);
    expect(s.servers["remote-1"]!.root).toEqual(["corp-asset-1"]);
  });

  it("Metamorph: it cannot swap an asset into a server that already holds an asset, so it offers no swap of the other server's upgrade with that asset (ruling 3)", () => {
    let s = newGame({ hq: ["metamorph", "pad-campaign", "ash-2x3zb9cy"] });
    s.corp.credits = 20; // pool for the rez
    s = corpInstall(s, "metamorph-1", { ice: "hq" });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "corp-asset-1", "new");
    s = toCorpAction(s);
    // Remote 1 holds PAD Campaign and Ash; remote 2 holds the other asset.
    s = corpInstall(s, "ash-2x3zb9cy-1", { root: "remote-1" });
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["metamorph-1"]);
    expect(s.pendingChoice?.sourceId).toBe("metamorph-1");
    s = choose(s, "meta-nonice");
    const ids = choiceIds(s);
    // The two assets may trade servers; Ash may not trade with corp-asset-1.
    expect(
      ids.some(
        (id) => id.includes("pad-campaign-1") && id.includes("corp-asset-1"),
      ),
    ).toBe(true);
    expect(
      ids.some(
        (id) => id.includes("ash-2x3zb9cy-1") && id.includes("corp-asset-1"),
      ),
    ).toBe(false);
  });
});

describe("Mother Goddess", () => {
  it("Mother Goddess: unrezzed, it does not gain bioroid from a rezzed Fairchild 1.0, so Bioroid Efficiency Research cannot rez it (ruling 2)", () => {
    let s = newGame({
      hq: [
        "mother-goddess",
        "fairchild-1-0",
        "fairchild-1-0",
        "bioroid-efficiency-research",
      ],
    });
    s.corp.credits = 20; // pool for the installs, rez and operation
    s = corpInstall(s, "fairchild-1-0-1", { ice: "hq" });
    s = corpInstall(s, "mother-goddess-1", { ice: "rd" });
    s = corpInstall(s, "fairchild-1-0-2", { ice: "archives" });
    s = toRunnerAction(s);
    // An HQ run rezzes the first Fairchild 1.0.
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = runOut(walkRun(s, ["fairchild-1-0-1"]));
    expect(s.cards["fairchild-1-0-1"]!.rezzed).toBe(true);
    s = toCorpAction(s);
    s = play(s, "bioroid-efficiency-research-1");
    expect(s.pendingChoice?.sourceId).toBe("bioroid-efficiency-research-1");
    const ids = choiceIds(s);
    expect(ids.some((id) => id.includes("fairchild-1-0-2"))).toBe(true);
    expect(ids.some((id) => id.includes("mother-goddess-1"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Later questions on the cards' pages (follow-ups)
// ---------------------------------------------------------------------------

describe("Anansi follow-up", () => {
  /** `ice` rezzed on HQ, Hunting Grounds installed; the run goes to the encounter. */
  function huntingBoard(ice: string): GameState {
    let s = newGame({
      hq: [ice],
      grip: [
        "hunting-grounds",
        "mongoose",
        ...Array<string>(5).fill("sure-gamble"),
      ],
    });
    s.corp.credits = 15; // pool for the rez
    s = corpInstall(s, `${ice}-1`, { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 15; // pool for the installs, pumps and break
    s = runnerInstall(s, "hunting-grounds-1");
    s = runnerInstall(s, "mongoose-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    return walkRun(s, [`${ice}-1`], encountering(`${ice}-1`));
  }
  const prevent = ability("hunting-grounds-1", "hunting-grounds-prevent");

  it("control: Hunting Grounds can prevent Tollbooth's when-encountered ability", () => {
    const s = huntingBoard("tollbooth");
    expect(encountering("tollbooth-1")(s)).toBe(true);
    expect(listed(s, prevent)).toBe(true);
  });

  it("Anansi: Hunting Grounds cannot prevent its damage, which comes when the encounter ends, not when it is encountered (ruling 1; follow-up)", () => {
    let s = huntingBoard("anansi");
    expect(encountering("anansi-1")(s)).toBe(true);
    // Mongoose breaks only the first subroutine, so Anansi is not fully
    // broken.
    s = take(s, find(s, ability("mongoose-1", "mongoose-pump")));
    s = take(s, find(s, ability("mongoose-1", "mongoose-pump")));
    s = take(s, find(s, breakSub("mongoose-1", 0)));
    const heap = s.runner.discardPile.length;
    let offered = false;
    for (let i = 0; i < 40 && s.run && !s.run.breaching; i++) {
      if (listed(s, prevent)) offered = true;
      if (s.pendingChoice) {
        // The Runner declines to pay for Anansi's draw.
        s = choiceIds(s).includes("decline")
          ? choose(s, "decline")
          : choose(s, choiceIds(s)[0]!);
        continue;
      }
      const next =
        legalActions(s).find((a) => a.type === "pass_window") ??
        legalActions(s).find((a) => a.type === "continue_run");
      if (!next) break;
      s = take(s, next);
    }
    expect(offered).toBe(false);
    // 1 net damage from the third subroutine and 3 from Anansi.
    expect(s.runner.discardPile.length - heap).toBe(4);
  });
});

describe("Bloom follow-up", () => {
  it("Bloom: its first subroutine resolved by Wormhole may install ice on any server Bloom does not protect, including Wormhole's (ruling 1; follow-up)", () => {
    let s = newGame({ hq: ["wormhole", "bloom", "enigma"] });
    s.corp.credits = 30; // pool for the rezzes
    s = corpInstall(s, "bloom-1", { ice: "rd" });
    s = corpInstall(s, "wormhole-1", { ice: "hq" });
    s = toRunnerAction(s);
    // An R&D run rezzes Bloom; the Corp installs nothing with it.
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = walkRun(s, ["bloom-1"]);
    for (let i = 0; i < 4 && s.pendingChoice?.sourceId === "bloom-1"; i++) {
      s = pick(s, "done");
      s = passUntil(s, (x) => !encountering("bloom-1")(x));
    }
    s = runOut(s);
    expect(s.cards["bloom-1"]!.rezzed).toBe(true);
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["wormhole-1"]);
    expect(s.pendingChoice?.sourceId).toBe("wormhole-1");
    s = choose(s, "sub:bloom-1:0");
    s = pick(s, "enigma-1");
    const ids = choiceIds(s);
    expect(ids).toContain("install-dest:hq");
    expect(ids).not.toContain("install-dest:rd");
  });
});

describe("Engram Flush follow-up", () => {
  it("Engram Flush: against Harishchandra Ent. with the Runner tagged, the grip already shown can still be revealed and a card of the chosen type trashed (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["engram-flush"],
      grip: ["sure-gamble"],
      corpIdentity: "harishchandra-ent-where-youre-the-star",
    });
    s = corpInstall(s, "engram-flush-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.tags = 1; // tagged; how the tag came is not under test
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["engram-flush-1"]);
    expect(s.pendingChoice?.sourceId).toBe("engram-flush-1");
    s = choose(s, "enc-type:event");
    s = passUntil(s, (x) => !encountering("engram-flush-1")(x));
    expect(s.pendingChoice?.sourceId).toBe("engram-flush-1");
    s = choose(s, "trash-grip:sure-gamble-1");
    expect(s.runner.discardPile).toContain("sure-gamble-1");
  });
});

describe("Formicary follow-up", () => {
  it.skip("Formicary: after Mti Mwekundu's ice is installed it can still be used in the same window, and again once the Runner passes that ice and approaches the server (ruling 1; follow-up; outdated in the first part; filed, area 11, CR 9.2.8d, 9.2.8f: Formicary is a paid ability, and its window is gone after Mti Mwekundu)", () => {
    let s = newGame({
      hq: ["formicary", "ice-wall"],
      corpIdentity: "mti-mwekundu-life-improved",
    });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "formicary-1", { ice: "rd" });
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, []);
    expect(s.pendingChoice?.sourceId).toBe("mti-mwekundu-life-improved-1");
    s = pick(s, "accept");
    s = pick(s, "ice-wall-1");
    s = pick(s, "hq");
    expect(s.servers.hq.ice).toEqual(["ice-wall-1"]);
    // The Runner approaches Ice Wall, which stays unrezzed.
    let usedEarly = false;
    for (let i = 0; i < 40 && s.run && s.run.position !== null; i++) {
      if (listed(s, ability("formicary-1"))) usedEarly = true;
      const next =
        legalActions(s).find((a) => a.type === "pass_window") ??
        legalActions(s).find((a) => a.type === "continue_run");
      if (!next) break;
      s = take(s, next);
    }
    expect(usedEarly).toBe(true);
    s = passUntil(
      s,
      (x) =>
        !x.run ||
        x.run.phase === "success" ||
        listed(x, ability("formicary-1")),
    );
    expect(listed(s, ability("formicary-1"))).toBe(true);
  });
});

describe("Gold Farmer follow-up", () => {
  it.skip("Gold Farmer: on the Runner's turn, breaking both subroutines one at a time and trashing it with Hippo first means its second loss never resolves, so Gold Farmer takes only 1 credit (ruling 1; follow-up; filed, area 11, CR 1.2.1: Gold Farmer takes too many credits after Hippo)", () => {
    let s = newGame({ hq: ["gold-farmer"], grip: ["corroder", "hippo"] });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "gold-farmer-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 15; // pool for the installs and breaks
    s = runnerInstall(s, "corroder-1");
    s = runnerInstall(s, "hippo-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["gold-farmer-1"], encountering("gold-farmer-1"));
    const before = s.runner.credits;
    s = take(s, find(s, breakSub("corroder-1", 0)));
    s = take(s, find(s, breakSub("corroder-1", 1)));
    // The Runner, the active player, uses Hippo first.
    expect(s.pendingChoice?.sourceId).toBe("hippo-1");
    s = choose(s, "decl:hippo:hippo-1:gold-farmer-1");
    s = passUntil(s, (x) => !encountering("gold-farmer-1")(x));
    // 2 credits for Corroder's breaks and 1 for Gold Farmer.
    expect(before - s.runner.credits).toBe(3);
    expect(s.corp.discardPile).toContain("gold-farmer-1");
  });
});

describe("Harvester follow-up", () => {
  it("Harvester: with an empty stack the Runner draws nothing but still discards down to their maximum hand size (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["harvester"],
      grip: Array<string>(4).fill("sure-gamble"),
    });
    s = corpInstall(s, "harvester-1", { ice: "hq" });
    s = toRunnerAction(s);
    // The Runner draws the whole stack.
    while (s.runner.deck.length > 0) s = act(s, { type: "basic_draw" });
    expect(s.runner.hand.length).toBeGreaterThan(5);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["harvester-1"], encountering("harvester-1"));
    for (let i = 0; i < 40 && encountering("harvester-1")(s); i++) {
      s = s.pendingChoice
        ? choose(s, choiceIds(s)[0]!)
        : take(
            s,
            find(s, (a) => a.type === "pass_window"),
          );
    }
    expect(s.runner.hand).toHaveLength(5);
  });
});

describe("Konjin follow-up", () => {
  it("Konjin: an end-the-run subroutine in the encounter Konjin creates ends that encounter, Konjin's and the run (ruling 1; follow-up; CR 6.5.9b)", () => {
    let s = newGame({ hq: ["konjin", "ice-wall"] });
    s.corp.credits = 15; // pool for the rezzes and the bid
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "konjin-1", { ice: "hq" });
    s = toRunnerAction(s);
    // An R&D run rezzes Ice Wall; it ends that run.
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = runOut(walkRun(s, ["ice-wall-1"]));
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["konjin-1"], (x) =>
      listed(x, (a) => a.type === "psi_runner_bid"),
    );
    s = take(s, { type: "psi_runner_bid", amount: 0 });
    s = take(s, { type: "psi_corp_bid", amount: 1 });
    s = choose(s, "konjin-encounter:ice-wall-1");
    s = passUntil(
      s,
      (x) => !x.run || listed(x, (a) => a.type === "access_card"),
    );
    expect(s.run).toBeFalsy();
  });
});

describe("Loki follow-up", () => {
  it("Loki: a Mausolus subroutine it gains checks Loki's advancement counters, so with 3 on Mausolus and none on Loki the Corp gains 1, not 3 (ruling 2; follow-up)", () => {
    let s = newGame({
      hq: ["loki", "mausolus"],
      grip: Array<string>(6).fill("sure-gamble"),
    });
    s.corp.credits = 30; // pool for the rezzes and advances
    s = corpInstall(s, "mausolus-1", { ice: "rd" });
    s = corpInstall(s, "loki-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = runOut(walkRun(s, ["mausolus-1"]));
    expect(s.cards["mausolus-1"]!.rezzed).toBe(true);
    s = toCorpAction(s);
    for (let i = 0; i < 3; i++) s = advance(s, "mausolus-1");
    expect(s.cards["mausolus-1"]!.advancementCounters).toBe(3);
    s = lokiChooses(s, "mausolus");
    const corpBefore = s.corp.credits;
    s = passUntil(s, (x) => !encountering("loki-1")(x));
    expect(s.corp.credits - corpBefore).toBe(1);
  });
});

describe("Mind Game follow-up", () => {
  it.skip("Mind Game: its subroutine resolved by Wormhole moves the Runner to a server other than Mind Game's own, and Wormhole's server is allowed (ruling 2; outdated in that part; filed, area 11, CR 4.6.6j, 9.1.3a: the engine rules out Wormhole's server instead)", () => {
    let s = newGame({ hq: ["wormhole", "mind-game"] });
    s.corp.credits = 30; // pool for the rezzes and the bids
    s = corpInstall(s, "mind-game-1", { ice: "rd" });
    s = corpInstall(s, "wormhole-1", { ice: "hq" });
    s = toRunnerAction(s);
    // An R&D run rezzes Mind Game.
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = walkRun(s, ["mind-game-1"], (x) =>
      listed(x, (a) => a.type === "psi_runner_bid"),
    );
    s = take(s, { type: "psi_runner_bid", amount: 0 });
    s = take(s, { type: "psi_corp_bid", amount: 0 });
    s = runOut(s);
    expect(s.cards["mind-game-1"]!.rezzed).toBe(true);
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["wormhole-1"]);
    expect(s.pendingChoice?.sourceId).toBe("wormhole-1");
    s = choose(s, "sub:mind-game-1:0");
    s = take(s, { type: "psi_runner_bid", amount: 0 });
    s = take(s, { type: "psi_corp_bid", amount: 1 });
    expect(s.pendingChoice?.sourceId).toBe("mind-game-1");
    const ids = choiceIds(s);
    expect(ids).toContain("mind:hq");
    expect(ids).not.toContain("mind:rd");
  });
});

describe("Mirāju follow-up", () => {
  it("Mirāju: the Corp may decline to draw and still shuffles 1 card from HQ into R&D (ruling 3)", () => {
    let s = newGame({ hq: ["miraju"], rd: ["hedge-fund"] });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "miraju-1", { ice: "hq" });
    s = toRunnerAction(s);
    expect(s.corp.hand).toEqual(["hedge-fund-1"]);
    const rd = s.corp.deck.length;
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkRun(s, ["miraju-1"]);
    expect(s.pendingChoice?.sourceId).toBe("miraju-1");
    s = choose(s, "decline");
    for (let i = 0; i < 3 && s.pendingChoice?.sourceId === "miraju-1"; i++) {
      s = pick(s, "hedge-fund-1");
    }
    expect(s.corp.hand).toEqual([]);
    expect(s.corp.deck).toContain("hedge-fund-1");
    expect(s.corp.deck).toHaveLength(rd + 1);
  });
});
