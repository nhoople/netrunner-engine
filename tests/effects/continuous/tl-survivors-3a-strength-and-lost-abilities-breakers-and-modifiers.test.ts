/**
 * The strength of icebreakers whose text, or another card's, changes it; the
 * cards that raise or lower all ice; and sources that lost their abilities.
 *
 * CR 3.9.4a: an icebreaker's strength decides which ice it may interface
 * with. CR 3.9.5g: "The Runner can only use an interface ability on an
 * icebreaker if the icebreaker has strength greater than or equal to the
 * strength of the encountered ice." CR 9.4.1: a static ability affects the
 * game as long as it is active. CR 9.12.1d: "Do not apply an effect if it
 * originates from a static ability that is no longer present or no longer
 * active due to a previously-applied effect."
 *
 * An icebreaker's strength is read by what it may break: ice of exactly
 * that strength, and not ice of one more. The ice for most of them is
 * Resistor, "+1 strength for each tag the Runner has": its strength is the
 * number of tags. Ice strength is read from every view (CR 10.2.3a) and from
 * the strength at which breaking becomes legal.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState, ServerId } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { anyOrder } from "../../helpers/choices.js";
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
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import type { CorpInstallTo, Deal } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const VIEWERS: readonly Viewer[] = ["runner", "corp", "spectator"];
/** A Corp identity that changes no strength and asks nothing here. */
const PLAIN_CORP = "the-syndicate-profit-over-principle";
const APEX = "apex-invasive-predator";

/**
 * At the Corp's first action, with clicks and credits to spare: how the
 * players got them is not what these tests are about.
 */
function corpTurn(cards: Deal): GameState {
  const s = newGame({ corpIdentity: PLAIN_CORP, ...cards });
  s.corp.clicks = 12;
  s.corp.credits = 100;
  return s;
}

/** Install each card, in order: the last ice of a server is outermost (CR 8.5.2d). */
function installAll(
  s: GameState,
  cards: readonly (readonly [string, CorpInstallTo])[],
): GameState {
  for (const [id, to] of cards) s = corpInstall(s, id, to);
  return s;
}

const labelled = (text: RegExp) => (s: GameState) =>
  s.pendingChoice!.options.find((o) => text.test(o.label))?.id;

/** On to the Runner's action, with clicks and credits to spare; install `rig`. */
function runnerTurn(s: GameState, rig: readonly string[] = []): GameState {
  s = toRunnerAction(s);
  s.runner.clicks = 12;
  s.runner.credits = 100;
  for (const id of rig) s = runnerInstall(s, id);
  return s;
}

/**
 * Run the server `ice` protects, to the encounter with it (CR 6.9.3b). The
 * Corp rezzes `ice` and the cards in `rez` when it first may.
 */
function encounter(
  s: GameState,
  ice: string,
  rez: readonly string[] = [],
  answer?: (s: GameState) => string | undefined,
): GameState {
  const server = serverOf(s, ice);
  s = step(toRunnerAction(s), { type: "basic_run", serverId: server });
  return reach(s, ice, rez, answer);
}

/** On in the run in progress to the encounter with `ice`, rezzing it and `rez`. */
function reach(
  s: GameState,
  ice: string,
  rez: readonly string[] = [],
  answer?: (s: GameState) => string | undefined,
): GameState {
  const server = serverOf(s, ice);
  return walk(s, (x) => encountering(x, server) === ice, {
    rez: [ice, ...rez],
    answer,
  });
}

const encountering = (s: GameState, server: ServerId) =>
  s.timingKey === "run.encounterPaw"
    ? s.servers[server]!.ice[s.run!.position!]
    : undefined;

/** Play the run out: its unbroken subroutines resolve and every card is accessed. */
function finishRun(
  s: GameState,
  answer?: (s: GameState) => string | undefined,
) {
  return walk(s, (x) => !x.run, { answer });
}

/** The strength of a rezzed ice, the same in every view (CR 10.2.3a). */
function strength(s: GameState, ice: string): number | null | undefined {
  const server = serverOf(s, ice);
  const seen = VIEWERS.map(
    (viewer) =>
      engineIdView(s, viewer)
        .servers.find((x) => x.id === server)
        ?.ice.find((i) => i.id === ice)?.strength,
  );
  expect(new Set(seen).size, `${ice}: one strength in every view`).toBe(1);
  return seen[0];
}

/** The interface ability of a breaker, as the action that uses it on `subIndex`. */
const breakWith = (breaker: string, subIndex: number): Action =>
  breaker === "adept-1"
    ? { type: "use_paid_ability", cardId: breaker, abilityId: "adept-break" }
    : { type: "break_subroutine", breakerId: breaker, subIndex };

/** Whether `breaker` may break subroutine `subIndex` now: listed, and accepted. */
function mayBreak(s: GameState, breaker: string, subIndex = 0): boolean {
  const action = breakWith(breaker, subIndex);
  const listed = legalActions(s).some(
    (a) => JSON.stringify(a) === JSON.stringify(action),
  );
  expect(applyAction(s, action).ok, "the list and the engine agree").toBe(
    listed,
  );
  return listed;
}

