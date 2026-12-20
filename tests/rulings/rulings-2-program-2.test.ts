/**
 * Official rulings on programs, TL-rulings-2 batch program-2 (CR audit tool 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and
 * ends with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Where NetrunnerDB has since revised a ruling the title says so and the
 * current answer is tested; a follow-up answer our data cut off is its own
 * test. A ruling the card's page no longer carries is kept only where the
 * printed text or the CR gives the same answer, named in its comment.
 * Expected values come from the ruling, the printed text and the CR
 * (v26.03), never from the engine. Every board is reached by legal moves
 * with the game builder (tests/helpers/game.ts); a credit pool is set
 * directly only where how it got there is not what the test is about, and
 * each such line says so.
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
import { expectStateDelta, snapshot } from "../effects/kind-coverage.js";
import {
  act,
  advance,
  installAndScore,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { engineIdView } from "../helpers/seatView.js";
import { drive, walkThrough } from "./rulings-helpers.js";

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

const ability = (cardId: string, abilityId?: string) => (a: Action) =>
  a.type === "use_paid_ability" &&
  a.cardId === cardId &&
  (abilityId === undefined || a.abilityId === abilityId);

const breakSub = (breakerId: string, subIndex?: number) => (a: Action) =>
  a.type === "break_subroutine" &&
  a.breakerId === breakerId &&
  (subIndex === undefined || a.subIndex === subIndex);

const use = (cardId: string, abilityId: string): Action => ({
  type: "use_paid_ability",
  cardId,
  abilityId,
});

const brk = (breakerId: string, subIndex: number): Action => ({
  type: "break_subroutine",
  breakerId,
  subIndex,
});

/** The ids of `defId` cards in HQ, in hand order. */
function inHq(s: GameState, defId: string): string[] {
  return s.corp.hand.filter((id) => s.cards[id]?.defId === defId);
}

/** The ice strength each seat sees (CR 10.2.3a: rezzed ice is open). */
function seenStrength(s: GameState, iceId: string): number | null {
  for (const server of engineIdView(s, "runner").servers) {
    const ice = server.ice.find((i) => i.id === iceId);
    if (ice) return ice.strength;
  }
  return null;
}

/** The ice subtypes, as CR 2.16.7d lists them. */
const ICE_SUBTYPES = [
  "ap",
  "advertisement",
  "ambush",
  "barrier",
  "bioroid",
  "code gate",
  "deep net",
  "deflector",
  "destroyer",
  "expendable",
  "grail",
  "harmonic",
  "liability",
  "morph",
  "mythic",
  "next",
  "observer",
  "psi",
  "sentry",
  "tracer",
  "trap",
];

const BARRIER_CODE_GATE_SENTRY = ["barrier", "code gate", "sentry"];

/** The subtypes an open subtype choice offers, by option id (`<prefix>:<subtype>`). */
function subtypeOptions(s: GameState): string[] {
  return choiceIds(s)
    .filter((id) => id.includes(":"))
    .map((id) =>
      id
        .slice(id.indexOf(":") + 1)
        .toLowerCase()
        .replace(/[-_]/g, " "),
    );
}

/** Pass priority until `stop` holds or a choice opens (at most 40 passes). */
function passUntil(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 40 && !stop(s) && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "continue_run");
    if (!next) break;
    s = take(s, next);
  }
  return s;
}

