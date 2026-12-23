/**
 * Official rulings on ice, TL-rulings-3b batch ice-1 (CR audit tool 1.14).
 *
 * Each it() names a card, states in our own words what the rules require, and
 * ends with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Expected values come from the printed text and the CR (v26.03), never from
 * the engine. Every board is reached by legal moves with the game builder
 * (tests/helpers/game.ts); only the credit pools are set, where a test says so.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
  queryLegality,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { setRng } from "../../src/state/rng.js";
import type { ServerId } from "../../src/state/types/servers.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  score,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { anyOrder } from "../helpers/choices.js";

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

/** A Corp identity whose one ability only gives bioroid ice +1 strength. */
const PLAIN_CORP = "haas-bioroid-stronger-together";

/** Hedge Funds under the cards a test deals, so the Corp does not deck out. */
const PAD = Array.from({ length: 12 }, () => "hedge-fund");

/** Cards the Corp draws in its first turns, above a card that must stay in R&D. */
const DRAWN = Array.from({ length: 6 }, () => "hedge-fund");

function game(cards: Deal = {}): GameState {
  const s = newGame({
    corpIdentity: PLAIN_CORP,
    ...cards,
    rd: [...(cards.rd ?? []), ...PAD],
  });
  s.corp.credits = 40; // pool for the installs, advances and rezzes
  return s;
}

/** Take one action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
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

const listed = (s: GameState, match: (a: Action) => boolean): boolean =>
  legalActions(s).some(match);

const ability = (cardId: string, abilityId: string) => (a: Action) =>
  a.type === "use_paid_ability" &&
  a.cardId === cardId &&
  a.abilityId === abilityId;

const rezzes = (cardId: string) => (a: Action) =>
  a.type === "rez_ice" && a.cardId === cardId;

function choiceIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/** Choose the first option whose id contains `part`. */
function pick(s: GameState, part: string): GameState {
  const optionId = choiceIds(s).find((x) => x.includes(part));
  if (!optionId) {
    throw new Error(
      `no option with "${part}" at ${s.timingKey}: ${choiceIds(s).join(", ")}`,
    );
  }
  return take(s, { type: "choose_option", optionId });
}

/** Basic run action on `serverId`. */
const run = (s: GameState, serverId: ServerId): GameState =>
  act(s, { type: "basic_run", serverId });

/** Play a run event naming `serverId`. */
const playRun = (s: GameState, cardId: string, serverId: ServerId): GameState =>
  act(s, { type: "play_event", cardId, serverId });

const PASSIVE: Action["type"][] = [
  "pass_window",
  "continue_run",
  "accept_damage",
  "access_card",
  "finish_access",
  "finish_breach",
];

/**
 * Pass, go on with the run, take the damage offered and access what is
 * offered, until `stop` holds, the run ends or a choice other than the breach
 * itself opens. The Corp rezzes each ice in `rezIce` when it may.
 */
function goOn(
  s: GameState,
  stop: (s: GameState) => boolean = () => false,
  rezIce: readonly string[] = [],
): GameState {
  for (let i = 0; i < 100 && s.run && !stop(s) && !s.done; i++) {
    if (s.pendingChoice) {
      if (choiceIds(s).join() !== "breach") return s;
      s = pick(s, "breach");
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && rezIce.includes(a.cardId)) ??
      PASSIVE.map((t) => legal.find((a) => a.type === t)).find(Boolean);
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = take(s, next);
  }
  return s;
}

/** The Runner's paid ability window of the encounter with `iceId` (CR 6.9.3b). */
const inEncounterWindow = (iceId: string) => (s: GameState) =>
  s.timingKey === "run.encounterPaw" && s.run?.encounter?.iceId === iceId;

/** Past the last ice, or accessing. */
const pastIce = (s: GameState) => s.run?.position === null;

/** Use `breakerId`'s pump `times` times, then break the subroutines at `subs`. */
function pumpAndBreak(
  s: GameState,
  breakerId: string,
  pumpId: string,
  times: number,
  subs: readonly number[],
): GameState {
  for (let i = 0; i < times; i++) {
    s = take(s, find(s, ability(breakerId, pumpId)));
  }
  for (const subIndex of subs) {
    s = take(
      s,
      find(
        s,
        (a) =>
          a.type === "break_subroutine" &&
          a.breakerId === breakerId &&
          a.subIndex === subIndex,
      ),
    );
  }
  return s;
}

const isRezzed = (s: GameState, id: string) => s.cards[id]!.rezzed === true;
const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;

// ---------------------------------------------------------------------------
// Anansi
// ---------------------------------------------------------------------------