/** Breakers that print "1[credit]: +1 strength": printed strength and ability. */
const RAISE: Record<string, { printed: number; ability: string }> = {
  "mayfly-1": { printed: 1, ability: "mayfly-pump" },
  "corroder-1": { printed: 2, ability: "corroder-pump" },
  "gordian-blade-1": { printed: 2, ability: "gordian-pump" },
};

function raise(s: GameState, breaker: string, times = 1): GameState {
  const abilityId = RAISE[breaker]!.ability;
  for (let i = 0; i < times; i++) {
    s = step(s, { type: "use_paid_ability", cardId: breaker, abilityId });
  }
  return s;
}

/**
 * The encountered `ice` has strength `n`: every view shows it, and `breaker`,
 * raised one credit at a time from its printed strength, may break at `n`
 * and not before (CR 3.9.5g).
 */
function expectStrength(
  s: GameState,
  ice: string,
  n: number,
  breaker: string,
): void {
  expect(strength(s, ice), `${ice} in the views`).toBe(n);
  for (let at = RAISE[breaker]!.printed; at < n; at++) {
    expect(mayBreak(s, breaker), `${breaker} at strength ${at}`).toBe(false);
    s = raise(s, breaker);
  }
  expect(mayBreak(s, breaker), `${breaker} against strength ${n}`).toBe(true);
}

/** Break every subroutine of the encountered ice with `breaker`, then pass it. */
function breakAndPass(s: GameState, breaker: string): GameState {
  const at = s.run!.position;
  for (;;) {
    const next = legalActions(s).find(
      (a) => a.type === "break_subroutine" && a.breakerId === breaker,
    );
    if (!next) break;
    s = step(s, next);
  }
  s = walk(s, (x) => !x.run || x.run.position !== at);
  expect(s.run, "the ice was passed").not.toBeNull();
  return s;
}

/** Apex's turn-begin ability: install the grip card titled `title` facedown. */
function apexTurn(s: GameState, title: RegExp): GameState {
  s.corp.clicks = 0;
  s = act(s, { type: "pass_window" });
  let n = 0;
  s = walk(s, (x) => x.timingKey === "runner.takeAction", {
    answer: (x) => labelled([/^Install/, title][n++] ?? /$^/)(x),
  });
  expect(n).toBe(2);
  s.runner.clicks = 12;
  s.runner.credits = 100;
  return s;
}

/**
 * At the Runner's action, `breaker` has strength `n`: it may break Resistor
 * with `n` tags and not with `n + 1` (CR 3.9.5g). `s` is not changed.
 */
function expectBreaker(s: GameState, breaker: string, n: number): void {
  for (const tags of [n, n + 1]) {
    const run = structuredClone(toRunnerAction(s));
    // How the Runner got the tags is not what these tests are about.
    run.runner.tags = tags;
    const met = encounter(run, "resistor-1");
    expect(strength(met, "resistor-1")).toBe(tags);
    expect(mayBreak(met, breaker), `${breaker} against ${tags}`).toBe(
      tags === n,
    );
  }
}

/** At the Corp's action, Resistor protecting HQ, and `cards` dealt. */
const resistorTurn = (cards: Deal) =>
  corpInstall(corpTurn({ ...cards, hq: ["resistor"] }), "resistor-1", {
    ice: "hq",
  });