describe("program rulings, batch program-2 (TL-rulings-2)", () => {
  // --- Medium -----------------------------------------------------------

  it.skip("Medium: as the Runner breaches R&D, before any card is accessed, they choose a number less than its virus counters, then access that many more cards (ruling 1; filed, area 11, CR 7.4.7: the extra-access choice loops)", () => {
    // The ruling is no longer on the card's page. The printed text gives the
    // same answer: "Whenever you breach R&D, choose a number less than the
    // number of hosted virus counters. Access that many additional cards."
    // The choice is made as the breach begins, and R&D's cards become
    // candidates one at a time after that (CR 7.4.7).
    let s = newGame({
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["medium"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "medium-1");
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = drive(s, (x) => !x.run);
    // The successful run placed 1 virus counter; the only number less than
    // 1 is 0, and no R&D card has been accessed yet.
    expect(s.pendingChoice?.sourceId).toBe("medium-1");
    expect(choiceIds(s)).toHaveLength(1);
    expect(s.run?.accessedCardIds ?? []).toEqual([]);
    s = choose(s, choiceIds(s)[0]!);
    // The number is chosen once for this breach.
    expect(s.pendingChoice?.sourceId).not.toBe("medium-1");
    const { accessed } = walkThrough(s);
    // 0 additional cards: the Runner accesses the 1 card a breach of R&D
    // normally gives.
    expect(accessed).toHaveLength(1);
  });

  // --- Mongoose ---------------------------------------------------------

  it("Mongoose: when The Twins makes the Runner encounter the same Pup again, Mongoose can still break its subroutines (ruling 1)", () => {
    let s = newGame({ hq: ["pup", "pup", "the-twins"], grip: ["mongoose"] });
    s = corpInstall(s, "pup-1", { ice: "hq" });
    s = corpInstall(s, "the-twins-1", { root: "hq" });
    s = rez(s, "the-twins-1");
    s = endTurn(s);
    s = runnerInstall(s, "mongoose-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["pup-1"] });
    s = act(s, brk("mongoose-1", 0));
    s = act(s, brk("mongoose-1", 1));
    s = passUntil(s, () => false);
    // The Twins: the Corp trashes the other Pup from HQ.
    expect(s.pendingChoice?.sourceId).toBe("the-twins-1");
    s = pick(s, "accept");
    s = pick(s, "pup-2");
    s = passUntil(
      s,
      (x) => x.timingKey === "run.encounterPaw" && !!x.run?.encounter,
    );
    expect(s.run?.encounter?.iceId).toBe("pup-1");
    expect(listed(s, breakSub("mongoose-1"))).toBe(true);
  });

  // --- Nerve Agent ------------------------------------------------------

  it.skip("Nerve Agent: as the Runner breaches HQ, before any card is accessed, they choose a number less than its virus counters, then access that many more cards (ruling 1; filed, area 11, CR 7.3.4: the extra-access choice loops)", () => {
    // The ruling is no longer on the card's page. The printed text gives the
    // same answer: "Whenever you breach HQ, choose a number less than the
    // number of hosted virus counters. Access that many additional cards."
    let s = newGame({
      hq: ["hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["nerve-agent"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "nerve-agent-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => !x.run);
    expect(s.pendingChoice?.sourceId).toBe("nerve-agent-1");
    expect(choiceIds(s)).toHaveLength(1);
    expect(s.run?.accessedCardIds ?? []).toEqual([]);
    s = choose(s, choiceIds(s)[0]!);
    // The number is chosen once for this breach.
    expect(s.pendingChoice?.sourceId).not.toBe("nerve-agent-1");
    const { accessed } = walkThrough(s);
    expect(accessed).toHaveLength(1);
  });

  // --- Net Shield -------------------------------------------------------

  it("Net Shield: against Neural Katana's 3 net damage it prevents only 1, so the Runner still loses 2 cards (ruling 1; CR 10.4)", () => {
    // The ruling is no longer on the card's page. The printed text gives the
    // same answer: "pay 1[credit] to prevent 1 net damage", once, "the first
    // time each turn you would suffer net damage".
    let s = newGame({
      hq: ["neural-katana"],
      grip: ["net-shield", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "neural-katana-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "net-shield-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["neural-katana-1"] });
    s = passUntil(s, (x) => listed(x, ability("net-shield-1")));
    const before = snapshot(s);
    s = act(s, use("net-shield-1", "net-shield-prevent"));
    expect(listed(s, ability("net-shield-1"))).toBe(false);
    s = act(s, { type: "accept_damage" });
    expectStateDelta(before, s, {
      "runner.credits": -1,
      "runner.hand.length": -2,
    });
  });

  it("Net Shield: a second installed Net Shield cannot prevent more of the same net damage (ruling 2; CR 10.4)", () => {
    let s = newGame({
      hq: ["neural-katana"],
      grip: [
        "net-shield",
        "net-shield",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
      ],
    });
    s = corpInstall(s, "neural-katana-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "net-shield-1");
    s = runnerInstall(s, "net-shield-2");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["neural-katana-1"] });
    s = passUntil(s, (x) => listed(x, ability("net-shield-1")));
    const before = snapshot(s);
    s = act(s, use("net-shield-1", "net-shield-prevent"));
    expect(listed(s, ability("net-shield-2"))).toBe(false);
    s = act(s, { type: "accept_damage" });
    expectStateDelta(before, s, {
      "runner.credits": -1,
      "runner.hand.length": -2,
    });
  });

  // --- Nfr --------------------------------------------------------------

  it("Nfr: on the Runner's turn, after fully breaking Ice Wall it has its power counter before The Twins makes the Runner encounter Ice Wall again (ruling 1; CR 9.2.8d)", () => {
    let s = newGame({
      hq: ["ice-wall", "ice-wall", "the-twins"],
      grip: ["nfr"],
    });
    const [wall, spare] = inHq(s, "ice-wall");
    s = corpInstall(s, wall!, { ice: "hq" });
    s = corpInstall(s, "the-twins-1", { root: "hq" });
    s = rez(s, "the-twins-1");
    s = endTurn(s);
    s = runnerInstall(s, "nfr-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [wall!] });
    s = act(s, brk("nfr-1", 0));
    s = passUntil(s, () => false);
    expect(s.pendingChoice?.sourceId).toBe("the-twins-1");
    s = pick(s, "accept");
    s = pick(s, spare!);
    s = passUntil(
      s,
      (x) => x.timingKey === "run.encounterPaw" && !!x.run?.encounter,
    );
    expect(s.run?.encounter?.iceId).toBe(wall);
    expect(s.cards["nfr-1"]?.powerCounters ?? 0).toBe(1);
  });

  // --- Nyashia ----------------------------------------------------------

  it("Nyashia: on one breach of R&D the Runner may remove only 1 power counter, for 1 more card (ruling 1)", () => {
    let s = newGame({
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["nyashia"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "nyashia-1");
    expect(s.cards["nyashia-1"]?.powerCounters).toBe(3);
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = drive(s, (x) => !x.run);
    expect(s.pendingChoice?.sourceId).toBe("nyashia-1");
    const accessed: string[] = [];
    for (let i = 0; i < 40 && s.run; i++) {
      if (s.pendingChoice) {
        // Take every offer to remove a counter that is made.
        const use1 = choiceIds(s).find((id) => id !== "decline");
        s = choose(s, use1 ?? choiceIds(s)[0]!);
        continue;
      }
      const legal = legalActions(s);
      const access = legal.find((a) => a.type === "access_card");
      if (access && access.type === "access_card") accessed.push(access.cardId);
      const next =
        access ??
        legal.find((a) => a.type === "finish_access") ??
        legal.find((a) => a.type === "finish_breach") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) break;
      s = take(s, next);
    }
    expect(accessed).toHaveLength(2);
    expect(s.cards["nyashia-1"]?.powerCounters).toBe(2);
  });

  // --- Overmind ---------------------------------------------------------

  it("Overmind: installed as the Runner's only program with 4 MU, its own 1 MU already counts, so it gets 3 power counters (ruling 1; CR 3.9.3)", () => {
    let s = newGame({ grip: ["overmind"] });
    s = endTurn(s);
    s = runnerInstall(s, "overmind-1");
    expect(s.cards["overmind-1"]?.powerCounters).toBe(3);
  });

  // --- Paintbrush -------------------------------------------------------

  /**
   * Ice Wall protecting HQ, rezzed on a first run; the Runner then installs
   * Paintbrush and Mongoose. Paintbrush, Mongoose and the run take 3 of the
   * Runner's clicks.
   */
  function paintedBoard(): { s: GameState; wall: string } {
    let s = newGame({ hq: ["ice-wall"], grip: ["paintbrush", "mongoose"] });
    const [wall] = inHq(s, "ice-wall");
    s = corpInstall(s, wall!, { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10; // install costs, not what the test is about
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [wall!] });
    s = passUntil(s, (x) => !x.run);
    s = runnerInstall(s, "paintbrush-1");
    s = runnerInstall(s, "mongoose-1");
    return { s, wall: wall! };
  }

  function paintSentry(s: GameState, wall: string): GameState {
    s = act(s, use("paintbrush-1", "paintbrush-paint"));
    s = pick(s, wall);
    return pick(s, "sentry");
  }

  it("control: Ice Wall painted sentry by Paintbrush can be broken by Mongoose on a run later that turn", () => {
    const { s: start, wall } = paintedBoard();
    let s = start;
    s = paintSentry(s, wall);
    s = endTurn(s);
    s = toRunnerAction(s);
    // A fresh turn: paint and run in it.
    s = paintSentry(s, wall);
    s = startRun(s, "hq", "encounter_ice", 0);
    expect(s.run?.encounter?.iceId).toBe(wall);
    expect(listed(s, breakSub("mongoose-1"))).toBe(true);
  });

  it("Paintbrush: with no run after it is used, the gained subtype ends as the turn passes to the Corp, so on the Runner's next run Mongoose cannot break Ice Wall (ruling 1; revised)", () => {
    const { s: start, wall } = paintedBoard();
    let s = start;
    s = paintSentry(s, wall);
    // No run for the rest of this turn.
    s = endTurn(s);
    s = endTurn(s);
    s = startRun(s, "hq", "encounter_ice", 0);
    expect(s.run?.encounter?.iceId).toBe(wall);
    expect(listed(s, breakSub("mongoose-1"))).toBe(false);
  });

  // --- Panchatantra -----------------------------------------------------

  it.skip("Panchatantra: the Runner may give the encountered ice any subtype printed on a card other than barrier, code gate or sentry, every other ice subtype included (ruling 1; revised; filed, area 11, CR 2.16.6: the subtype list is wrong)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["panchatantra"] });
    const [wall] = inHq(s, "ice-wall");
    s = corpInstall(s, wall!, { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "panchatantra-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [wall!] });
    s = passUntil(s, () => false);
    expect(s.pendingChoice?.sourceId).toBe("panchatantra-1");
    s = pick(s, "accept");
    const offered = subtypeOptions(s);
    for (const banned of BARRIER_CODE_GATE_SENTRY) {
      expect(offered).not.toContain(banned);
    }
    // Each is printed on at least one ice (CR 2.16.7d), so each is a valid
    // choice (CR 2.16.6).
    for (const subtype of ICE_SUBTYPES) {
      if (BARRIER_CODE_GATE_SENTRY.includes(subtype)) continue;
      expect(offered).toContain(subtype);
    }
  });

  // --- Paperclip --------------------------------------------------------

  /**
   * Ice Wall protecting HQ; Cloak installed and Paperclip discarded to the
   * heap at the end of the Runner's first turn (CR 5.5.4c: the last card
   * dealt is discarded). Returns at the Runner's next action.
   */
  function paperclipInHeap(): { s: GameState; wall: string } {
    let s = newGame({
      hq: ["ice-wall"],
      grip: [
        "cloak",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "paperclip",
      ],
    });
    const [wall] = inHq(s, "ice-wall");
    s = corpInstall(s, wall!, { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "cloak-1");
    s = endTurn(s);
    expect(s.runner.discardPile).toContain("paperclip-1");
    return { s: toRunnerAction(s), wall: wall! };
  }

  function encounterForPaperclip(s: GameState, wall: string): GameState {
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [wall] });
    s = passUntil(s, () => false);
    expect(s.pendingChoice?.sourceId).toBe("paperclip-1");
    return pick(s, "install");
  }

  it("control: Paperclip is installed from the heap on a barrier encounter when the Runner has its 4 install credits", () => {
    const { s: start, wall } = paperclipInHeap();
    let s = start;
    s.runner.credits = 4; // the install cost exactly, not what the test is about
    s = encounterForPaperclip(s, wall);
    // Asked which card to trash before installing (CR 8.5.6c), the Runner
    // trashes none.
    if (s.pendingChoice) s = pick(s, "choose-cards-done");
    expect(s.cards["paperclip-1"]?.zone).toBe("runner:installed");
  });

  it("Paperclip: Cloak's credit cannot pay the install cost when Paperclip is installed from the heap, so 3 credits and Cloak are not enough (ruling 1)", () => {
    const { s: start, wall } = paperclipInHeap();
    let s = start;
    s.runner.credits = 3; // 1 short of the install cost, with Cloak's 1
    s = encounterForPaperclip(s, wall);
    expect(s.cards["paperclip-1"]?.zone).toBe("runner:heap");
  });

  it("Paperclip: installing it from the heap, the install cost comes from the credit pool and Cloak's credit is not spent (ruling 1)", () => {
    const { s: start, wall } = paperclipInHeap();
    let s = start;
    s.runner.credits = 4; // the install cost exactly, not what the test is about
    s = encounterForPaperclip(s, wall);
    // This prompt asks which card to trash before installing (CR 8.5.6c),
    // not which credits pay. Offering Cloak here is not offering its credit.
    expect(choiceIds(s)).toContain("choose-cards-done");
    s = pick(s, "choose-cards-done");
    expect(s.cards["paperclip-1"]?.zone).toBe("runner:installed");
    expect(s.runner.credits).toBe(0);
    expect(s.cards["cloak-1"]?.recurringCredits).toBe(1);
  });

  it("Paperclip: its paid ability can be used when the boost leaves it below the barrier's strength; it gains the strength and breaks nothing (ruling 1; follow-up)", () => {
    let s = newGame({ hq: ["wall-of-static"], grip: ["paperclip"] });
    s.corp.credits = 10; // rez cost, not what the test is about
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10; // install and pump costs
    s = runnerInstall(s, "paperclip-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["wall-of-static-1"] });
    // X = 1 each time.
    const x1 = (x: GameState) =>
      pick(act(x, use("paperclip-1", "paperclip-x")), "paperclip-x:1");
    expect(listed(s, ability("paperclip-1", "paperclip-x"))).toBe(true);
    // 1 + 1 = 2, below Wall of Static's 3: no subroutine is broken.
    const before = snapshot(s);
    s = x1(s);
    expectStateDelta(before, s, { "runner.credits": -1 });
    expect(s.run?.encounter?.broken).toEqual([false]);
    // The +1 stays for the encounter: one more takes it to 3, and it breaks.
    s = x1(s);
    expect(s.run?.encounter?.broken).toEqual([true]);
  });

  // --- Parasite ---------------------------------------------------------

  it.skip("Parasite: on ice derezzed by Emergency Shutdown it still gets its virus counter, and the derezzed ice, which has no strength, is not trashed (ruling 1; filed, area 11, CR 3.4.4: ice derezzed with no strength is trashed)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["parasite", "emergency-shutdown"],
    });
    const [wall] = inHq(s, "ice-wall");
    s = corpInstall(s, wall!, { ice: "rd" });
    s = endTurn(s);
    // The Corp rezzes Ice Wall, which ends this run.
    s = startRun(s, "rd", "encounter_ice", 0, { rez: [wall!] });
    s = passUntil(s, (x) => !x.run);
    // A successful run on HQ allows Emergency Shutdown.
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => !x.run);
    s = act(s, {
      type: "basic_install",
      cardId: "parasite-1",
      destination: { kind: "host_ice", iceId: wall! },
    });
    s = play(s, "emergency-shutdown-1");
    expect(s.cards[wall!]?.rezzed).toBe(false);
    s = endTurn(s);
    s = endTurn(s);
    expect(s.servers.rd.ice).toContain(wall);
    expect(s.cards["parasite-1"]?.virusCounters ?? 0).toBe(1);
  });

  it("control: a non-icebreaker program like Medium can be installed on Djinn", () => {
    let s = newGame({ grip: ["djinn", "medium"] });
    s = endTurn(s);
    s = runnerInstall(s, "djinn-1");
    s = toRunnerAction(s);
    expect(
      listed(
        s,
        (a) =>
          a.type === "basic_install" &&
          a.cardId === "medium-1" &&
          a.destination.kind === "host_card" &&
          a.destination.hostId === "djinn-1",
      ),
    ).toBe(true);
  });

  it("Parasite: it cannot be installed on Djinn, since it must be installed on a piece of ice (ruling 2)", () => {
    let s = newGame({ grip: ["djinn", "parasite"] });
    s = endTurn(s);
    s = runnerInstall(s, "djinn-1");
    s = toRunnerAction(s);
    expect(
      listed(
        s,
        (a) =>
          a.type === "basic_install" &&
          a.cardId === "parasite-1" &&
          a.destination.kind === "host_card" &&
          a.destination.hostId === "djinn-1",
      ),
    ).toBe(false);
  });

  // --- Pawn -------------------------------------------------------------

  /**
   * Two Ice Walls protecting HQ (outer, inner) and one protecting R&D,
   * all unrezzed, at the Runner's first action.
   */
  function caissaBoard(): {
    s: GameState;
    hqOuter: string;
    hqInner: string;
    rdIce: string;
  } {
    let s = newGame({
      hq: ["ice-wall", "ice-wall", "ice-wall"],
      grip: ["pawn", "rook"],
    });
    const [a, b, c] = inHq(s, "ice-wall");
    s = corpInstall(s, a!, { ice: "hq" });
    s = corpInstall(s, b!, { ice: "hq" });
    s = corpInstall(s, c!, { ice: "rd" });
    s = endTurn(s);
    // The ice installed last protecting a server is outermost (CR 8.5.16a).
    return { s, hqOuter: b!, hqInner: a!, rdIce: c! };
  }

  it("Pawn: after a successful run it moves inward onto ice hosting Rook, another caïssa (ruling 1)", () => {
    const { s: start, hqOuter, hqInner } = caissaBoard();
    let s = start;
    s = runnerInstall(s, "rook-1");
    s = act(s, use("rook-1", "rook-host"));
    s = pick(s, `host:${hqInner}`);
    s = runnerInstall(s, "pawn-1");
    s = act(s, use("pawn-1", "pawn-host"));
    if (s.pendingChoice) s = pick(s, hqOuter);
    expect(s.cards["pawn-1"]?.hostId).toBe(hqOuter);
    s = toRunnerAction(endTurn(s));
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => !x.run);
    expect(s.cards["pawn-1"]?.hostId).toBe(hqInner);
    expect(s.cards["rook-1"]?.hostId).toBe(hqInner);
  });

  it("Pawn: Rook cannot move onto the ice hosting Pawn (ruling 1)", () => {
    const { s: start, hqOuter, hqInner } = caissaBoard();
    let s = start;
    s = runnerInstall(s, "rook-1");
    s = act(s, use("rook-1", "rook-host"));
    s = pick(s, `host:${hqInner}`);
    s = runnerInstall(s, "pawn-1");
    s = act(s, use("pawn-1", "pawn-host"));
    if (s.pendingChoice) s = pick(s, hqOuter);
    s = toRunnerAction(endTurn(s));
    // Rook may go to the same server's other ice, which hosts Pawn, or to
    // R&D's ice in its row; only R&D's is allowed.
    s = act(s, use("rook-1", "rook-host"));
    expect(choiceIds(s).some((id) => id.includes(hqOuter))).toBe(false);
    expect(s.cards["rook-1"]?.hostId).not.toBe(hqOuter);
  });

  it("Pawn: when it cannot move inward it is trashed, and that same Pawn cannot be the caïssa installed (ruling 2)", () => {
    // The ruling is no longer on the card's page. The printed text gives the
    // same answer: "trash this program and install 1 other Caïssa program".
    let s = newGame({ hq: ["ice-wall"], grip: ["pawn"] });
    const [wall] = inHq(s, "ice-wall");
    s = corpInstall(s, wall!, { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "pawn-1");
    s = act(s, use("pawn-1", "pawn-host"));
    if (s.pendingChoice) s = pick(s, wall!);
    s = act(s, { type: "basic_run", serverId: "hq" });
    for (let i = 0; i < 60 && s.run; i++) {
      expect(choiceIds(s).some((id) => id.includes("pawn-1"))).toBe(false);
      s = drive(s, (x) => !x.run);
      if (s.pendingChoice) s = choose(s, choiceIds(s).at(-1)!);
    }
    expect(s.cards["pawn-1"]?.zone).toBe("runner:heap");
  });

  // --- Pelangi ----------------------------------------------------------

  it.skip("Pelangi: the subtype chosen must be an ice subtype that exists, so a program subtype like fracter is not offered and every ice subtype is (ruling 1; filed, area 11, CR 2.16.7d: only 3 subtypes are offered)", () => {
    let s = newGame({ hq: ["wraparound"], grip: ["pelangi"] });
    s = corpInstall(s, "wraparound-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "pelangi-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["wraparound-1"] });
    s = act(s, use("pelangi-1", "pelangi-grant-subtype"));
    expect(s.pendingChoice?.sourceId).toBe("pelangi-1");
    const offered = subtypeOptions(s);
    expect(offered).not.toContain("fracter");
    expect([...offered].sort()).toEqual([...ICE_SUBTYPES].sort());
  });

  // --- Penrose ----------------------------------------------------------

  it("Penrose: on a turn after it was installed it is still a fracter, so Wraparound does not get +7 strength (ruling 1)", () => {
    let s = newGame({ hq: ["wraparound"], grip: ["penrose"] });
    s = corpInstall(s, "wraparound-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "penrose-1");
    s = endTurn(s);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["wraparound-1"] });
    expect(seenStrength(s, "wraparound-1")).toBe(0);
  });

  // --- Persephone -------------------------------------------------------

  it("Persephone: after both of Pup's subroutines resolve, the Runner trashes 1 card from the stack and the top 2 cards of R&D are trashed (ruling 1)", () => {
    let s = newGame({
      hq: ["pup"],
      rd: [
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
      ],
      grip: ["persephone"],
      stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "pup-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10; // install cost and Pup's payments
    s = runnerInstall(s, "persephone-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["pup-1"] });
    // Both subroutines resolve; the Runner pays 1 credit for each.
    for (
      let i = 0;
      i < 40 && s.pendingChoice?.sourceId !== "persephone-1";
      i++
    ) {
      if (s.pendingChoice) {
        const pay = choiceIds(s).find((id) => /pay/i.test(id));
        s = choose(s, pay ?? choiceIds(s)[0]!);
        continue;
      }
      const legal = legalActions(s);
      const next = legal.find((a) => a.type === "pass_window");
      if (!next) break;
      s = take(s, next);
    }
    expect(s.pendingChoice?.sourceId).toBe("persephone-1");
    const before = snapshot(s);
    s = pick(s, "accept");
    expectStateDelta(before, s, {
      "runner.deck.length": -1,
      "corp.deck.length": -2,
      "corp.discardPile.length": 2,
    });
  });

  // --- Puffer -----------------------------------------------------------

  it.skip("Puffer: hosted on Omni-drive, placing a power counter on it makes its MU cost 2, so Omni-drive can no longer host it and it is trashed (ruling 1; filed, area 12, CR 1.13.5: Omni-drive MU is not recounted with a power counter)", () => {
    let s = newGame({ grip: ["omni-drive", "puffer"] });
    s = endTurn(s);
    s.runner.credits = 10; // install costs, not what the test is about
    s = runnerInstall(s, "omni-drive-1");
    s = act(s, {
      type: "basic_install",
      cardId: "puffer-1",
      destination: { kind: "host_card", hostId: "omni-drive-1" },
    });
    expect(s.cards["puffer-1"]?.hostId).toBe("omni-drive-1");
    s = act(s, use("puffer-1", "puffer-power"));
    if (s.pendingChoice) s = pick(s, "add");
    expect(s.cards["puffer-1"]?.powerCounters).toBe(1);
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    expect(s.cards["puffer-1"]?.zone).toBe("runner:heap");
  });

  // --- RNG Key ----------------------------------------------------------

  it("RNG Key: it triggers only once a turn, so after a successful run on HQ a successful run on R&D that turn does not trigger it (ruling 1)", () => {
    let s = newGame({ hq: ["hedge-fund"], grip: ["rng-key"] });
    s = endTurn(s);
    s = runnerInstall(s, "rng-key-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => !x.run);
    expect(s.pendingChoice?.sourceId).toBe("rng-key-1");
    s = choose(
      s,
      choiceIds(s).find((id) => /decline/.test(id)) ?? choiceIds(s).at(-1)!,
    );
    let rngOffered = false;
    for (let i = 0; i < 20; i++) {
      s = drive(s, (x) => !x.run && x.timingKey === "runner.takeAction");
      if (!s.pendingChoice) break;
      s = choose(s, choiceIds(s).at(-1)!);
    }
    s = act(s, { type: "basic_run", serverId: "rd" });
    for (let i = 0; i < 20 && s.run; i++) {
      s = drive(s, (x) => !x.run);
      if (s.pendingChoice?.sourceId === "rng-key-1") rngOffered = true;
      if (s.pendingChoice) s = choose(s, choiceIds(s).at(-1)!);
    }
    expect(rngOffered).toBe(false);
  });

  // --- Rook -------------------------------------------------------------

  /** HQ and R&D each protected by two unrezzed Ice Walls (outer, inner). */
  function rookBoard(grip: string[]) {
    let s = newGame({
      hq: ["ice-wall", "ice-wall", "ice-wall", "ice-wall"],
      grip,
    });
    const [a, b, c, d] = inHq(s, "ice-wall");
    s.corp.credits = 10; // install costs, not what the test is about
    s = corpInstall(s, a!, { ice: "hq" });
    s = corpInstall(s, b!, { ice: "hq" });
    s = corpInstall(s, c!, { ice: "rd" });
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, d!, { ice: "rd" });
    s = endTurn(s);
    return { s, hqOuter: b!, hqInner: a!, rdOuter: d!, rdInner: c! };
  }

  it("Rook: hosted on HQ's outer ice it may move to HQ's other ice or to R&D's ice in the same row counted from the innermost, not to R&D's innermost (ruling 1)", () => {
    const {
      s: start,
      hqOuter,
      hqInner,
      rdOuter,
      rdInner,
    } = rookBoard(["rook"]);
    let s = start;
    s.runner.credits = 10; // install cost, not what the test is about
    s = runnerInstall(s, "rook-1");
    s = act(s, use("rook-1", "rook-host"));
    s = pick(s, `host:${hqOuter}`);
    s = act(s, use("rook-1", "rook-host"));
    expect(
      choiceIds(s)
        .filter((id) => id.startsWith("host:"))
        .sort(),
    ).toEqual([`host:${hqInner}`, `host:${rdOuter}`].sort());
    expect(choiceIds(s)).not.toContain(`host:${rdInner}`);
  });

  it.skip("Rook: hosted on Omni-drive, a non-ice card, its ability may host it on any piece of ice (ruling 2; filed, cut C, CR 1.2.1: no choice of ice when hosted on a non-ice card)", () => {
    // The card's page now shows only ruling 1 for Rook. The printed text
    // gives this answer: the limit applies only "If this program is hosted
    // on ice"; otherwise it may go on "a piece of ice that is not hosting a
    // Caïssa program".
    const {
      s: start,
      hqOuter,
      hqInner,
      rdOuter,
      rdInner,
    } = rookBoard(["omni-drive", "rook"]);
    let s = start;
    s.runner.credits = 10; // install costs, not what the test is about
    s = runnerInstall(s, "omni-drive-1");
    s = act(s, {
      type: "basic_install",
      cardId: "rook-1",
      destination: { kind: "host_card", hostId: "omni-drive-1" },
    });
    s = act(s, use("rook-1", "rook-host"));
    expect(
      choiceIds(s)
        .filter((id) => id.startsWith("host:"))
        .sort(),
    ).toEqual(
      [hqOuter, hqInner, rdOuter, rdInner].map((id) => `host:${id}`).sort(),
    );
  });

  // --- Sadyojata --------------------------------------------------------

  function kitEncounter(iceDef: string): GameState {
    let s = newGame({
      hq: [iceDef],
      grip: ["sadyojata"],
      runnerIdentity: "rielle-kit-peddler-transhuman",
    });
    s = corpInstall(s, `${iceDef}-1`, { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10; // install and break costs
    s = runnerInstall(s, "sadyojata-1");
    return startRun(s, "hq", "encounter_ice", 0, { rez: [`${iceDef}-1`] });
  }

  it('control: Sadyojata can break Pup (sentry, AP) once Rielle "Kit" Peddler gives it code gate, a third subtype', () => {
    const s = kitEncounter("pup");
    expect(listed(s, breakSub("sadyojata-1"))).toBe(true);
  });

  it('Sadyojata: NEXT Bronze, already a code gate, still has only 2 subtypes after Rielle "Kit" Peddler gives it code gate, so Sadyojata cannot break it (ruling 1; CR 2.16.5)', () => {
    const s = kitEncounter("next-bronze");
    expect(listed(s, breakSub("sadyojata-1"))).toBe(false);
  });

  it("Sadyojata: it can swap itself with another copy of Sadyojata from the grip (ruling 1; follow-up)", () => {
    let s = newGame({ grip: ["sadyojata", "sadyojata"] });
    s = endTurn(s);
    s.runner.credits = 10; // install and swap costs
    s = runnerInstall(s, "sadyojata-1");
    s = act(s, use("sadyojata-1", "sadyojata-swap"));
    if (s.pendingChoice) s = pick(s, "sadyojata-2");
    expect(s.cards["sadyojata-2"]?.zone).toBe("runner:installed");
    expect(s.runner.hand).toContain("sadyojata-1");
  });

  // --- Savant -----------------------------------------------------------

  it("Savant: its ability can break just 1 code gate subroutine, Quandary's only one (ruling 1)", () => {
    let s = newGame({ hq: ["quandary"], grip: ["savant"] });
    s = corpInstall(s, "quandary-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10; // install and break costs
    s = runnerInstall(s, "savant-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["quandary-1"] });
    const savantBreak = use("savant-1", "savant-break");
    expect(
      listed(s, (a) => JSON.stringify(a) === JSON.stringify(savantBreak)),
    ).toBe(true);
    const before = snapshot(s);
    s = act(s, savantBreak);
    expectStateDelta(before, s, { "runner.credits": -2 });
    expect(s.run?.encounter?.broken).toEqual([true]);
  });

  // --- Self-modifying Code ----------------------------------------------

  it("Self-modifying Code: the program found is installed paying its install cost, 2 for Corroder on top of the ability's 2 (ruling 1; CR 1.16.6, 8.5.11)", () => {
    // The ruling is no longer on the card's page. The CR gives the same
    // answer: an install cost must be paid to install a card unless an
    // ability says to ignore it (CR 1.16.6, 8.5.11), and this one does not.
    let s = newGame({
      grip: ["self-modifying-code"],
      stack: ["corroder", "sure-gamble"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "self-modifying-code-1");
    const before = snapshot(s);
    s = act(s, use("self-modifying-code-1", "smc-search"));
    if (s.pendingChoice) s = pick(s, "corroder-1");
    expect(s.cards["corroder-1"]?.zone).toBe("runner:installed");
    expect(s.runner.discardPile).toContain("self-modifying-code-1");
    expectStateDelta(before, s, { "runner.credits": -4 });
  });

  // --- Snitch -----------------------------------------------------------

  it("Snitch: approaching unrezzed outermost ice, the Runner exposes it and then jacks out before encountering it (ruling 1)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["snitch"] });
    const [wall] = inHq(s, "ice-wall");
    s = corpInstall(s, wall!, { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "snitch-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passUntil(s, () => false);
    expect(s.pendingChoice?.sourceId).toBe("snitch-1");
    s = pick(s, "snitch-expose");
    // Still approaching the ice, before any encounter, the Runner jacks out.
    expect(s.run?.phase).toBe("approach_ice");
    s = choose(s, "jack_out");
    s = drive(s, (x) => !x.run);
    expect(s.run).toBeNull();
    expect(s.cards[wall!]?.rezzed).toBe(false);
  });

  it("Snitch: when Zaibatsu Loyalty prevents the expose, the Runner may still jack out (ruling 2)", () => {
    let s = newGame({
      hq: ["ice-wall", "zaibatsu-loyalty"],
      grip: ["snitch"],
    });
    const [wall] = inHq(s, "ice-wall");
    s = corpInstall(s, wall!, { ice: "hq" });
    s = corpInstall(s, "zaibatsu-loyalty-1", "new");
    s = rez(s, "zaibatsu-loyalty-1");
    s = endTurn(s);
    s = runnerInstall(s, "snitch-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passUntil(s, () => false);
    expect(s.pendingChoice?.sourceId).toBe("snitch-1");
    s = pick(s, "snitch-expose");
    // The Corp pays 1 credit to prevent the expose.
    s = take(s, use("zaibatsu-loyalty-1", "zaibatsu-prevent-expose-credit"));
    s = passUntil(s, () => false);
    expect(s.pendingChoice?.sourceId).toBe("snitch-1");
    expect(choiceIds(s)).toContain("jack_out");
    s = choose(s, "jack_out");
    s = drive(s, (x) => !x.run);
    expect(s.run).toBeNull();
  });

  // --- Stargate ---------------------------------------------------------

  function stargateRun(rdIce?: string): GameState {
    let s = newGame({
      hq: rdIce ? [rdIce] : [],
      rd: ["hedge-fund", "hedge-fund", "ice-wall", "enigma", "pup"],
      grip: ["stargate"],
    });
    if (rdIce) s = corpInstall(s, `${rdIce}-1`, { ice: "rd" });
    s = endTurn(s);
    s = runnerInstall(s, "stargate-1");
    return act(s, stargate);
  }

  const stargate = {
    ...use("stargate-1", "stargate-run-rd"),
    serverId: "rd",
  } as Action;

  it.skip("Stargate: the 2 revealed cards not trashed go back to R&D in their original order (ruling 1; filed, area 13, CR 4.1.2b: a card taken from R&D or the stack is left in no zone)", () => {
    let s = stargateRun();
    // The Corp drew the first Hedge Fund; R&D's top 3 are now Hedge Fund,
    // Ice Wall, Enigma.
    const top3 = s.corp.deck.slice(0, 3);
    expect(top3.map((id) => s.cards[id]?.defId)).toEqual([
      "hedge-fund",
      "ice-wall",
      "enigma",
    ]);
    s = passUntil(s, (x) => x.pendingChoice?.sourceId === "stargate-1");
    for (let i = 0; i < 5 && s.pendingChoice?.sourceId !== "stargate-1"; i++) {
      const own = choiceIds(s).find((id) =>
        s.pendingChoice!.options.some(
          (o) => o.id === id && /stargate/i.test(o.label),
        ),
      );
      s = choose(s, own ?? choiceIds(s)[0]!);
    }
    s = choose(s, `stargate-trash:${top3[1]}`);
    s = drive(s, (x) => !x.run && x.timingKey === "runner.takeAction");
    expect(s.corp.discardPile).toContain(top3[1]);
    expect(s.corp.deck.slice(0, 2)).toEqual([top3[0], top3[2]]);
  });

  it("Stargate: after its run ends unsuccessfully, it cannot be used again that turn (ruling 1; follow-up)", () => {
    let s = stargateRun("ice-wall");
    for (let i = 0; i < 40 && s.run; i++) {
      const rezIt = legalActions(s).find(
        (a) => a.type === "rez_ice" && a.cardId === "ice-wall-1",
      );
      if (rezIt) s = take(s, rezIt);
      else if (s.pendingChoice) s = choose(s, choiceIds(s)[0]!);
      else
        s = drive(
          s,
          (x) => !x.run || legalActions(x).some((a) => a.type === "rez_ice"),
        );
    }
    expect(s.run).toBeNull();
    // Ice Wall ended the run: it was not successful.
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    expect(s.runner.clicks).toBeGreaterThan(0);
    expect(
      listed(s, (a) => JSON.stringify(a) === JSON.stringify(stargate)),
    ).toBe(false);
  });

  // --- Vamadeva ---------------------------------------------------------

  it("Vamadeva: after it breaks Tyrant's only subroutine, a second one added by Firmware Updates cannot be broken by it, since the ice no longer has exactly 1 subroutine (ruling 1)", () => {
    let s = newGame({
      hq: ["tyrant", "firmware-updates"],
      grip: ["vamadeva"],
    });
    s.corp.credits = 30; // advancing and rezzing, not what the test is about
    s = installAndScore(s, "firmware-updates-1");
    if (s.pendingChoice) s = choose(s, "decline");
    s = corpInstall(s, "tyrant-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 30; // install, pump and break costs
    s = runnerInstall(s, "vamadeva-1");
    // A first run rezzes Tyrant; with no advancement it has no subroutine.
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["tyrant-1"] });
    s = drive(s, (x) => !x.run);
    s = toCorpAction(endTurn(s));
    s = advance(s, "tyrant-1");
    s = endTurn(s);
    s = startRun(s, "hq", "encounter_ice", 0);
    s = take(s, use("vamadeva-1", "vamadeva-pump"));
    s = take(s, use("vamadeva-1", "vamadeva-pump"));
    s = take(s, brk("vamadeva-1", 0));
    expect(s.run?.encounter?.broken).toEqual([true]);
    s = take(s, { type: "pass_window" });
    s = take(s, use("firmware-updates-1", "firmware-advance"));
    if (s.pendingChoice) s = pick(s, "tyrant-1");
    expect(s.cards["tyrant-1"]?.advancementCounters).toBe(2);
    expect(s.run?.encounter?.iceId).toBe("tyrant-1");
    expect(listed(s, breakSub("vamadeva-1"))).toBe(false);
  });

  it("Vamadeva: it can swap itself with another copy of Vamadeva from the grip (ruling 1; follow-up)", () => {
    let s = newGame({ grip: ["vamadeva", "vamadeva"] });
    s = endTurn(s);
    s.runner.credits = 10; // install and swap costs
    s = runnerInstall(s, "vamadeva-1");
    s = act(s, use("vamadeva-1", "vamadeva-swap"));
    if (s.pendingChoice) s = pick(s, "vamadeva-2");
    expect(s.cards["vamadeva-2"]?.zone).toBe("runner:installed");
    expect(s.runner.hand).toContain("vamadeva-1");
  });

  // --- Wyrm -------------------------------------------------------------

  it("Wyrm: its -1 strength ability can be used only on encountered ice, and only once Wyrm's strength is at least the ice's (ruling 1; CR 3.9.5f, 3.9.5g)", () => {
    // The ruling is no longer on the card's page. The CR gives the same
    // answer: an interface ability is used only during an encounter (CR
    // 3.9.5f), and only while the icebreaker's strength is at least the
    // encountered ice's (CR 3.9.5g).
    let s = newGame({ hq: ["enigma"], grip: ["wyrm"] });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10; // rez of Enigma is the Corp's; these pay Wyrm
    s = runnerInstall(s, "wyrm-1");
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    const weaken = (a: Action) =>
      a.type === "use_paid_ability" &&
      a.cardId === "wyrm-1" &&
      a.abilityId === "wyrm-weaken";
    expect(listed(s, weaken)).toBe(false);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] });
    // Enigma 2, Wyrm 1.
    expect(listed(s, weaken)).toBe(false);
    s = take(s, use("wyrm-1", "wyrm-pump"));
    expect(listed(s, weaken)).toBe(true);
  });
});
