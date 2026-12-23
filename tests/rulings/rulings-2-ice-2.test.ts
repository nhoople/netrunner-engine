/**
 * Official rulings on ice, TL-rulings-2 batch ice-2 (CR audit tool 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Where netrunnerdb.com has replaced a ruling, the replacement is cited and
 * tested; a "follow-up" tests an answer our copy of the ruling cut off.
 * Expected values come from the ruling, the printed text and the CR (v26.03),
 * never from the engine. Every board is reached by legal moves with the game
 * builder (tests/helpers/game.ts).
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
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  serverOf,
  startRun,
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

const ability = (cardId: string, abilityId?: string) => (a: Action) =>
  a.type === "use_paid_ability" &&
  a.cardId === cardId &&
  (abilityId === undefined || a.abilityId === abilityId);

const breakSub = (breakerId: string, subIndex: number) => (a: Action) =>
  a.type === "break_subroutine" &&
  a.breakerId === breakerId &&
  a.subIndex === subIndex;

const rezzes = (cardId: string) => (a: Action) =>
  (a.type === "rez_ice" || a.type === "rez_asset") && a.cardId === cardId;

/** The run's encounter is with `iceId`. */
const encountering = (iceId: string) => (s: GameState) =>
  s.run?.phase === "encounter_ice" && s.run.encounter?.iceId === iceId;

/**
 * Pass priority (and continue the run) until `stop` holds, a choice opens,
 * or nothing passes. The Corp rezzes each ice in `rezIce` when offered.
 */
function passUntil(
  s: GameState,
  stop: (s: GameState) => boolean = () => false,
  rezIce: readonly string[] = [],
): GameState {
  for (let i = 0; i < 80 && !stop(s) && !s.pendingChoice && !s.done; i++) {
    const l = legalActions(s);
    const next =
      l.find((a) => a.type === "rez_ice" && rezIce.includes(a.cardId)) ??
      l.find((a) => a.type === "pass_window") ??
      l.find((a) => a.type === "continue_run");
    if (!next) break;
    s = take(s, next);
  }
  return s;
}

/**
 * Walk the run in progress passively, breaching and accessing what is
 * offered, until it ends or a choice other than the breach opens.
 */
function runOut(s: GameState): GameState {
  for (let i = 0; i < 80 && s.run && !s.done; i++) {
    if (s.pendingChoice) {
      if (!choiceIds(s).includes("breach")) break;
      s = choose(s, "breach");
      continue;
    }
    const l = legalActions(s);
    const next =
      l.find((a) => a.type === "access_card") ??
      l.find((a) => a.type === "finish_access") ??
      l.find((a) => a.type === "finish_breach") ??
      l.find((a) => a.type === "pass_window") ??
      l.find((a) => a.type === "continue_run");
    if (!next) break;
    s = take(s, next);
  }
  return s;
}

// ---------------------------------------------------------------------------
// Otoroshi
// ---------------------------------------------------------------------------