// Adept: "+1 strength for each unused MU." Maven: "+1 strength for each
// installed program." Echelon: "+1 strength for each installed icebreaker
// (including this one)."
describe("icebreakers that count memory or installed cards", () => {
  it("Adept is 4 with 2 unused MU, 2 with none, and 3 once Akamatsu Mem Chip adds one (CR 3.9.4a, 9.4.1)", () => {
    let s = corpTurn({
      hq: ["resistor", "wall-of-static"],
      grip: ["adept", "corroder", "datasucker", "akamatsu-mem-chip"],
    });
    s = installAll(s, [
      ["resistor-1", { ice: "hq" }],
      ["wall-of-static-1", { ice: "rd" }],
    ]);
    s = runnerTurn(s, ["adept-1"]);
    const breaksWall = (x: GameState) => {
      const met = encounter(x, "wall-of-static-1");
      expect(strength(met, "wall-of-static-1")).toBe(3);
      return mayBreak(met, "adept-1");
    };
    expectBreaker(s, "adept-1", 4);
    expect(breaksWall(s)).toBe(true);

    s = runnerInstall(s, "corroder-1");
    expectBreaker(s, "adept-1", 3);
    s = runnerInstall(s, "datasucker-1");
    expectBreaker(s, "adept-1", 2);
    expect(breaksWall(s)).toBe(false);

    s = runnerInstall(s, "akamatsu-mem-chip-1");
    expectBreaker(s, "adept-1", 3);
    expect(breaksWall(s)).toBe(true);
    // It breaks the subroutine for the 2 credits it prints.
    const met = encounter(s, "wall-of-static-1");
    const past = walk(
      step(met, breakWith("adept-1", 0)),
      (x) => !x.run || x.run.phase !== "encounter_ice",
    );
    expect(past.run).not.toBeNull();
    expect(past.runner.credits).toBe(met.runner.credits - 2);
  });

  it("Maven is 1 alone and 3 with two more programs; a resource and hardware add nothing (CR 3.9.4a, 9.4.1)", () => {
    let s = resistorTurn({
      grip: [
        "maven",
        "corroder",
        "datasucker",
        "daily-casts",
        "akamatsu-mem-chip",
      ],
    });
    s = runnerTurn(s, ["maven-1"]);
    expectBreaker(s, "maven-1", 1);
    s = runnerInstall(runnerInstall(s, "corroder-1"), "datasucker-1");
    expectBreaker(s, "maven-1", 3);
    s = runnerInstall(runnerInstall(s, "daily-casts-1"), "akamatsu-mem-chip-1");
    expect(s.runner.installed).toHaveLength(5);
    expectBreaker(s, "maven-1", 3);
  });

  it("Maven does not count a program Apex installed facedown, and counts the same program faceup (CR 8.1.4a)", () => {
    const cards = { grip: ["maven", "mimic"] };
    let s = apexTurn(resistorTurn({ ...cards, runnerIdentity: APEX }), /Mimic/);
    s = runnerInstall(s, "maven-1");
    expect(s.runner.installed).toHaveLength(2);
    expect(s.cards["mimic-1"]?.faceup).toBe(false);
    expectBreaker(s, "maven-1", 1);
    const faceup = runnerTurn(resistorTurn(cards), ["maven-1", "mimic-1"]);
    expectBreaker(faceup, "maven-1", 2);
  });

  it("Echelon is 3 with Mimic, Baba Yaga, Datasucker and Akamatsu Mem Chip installed: it breaks Caduceus (3), not Uroboros (4) (CR 3.9.4a, 9.4.1)", () => {
    let s = corpTurn({
      hq: ["caduceus", "uroboros"],
      grip: [
        "echelon",
        "mimic",
        "baba-yaga",
        "datasucker",
        "akamatsu-mem-chip",
      ],
    });
    s = installAll(s, [
      ["caduceus-1", { ice: "hq" }],
      ["uroboros-1", { ice: "rd" }],
    ]);
    s = runnerTurn(s, ["echelon-1", "mimic-1"]);
    // Two icebreakers: not enough for Caduceus.
    const breaks = (x: GameState, ice: string, printed: number) => {
      const met = encounter(x, ice);
      expect(strength(met, ice)).toBe(printed);
      return mayBreak(met, "echelon-1");
    };
    expect(breaks(s, "caduceus-1", 3)).toBe(false);
    s = runnerInstall(runnerInstall(s, "datasucker-1"), "akamatsu-mem-chip-1");
    expect(breaks(s, "caduceus-1", 3)).toBe(false);
    s = runnerInstall(s, "baba-yaga-1");
    expect(s.runner.installed).toHaveLength(5);
    expect(breaks(s, "caduceus-1", 3)).toBe(true);
    expect(breaks(s, "uroboros-1", 4)).toBe(false);
  });
});