describe("Anansi (CR 9.2.8b, 9.6.10, 1.8.4a)", () => {
  it("Anansi: the Runner bypasses it and derezzes it with Capybara before its damage ability can resolve, so they take no damage (ruling 2)", () => {
    let s = game({
      hq: ["anansi"],
      grip: [
        "capybara",
        "inside-job",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
      ],
    });
    s = toRunnerAction(corpInstall(s, "anansi-1", { ice: "hq" }));
    s = runnerInstall(s, "capybara-1");
    s = playRun(s, "inside-job-1", "hq");
    const grip = [...s.runner.hand];
    expect(grip).toHaveLength(4);
    s = goOn(s, undefined, ["anansi-1"]);
    // The Runner, the active player, acts first: nothing has hit them yet.
    expect(isRezzed(s, "anansi-1")).toBe(true);
    expect(s.pendingChoice?.sourceId).toBe("capybara-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.runner.hand).toEqual(grip);

    let used = pick(s, "rfg-derez");
    used = goOn(used, pastIce);
    expect(used.run).not.toBeNull();
    expect(used.removedFromGame).toContain("capybara-1");
    expect(used.servers.hq!.ice).toEqual(["anansi-1"]);
    expect(isRezzed(used, "anansi-1")).toBe(false);
    expect(used.runner.hand).toEqual(grip);

    // Control: Capybara is not used, and Anansi does 3 net damage.
    let kept = pick(s, "decline");
    kept = goOn(kept, pastIce);
    expect(isRezzed(kept, "anansi-1")).toBe(true);
    expect(kept.runner.installed).toContain("capybara-1");
    expect(kept.runner.hand).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Archer
// ---------------------------------------------------------------------------

describe("Archer (CR 9.3.6f, 1.17.1a, 8.2.5)", () => {
  /**
   * The Corp has scored `agendas`; the Runner has bypassed Ice Wall with
   * S-Dobrado and the Corp has rezzed Archer behind it, forfeiting Project
   * Atlas. Returns at the start of the encounter with Archer.
   */
  function archerAfterForfeit(agendas: readonly string[]): GameState {
    let s = game({
      hq: ["archer", "ice-wall", ...agendas.map((id) => id.slice(0, -2))],
      grip: ["s-dobrado"],
    });
    s = corpInstall(s, "archer-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    for (const id of agendas) {
      s.corp.credits = 40; // enough to advance; not what the test is about
      s = installAndScore(s, id);
    }
    s = toRunnerAction(s);
    s.corp.credits = 5; // 1 for Ice Wall, 4 for Archer
    s = playRun(s, "s-dobrado-1", "hq");
    s = goOn(s, undefined, ["ice-wall-1", "archer-1"]);
    expect(s.pendingChoice?.sourceId).toBe("archer-1");
    s = pick(s, "project-atlas-1");
    expect(isRezzed(s, "archer-1")).toBe(true);
    expect(s.corp.credits).toBe(0);
    expect(s.removedFromGame).toContain("project-atlas-1");
    expect(s.corp.scoreArea).toEqual(
      agendas.filter((id) => id !== "project-atlas-1"),
    );
    return goOn(s, inEncounterWindow("archer-1"));
  }

  it("control: with 4 agenda points left after the forfeit, S-Dobrado lets the Runner spend a click to bypass Archer (CR 9.3.6f)", () => {
    let s = archerAfterForfeit([
      "project-atlas-1",
      "offworld-office-1",
      "offworld-office-2",
    ]);
    expect(s.pendingChoice?.sourceId).toBe("s-dobrado-1");
    const clicks = s.runner.clicks;
    s = pick(s, "bypass");
    s = goOn(s, pastIce);
    expect(s.run).not.toBeNull();
    expect(s.runner.clicks).toBe(clicks - 1);
  });

  it.skip("Archer: forfeiting an agenda to rez it takes the Corp from 4 points to 2, so S-Dobrado's threat ability no longer lets the Runner bypass it (ruling 4; filed, area 10, CR 9.3.6f: S-Dobrado still offers the bypass at threat 2)", () => {
    let s = archerAfterForfeit(["project-atlas-1", "offworld-office-1"]);
    const clicks = s.runner.clicks;
    expect(clicks).toBeGreaterThan(0);
    // No offer: the encounter goes straight to its paid ability window.
    expect(s.pendingChoice).toBeNull();
    expect(inEncounterWindow("archer-1")(s)).toBe(true);
    // Its subroutines resolve: 2 credits for the Corp, and the run ends.
    s = goOn(s);
    expect(s.run).toBeNull();
    expect(s.corp.credits).toBe(2);
    expect(s.runner.clicks).toBe(clicks);
  });
});

// ---------------------------------------------------------------------------
// Attini
// ---------------------------------------------------------------------------

describe("Attini (CR 9.1.2b, 6.9.3b)", () => {
  /** The encounter with Attini, `card` installed; with `threat`, the Corp has 4 points. */
  function attini(card: string, threat: boolean): GameState {
    let s = game({
      hq: ["attini", ...(threat ? ["project-atlas", "offworld-office"] : [])],
      grip: [card, "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "attini-1", { ice: "hq" });
    if (threat) {
      s = installAndScore(s, "project-atlas-1");
      s = installAndScore(s, "offworld-office-1");
    }
    s = toRunnerAction(s);
    s.runner.credits = 20; // pool for the install and the encounter
    s = runnerInstall(s, `${card}-1`);
    s = goOn(run(s, "hq"), inEncounterWindow("attini-1"), ["attini-1"]);
    expect(inEncounterWindow("attini-1")(s)).toBe(true);
    expect(s.runner.hand).toHaveLength(4);
    return s;
  }

  const caldera = ability("caldera-1", "caldera-prevent");
  const pays = (a: Action) =>
    a.type === "choose_option" && a.optionId.includes("pay");

  /** Resolve the subroutines, paying for nothing. Returns every way to pay that was offered. */
  function resolveUnpaid(s: GameState) {
    const offered: Action[] = [];
    for (let i = 0; i < 40 && s.run?.phase === "encounter_ice"; i++) {
      offered.push(...legalActions(s).filter((a) => caldera(a) || pays(a)));
      if (s.pendingChoice) s = pick(s, "unless-instruction");
      else {
        const accept = legalActions(s).find((a) => a.type === "accept_damage");
        if (accept) {
          // Not listed must also mean refused.
          const use = applyAction(s, {
            type: "use_paid_ability",
            cardId: "caldera-1",
            abilityId: "caldera-prevent",
          });
          expect(use.ok).toBe(listed(s, caldera));
        }
        s = take(s, accept ?? find(s, (a) => a.type === "pass_window"));
      }
    }
    return { s, offered };
  }

  it("Attini: with 3 or more agenda points scored, the Runner can pay neither for its subroutines nor for Caldera to prevent their damage (ruling 1; CR 9.1.2b)", () => {
    const start = attini("caldera", true);
    const { s, offered } = resolveUnpaid(start);
    expect(offered).toEqual([]);
    expect(s.runner.hand).toHaveLength(4 - 3);
    expect(s.runner.credits).toBe(start.runner.credits);

    // Control: with no agenda scored, both ways to pay are there, and work.
    let c = attini("caldera", false);
    const credits = c.runner.credits;
    const unpaid = resolveUnpaid(c);
    expect(unpaid.offered.filter(pays).length).toBeGreaterThan(0);
    expect(unpaid.offered.filter(caldera).length).toBeGreaterThan(0);
    c = goOn(c);
    c = pick(c, "unless-pay");
    expect(c.runner.credits).toBe(credits - 2);
    c = pick(goOn(c), "unless-instruction");
    c = take(c, find(c, caldera));
    expect(c.runner.credits).toBe(credits - 2 - 3);
    expect(c.runner.hand).toHaveLength(4);
  });

  it("Attini: with 3 or more agenda points scored, the Runner may still spend credits on an icebreaker before its subroutines resolve (ruling 2; CR 6.9.3b, 6.9.3c)", () => {
    const start = attini("gordian-blade", true);
    start.runner.credits = 6; // exactly 3 to pump and 3 to break
    let s = pumpAndBreak(
      start,
      "gordian-blade-1",
      "gordian-pump",
      3,
      [0, 1, 2],
    );
    expect(s.runner.credits).toBe(0);
    s = goOn(s, pastIce);
    expect(s.run).not.toBeNull();
    expect(s.runner.hand).toHaveLength(4);

    // Control: the third subroutine is left to resolve, and cannot be paid for.
    let c = attini("gordian-blade", true);
    c.runner.credits = 10; // 5 left after the pumps and 2 breaks
    c = pumpAndBreak(c, "gordian-blade-1", "gordian-pump", 3, [0, 1]);
    c = goOn(c, pastIce);
    expect(c.pendingChoice).toBeNull();
    expect(c.runner.hand).toHaveLength(3);
    expect(c.runner.credits).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// Biawak
// ---------------------------------------------------------------------------

describe("Biawak (CR 1.16.2e, 1.16.4b)", () => {
  /** Tucana has found Biawak and is installing it in a new remote; the Corp has `credits`. */
  function tucanaInstallsBiawak(credits: number): GameState {
    let s = game({ hq: ["tucana", "project-atlas"], rd: [...DRAWN, "biawak"] });
    s = corpInstall(s, "project-atlas-1", "new");
    s = corpInstall(s, "tucana-1", { root: serverOf(s, "project-atlas-1") });
    s = rez(s, "tucana-1");
    s = toCorpAction(endTurn(s));
    for (let i = 0; i < 3; i++) s = advance(s, "project-atlas-1");
    s.corp.credits = credits; // the pool is what the ruling is about
    s = score(s, "project-atlas-1");
    s = pick(s, "search");
    s = pick(s, "biawak-1");
    s = pick(s, "new_remote");
    // The install costs 0, so the whole discount goes to the rez cost.
    return pick(s, "split-install:0");
  }

  it("Biawak: found by Tucana with the Corp unable to pay 11 credits, it must be rezzed by forfeiting the only scored agenda (ruling 1; CR 1.16.4b)", () => {
    const s = tucanaInstallsBiawak(3);
    // Every answer the Corp has leads to the forfeit and the rez.
    const answers = s.pendingChoice
      ? choiceIds(s).map((id) => pick(s, id))
      : [s];
    expect(answers.length).toBeGreaterThan(0);
    for (const after of answers) {
      expect(after.pendingChoice).toBeNull();
      expect(after.servers[serverOf(after, "biawak-1")]!.ice).toEqual([
        "biawak-1",
      ]);
      expect(isRezzed(after, "biawak-1")).toBe(true);
      expect(after.removedFromGame).toContain("project-atlas-1");
      expect(after.corp.scoreArea).toEqual([]);
      expect(after.corp.credits).toBe(2);
    }

    // Control: with 11 credits the Corp chooses how to pay.
    const rich = tucanaInstallsBiawak(11);
    const paid = pick(rich, "pay-credits");
    expect(isRezzed(paid, "biawak-1")).toBe(true);
    expect(paid.corp.credits).toBe(0);
    expect(paid.corp.scoreArea).toEqual(["project-atlas-1"]);
    const forfeited = pick(rich, "forfeit");
    expect(isRezzed(forfeited, "biawak-1")).toBe(true);
    expect(forfeited.corp.credits).toBe(10);
    expect(forfeited.corp.scoreArea).toEqual([]);
  });

  it("Biawak: the Corp may choose to trash a program when none is installed; the run goes on to the next subroutine, which can trash a resource (ruling 2; CR 9.11.4g, 1.2.4)", () => {
    let s = game({ hq: ["biawak"], grip: ["daily-casts"] });
    s = toRunnerAction(corpInstall(s, "biawak-1", { ice: "hq" }));
    s = runnerInstall(s, "daily-casts-1");
    s = goOn(run(s, "hq"), undefined, ["biawak-1"]);
    expect(s.pendingChoice?.sourceId).toBe("biawak-1");
    expect(s.pendingChoice?.chooser).toBe("corp");

    // First subroutine: no program to trash, nothing happens.
    let t = pick(s, "trash");
    expect(t.run).not.toBeNull();
    expect(t.runner.installed).toEqual(["daily-casts-1"]);
    expect(t.runner.discardPile).toEqual([]);
    // Second subroutine: the resource.
    expect(t.pendingChoice?.sourceId).toBe("biawak-1");
    t = pick(t, "trash");
    if (t.pendingChoice) t = pick(t, "daily-casts-1");
    expect(t.runner.discardPile).toEqual(["daily-casts-1"]);
    // Third subroutine.
    t = goOn(t);
    expect(t.run).toBeNull();

    // Control: the first subroutine ends the run.
    const ended = goOn(pick(s, "etr"));
    expect(ended.run).toBeNull();
    expect(ended.runner.installed).toEqual(["daily-casts-1"]);
  });

  /** The Runner approaches Biawak; the Corp has scored `agenda` (if any) and may rez, with `credits`. */
  function approachBiawak(agenda: string | null, credits: number): GameState {
    let s = game({ hq: ["biawak", ...(agenda ? [agenda] : [])] });
    s = corpInstall(s, "biawak-1", { ice: "hq" });
    if (agenda) s = installAndScore(s, `${agenda}-1`);
    s = run(toRunnerAction(s), "hq");
    s.corp.credits = credits; // the pool is what the ruling is about
    // The Runner passes; the Corp has priority in the approach window.
    s = take(s, { type: "pass_window" });
    expect(s.timingKey).toBe("run.approachPaw");
    return s;
  }

  function cannotRez(s: GameState): void {
    expect(listed(s, rezzes("biawak-1"))).toBe(false);
    expect(applyAction(s, { type: "rez_ice", cardId: "biawak-1" }).ok).toBe(
      false,
    );
  }

  /** Rez Biawak, forfeiting `agendaId`. */
  function rezForfeiting(s: GameState, agendaId: string): GameState {
    s = take(s, find(s, rezzes("biawak-1")));
    if (s.pendingChoice) s = pick(s, agendaId);
    return s;
  }

  it("Biawak: the credits from forfeiting Greenmail come too late to pay the rest of its rez cost (ruling 3; CR 1.16.1, 1.16.3, 10.3.4, 8.1.2e)", () => {
    cannotRez(approachBiawak("greenmail", 0));
    let s = goOn(approachBiawak("greenmail", 0), pastIce);
    expect(isRezzed(s, "biawak-1")).toBe(false);
    expect(s.corp.scoreArea).toEqual(["greenmail-1"]);
    expect(s.corp.credits).toBe(0);

    // Control: with 4 credits the Corp pays, then gains Greenmail's 4.
    s = rezForfeiting(approachBiawak("greenmail", 4), "greenmail-1");
    expect(isRezzed(s, "biawak-1")).toBe(true);
    expect(s.removedFromGame).toContain("greenmail-1");
    expect(s.corp.credits).toBe(4);
  });

  it("Biawak: 4 credits and one scored agenda to forfeit are enough to rez it (ruling 4; CR 1.16.2e)", () => {
    const s = rezForfeiting(
      approachBiawak("project-atlas", 4),
      "project-atlas-1",
    );
    expect(isRezzed(s, "biawak-1")).toBe(true);
    expect(s.removedFromGame).toContain("project-atlas-1");
    expect(s.corp.scoreArea).toEqual([]);
    expect(s.corp.credits).toBe(0);
    // Controls: 1 credit less, or no agenda.
    cannotRez(approachBiawak("project-atlas", 3));
    cannotRez(approachBiawak(null, 4));
  });

  it("Biawak: Ob Superheavy Logistics looks at its printed rez cost of 14, so it is not found for a trashed card that costs 5, forfeit or not (ruling 5; CR 2.3.1, 8.7.2a)", () => {
    let s = game({
      corpIdentity: "ob-superheavy-logistics-extract-export-excel",
      hq: ["envelopment", "project-atlas"],
      rd: [...DRAWN, "biawak", "archer"],
      grip: ["corroder"],
    });
    s = corpInstall(s, "envelopment-1", { ice: "hq" });
    s = installAndScore(s, "project-atlas-1");
    s = toRunnerAction(s);
    s.runner.credits = 20; // pool for the install, pumps and breaks
    s = runnerInstall(s, "corroder-1");
    s = goOn(run(s, "hq"), inEncounterWindow("envelopment-1"), [
      "envelopment-1",
    ]);
    // Envelopment's last subroutine trashes it.
    s = pumpAndBreak(s, "corroder-1", "corroder-pump", 3, [0, 1, 2, 3]);
    s = goOn(s);
    expect(s.corp.discardPile).toContain("envelopment-1");
    expect(s.pendingChoice?.sourceId).toBe(s.corp.identityId);
    s = pick(s, "search");
    expect(s.corp.deck).toContain("biawak-1");
    expect(choiceIds(s).some((id) => id.includes("biawak-1"))).toBe(false);
    // Control: Archer, printed rez cost 4, is found, and costs only the forfeit.
    const credits = s.corp.credits;
    s = pick(s, "archer-1");
    s = pick(s, "new_remote");
    s = pick(s, "project-atlas-1");
    expect(isRezzed(s, "archer-1")).toBe(true);
    expect(s.removedFromGame).toContain("project-atlas-1");
    expect(s.corp.credits).toBe(credits);
    expect(s.corp.deck).toContain("biawak-1");
  });
});

// ---------------------------------------------------------------------------
// Bloop and Echo (the same question, asked of each card)
// ---------------------------------------------------------------------------

/**
 * Echo is rezzed on R&D with 2 power counters (its own rez and Pulse's), and
 * the Corp rezzes Bloop on Archives, derezzing `derez`. Unless `keepPulse`,
 * the Runner has derezzed Pulse, so Echo is the only other rezzed harmonic ice.
 */
function rezBloop(keepPulse: boolean, derez: string): GameState {
  let s = game({
    hq: ["echo", "pulse", "bloop"],
    grip: ["emergency-shutdown"],
  });
  s = corpInstall(s, "echo-1", { ice: "rd" });
  s = corpInstall(s, "pulse-1", { ice: "hq" });
  s = corpInstall(s, "bloop-1", { ice: "archives" });
  // Turn 1: Echo, then Pulse are rezzed.
  s = goOn(run(toRunnerAction(s), "rd"), undefined, ["echo-1"]);
  s = goOn(run(s, "hq"), undefined, ["pulse-1"]);
  s = goOn(pick(s, "unless-pay"));
  // Turn 2: a successful run on HQ, spending a click for Pulse.
  s = toRunnerAction(endTurn(s));
  s = goOn(run(s, "hq"));
  s = goOn(pick(s, "unless-pay"));
  if (!keepPulse) {
    s = act(s, { type: "play_event", cardId: "emergency-shutdown-1" });
    s = pick(s, "pulse-1");
  }
  expect(isRezzed(s, "pulse-1")).toBe(keepPulse);
  expect(isRezzed(s, "echo-1")).toBe(true);
  expect(power(s, "echo-1")).toBe(2);
  s = goOn(run(s, "archives"), (x) => listed(x, rezzes("bloop-1")));
  const credits = s.corp.credits;
  s = take(s, find(s, rezzes("bloop-1")));
  if (s.pendingChoice) s = pick(s, derez);
  expect(isRezzed(s, "bloop-1")).toBe(true);
  expect(isRezzed(s, derez)).toBe(false);
  expect(s.corp.credits).toBe(credits - 3);
  return s;
}

/** Echo, derezzed for Bloop's additional cost, keeps its 2 counters and gains none. */
function echoGainsNothing(): void {
  const s = rezBloop(false, "echo-1");
  expect(s.servers.rd!.ice).toEqual(["echo-1"]);
  expect(power(s, "echo-1")).toBe(2);
}

describe("Bloop and Echo (CR 8.1.2e, 9.6.5b, 1.12.5, 1.13.13)", () => {
  it("control: when Pulse is derezzed to rez Bloop instead, Echo stays rezzed and gains a counter, 3 in all (CR 9.6.5b)", () => {
    const s = rezBloop(true, "pulse-1");
    expect(isRezzed(s, "echo-1")).toBe(true);
    expect(power(s, "echo-1")).toBe(3);
  });

  it.skip("Bloop: derezzing Echo to rez it gives Echo no power counter, and Echo keeps the ones it had (ruling 1; filed, area 10, CR 9.6.5b: the derezzed Echo gains a third counter)", () => {
    echoGainsNothing();
  });

  it.skip("Echo: derezzed to rez Bloop, it is no longer active to gain a counter for that rez, and keeps the ones it had (ruling 2; filed, area 10, CR 9.6.5b: the derezzed Echo gains a third counter)", () => {
    echoGainsNothing();
  });
});

// ---------------------------------------------------------------------------
// Boto
// ---------------------------------------------------------------------------

describe("Boto (CR 1.16.11a, 1.2.2)", () => {
  it("Boto: after Banner, the Corp may still trash cards from HQ for its subroutines, but the run does not end (ruling 1)", () => {
    let s = game({
      hq: ["boto", "hedge-fund", "hedge-fund"],
      grip: ["banner", "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(corpInstall(s, "boto-1", { ice: "rd" }));
    s.runner.credits = 6; // 4 to install Banner, 2 to use it
    s = runnerInstall(s, "banner-1");
    s = goOn(run(s, "rd"), inEncounterWindow("boto-1"), ["boto-1"]);
    const grip = s.runner.hand.length;
    const hq = [...s.corp.hand];
    const [first, second] = hq as [string, string];

    let b = take(s, find(s, ability("banner-1", "banner-suppress-etr")));
    b = goOn(b);
    expect(b.runner.hand).toHaveLength(grip - 2);
    for (const card of [first, second]) {
      expect(b.pendingChoice?.sourceId).toBe("boto-1");
      expect(b.pendingChoice?.chooser).toBe("corp");
      b = pick(b, card);
      expect(b.corp.discardPile).toContain(card);
      expect(b.run).not.toBeNull();
      b = goOn(b, pastIce);
    }
    expect(b.corp.hand).toHaveLength(hq.length - 2);
    expect(b.run?.position).toBeNull();

    // Control: without Banner, the first card trashed ends the run.
    let c = goOn(s);
    expect(c.runner.hand).toHaveLength(grip - 2);
    c = goOn(pick(c, first));
    expect(c.run).toBeNull();
    expect(c.corp.discardPile).toEqual([first]);
  });
});

// ---------------------------------------------------------------------------
// Cloud Eater
// ---------------------------------------------------------------------------

describe("Cloud Eater (CR 9.11.4f, 1.16.11b, 6.5.9a, 10.3.1a)", () => {
  /** In the encounter with Cloud Eater, break all 3 subroutines with Carmen. */
  const breakCloudEater = (s: GameState): GameState => {
    s = goOn(s, inEncounterWindow("cloud-eater-1"), ["cloud-eater-1"]);
    expect(inEncounterWindow("cloud-eater-1")(s)).toBe(true);
    return pumpAndBreak(s, "carmen-1", "carmen-pump", 2, [0, 1, 2]);
  };

  /**
   * Walk the rest of the run from a fully broken Cloud Eater. The Runner takes
   * 2 tags each time Cloud Eater asks, and breaks it again when they meet it
   * again; the Corp uses Sisyphus Protocol or Ganked!. Returns how often
   * Cloud Eater asked and how often the Corp made the Runner encounter it again.
   */
  function finishRun(s: GameState) {
    const asked = { cloudEater: 0, again: 0 };
    const unbroken = (x: GameState) =>
      inEncounterWindow("cloud-eater-1")(x) &&
      x.run!.encounter!.broken.every((b) => !b);
    for (let i = 0; i < 20 && s.run; i++) {
      const source = s.pendingChoice?.sourceId;
      if (unbroken(s)) {
        s = breakCloudEater(s);
      } else if (!source) {
        s = goOn(s, unbroken);
      } else if (source === "cloud-eater-1") {
        asked.cloudEater++;
        s = pick(s, "tags");
      } else if (source === "sisyphus-protocol-1" || source === "ganked-1") {
        asked.again++;
        s = pick(s, source === "ganked-1" ? "trash-encounter" : "pay");
      } else {
        // The Corp orders two of their pending abilities; either order will do.
        s = pick(s, "trigger:");
      }
    }
    expect(s.run).toBeNull();
    return { s, asked };
  }

  it("Cloud Eater: when the encounter ends, the Runner first decides on tags or damage; the Corp picks a card only if they refuse both (ruling 1; CR 9.11.4f)", () => {
    let s = game({
      hq: ["cloud-eater"],
      grip: ["carmen", "daily-casts", "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(corpInstall(s, "cloud-eater-1", { ice: "hq" }));
    s.runner.credits = 40; // pool for the installs, pumps and breaks
    s = runnerInstall(s, "carmen-1");
    s = runnerInstall(s, "daily-casts-1");
    s = goOn(breakCloudEater(run(s, "hq")));
    // The Runner is asked first, with no card named by the Corp.
    expect(s.pendingChoice?.sourceId).toBe("cloud-eater-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(choiceIds(s)).toHaveLength(3);
    expect(choiceIds(s).join()).not.toMatch(/carmen|daily-casts/);
    const grip = s.runner.hand.length;
    expect(grip).toBe(3);

    // Neither: now the Corp chooses 1 of the 2 installed cards.
    const refused = pick(s, "trash");
    const { legal } = queryLegality(refused);
    expect(legal.map((e) => e.actor)).toEqual(["corp", "corp"]);
    expect(
      anyOrder(
        legal.map((e) =>
          e.action.type === "choose_trash_program" ? e.action.cardId : "",
        ),
      ),
    ).toEqual(anyOrder(["carmen-1", "daily-casts-1"]));
    for (const [trashed, stays] of [
      ["carmen-1", "daily-casts-1"],
      ["daily-casts-1", "carmen-1"],
    ] as const) {
      const after = goOn(
        take(refused, { type: "choose_trash_program", cardId: trashed }),
        pastIce,
      );
      expect(after.runner.discardPile).toEqual([trashed]);
      expect(after.runner.installed).toEqual([stays]);
      expect(after.runner.tags).toBe(0);
      expect(after.runner.hand).toHaveLength(grip);
    }

    // Control: the Runner takes the tags or the damage, and the Corp chooses nothing.
    const tagged = goOn(pick(s, "tags"), pastIce);
    expect(tagged.pendingChoice).toBeNull();
    expect(tagged.runner.tags).toBe(2);
    expect(tagged.runner.installed).toHaveLength(2);
    const hurt = goOn(pick(s, "net"), pastIce);
    expect(hurt.pendingChoice).toBeNull();
    expect(hurt.runner.hand).toHaveLength(grip - 3);
    expect(hurt.runner.installed).toHaveLength(2);
  });

  it("Cloud Eater: encountered again through Sisyphus Protocol, it triggers at the end of each of the two encounters (ruling 2; CR 10.3.1a)", () => {
    let s = game({
      hq: ["cloud-eater", "sisyphus-protocol"],
      grip: ["carmen", "sure-gamble"],
    });
    s = corpInstall(s, "cloud-eater-1", { ice: "hq" });
    s = installAndScore(s, "sisyphus-protocol-1");
    s = toRunnerAction(s);
    s.corp.credits = 40; // pool for the rez and Sisyphus Protocol
    s.runner.credits = 40; // pool for the install, pumps and breaks
    s = runnerInstall(s, "carmen-1");
    const first = finishRun(breakCloudEater(run(s, "hq")));
    expect(first.asked).toEqual({ cloudEater: 2, again: 1 });
    expect(first.s.runner.tags).toBe(4);
    expect(first.s.runner.installed).toEqual(["carmen-1"]);

    // Control: next turn Cloud Eater was not rezzed this turn.
    s = toRunnerAction(endTurn(first.s));
    s.runner.credits = 40; // pool for the pumps and breaks
    const grip = s.runner.hand.length;
    const later = finishRun(breakCloudEater(run(s, "hq")));
    expect(later.asked).toEqual({ cloudEater: 0, again: 1 });
    expect(later.s.runner.tags).toBe(4);
    expect(later.s.runner.hand).toHaveLength(grip);
    expect(later.s.runner.installed).toEqual(["carmen-1"]);
  });

  it.skip("Cloud Eater: encountered again through Ganked!, it triggers at the end of each of the two encounters (ruling 2; filed, area 11, CR 6.5.9a: it does not trigger when the forced encounter ends)", () => {
    let s = game({
      hq: ["cloud-eater", "ganked"],
      grip: ["carmen", "sure-gamble"],
    });
    s = corpInstall(s, "ganked-1", "new");
    const remote = serverOf(s, "ganked-1");
    s = toRunnerAction(corpInstall(s, "cloud-eater-1", { ice: remote }));
    s.runner.credits = 40; // pool for the install, pumps and breaks
    s = runnerInstall(s, "carmen-1");
    const r = finishRun(breakCloudEater(run(s, remote)));
    expect(r.s.corp.discardPile).toContain("ganked-1");
    expect(r.asked).toEqual({ cloudEater: 2, again: 1 });
    expect(r.s.runner.tags).toBe(4);
    expect(r.s.runner.installed).toEqual(["carmen-1"]);
  });
});

// ---------------------------------------------------------------------------
// Descent
// ---------------------------------------------------------------------------

describe("Descent (CR 9.1.7, 1.8.3a, 1.8.4a, 9.1.8b)", () => {
  /** From the Runner's action, spend the turn and stop at the Corp's next choice or action. */
  function toCorpTurnOrChoice(s: GameState): GameState {
    for (let i = 0; i < 60 && !s.pendingChoice; i++) {
      if (s.timingKey === "corp.takeAction") return s;
      const legal = legalActions(s);
      const next = (
        [
          "basic_gain_credit",
          "continue_run",
          "finish_breach",
          "discard_to_hand_size",
          "pass_window",
        ] as const
      )
        .map((type) => legal.find((a) => a.type === type))
        .find(Boolean);
      if (!next) throw new Error(`stuck at ${s.timingKey}`);
      s = take(s, next);
    }
    return s;
  }

  it("Descent: only while it is installed and rezzed may the Corp add it to HQ when their turn begins, not from Archives and not while unrezzed (ruling 1)", () => {
    const start = game({ hq: ["descent"] });

    // Installed and rezzed.
    let s = toRunnerAction(corpInstall(start, "descent-1", { ice: "hq" }));
    const unrezzed = s;
    s = goOn(run(s, "hq"), undefined, ["descent-1"]);
    expect(isRezzed(s, "descent-1")).toBe(true);
    s = toCorpTurnOrChoice(s);
    expect(s.activeSide).toBe("corp");
    expect(s.pendingChoice?.sourceId).toBe("descent-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = pick(s, "to-hq");
    expect(s.corp.hand).toContain("descent-1");
    expect(s.servers.hq!.ice).toEqual([]);

    // Installed, unrezzed.
    s = toCorpTurnOrChoice(unrezzed);
    expect(s.timingKey).toBe("corp.takeAction");
    expect(s.pendingChoice).toBeNull();
    expect(s.servers.hq!.ice).toEqual(["descent-1"]);
    expect(isRezzed(s, "descent-1")).toBe(false);

    // In Archives, faceup, trashed from HQ by its own ability.
    s = act(start, {
      type: "use_paid_ability",
      cardId: "descent-1",
      abilityId: "descent-expend",
    });
    while (s.pendingChoice) s = pick(s, "done");
    expect(s.corp.discardPile).toEqual(["descent-1"]);
    s = toCorpTurnOrChoice(toRunnerAction(s));
    expect(s.timingKey).toBe("corp.takeAction");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.discardPile).toEqual(["descent-1"]);
  });
});

// ---------------------------------------------------------------------------
// Endless EULA
// ---------------------------------------------------------------------------

describe("Endless EULA (CR 1.16.11b, 1.2.2)", () => {
  it("Endless EULA: after Banner the Runner may decline to pay for every subroutine, and the run goes on (ruling 1)", () => {
    let s = game({ hq: ["endless-eula"], grip: ["banner"] });
    s = toRunnerAction(corpInstall(s, "endless-eula-1", { ice: "hq" }));
    s = runnerInstall(s, "banner-1");
    s.runner.credits = 8; // the pool the brief names
    s = goOn(run(s, "hq"), inEncounterWindow("endless-eula-1"), [
      "endless-eula-1",
    ]);
    const banner = take(s, find(s, ability("banner-1", "banner-suppress-etr")));
    expect(banner.runner.credits).toBe(6);

    /** Answer all six subroutines, paying for those in `paid`. */
    const answer = (x: GameState, paid: readonly number[]) => {
      for (let n = 0; n < 6; n++) {
        x = goOn(x);
        expect(x.pendingChoice?.sourceId).toBe("endless-eula-1");
        expect(x.pendingChoice?.chooser).toBe("runner");
        x = pick(x, paid.includes(n) ? "unless-pay" : "unless-instruction");
      }
      return goOn(x, pastIce);
    };
    const declined = answer(banner, []);
    expect(declined.run?.position).toBeNull();
    expect(declined.runner.credits).toBe(6);
    // They may still pay for one if they wish.
    const paidOnce = answer(banner, [2]);
    expect(paidOnce.run?.position).toBeNull();
    expect(paidOnce.runner.credits).toBe(5);

    // Control: without Banner, the first one declined ends the run.
    const ended = goOn(pick(goOn(s), "unless-instruction"));
    expect(ended.run).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Envelopment
// ---------------------------------------------------------------------------

describe("Envelopment (CR 6.9.3b, 9.2.7a, 9.2.7b)", () => {
  it("Envelopment: once the Runner passes with only its last subroutine unbroken, the Corp can still end the run with M.I.C. before Envelopment is trashed (ruling 2)", () => {
    let s = game({ hq: ["envelopment", "m-i-c"], grip: ["corroder"] });
    s = toRunnerAction(corpInstall(s, "m-i-c-1", { ice: "hq" }));
    // Turn 1: M.I.C. is rezzed, and ends the run.
    s = goOn(run(s, "hq"), undefined, ["m-i-c-1"]);
    s = toCorpAction(endTurn(s));
    s = toRunnerAction(corpInstall(s, "envelopment-1", { ice: "hq" }));
    s.runner.credits = 20; // pool for the install, pumps and breaks
    s = runnerInstall(s, "corroder-1");
    s = goOn(run(s, "hq"), inEncounterWindow("envelopment-1"), [
      "envelopment-1",
    ]);
    expect(power(s, "envelopment-1")).toBe(4);
    s = pumpAndBreak(s, "corroder-1", "corroder-pump", 3, [0, 1, 2, 3]);
    s = take(s, { type: "pass_window" });
    // The Corp has priority in the same window; nothing has resolved.
    expect(inEncounterWindow("envelopment-1")(s)).toBe(true);
    expect(s.servers.hq!.ice).toEqual(["envelopment-1", "m-i-c-1"]);
    s = take(s, find(s, ability("m-i-c-1", "mic-trash-etr")));
    expect(s.corp.discardPile).toEqual(["m-i-c-1"]);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.runner.clicks).toBeGreaterThan(0);

    const ended = goOn(pick(s, "unless-instruction"));
    expect(ended.run).toBeNull();
    expect(ended.corp.discardPile).toEqual(["m-i-c-1"]);
    expect(ended.servers.hq!.ice).toEqual(["envelopment-1"]);
    expect(isRezzed(ended, "envelopment-1")).toBe(true);
    expect(power(ended, "envelopment-1")).toBe(4);

    // Control: the Runner spends a click, and Envelopment trashes itself.
    const clicks = s.runner.clicks;
    const paid = goOn(pick(s, "unless-pay"), pastIce);
    expect(paid.run).not.toBeNull();
    expect(paid.runner.clicks).toBe(clicks - 1);
    expect(paid.corp.discardPile).toEqual(["m-i-c-1", "envelopment-1"]);
  });
});

// ---------------------------------------------------------------------------
// Flyswatter
// ---------------------------------------------------------------------------

describe("Flyswatter (CR 9.6.9, 9.2.8e)", () => {
  /** Leech installed, with 2 virus counters from two runs on Archives. */
  const leechWithTwo = (s: GameState): GameState => {
    s = runnerInstall(s, "leech-1");
    s = goOn(run(s, "archives"));
    s = goOn(run(s, "archives"));
    expect(s.cards["leech-1"]!.virusCounters).toBe(2);
    return s;
  };

  it("Flyswatter: rezzed during a run on its server, it purges virus counters, and the Corp cannot choose not to (ruling 1)", () => {
    const start = toRunnerAction(
      corpInstall(
        game({ hq: ["flyswatter"], grip: ["leech"] }),
        "flyswatter-1",
        {
          ice: "rd",
        },
      ),
    );
    let s = run(leechWithTwo(start), "rd");
    s = goOn(s, (x) => listed(x, rezzes("flyswatter-1")));
    const credits = s.corp.credits;
    s = take(s, find(s, rezzes("flyswatter-1")));
    expect(s.corp.credits).toBe(credits - 2);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["leech-1"]!.virusCounters ?? 0).toBe(0);

    // Control: Flyswatter was rezzed the turn before.
    let c = goOn(run(start, "rd"), undefined, ["flyswatter-1"]);
    expect(isRezzed(c, "flyswatter-1")).toBe(true);
    c = leechWithTwo(toRunnerAction(endTurn(c)));
    c = goOn(run(c, "rd"), inEncounterWindow("flyswatter-1"));
    expect(inEncounterWindow("flyswatter-1")(c)).toBe(true);
    expect(c.cards["leech-1"]!.virusCounters).toBe(2);
    c = goOn(c);
    expect(c.run).toBeNull();
    expect(c.cards["leech-1"]!.virusCounters).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Funhouse
// ---------------------------------------------------------------------------

describe("Funhouse (CR 6.9.3b, 9.2.7a, 9.2.1)", () => {
  it("Funhouse: the Runner has priority first after taking its tag, so they can remove the tag with No Free Lunch before the Corp can spend it on B-1001 (ruling 4)", () => {
    let s = game({ hq: ["funhouse", "b-1001"], grip: ["no-free-lunch"] });
    s = corpInstall(s, "funhouse-1", { ice: "hq" });
    s = rez(corpInstall(s, "b-1001-1", "new"), "b-1001-1");
    s = toRunnerAction(s);
    s = runnerInstall(s, "no-free-lunch-1");
    s = goOn(run(s, "hq"), undefined, ["funhouse-1"]);
    expect(s.pendingChoice?.sourceId).toBe("funhouse-1");
    s = pick(s, "unless-pay");
    expect(s.runner.tags).toBe(1);

    // The Runner's priority: the Corp cannot act yet.
    const b1001 = ability("b-1001-1", "b1001-etr");
    const lunch = ability("no-free-lunch-1", "nfl-tag");
    const useB1001: Action = {
      type: "use_paid_ability",
      cardId: "b-1001-1",
      abilityId: "b1001-etr",
    };
    expect(inEncounterWindow("funhouse-1")(s)).toBe(true);
    expect(listed(s, lunch)).toBe(true);
    expect(listed(s, b1001)).toBe(false);

    let r = take(s, find(s, lunch));
    expect(r.runner.tags).toBe(0);
    // From here to the subroutine the Corp never gets to use B-1001.
    for (let i = 0; i < 5 && !r.pendingChoice; i++) {
      expect(listed(r, b1001)).toBe(false);
      expect(applyAction(r, useB1001).ok).toBe(false);
      r = take(r, { type: "pass_window" });
    }
    expect(r.run).not.toBeNull();
    expect(r.pendingChoice?.sourceId).toBe("funhouse-1");

    // Control: the Runner passes with the tag, and B-1001 ends the run.
    let c = take(s, { type: "pass_window" });
    c = goOn(take(c, find(c, b1001)));
    expect(c.run).toBeNull();
    expect(c.runner.tags).toBe(0);
  });
});