describe("Otoroshi", () => {
  /** Otoroshi rezzed on HQ, PAD Campaign in a remote, at the encounter. */
  function otoroshiBoard(inner?: string): GameState {
    let s = newGame({
      hq: ["otoroshi", "pad-campaign", ...(inner ? [inner] : [])],
      runnerIdentity: inner ? "zahya-sadeghi-versatile-smuggler" : undefined,
    });
    s.corp.credits = 10; // pool for the rezzes
    s = corpInstall(s, "pad-campaign-1", "new");
    if (inner) s = corpInstall(s, `${inner}-1`, { ice: "hq" });
    s = corpInstall(s, "otoroshi-1", { ice: "hq" });
    s = toRunnerAction(s);
    if (inner) {
      // A first run rezzes the inner ice, which ends that run; Zahya's
      // gain (0 cards accessed) is declined.
      s = startRun(s, "hq", "approach_ice", 1, { rez: [`${inner}-1`] });
      s = passUntil(s, (x) => !x.run, [`${inner}-1`]);
      expect(s.cards[`${inner}-1`]!.rezzed).toBe(true);
      if (s.pendingChoice) s = pick(s, "decline");
      s = toRunnerAction(endTurn(s));
    }
    return startRun(s, "hq", "encounter_ice", 0, { rez: ["otoroshi-1"] });
  }

  /** The Runner's answer to "pay 3 or access", once offered. */
  const facesPayOrAccess = (s: GameState) =>
    choiceIds(s).some((id) => /access/.test(id)) &&
    choiceIds(s).some((id) => /pay/.test(id));

  it("control: Otoroshi placing 1 advancement counter on a remote card makes the Runner pay 3 or access it (CR 9.3.7e)", () => {
    let s = otoroshiBoard();
    s = passUntil(s);
    const option = choiceIds(s).find(
      (id) => id.includes("pad-campaign-1") && id.endsWith(":1"),
    );
    expect(option).toBeDefined();
    s = choose(s, option!);
    expect(s.cards["pad-campaign-1"]!.advancementCounters).toBe(1);
    expect(facesPayOrAccess(s)).toBe(true);
  });

  it.skip("Otoroshi: the Corp may place 0 advancement counters on a remote card and still make the Runner pay 3 or access it (ruling 1; filed, area 12, CR 1.2.1: 0 advancement counters is not an option)", () => {
    let s = otoroshiBoard();
    s = passUntil(s);
    expect(s.pendingChoice?.sourceId).toBe("otoroshi-1");
    // Some choice of PAD Campaign must place no counter and still put the
    // pay-or-access question to the Runner.
    const zeroAndForce = choiceIds(s).some((id) => {
      if (!id.includes("pad-campaign-1")) return false;
      const after = choose(s, id);
      return (
        (after.cards["pad-campaign-1"]!.advancementCounters ?? 0) === 0 &&
        facesPayOrAccess(after)
      );
    });
    expect(zeroAndForce).toBe(true);
  });

  it("control: Zahya Sadeghi offers 1 credit after an HQ run on which the Runner accessed 1 card (CR 9.3.7c)", () => {
    let s = newGame({ runnerIdentity: "zahya-sadeghi-versatile-smuggler" });
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
    s = runOut(s);
    expect(choiceIds(s)).toContain("zahya-gain");
    const before = s.runner.credits;
    s = choose(s, "zahya-gain");
    expect(s.runner.credits - before).toBe(1);
  });

  it.skip("Otoroshi: a card accessed through it on an HQ run that then ends unsuccessfully still counts for Zahya Sadeghi (ruling 2; filed, area 11, CR 1.2.1: a card accessed through Otoroshi does not count for Zahya)", () => {
    let s = otoroshiBoard("ice-wall");
    s = passUntil(s);
    s = pick(s, "pad-campaign-1");
    s = pick(s, "access");
    // Finish the access to PAD Campaign; the run goes on to Ice Wall,
    // whose subroutine ends it.
    for (let i = 0; i < 20 && s.run && !s.pendingChoice; i++) {
      const l = legalActions(s);
      const next =
        l.find((a) => a.type === "finish_access") ??
        l.find((a) => a.type === "pass_window") ??
        l.find((a) => a.type === "continue_run");
      if (!next) break;
      s = take(s, next);
    }
    s = passUntil(s, (x) => !x.run);
    expect(choiceIds(s)).toContain("zahya-gain");
    const before = s.runner.credits;
    s = choose(s, "zahya-gain");
    expect(s.runner.credits - before).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Peeping Tom
// ---------------------------------------------------------------------------

describe("Peeping Tom", () => {
  // Not on NetrunnerDB's page today. The printed text gives the same
  // answer on its own: "For the remainder of this run, this ice gains ...".
  it("Peeping Tom: the subroutines it gains last only for the run, so on a later run naming a type the grip lacks it has none (ruling 1)", () => {
    let s = newGame({
      hq: ["peeping-tom"],
      grip: ["sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "peeping-tom-1", { ice: "hq" });
    s = toRunnerAction(s);
    // First run: events named, 2 Sure Gambles revealed, 2 subroutines,
    // each answered with a tag.
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["peeping-tom-1"] });
    expect(s.pendingChoice?.sourceId).toBe("peeping-tom-1");
    s = pick(s, "event");
    for (let i = 0; i < 10 && s.run; i++) {
      s = passUntil(s, (x) => !x.run);
      if (s.pendingChoice?.sourceId === "peeping-tom-1") {
        s = pick(s, "unless-pay");
      } else break;
    }
    expect(s.runner.tags).toBe(2);
    s = runOut(s);
    // Second run, same turn: resources named, none in the grip.
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
    s = passUntil(s, (x) => !!x.pendingChoice || !x.run);
    expect(s.pendingChoice?.sourceId).toBe("peeping-tom-1");
    s = pick(s, "resource");
    s = passUntil(s, (x) => !x.run || x.run.phase === "success");
    expect(s.pendingChoice?.sourceId).not.toBe("peeping-tom-1");
    expect(s.runner.tags).toBe(2);
    expect(s.run?.phase).toBe("success");
  });
});

// ---------------------------------------------------------------------------
// Rime
// ---------------------------------------------------------------------------

describe("Rime", () => {
  /** Rime unrezzed inside a rezzed Ice Wall on HQ, at the approach to Ice Wall. */
  function rimeBoard(): GameState {
    let s = newGame({ hq: ["rime", "ice-wall"] });
    s.corp.credits = 10; // pool for the rezzes
    s = corpInstall(s, "rime-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    return startRun(s, "hq", "approach_ice", 0);
  }

  it("Rime: during a run on its server it can be rezzed in the window at the approach to the outer ice, where non-ice cards can be rezzed (ruling 1; CR 6.9.2b)", () => {
    const s = rimeBoard();
    expect(s.run?.phase).toBe("approach_ice");
    expect(s.run?.position).toBe(0);
    let t = passUntil(s, (x) => listed(x, rezzes("ice-wall-1")));
    expect(listed(t, rezzes("rime-1"))).toBe(true);
    t = take(t, find(t, rezzes("rime-1")));
    expect(t.cards["rime-1"]!.rezzed).toBe(true);
  });

  it("Rime: it cannot be rezzed in the window during an encounter with another ice, where non-ice cards cannot be rezzed (ruling 1; CR 6.9.3b)", () => {
    let s = rimeBoard();
    s = passUntil(s, encountering("ice-wall-1"), ["ice-wall-1"]);
    expect(encountering("ice-wall-1")(s)).toBe(true);
    for (let i = 0; i < 4 && encountering("ice-wall-1")(s); i++) {
      expect(listed(s, rezzes("rime-1"))).toBe(false);
      if (s.pendingChoice) break;
      s = take(
        s,
        find(s, (a) => a.type === "pass_window"),
      );
    }
    expect(s.cards["rime-1"]!.rezzed).toBe(false);
  });

  it("Rime: Haas-Bioroid: Architects of Tomorrow cannot rez it, since Rime is not a bioroid, while it offers the unrezzed bioroid Eli 1.0 (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["rime", "hudson-1-0", "eli-1-0"],
      corpIdentity: "haas-bioroid-architects-of-tomorrow",
    });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "rime-1", { ice: "hq" });
    s = corpInstall(s, "hudson-1-0-1", { ice: "hq" });
    s = corpInstall(s, "eli-1-0-1", { ice: "rd" });
    s = toRunnerAction(s);
    // Hudson 1.0's subroutines only limit access, so the Runner passes it.
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["hudson-1-0-1"] });
    s = passUntil(s, (x) => x.run?.phase === "movement");
    expect(s.pendingChoice?.sourceId).toBe(s.corp.identityId);
    const ids = choiceIds(s);
    expect(ids.some((id) => id.includes("eli-1-0-1"))).toBe(true);
    expect(ids.some((id) => id.includes("rime-1"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// RSVP
// ---------------------------------------------------------------------------

describe("RSVP", () => {
  it("RSVP: after its subroutine, the Runner can still use a paid ability that costs 0 credits, Yog.0 breaking Enigma, but not one that costs 1 (ruling 2)", () => {
    let s = newGame({ hq: ["rsvp", "enigma"], grip: ["yog-0", "corroder"] });
    s.corp.credits = 10; // pool for the rezzes
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "rsvp-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the installs
    s = runnerInstall(s, "yog-0-1");
    s = runnerInstall(s, "corroder-1");
    // Yog.0 (strength 3) cannot break RSVP (strength 4): its subroutine resolves.
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["rsvp-1"] });
    s = passUntil(s, encountering("enigma-1"), ["enigma-1"]);
    expect(encountering("enigma-1")(s)).toBe(true);
    // Control: Corroder's 1-credit pump cannot be paid.
    const pump = applyAction(s, {
      type: "use_paid_ability",
      cardId: "corroder-1",
      abilityId: "corroder-pump",
    });
    expect(pump.ok).toBe(false);
    const credits = s.runner.credits;
    s = take(s, find(s, breakSub("yog-0-1", 0)));
    s = take(s, find(s, breakSub("yog-0-1", 1)));
    expect(s.runner.credits).toBe(credits);
    const clicks = s.runner.clicks;
    s = passUntil(s, (x) => !x.run || x.run.phase === "success");
    expect(s.run?.phase).toBe("success");
    expect(s.runner.clicks).toBe(clicks);
  });
});

// ---------------------------------------------------------------------------
// Sadaka
// ---------------------------------------------------------------------------

describe("Sadaka", () => {
  it.skip("Sadaka: when the Corp declines to trash a card in HQ, its second subroutine still trashes Sadaka (ruling 1; filed, area 13, CR 4.1.2b: a card taken from R&D or the stack is left in no zone)", () => {
    let s = newGame({
      hq: ["sadaka"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["daily-casts"],
    });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "sadaka-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "daily-casts-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["sadaka-1"] });
    // First subroutine: arrange the top 3 of R&D, draw nothing.
    s = passUntil(s);
    s = pick(s, "shuffle");
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      if (choiceIds(s).includes("decline")) {
        // The draw comes first; the second subroutine's offer next.
        s = choose(s, "decline");
        if (!s.pendingChoice) s = passUntil(s);
        continue;
      }
      s = choose(s, choiceIds(s)[0]!);
    }
    expect(s.runner.installed).toContain("daily-casts-1");
    expect(s.corp.discardPile).toContain("sadaka-1");
  });
});

// ---------------------------------------------------------------------------
// Seidr Adaptive Barrier
// ---------------------------------------------------------------------------

describe("Seidr Adaptive Barrier", () => {
  it("Seidr Adaptive Barrier: alone on HQ it counts itself, strength 3, so Corroder (strength 2) must raise its strength once to break it (ruling 1; CR 6.4.2)", () => {
    let s = newGame({ hq: ["seidr-adaptive-barrier"], grip: ["corroder"] });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "seidr-adaptive-barrier-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the install and pumps
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "hq", "encounter_ice", 0, {
      rez: ["seidr-adaptive-barrier-1"],
    });
    expect(listed(s, breakSub("corroder-1", 0))).toBe(false);
    s = take(s, find(s, ability("corroder-1", "corroder-pump")));
    expect(listed(s, breakSub("corroder-1", 0))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Sensei
// ---------------------------------------------------------------------------

describe("Sensei", () => {
  it("Sensei: outermost of 3 ice on a remote, it gives each later ice one End the run after its subroutines, not one after each: Eli 1.0 has 3, Ice Wall has 2 (ruling 2)", () => {
    let s = newGame({
      hq: ["sensei", "eli-1-0", "ice-wall", "pad-campaign"],
      grip: ["corroder"],
    });
    s.corp.credits = 20; // pool for the installs and rezzes
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = corpInstall(s, "ice-wall-1", { ice: remote });
    s = corpInstall(s, "eli-1-0-1", { ice: remote });
    s = toRunnerAction(s);
    s.runner.credits = 20; // pool for the install, pumps and breaks
    s = runnerInstall(s, "corroder-1");
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "sensei-1", { ice: remote });
    s = toRunnerAction(s);
    // Outermost first: Sensei, Eli 1.0, Ice Wall. Sensei's subroutine
    // (a code gate's) is not broken.
    s = startRun(s, remote, "encounter_ice", 0, { rez: ["sensei-1"] });
    s = passUntil(s, encountering("eli-1-0-1"), ["eli-1-0-1"]);
    expect(encountering("eli-1-0-1")(s)).toBe(true);
    const eliBreaks = legalActions(s)
      .filter((a) => a.type === "break_bioroid_subroutine")
      .map((a) => (a as { subIndex: number }).subIndex)
      .sort();
    expect(eliBreaks).toEqual([0, 1, 2]);
    // Corroder (2) raised to Eli 1.0's strength 4 breaks all 3.
    s = take(s, find(s, ability("corroder-1", "corroder-pump")));
    s = take(s, find(s, ability("corroder-1", "corroder-pump")));
    for (const i of [0, 1, 2]) s = take(s, find(s, breakSub("corroder-1", i)));
    s = passUntil(s, encountering("ice-wall-1"), ["ice-wall-1"]);
    expect(encountering("ice-wall-1")(s)).toBe(true);
    expect(listed(s, breakSub("corroder-1", 0))).toBe(true);
    expect(listed(s, breakSub("corroder-1", 1))).toBe(true);
    expect(listed(s, breakSub("corroder-1", 2))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Sagittarius, Taurus, Virgo: a trace at strength 5 that the Runner matches
// ---------------------------------------------------------------------------

/**
 * Sunny Lebeau (2 link) with 2 Access to Globalsec and Reflection installed
 * (5 link) and `extra` installed, at the encounter with `ice` rezzed on
 * HQ. The Corp raises the trace from 2 to 5 and the Runner spends nothing,
 * so the trace fails (CR 10.8.4); the run is played past the encounter,
 * the Corp taking the first option at each choice.
 */
function matchedTraceAtFive(
  ice: string,
  extra: readonly string[],
): { before: GameState; after: GameState } {
  let s = newGame({
    hq: [ice],
    grip: [
      "access-to-globalsec",
      "access-to-globalsec",
      "reflection",
      ...extra,
    ],
    runnerIdentity: "sunny-lebeau-security-specialist",
  });
  s.corp.credits = 10; // pool for the rez and the boost
  s = corpInstall(s, `${ice}-1`, { ice: "hq" });
  s = toRunnerAction(s);
  s.runner.credits = 20; // pool for the installs
  s = runnerInstall(s, "access-to-globalsec-1");
  s = runnerInstall(s, "access-to-globalsec-2");
  s = runnerInstall(s, "reflection-1");
  s = toRunnerAction(endTurn(toCorpAction(endTurn(s))));
  for (const c of extra) s = runnerInstall(s, `${c}-1`);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
  const before = s;
  s = passUntil(
    s,
    (x) =>
      !encountering(`${ice}-1`)(x) ||
      listed(x, (a) => a.type === "boost_trace"),
  );
  expect(
    listed(s, (a) => a.type === "boost_trace"),
    "the Corp is offered to spend credits on the trace (CR 10.8.2)",
  ).toBe(true);
  s = take(s, { type: "boost_trace", credits: 3 });
  for (let i = 0; i < 30 && encountering(`${ice}-1`)(s); i++) {
    if (s.pendingChoice) {
      s = choose(s, choiceIds(s)[0]!);
      continue;
    }
    const l = legalActions(s);
    const next =
      l.find((a) => a.type === "spend_link" && a.amount === 0) ??
      l.find((a) => a.type === "boost_trace" && a.credits === 0) ??
      l.find((a) => a.type === "accept_tags") ??
      l.find((a) => a.type === "pass_window");
    if (!next) break;
    s = take(s, next);
  }
  return { before, after: s };
}

describe("Sagittarius", () => {
  it.skip("Sagittarius: boosted to trace strength 5 and matched by 5 link, the trace fails but 1 program is still trashed (ruling 2; filed, area 11, CR 10.8.2: the trace has no boost window)", () => {
    const { before, after } = matchedTraceAtFive("sagittarius", ["corroder"]);
    const programs = (s: GameState) =>
      s.runner.installed.filter((id) => s.cards[id]!.type === "program");
    expect(programs(before)).toHaveLength(2);
    expect(programs(after)).toHaveLength(1);
  });
});

describe("Taurus", () => {
  it.skip("Taurus: boosted to trace strength 5 and matched by 5 link, the trace fails but 1 piece of hardware is still trashed (ruling 2; filed, area 11, CR 10.8.2: the trace has no boost window)", () => {
    const { before, after } = matchedTraceAtFive("taurus", [
      "akamatsu-mem-chip",
    ]);
    const hardware = (s: GameState) =>
      s.runner.installed.filter((id) => s.cards[id]!.type === "hardware");
    expect(hardware(before)).toHaveLength(2);
    expect(hardware(after)).toHaveLength(1);
  });
});

describe("Virgo", () => {
  it.skip("Virgo: boosted to trace strength 5 and matched by 5 link, the trace fails but the Runner still takes 1 tag (ruling 2; filed, area 11, CR 10.8.2: the trace has no boost window)", () => {
    const { before, after } = matchedTraceAtFive("virgo", []);
    expect(before.runner.tags).toBe(0);
    expect(after.runner.tags).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Saisentan
// ---------------------------------------------------------------------------

describe("Saisentan", () => {
  it.skip("Saisentan: its extra net damage is not from a subroutine, so it does not trigger itself: 3 subroutines on a grip of events trash 6 cards (ruling 1; filed, area 11, CR 1.2.1: Saisentan trashes the whole grip)", () => {
    let s = newGame({
      hq: ["saisentan"],
      grip: Array<string>(10).fill("sure-gamble"),
    });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "saisentan-1", { ice: "hq" });
    s = toRunnerAction(s);
    // Install the default program so only events are left in the grip.
    s = runnerInstall(s, "runner-program-1");
    expect(s.runner.hand).toHaveLength(10);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["saisentan-1"] });
    expect(s.pendingChoice?.sourceId).toBe("saisentan-1");
    s = pick(s, "event");
    s = passUntil(s, (x) => !encountering("saisentan-1")(x));
    expect(s.runner.hand).toHaveLength(4);
    expect(s.runner.discardPile).toHaveLength(6);
  });
});

describe("Saisentan and Marcus Batty", () => {
  /**
   * Saisentan rezzed on HQ with Marcus Batty rezzed in its root, during
   * the approach to Saisentan, the Runner's grip all events (Sure Gamble).
   */
  function saisentanWithBatty(): GameState {
    let s = newGame({
      hq: ["saisentan", "marcus-batty"],
      grip: Array<string>(6).fill("sure-gamble"),
    });
    s.corp.credits = 10; // pool for the rezzes
    s = corpInstall(s, "saisentan-1", { ice: "hq" });
    s = corpInstall(s, "marcus-batty-1", { root: "hq" });
    s = toRunnerAction(s);
    // Install the default program so only events are left in the grip.
    s = runnerInstall(s, "runner-program-1");
    s = startRun(s, "hq", "approach_ice", 0);
    s = passUntil(s, (x) => listed(x, rezzes("saisentan-1")));
    s = take(s, find(s, rezzes("saisentan-1")));
    s = passUntil(s, (x) => listed(x, rezzes("marcus-batty-1")) || !x.run);
    return take(s, find(s, rezzes("marcus-batty-1")));
  }

  /** Marcus Batty's psi game, the Corp spending 1 and the Runner 0. */
  function battyWins(s: GameState): GameState {
    s = take(s, find(s, ability("marcus-batty-1", "marcus-batty-psi")));
    s = take(s, { type: "psi_runner_bid", amount: 0 });
    s = take(s, { type: "psi_corp_bid", amount: 1 });
    // The Corp resolves Saisentan's subroutine if asked which.
    if (choiceIds(s).some((id) => id.includes("saisentan-1"))) {
      s = pick(s, "saisentan-1");
    }
    return s;
  }

  it.skip("Saisentan: Marcus Batty used during the encounter after the Corp chose events resolves a subroutine whose extra damage applies, 2 events trashed (ruling 1; follow-up; filed, area 11, CR 1.2.1: Marcus Batty's resolved subroutine does not apply the extra damage)", () => {
    let s = saisentanWithBatty();
    s = passUntil(s, encountering("saisentan-1"));
    s = pick(s, "event");
    s = passUntil(s, (x) => listed(x, ability("marcus-batty-1")));
    expect(s.runner.hand).toHaveLength(6);
    s = battyWins(s);
    expect(s.runner.hand).toHaveLength(4);
    expect(s.runner.discardPile).toHaveLength(2);
  });

  it.skip("Saisentan: Marcus Batty used before the encounter, with no card type chosen, resolves a subroutine that does just 1 net damage (ruling 1; follow-up; filed, area 11, CR 6.9.2b: Marcus Batty is not offered during the approach)", () => {
    let s = saisentanWithBatty();
    // Still the approach to Saisentan: a paid ability window (CR 6.9.2b).
    expect(s.run?.phase).toBe("approach_ice");
    s = passUntil(
      s,
      (x) =>
        listed(x, ability("marcus-batty-1")) || x.run?.phase !== "approach_ice",
    );
    expect(listed(s, ability("marcus-batty-1"))).toBe(true);
    s = battyWins(s);
    expect(s.runner.hand).toHaveLength(5);
    expect(s.runner.discardPile).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Sandstone
// ---------------------------------------------------------------------------

describe("Sandstone", () => {
  /**
   * Sandstone on HQ, Yusuf installed; with `ownCounter`, a successful run
   * on Archives first puts 1 virus counter on Yusuf. Then the Runner
   * encounters Sandstone, which places its own virus counter.
   */
  function yusufMeetsSandstone(ownCounter: boolean): GameState {
    let s = newGame({ hq: ["sandstone"], grip: ["yusuf"] });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "sandstone-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "yusuf-1");
    if (ownCounter) {
      s = act(s, { type: "basic_run", serverId: "archives" });
      s = runOut(s);
      s = pick(s, "accept");
      s = runOut(s);
      expect(s.cards["yusuf-1"]!.virusCounters).toBe(1);
    }
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["sandstone-1"] });
    expect(s.cards["sandstone-1"]!.virusCounters).toBe(1);
    return s;
  }

  const yusufAbility = (a: Action) =>
    (a.type === "use_paid_ability" && a.cardId === "yusuf-1") ||
    (a.type === "break_subroutine" && a.breakerId === "yusuf-1");

  it("control: Yusuf with a virus counter of its own may spend it at Sandstone (CR 1.14.2f)", () => {
    const s = yusufMeetsSandstone(true);
    expect(listed(s, yusufAbility)).toBe(true);
  });

  it("Sandstone: the Runner cannot spend the virus counters on Sandstone, which the Corp controls, for Yusuf (ruling 2; CR 1.14.2f)", () => {
    const s = yusufMeetsSandstone(false);
    expect(listed(s, yusufAbility)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// SYNC BRE
// ---------------------------------------------------------------------------

describe("SYNC BRE", () => {
  /** Walk to the breach and access every card offered; count the accesses. */
  function accessAll(s: GameState): { s: GameState; accessed: string[] } {
    const accessed: string[] = [];
    for (let i = 0; i < 80 && s.run && !s.done; i++) {
      if (s.pendingChoice) {
        if (!choiceIds(s).includes("breach")) break;
        s = choose(s, "breach");
        continue;
      }
      const l = legalActions(s);
      const access = l.find((a) => a.type === "access_card");
      if (access?.type === "access_card") accessed.push(access.cardId);
      const next =
        access ??
        l.find((a) => a.type === "finish_access") ??
        l.find((a) => a.type === "finish_breach") ??
        l.find((a) => a.type === "pass_window") ??
        l.find((a) => a.type === "continue_run");
      if (!next) break;
      s = take(s, next);
    }
    return { s, accessed };
  }

  // The ruling (a designer's note) is no longer on the NetrunnerDB page.
  // The printed text gives the same answer on its own: "whenever the
  // Runner breaches a server for the remainder of this run, they access 1
  // fewer card".
  it("SYNC BRE: its second subroutine's access penalty lasts only for the rest of that run, so a later HQ run accesses 1 card (ruling 1)", () => {
    let s = newGame({ hq: ["sync-bre"] });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "sync-bre-1", { ice: "rd" });
    s = toRunnerAction(s);
    // Both traces (4 and 2) succeed against link 0 (CR 10.8.4).
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["sync-bre-1"] });
    const rd = accessAll(s);
    s = rd.s;
    expect(s.runner.tags).toBe(1);
    expect(rd.accessed).toEqual([]);
    s = act(s, { type: "basic_run", serverId: "hq" });
    const hq = accessAll(s);
    expect(hq.accessed).toHaveLength(1);
  });

  it("SYNC BRE: on Archives after its second subroutine the Runner accesses all but one card, choosing which (ruling 1; follow-up)", () => {
    let s = newGame({ hq: ["sync-bre", "hedge-fund", "hedge-fund"] });
    s = corpInstall(s, "sync-bre-1", { ice: "archives" });
    s = act(s, { type: "play_operation", cardId: "hedge-fund-1" });
    s = act(s, { type: "play_operation", cardId: "hedge-fund-2" });
    s = toRunnerAction(s);
    expect(s.corp.discardPile).toHaveLength(2);
    s = startRun(s, "archives", "encounter_ice", 0, { rez: ["sync-bre-1"] });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "access_card"));
    if (s.pendingChoice) s = choose(s, "breach");
    // The Runner may pick either card first.
    const offered = legalActions(s).flatMap((a) =>
      a.type === "access_card" ? [a.cardId] : [],
    );
    expect([...offered].sort()).toEqual(["hedge-fund-1", "hedge-fund-2"]);
    s = take(s, { type: "access_card", cardId: "hedge-fund-2" });
    const rest = accessAll(s);
    expect(rest.accessed).toEqual([]);
    expect(rest.s.run).toBeFalsy();
  });
});

// ---------------------------------------------------------------------------
// Thimblerig
// ---------------------------------------------------------------------------

describe("Thimblerig", () => {
  it("Thimblerig: the Corp may swap it when the Runner passes it, and swapping in Kakugo does no net damage, as Kakugo was not the ice passed (ruling 4)", () => {
    let s = newGame({ hq: ["thimblerig", "kakugo"], grip: ["yog-0"] });
    s.corp.credits = 15; // pool for the rezzes
    s = corpInstall(s, "thimblerig-1", { ice: "hq" });
    s = corpInstall(s, "kakugo-1", { ice: "rd" });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for Yog.0
    s = runnerInstall(s, "yog-0-1");
    // A first run rezzes Kakugo, whose subroutine ends that run.
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["kakugo-1"] });
    s = passUntil(s, (x) => !x.run);
    expect(s.cards["kakugo-1"]!.rezzed).toBe(true);
    const grip = s.runner.hand.length;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["thimblerig-1"] });
    s = take(s, find(s, breakSub("yog-0-1", 0)));
    s = passUntil(s);
    expect(s.pendingChoice?.sourceId).toBe("thimblerig-1");
    s = pick(s, "swap-ice:kakugo-1");
    s = passUntil(s, (x) => !x.run || x.run.phase === "success");
    expect(s.runner.hand).toHaveLength(grip);
    expect(s.runner.discardPile).toEqual([]);
  });

  it("Thimblerig: swapped in by Inversificator after the Runner fully broke Enigma, it may not then be swapped by the Corp on that pass (ruling 3)", () => {
    let s = newGame({
      hq: ["thimblerig", "enigma"],
      grip: ["inversificator"],
    });
    s.corp.credits = 15; // pool for the rezzes
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "thimblerig-1", { ice: "rd" });
    s = toRunnerAction(s);
    s.runner.credits = 15; // pool for Inversificator and its breaks
    s = runnerInstall(s, "inversificator-1");
    // A first run rezzes Thimblerig, whose subroutine ends that run.
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["thimblerig-1"] });
    s = passUntil(s, (x) => !x.run);
    expect(s.cards["thimblerig-1"]!.rezzed).toBe(true);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] });
    s = take(s, find(s, breakSub("inversificator-1", 0)));
    s = passUntil(s, (x) => listed(x, breakSub("inversificator-1", 1)));
    s = take(s, find(s, breakSub("inversificator-1", 1)));
    s = passUntil(s);
    expect(s.pendingChoice?.sourceId).toBe("inversificator-1");
    s = pick(s, "thimblerig-1");
    // Thimblerig now sits where Enigma was, and the Runner is passing it.
    s = passUntil(
      s,
      (x) => x.pendingChoice?.sourceId === "thimblerig-1" || !x.run,
    );
    expect(s.pendingChoice?.sourceId).not.toBe("thimblerig-1");
  });
});

// ---------------------------------------------------------------------------
// Tithonium
// ---------------------------------------------------------------------------

describe("Tithonium", () => {
  it("Tithonium: a Pawn hosted on it is trashed when it is rezzed, since it cannot host cards (ruling 1)", () => {
    let s = newGame({ hq: ["tithonium"], grip: ["pawn"] });
    s = corpInstall(s, "tithonium-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "pawn-1");
    s = act(s, {
      type: "use_paid_ability",
      cardId: "pawn-1",
      abilityId: "pawn-host",
    });
    expect(s.cards["pawn-1"]!.hostId).toBe("tithonium-1");
    s.corp.credits = 12; // pool for the rez
    s = startRun(s, "hq", "approach_ice", 0);
    s = passUntil(s, (x) => listed(x, rezzes("tithonium-1")));
    s = take(s, find(s, rezzes("tithonium-1")));
    expect(s.cards["tithonium-1"]!.rezzed).toBe(true);
    expect(s.runner.discardPile).toContain("pawn-1");
  });

  it.skip("Tithonium: Oversight AI may rez it and is then installed on it as a hosted condition counter (ruling 1; follow-up; filed, cut C, CR 1.2.1: Oversight AI goes to Archives instead of being hosted)", () => {
    let s = newGame({ hq: ["tithonium", "oversight-ai"] });
    s = corpInstall(s, "tithonium-1", { ice: "hq" });
    s.corp.credits = 1; // Oversight AI's play cost; Tithonium's rez is ignored
    s = act(s, { type: "play_operation", cardId: "oversight-ai-1" });
    if (s.pendingChoice) s = pick(s, "tithonium-1");
    expect(s.cards["tithonium-1"]!.rezzed).toBe(true);
    expect(s.cards["oversight-ai-1"]!.hostId).toBe("tithonium-1");
    expect(s.corp.discardPile).not.toContain("oversight-ai-1");
  });
});

// ---------------------------------------------------------------------------
// TMI
// ---------------------------------------------------------------------------

describe("TMI", () => {
  it("TMI: derezzed by its failed trace while approached, the Corp may rez it again in the same window (ruling 2; CR 6.9.2b)", () => {
    let s = newGame({
      hq: ["tmi"],
      grip: ["access-to-globalsec"],
      runnerIdentity: "sunny-lebeau-security-specialist",
    });
    s.corp.credits = 10; // pool for two rezzes
    s = corpInstall(s, "tmi-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "access-to-globalsec-1");
    // Link 3 against Trace[2]: the trace fails (CR 10.8.4).
    expect(s.runner.link).toBe(3);
    s = startRun(s, "hq", "approach_ice", 0);
    s = passUntil(s, (x) => listed(x, rezzes("tmi-1")));
    s = take(s, find(s, rezzes("tmi-1")));
    expect(s.cards["tmi-1"]!.rezzed).toBe(false);
    expect(s.run?.phase).toBe("approach_ice");
    s = passUntil(s, (x) => listed(x, rezzes("tmi-1")) || !x.run);
    expect(listed(s, rezzes("tmi-1"))).toBe(true);
    const credits = s.corp.credits;
    s = take(s, find(s, rezzes("tmi-1")));
    expect(s.corp.credits).toBe(credits - 3);
  });
});

// ---------------------------------------------------------------------------
// Týr
// ---------------------------------------------------------------------------

describe("Týr", () => {
  /** Týr on HQ (and Tyr's Hand in its root), Hippo installed, a turn on. */
  function tyrBoard(hand: boolean): GameState {
    let s = newGame({
      hq: ["tyr", ...(hand ? ["tyrs-hand"] : [])],
      grip: ["hippo"],
    });
    s = corpInstall(s, "tyr-1", { ice: "hq" });
    if (hand) s = corpInstall(s, "tyrs-hand-1", { root: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "hippo-1");
    s = toRunnerAction(endTurn(toCorpAction(endTurn(s))));
    s.corp.credits = 15; // pool for the rezzes
    return s;
  }

  const tyrBreak = (i: number) => (a: Action) =>
    a.type === "break_bioroid_subroutine" && a.subIndex === i;

  it.skip("Týr: trashed by Hippo after the Runner spent 3 clicks breaking it, the Corp still gets 3 more allotted clicks next turn (ruling 1; filed, area 11, CR 1.2.1: Hippo is not offered after the break)", () => {
    let s = tyrBoard(false);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["tyr-1"] });
    for (const i of [0, 1, 2]) {
      s = passUntil(s, (x) => listed(x, tyrBreak(i)));
      s = take(s, find(s, tyrBreak(i)));
    }
    expect(s.runner.clicks).toBe(0);
    // Hippo: "you may remove this hardware from the game to trash that
    // ice", offered once the Runner fully broke the outermost ice.
    s = passUntil(s, (x) => !x.run || x.run.phase === "success");
    expect(
      s.pendingChoice?.sourceId,
      "Hippo offers to trash Týr before the run succeeds",
    ).toBe("hippo-1");
    s = choose(
      s,
      choiceIds(s).find((id) => !/decline/.test(id))!,
    );
    expect(s.cards["tyr-1"]!.zone).toBe("corp:archives");
    s = toCorpAction(endTurn(runOut(s)));
    expect(s.corp.clicks).toBe(6);
  });

  it.skip("Týr: when Tyr's Hand prevents the break after the Runner lost the click, the Corp still gets the extra allotted click (ruling 1; follow-up; filed, area 11, CR 1.2.1: a prevented break does not count for Tyr's extra click)", () => {
    let s = tyrBoard(true);
    s = startRun(s, "hq", "approach_ice", 0);
    s = passUntil(s, (x) => listed(x, rezzes("tyrs-hand-1")));
    s = take(s, find(s, rezzes("tyrs-hand-1")));
    s = passUntil(s, (x) => listed(x, rezzes("tyr-1")));
    s = take(s, find(s, rezzes("tyr-1")));
    s = passUntil(s, encountering("tyr-1"));
    s = take(s, find(s, tyrBreak(0)));
    s = passUntil(s, (x) => listed(x, ability("tyrs-hand-1")));
    s = take(s, find(s, ability("tyrs-hand-1")));
    expect(s.cards["tyrs-hand-1"]!.zone).toBe("corp:archives");
    // The prevented subroutine is unbroken: the Runner breaks the first
    // two with their last 2 clicks; End the run resolves.
    for (const i of [0, 1]) {
      s = passUntil(s, (x) => listed(x, tyrBreak(i)));
      s = take(s, find(s, tyrBreak(i)));
    }
    expect(s.runner.clicks).toBe(0);
    s = passUntil(s, (x) => !x.run);
    expect(s.run).toBeFalsy();
    s = toCorpAction(endTurn(s));
    // 3 clicks lost to Týr's ability: 3 more allotted clicks.
    expect(s.corp.clicks).toBe(6);
  });
});

// ---------------------------------------------------------------------------
// Upayoga
// ---------------------------------------------------------------------------

describe("Upayoga", () => {
  /** Upayoga's first subroutine, the Runner spending 0 and the Corp 1. */
  function losePsi(grip: string[], pool: number): GameState {
    let s = newGame({ hq: ["upayoga"], grip });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "upayoga-1", { ice: "hq" });
    s = toRunnerAction(s);
    for (const c of grip) s = runnerInstall(s, `${c}-1`);
    s.runner.credits = pool; // what is in the pool is the test
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["upayoga-1"] });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "psi_runner_bid"));
    s = take(s, { type: "psi_runner_bid", amount: 0 });
    return take(s, { type: "psi_corp_bid", amount: 1 });
  }

  it("Upayoga: a Runner with only 1 credit who loses the psi game loses that credit (ruling 1)", () => {
    const s = losePsi([], 1);
    expect(s.runner.credits).toBe(0);
  });

  it.skip("Upayoga: a Runner with no credits in the pool who loses the psi game loses 2 credits from Ghost Runner, usable during the run (ruling 1; follow-up; filed, area 15, CR 1.2.1: Ghost Runner does not lose the credits)", () => {
    let s = losePsi(["ghost-runner"], 0);
    if (s.pendingChoice?.sourceId === "ghost-runner-1") {
      s = choose(s, choiceIds(s)[0]!);
    }
    expect(s.runner.credits).toBe(0);
    expect(s.cards["ghost-runner-1"]!.hostedCredits).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Waiver
// ---------------------------------------------------------------------------

describe("Waiver", () => {
  it("Waiver: a trace exceeding link by 1 trashes a card whose cost is X, such as Bribery, and keeps Sure Gamble (ruling 1)", () => {
    let s = newGame({
      hq: ["waiver"],
      grip: [
        "access-to-globalsec",
        "access-to-globalsec",
        "bribery",
        "sure-gamble",
      ],
      runnerIdentity: "sunny-lebeau-security-specialist",
    });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "waiver-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "access-to-globalsec-1");
    s = runnerInstall(s, "access-to-globalsec-2");
    // Link 4 against Trace[5]: the trace exceeds the link by 1.
    expect(s.runner.link).toBe(4);
    s.runner.credits = 0; // no credits to raise the link
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["waiver-1"] });
    s = passUntil(s, (x) => !encountering("waiver-1")(x));
    expect(s.runner.discardPile).toContain("bribery-1");
    expect(s.runner.hand).toContain("sure-gamble-1");
  });
});

// ---------------------------------------------------------------------------
// Wormhole
// ---------------------------------------------------------------------------

describe("Wormhole", () => {
  it("Wormhole: resolving Data Raven's trace subroutine puts the power counter on Data Raven, not on Wormhole (ruling 2)", () => {
    let s = newGame({ hq: ["wormhole", "data-raven"] });
    s.corp.credits = 20; // pool for the rezzes
    s = corpInstall(s, "data-raven-1", { ice: "rd" });
    s = corpInstall(s, "wormhole-1", { ice: "hq" });
    s = toRunnerAction(s);
    // A first run rezzes Data Raven; the Runner takes its tag.
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["data-raven-1"] });
    s = pick(s, "unless-pay");
    s = runOut(s);
    const ravenBefore = s.cards["data-raven-1"]!.powerCounters ?? 0;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["wormhole-1"] });
    s = passUntil(s);
    s = pick(s, "sub:data-raven-1:0");
    // Trace[3] against link 0 succeeds (CR 10.8.4).
    s = passUntil(s, (x) => !encountering("wormhole-1")(x));
    expect(s.cards["data-raven-1"]!.powerCounters ?? 0).toBe(ravenBefore + 1);
    expect(s.cards["wormhole-1"]!.powerCounters ?? 0).toBe(0);
  });
});