// Shibboleth: "Threat 4 -> This program gets -2 strength. (This ability is
// active if any player has 4 or more agenda points.)"
describe("Shibboleth and the threat level", () => {
  /** Code gates of strength 1 (NEXT Bronze alone), 2, 3 and 4, one a server. */
  const GATES = [
    ["next-bronze-1", "archives", 1],
    ["enigma-1", "rd", 2],
    ["crick-1", "hq", 3],
    ["hortum-1", "new", 4],
  ] as const;
  const AGENDAS = ["government-contracts", "vanity-project"];

  /** The four code gates installed, with `agendas` also dealt to HQ. */
  function gates(agendas: string[]): GameState {
    let s = corpTurn({
      hq: ["next-bronze", "enigma", "crick", "hortum", ...agendas],
      grip: ["shibboleth"],
    });
    for (const [id, to] of GATES) {
      s = corpInstall(s, id, to === "new" ? "new" : { ice: to });
    }
    return s;
  }
  /** Run the remote the agenda `id` is in and steal it. */
  function steal(s: GameState, id: string): GameState {
    const server = serverOf(s, id);
    s = step(toRunnerAction(s), { type: "basic_run", serverId: server });
    s = finishRun(s);
    expect(s.runner.scoreArea).toEqual([id]);
    return s;
  }
  function points(s: GameState): { corp: number; runner: number } {
    const view = engineIdView(s, "corp");
    return { corp: view.self.scorePoints, runner: view.opponent.scorePoints };
  }
  /** Shibboleth breaks the code gates up to `n`, and none above. */
  function expectShibboleth(s: GameState, n: number): void {
    for (const [id, , printed] of GATES) {
      const met = encounter(s, id);
      expect(strength(met, id)).toBe(printed);
      expect(mayBreak(met, "shibboleth-1"), id).toBe(printed <= n);
    }
  }

  it("is 3 with both players at 3 points: the threat level is the greatest score, not the sum (CR 1.17.1a, 9.3.6f)", () => {
    let s = gates([AGENDAS[0]!, AGENDAS[0]!]);
    s = corpInstall(s, "government-contracts-2", "new");
    // Clicks for the score: how many the Corp had is not the test's subject.
    s.corp.clicks = 8;
    s = installAndScore(s, "government-contracts-1");
    s = steal(runnerTurn(s, ["shibboleth-1"]), "government-contracts-2");
    expect(points(s)).toEqual({ corp: 3, runner: 3 });
    expectShibboleth(s, 3);
  });

  it("is 1 with the Corp at 4 points and the Runner at 0 (CR 1.17.1a, 9.3.6f)", () => {
    let s = gates([AGENDAS[1]!]);
    s.corp.clicks = 8;
    s = runnerTurn(installAndScore(s, "vanity-project-1"), ["shibboleth-1"]);
    expect(points(s)).toEqual({ corp: 4, runner: 0 });
    expectShibboleth(s, 1);
  });

  it("is 3 before and 1 after the Runner steals a 4-point agenda, the Corp at 0 (CR 1.17.1a, 9.3.6f)", () => {
    let s = corpInstall(gates([AGENDAS[1]!]), "vanity-project-1", "new");
    s = runnerTurn(s, ["shibboleth-1"]);
    expectShibboleth(s, 3);
    s = steal(s, "vanity-project-1");
    expect(points(s)).toEqual({ corp: 0, runner: 4 });
    expectShibboleth(s, 1);
  });
});

// K2CP Turbine: "Each installed non-AI icebreaker gets +2 strength."
describe("K2CP Turbine", () => {
  it("one makes Mimic 5 and two make it 7, which breaks Archer (6); Mayfly, an AI, stays 1 (CR 9.12.1a, 9.4.1)", () => {
    let s = corpTurn({
      hq: [
        "resistor",
        "grim",
        "archer",
        "susanoo-no-mikoto",
        "janus-1-0",
        "government-contracts",
      ],
      grip: [
        "k2cp-turbine",
        "k2cp-turbine",
        "mimic",
        "mayfly",
        "akamatsu-mem-chip",
      ],
    });
    s = installAll(s, [
      ["resistor-1", { ice: "hq" }],
      ["grim-1", { ice: "rd" }],
      ["archer-1", { ice: "archives" }],
      ["susanoo-no-mikoto-1", "new"],
      ["janus-1-0-1", "new"],
    ]);
    // The agenda Archer's rez forfeits.
    s.corp.clicks = 8;
    s = installAndScore(s, "government-contracts-1");
    s = runnerTurn(s, ["mimic-1", "mayfly-1"]);
    const mimic = (x: GameState) =>
      (
        [
          ["grim-1", 5],
          ["archer-1", 6],
          ["susanoo-no-mikoto-1", 7],
          ["janus-1-0-1", 8],
        ] as const
      ).map(([ice, printed]) => {
        const met = encounter(x, ice);
        expect(strength(met, ice)).toBe(printed);
        return mayBreak(met, "mimic-1");
      });
    expect(mimic(s)).toEqual([false, false, false, false]);
    expectBreaker(s, "mayfly-1", 1);

    s = runnerInstall(s, "k2cp-turbine-1");
    expect(mimic(s)).toEqual([true, false, false, false]);
    expectBreaker(s, "mayfly-1", 1);

    s = runnerInstall(s, "akamatsu-mem-chip-1");
    s = runnerInstall(s, "k2cp-turbine-2");
    expect(s.runner.installed).toHaveLength(5);
    expect(mimic(s)).toEqual([true, true, true, false]);
    expectBreaker(s, "mayfly-1", 1);
  });
});

// Dinosaurus: "can host a single non-AI icebreaker. [...] Hosted icebreaker
// has +2 strength." Baba Yaga: "You may host any number of non-AI icebreaker
// programs on this program. This program gains the paid abilities of all
// hosted icebreaker programs."
describe("a hosted icebreaker and its host", () => {
  const rig = (...ids: string[]) =>
    runnerTurn(
      resistorTurn({ grip: ["corroder", "dinosaurus", "baba-yaga"] }),
      ids,
    );
  const onto = (s: GameState, hostId: string) => {
    s = act(s, {
      type: "basic_install",
      cardId: "corroder-1",
      destination: { kind: "host_card", hostId },
    });
    expect(s.cards["corroder-1"]?.hostId).toBe(hostId);
    return s;
  };

  it("Corroder hosted on Dinosaurus is 4 (CR 1.13.10, 9.4.1)", () => {
    expectBreaker(onto(rig("dinosaurus-1"), "dinosaurus-1"), "corroder-1", 4);
  });

  it("Corroder beside an empty Dinosaurus is 2 (CR 1.13.10)", () => {
    const s = rig("dinosaurus-1", "corroder-1");
    expect(s.cards["corroder-1"]?.hostId ?? null).toBeNull();
    expectBreaker(s, "corroder-1", 2);
  });

  it("Corroder hosted on Baba Yaga is 2: Baba Yaga gives it no strength (CR 1.13.10)", () => {
    const s = onto(rig("baba-yaga-1"), "baba-yaga-1");
    expectBreaker(s, "corroder-1", 2);
  });

  it.skip("Baba Yaga breaks with the ability she gained from Corroder at her own strength, 0 (filed, area 11, CR 1.2.1, 3.9.5g)", () => {
    const s = onto(rig("baba-yaga-1"), "baba-yaga-1");
    expectBreaker(s, "baba-yaga-1", 0);
  });
});

// Rising Tide: "+1 strength for each fracter in your heap."
describe("Rising Tide counts fracters in the heap", () => {
  it("is 1 with an empty heap, and 3 with Corroder, Cleaver, Mimic and Sure Gamble there; the fracters in the grip do not count (CR 9.4.1)", () => {
    let s = resistorTurn({
      grip: [
        "rising-tide",
        "corroder",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "corroder",
        "cleaver",
        "mimic",
      ],
    });
    s = runnerTurn(s, ["rising-tide-1"]);
    expect(s.runner.discardPile).toEqual([]);
    expectBreaker(s, "rising-tide-1", 1);

    // One event played, and three programs discarded to hand size.
    s = play(s, "sure-gamble-1");
    expectBreaker(s, "rising-tide-1", 1);
    s = runnerTurn(endTurn(s));
    expect([...s.runner.discardPile].sort()).toEqual([
      "cleaver-1",
      "corroder-2",
      "mimic-1",
      "sure-gamble-1",
    ]);
    // Marjanah, dealt by `newGame`, is a fracter too.
    expect(s.runner.hand).toEqual(
      expect.arrayContaining(["corroder-1", "runner-program-1"]),
    );
    expectBreaker(s, "rising-tide-1", 3);
  });
});

/** The encountered Enigma has strength `n`. */
const enigma = (s: GameState, n: number) =>
  expectStrength(s, "enigma-1", n, "mayfly-1");

// Sandburg: "If you have at least 10[credit], each piece of ice has +1
// strength for every 5[credit] in your credit pool."
describe("Sandburg at its thresholds", () => {
  /** The encounter with a rezzed Enigma, the Corp's pool at `credits`. */
  function met(credits: number, rezzed: boolean): GameState {
    let s = corpTurn({ hq: ["sandburg", "enigma"], grip: ["mayfly"] });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "sandburg-1", "new");
    if (rezzed) s = rez(s, "sandburg-1");
    s = finishRun(encounter(runnerTurn(s, ["mayfly-1"]), "enigma-1"));
    s = toRunnerAction(s);
    // How the Corp got its credits is not what this test is about.
    s.corp.credits = credits;
    s = encounter(s, "enigma-1");
    expect(s.corp.credits).toBe(credits);
    expect(s.cards["sandburg-1"]?.rezzed).toBe(rezzed);
    return s;
  }

  it.each([
    [9, 2],
    [10, 4],
    [14, 4],
    [15, 5],
  ])("with %i credits Enigma (2) is %i (CR 9.4.2)", (credits, n) => {
    enigma(met(credits, true), n);
  });

  it("control: unrezzed, with 15 credits, it leaves Enigma at 2 (CR 9.4.1)", () => {
    enigma(met(15, false), 2);
  });
});

// Lag Time: "This operation is not trashed until another current is played
// or an agenda is stolen. All ice have +1 strength." NEXT Activation Command:
// "Each piece of ice gets +2 strength." Experiential Data: "All ice
// protecting this server has +1 strength."
describe("a Corp current and lockdown that raise all ice", () => {
  /** Enigma protects a remote with Experiential Data; an agenda is in another. */
  function played(...operations: string[]): GameState {
    let s = corpTurn({
      hq: [
        "enigma",
        "experiential-data",
        "government-contracts",
        "lag-time",
        "next-activation-command",
      ],
      grip: ["mayfly"],
    });
    s = corpInstall(s, "enigma-1", "new");
    s = corpInstall(s, "experiential-data-1", {
      root: serverOf(s, "enigma-1"),
    });
    s = corpInstall(s, "government-contracts-1", "new");
    for (const id of operations) s = play(s, id);
    return runnerTurn(s, ["mayfly-1"]);
  }
  const DATA = ["experiential-data-1"];

  it("Enigma is 3 under Lag Time, 4 with Experiential Data rezzed in its server's root, and 2 with neither (CR 9.12.1a)", () => {
    enigma(encounter(played(), "enigma-1"), 2);
    const s = played("lag-time-1");
    enigma(encounter(s, "enigma-1"), 3);
    enigma(encounter(s, "enigma-1", DATA), 4);
  });

  it("stealing an agenda trashes Lag Time, and Enigma is back to 2, or 3 with Experiential Data (CR 3.5.1b, 9.4.1)", () => {
    let s = played("lag-time-1");
    const lagTime = s.cards["lag-time-1"]!;
    expect(lagTime.zone).toBe("corp:play-area");
    s = step(toRunnerAction(s), {
      type: "basic_run",
      serverId: serverOf(s, "government-contracts-1"),
    });
    s = finishRun(s);
    expect(s.runner.scoreArea).toEqual(["government-contracts-1"]);
    expect(s.cards["lag-time-1"]?.zone).toBe("corp:archives");
    expect(s.cards["lag-time-1"]?.faceup).toBe(true);
    enigma(encounter(s, "enigma-1"), 2);
    enigma(encounter(s, "enigma-1", DATA), 3);
  });

  it("Enigma is 4 under NEXT Activation Command and 5 with Lag Time too (CR 9.12.1a)", () => {
    enigma(encounter(played("next-activation-command-1"), "enigma-1"), 4);
    enigma(
      encounter(played("next-activation-command-1", "lag-time-1"), "enigma-1"),
      5,
    );
  });
});

// Hortum: "If there are 3 or more hosted advancement counters, the Runner
// cannot break subroutines on this ice using AI programs."
describe("Hortum and AI programs", () => {
  /** The encounter with Hortum, holding `counters` advancement counters. */
  function hortum(counters: number, rig: (s: GameState) => GameState) {
    let s = corpTurn({
      hq: ["hortum"],
      grip: ["mayfly", "gordian-blade", "baba-yaga"],
    });
    s = corpInstall(s, "hortum-1", { ice: "hq" });
    for (let i = 0; i < counters; i++) s = advance(s, "hortum-1");
    s = encounter(rig(runnerTurn(s)), "hortum-1");
    expect(s.cards["hortum-1"]?.advancementCounters).toBe(counters);
    expect(strength(s, "hortum-1")).toBe(4);
    return s;
  }
  const mayflyAndGordian = (s: GameState) =>
    runnerInstall(runnerInstall(s, "mayfly-1"), "gordian-blade-1");
  const gordianOnBaba = (s: GameState) =>
    act(runnerInstall(s, "baba-yaga-1"), {
      type: "basic_install",
      cardId: "gordian-blade-1",
      destination: { kind: "host_card", hostId: "baba-yaga-1" },
    });
  const both = (s: GameState, breaker: string) =>
    [0, 1].map((sub) => mayBreak(s, breaker, sub));

  it("with 2 counters Mayfly raised to 4 may break it; with 3 it may not, even at 5, and Gordian Blade at 4 may (CR 1.2.1, 3.9.5g)", () => {
    const two = hortum(2, mayflyAndGordian);
    expect(both(raise(two, "mayfly-1", 2), "mayfly-1")).toEqual([false, false]);
    expect(both(raise(two, "mayfly-1", 3), "mayfly-1")).toEqual([true, true]);

    const three = hortum(3, mayflyAndGordian);
    expect(both(raise(three, "mayfly-1", 3), "mayfly-1")).toEqual([
      false,
      false,
    ]);
    expect(both(raise(three, "mayfly-1", 4), "mayfly-1")).toEqual([
      false,
      false,
    ]);
    const gordian = "gordian-blade-1";
    expect(both(raise(three, gordian, 1), gordian)).toEqual([false, false]);
    expect(both(raise(three, gordian, 2), gordian)).toEqual([true, true]);
  });

  it.skip("with 3 counters Baba Yaga, raised to 4 with Gordian Blade's ability, may not break it; with 2 she may (filed, area 11, CR 1.2.1)", () => {
    const raised = (counters: number, times: number) => {
      let s = hortum(counters, gordianOnBaba);
      const before = s.runner.credits;
      for (let i = 0; i < times; i++) {
        const used = applyAction(s, {
          type: "use_paid_ability",
          cardId: "baba-yaga-1",
          abilityId: "gordian-pump",
        });
        expect(used.ok, "Baba Yaga uses the ability she gained").toBe(true);
        if (used.ok) s = used.state;
      }
      expect(s.runner.credits).toBe(before - times);
      return s;
    };
    expect(both(raised(2, 3), "baba-yaga-1")).toEqual([false, false]);
    expect(both(raised(2, 4), "baba-yaga-1")).toEqual([true, true]);
    expect(both(raised(3, 4), "baba-yaga-1")).toEqual([false, false]);
  });
});

// Klevetnik: "When you rez this ice during a run against this server, you may
// have the Runner gain 2[credit]. If you do, choose 1 installed resource.
// That resource loses all abilities until your next turn ends." Ice Carver:
// "While you are encountering a piece of ice, it gets -1 strength."
describe("Klevetnik blanks Ice Carver", () => {
  const start = () => {
    let s = corpTurn({
      hq: ["klevetnik"],
      grip: ["ice-carver", "light-the-fire", "corroder"],
    });
    s = corpInstall(s, "klevetnik-1", { ice: "hq" });
    return runnerTurn(s, ["ice-carver-1", "light-the-fire-1", "corroder-1"]);
  };
  const klevetnik = (s: GameState, n: number) =>
    expectStrength(s, "klevetnik-1", n, "corroder-1");

  it("Klevetnik is 3 for the rest of this turn, and 2 on the Runner's turn after the Corp's next one (CR 9.12.1d, 9.10.1)", () => {
    let s = start();
    const credits = s.runner.credits;
    const asked: [string, string[]][] = [];
    s = encounter(s, "klevetnik-1", [], (x) => {
      const { chooser, options } = x.pendingChoice!;
      asked.push([chooser, anyOrder(options.map((o) => o.label))]);
      return labelled(/gains 2|Ice Carver/)(x);
    });
    // The Corp decides, and any installed resource may be chosen.
    expect(asked.map(([chooser]) => chooser)).toEqual(["corp", "corp"]);
    expect(asked[0]![1]).toHaveLength(2);
    expect(asked[1]![1]).toEqual([
      expect.stringContaining("Ice Carver"),
      expect.stringContaining("Light the Fire!"),
    ]);
    expect(s.runner.credits).toBe(credits + 2);
    klevetnik(s, 3);

    s = encounter(finishRun(s), "klevetnik-1");
    klevetnik(s, 3);
    s = toCorpAction(finishRun(s));
    // The Corp's next turn, then the Runner's.
    s = encounter(runnerTurn(endTurn(s)), "klevetnik-1");
    expect(strength(s, "klevetnik-1")).toBe(2);
    expect(mayBreak(s, "corroder-1")).toBe(true);
    klevetnik(s, 2);
  });

  it("control: when the Corp declines, the Runner gains nothing and Ice Carver makes Klevetnik 2 (CR 9.4.2)", () => {
    const base = start();
    const s = encounter(base, "klevetnik-1", [], labelled(/^Decline/));
    expect(s.runner.credits).toBe(base.runner.credits);
    klevetnik(s, 2);
  });
});

// Rumor Mill: "Each unique non-region asset and upgrade loses its printed
// abilities." Isaac Liberdade and Sandburg are unique; Experiential Data is
// not.
describe("Rumor Mill takes the abilities of unique upgrades and assets", () => {
  /** Mausolus with a counter beside Isaac, Enigma on HQ, Sandburg rezzed. */
  function board(rumorMill: boolean): GameState {
    let s = corpTurn({
      hq: ["mausolus", "isaac-liberdade", "sandburg", "experiential-data"],
      rd: ["enigma"],
      grip: ["rumor-mill", "mayfly"],
    });
    s = corpInstall(s, "mausolus-1", "new");
    const server = serverOf(s, "mausolus-1");
    s = corpInstall(s, "isaac-liberdade-1", { root: server });
    s = advance(s, "mausolus-1");
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "experiential-data-1", { root: "hq" });
    s = corpInstall(s, "sandburg-1", "new");
    s = runnerTurn(s, ["mayfly-1"]);
    return rumorMill ? play(s, "rumor-mill-1") : s;
  }
  /** The run on `ice`, the Corp left with `credits` after rezzing. */
  function met(s: GameState, ice: string, rezzed: string[], credits: number) {
    s = toRunnerAction(finishRun(encounter(s, ice, rezzed)));
    for (const id of [ice, ...rezzed]) {
      expect(s.cards[id]?.rezzed, id).toBe(true);
    }
    // How the Corp got its credits is not what this test is about.
    s.corp.credits = credits;
    return encounter(s, ice);
  }
  /** As `met`, for Mausolus: the counter is on it, and it is met once. */
  function metMausolus(s: GameState) {
    s = structuredClone(s);
    s.corp.credits = 9;
    s = encounter(s, "mausolus-1", ["isaac-liberdade-1"]);
    expect(s.cards["isaac-liberdade-1"]?.rezzed).toBe(true);
    expect(s.cards["mausolus-1"]?.advancementCounters).toBe(1);
    return s;
  }

  it("an advanced Mausolus beside a rezzed Isaac Liberdade is 5 under Rumor Mill, and 7 without it (CR 9.12.1d)", () => {
    const s = metMausolus(board(true));
    expect(s.cards["rumor-mill-1"]?.zone).toBe("runner:play-area");
    expectStrength(s, "mausolus-1", 5, "mayfly-1");
    expectStrength(metMausolus(board(false)), "mausolus-1", 7, "mayfly-1");
  });

  it("Enigma is 2 with Sandburg rezzed and 15 credits under Rumor Mill, and 5 without it (CR 9.12.1d)", () => {
    enigma(met(board(true), "enigma-1", ["sandburg-1"], 15), 2);
    enigma(met(board(false), "enigma-1", ["sandburg-1"], 15), 5);
  });

  it("control: Experiential Data, which is not unique, still makes Enigma 3 under Rumor Mill (CR 9.4.1)", () => {
    enigma(met(board(true), "enigma-1", ["experiential-data-1"], 5), 3);
  });
});

// Light the Fire!: "[click], [trash], suffer 1 core damage: Run a remote
// server. During that run, cards in the root of the attacked server lose all
// abilities."
describe("Light the Fire! takes the abilities of the attacked root", () => {
  it("Enigma beside a rezzed Experiential Data is 2 in that run, and 3 in an ordinary one before and after (CR 9.12.1d, 9.10.1)", () => {
    let s = corpTurn({
      hq: ["enigma", "experiential-data"],
      grip: ["light-the-fire", "mayfly", "sure-gamble"],
    });
    s = corpInstall(s, "enigma-1", "new");
    const server = serverOf(s, "enigma-1");
    s = corpInstall(s, "experiential-data-1", { root: server });
    s = rez(s, "experiential-data-1");
    s = runnerTurn(s, ["light-the-fire-1", "mayfly-1"]);

    const ordinary = encounter(s, "enigma-1");
    enigma(ordinary, 3);

    s = toRunnerAction(finishRun(ordinary));
    const { clicks } = s.runner;
    s = step(s, {
      type: "use_paid_ability",
      cardId: "light-the-fire-1",
      abilityId: "ltf-run",
      serverId: server,
    });
    s = reach(s, "enigma-1");
    expect(s.run?.attackedServerId).toBe(server);
    expect(s.runner.clicks).toBe(clicks - 1);
    expect(s.runner.coreDamage).toBe(1);
    expect(s.cards["light-the-fire-1"]?.zone).toBe("runner:heap");
    expect(s.cards["experiential-data-1"]?.rezzed).toBe(true);
    enigma(s, 2);

    // Enigma ends the run, so the root is not trashed and is itself again.
    s = finishRun(s);
    expect(serverOf(s, "experiential-data-1")).toBe(server);
    enigma(encounter(s, "enigma-1"), 3);
  });
});

// Magnet: "When you rez this ice, choose 1 installed program hosted on a
// piece of ice. Host that program on this ice. Each hosted program loses all
// abilities and cannot gain abilities." Monkeywrench: "Host ice gets -2
// strength. Each other piece of ice protecting this server gets -1 strength."
describe("Monkeywrench moved onto Magnet", () => {
  it("lowers Enigma to 0 and Wall of Static to 2, then nothing once it is hosted on Magnet (CR 9.12.1d, 9.12.1a)", () => {
    let s = corpTurn({
      hq: ["wall-of-static", "enigma", "magnet"],
      grip: ["monkeywrench", "gordian-blade", "corroder"],
    });
    s = corpInstall(s, "wall-of-static-1", "new");
    const server = serverOf(s, "wall-of-static-1");
    s = corpInstall(s, "enigma-1", { ice: server });
    s = corpInstall(s, "magnet-1", { ice: server });
    s = runnerTurn(s, ["gordian-blade-1", "corroder-1"]);
    // A first run, in which the Corp rezzes the two inner pieces of ice.
    s = breakAndPass(encounter(s, "enigma-1"), "gordian-blade-1");
    s = finishRun(reach(s, "wall-of-static-1"));
    expect(s.cards["magnet-1"]?.rezzed).toBe(false);

    s = act(s, {
      type: "basic_install",
      cardId: "monkeywrench-1",
      destination: { kind: "host_ice", iceId: "enigma-1" },
    });
    expect(s.cards["monkeywrench-1"]?.hostId).toBe("enigma-1");
    expect(strength(s, "enigma-1")).toBe(0);
    expect(strength(s, "wall-of-static-1")).toBe(2);

    // In a run without the rez, Corroder (2) breaks Wall of Static unraised.
    const without = reach(
      breakAndPass(encounter(s, "enigma-1"), "gordian-blade-1"),
      "wall-of-static-1",
    );
    expectStrength(without, "wall-of-static-1", 2, "corroder-1");

    // Only the hosted program may be chosen, and the Corp chooses.
    s = encounter(s, "magnet-1", [], (x) => {
      expect(x.pendingChoice!.chooser).toBe("corp");
      expect(x.pendingChoice!.options).toHaveLength(1);
      return labelled(/Monkeywrench/)(x);
    });
    expect(s.cards["monkeywrench-1"]?.hostId).toBe("magnet-1");
    expect(s.runner.installed).toContain("monkeywrench-1");
    expect(strength(s, "enigma-1")).toBe(2);
    expect(strength(s, "wall-of-static-1")).toBe(3);
    expectStrength(s, "magnet-1", 3, "gordian-blade-1");

    s = breakAndPass(raise(s, "gordian-blade-1"), "gordian-blade-1");
    s = reach(s, "enigma-1");
    expect(strength(s, "enigma-1")).toBe(2);
    s = reach(breakAndPass(s, "gordian-blade-1"), "wall-of-static-1");
    expectStrength(s, "wall-of-static-1", 3, "corroder-1");
  });
});
