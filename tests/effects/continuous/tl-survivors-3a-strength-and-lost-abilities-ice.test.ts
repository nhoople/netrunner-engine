/**
 * The strength of ice whose text, or another card's, changes it: with the
 * bonus, without it, and at each threshold.
 *
 * CR 3.4.4: ice has strength, which decides which icebreakers may interface
 * with it. CR 3.9.5g: "The Runner can only use an interface ability on an
 * icebreaker if the icebreaker has strength greater than or equal to the
 * strength of the encountered ice." CR 9.4.1: a static ability affects the
 * game as long as it is active; CR 9.4.2: one with a condition applies only
 * while the condition is met. CR 10.2.3a: a rezzed ice's strength is open to
 * both seats and to a spectator.
 *
 * So each test reads the strength twice: the number every view shows, and
 * the icebreaker strength at which breaking becomes legal. The printed texts
 * are quoted at each group.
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
import {
  act,
  advance,
  corpInstall,
  newGame,
  play,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import type { CorpInstallTo, Deal } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { step, walk, walkAndTake, walkToListed } from "../../helpers/walk.js";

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
): GameState {
  const server = serverOf(s, ice);
  s = step(toRunnerAction(s), { type: "basic_run", serverId: server });
  return walk(s, (x) => encountering(x, server) === ice, {
    rez: [ice, ...rez],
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

/** Whether `breaker` may break subroutine `subIndex` now: listed, and accepted. */
function mayBreak(s: GameState, breaker: string, subIndex = 0): boolean {
  const listed = legalActions(s).some(
    (a) =>
      a.type === "break_subroutine" &&
      a.breakerId === breaker &&
      a.subIndex === subIndex,
  );
  const result = applyAction(s, {
    type: "break_subroutine",
    breakerId: breaker,
    subIndex,
  });
  expect(result.ok, "the list and the engine agree").toBe(listed);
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

// Gutenberg: "+3 strength while protecting R&D." Meru Mati: "+3 strength
// while protecting HQ." Crick: "+3 strength while protecting Archives."
// Bathynomus: "While this ice is protecting Archives, it gets +3 strength."
describe("ice with +3 strength while protecting one central server", () => {
  it("Gutenberg is 3 on HQ, where Mimic (3) breaks it for 1 credit, and 6 on R&D, where Mimic may not (CR 9.4.2, 3.9.5g)", () => {
    let s = corpTurn({ hq: ["gutenberg", "gutenberg"], grip: ["mimic"] });
    s = installAll(s, [
      ["gutenberg-1", { ice: "hq" }],
      ["gutenberg-2", { ice: "rd" }],
    ]);
    s = runnerTurn(s, ["mimic-1"]);

    const hq = encounter(s, "gutenberg-1");
    expect(strength(hq, "gutenberg-1")).toBe(3);
    expect(mayBreak(hq, "mimic-1")).toBe(true);
    const broken = breakAndPass(hq, "mimic-1");
    expect(broken.runner.credits).toBe(hq.runner.credits - 1);
    expect(broken.runner.tags).toBe(0);

    const rd = encounter(s, "gutenberg-2");
    expect(strength(rd, "gutenberg-2")).toBe(6);
    expect(mayBreak(rd, "mimic-1")).toBe(false);
  });

  it("Meru Mati is 1 on R&D, where Corroder breaks it for 1 credit in all, and 4 on HQ, where it takes 3 (CR 9.4.2, 3.9.5g)", () => {
    let s = corpTurn({ hq: ["meru-mati", "meru-mati"], grip: ["corroder"] });
    s = installAll(s, [
      ["meru-mati-1", { ice: "rd" }],
      ["meru-mati-2", { ice: "hq" }],
    ]);
    s = runnerTurn(s, ["corroder-1"]);

    const rd = encounter(s, "meru-mati-1");
    expectStrength(rd, "meru-mati-1", 1, "corroder-1");
    expect(breakAndPass(rd, "corroder-1").runner.credits).toBe(
      rd.runner.credits - 1,
    );

    const hq = encounter(s, "meru-mati-2");
    expectStrength(hq, "meru-mati-2", 4, "corroder-1");
    expect(
      breakAndPass(raise(hq, "corroder-1", 2), "corroder-1").runner.credits,
    ).toBe(hq.runner.credits - 3);
    // One raise is not enough: the subroutine stays and ends the run.
    const short = raise(hq, "corroder-1");
    expect(mayBreak(short, "corroder-1")).toBe(false);
    const after = finishRun(short);
    expect(after.runner.credits).toBe(hq.runner.credits - 1);
    expect(after.cards["meru-mati-2"]?.zone).toBe("server:hq:ice");
  });

  it("Crick is 6 on Archives and 3 on HQ: Buzzsaw (3) may break only the one on HQ (CR 9.4.2, 3.9.5g)", () => {
    let s = corpTurn({ hq: ["crick", "crick"], grip: ["buzzsaw"] });
    s = installAll(s, [
      ["crick-1", { ice: "archives" }],
      ["crick-2", { ice: "hq" }],
    ]);
    s = runnerTurn(s, ["buzzsaw-1"]);

    const archives = encounter(s, "crick-1");
    expect(strength(archives, "crick-1")).toBe(6);
    expect(mayBreak(archives, "buzzsaw-1")).toBe(false);
    const hq = encounter(s, "crick-2");
    expect(strength(hq, "crick-2")).toBe(3);
    expect(mayBreak(hq, "buzzsaw-1")).toBe(true);
  });

  it("Bathynomus is 4 on Archives and 1 on HQ: Mimic (3) may break only the one on HQ (CR 9.4.2, 3.9.5g)", () => {
    let s = corpTurn({ hq: ["bathynomus", "bathynomus"], grip: ["mimic"] });
    s = installAll(s, [
      ["bathynomus-1", { ice: "archives" }],
      ["bathynomus-2", { ice: "hq" }],
    ]);
    s = runnerTurn(s, ["mimic-1"]);

    const archives = encounter(s, "bathynomus-1");
    expect(strength(archives, "bathynomus-1")).toBe(4);
    expect(mayBreak(archives, "mimic-1")).toBe(false);
    const hq = encounter(s, "bathynomus-2");
    expect(strength(hq, "bathynomus-2")).toBe(1);
    expect(mayBreak(hq, "mimic-1")).toBe(true);
  });

  it("control: Wall of Static, which prints no such ability, is 3 on Archives (CR 3.4.4, 3.9.5g)", () => {
    let s = corpTurn({ hq: ["wall-of-static"], grip: ["corroder"] });
    s = corpInstall(s, "wall-of-static-1", { ice: "archives" });
    s = encounter(runnerTurn(s, ["corroder-1"]), "wall-of-static-1");
    expectStrength(s, "wall-of-static-1", 3, "corroder-1");
  });
});

// NEXT Bronze: "+1 strength for each rezzed piece of NEXT ice." Mother
// Goddess: "gains the subtypes of all other rezzed ice."
describe("NEXT Bronze counts rezzed NEXT ice", () => {
  it("is 1 as the only rezzed NEXT ice, 2 with NEXT Silver rezzed on R&D beside Enigma, 3 with NEXT Opal rezzed on Archives too (CR 9.4.1)", () => {
    let s = corpTurn({
      hq: ["next-bronze", "next-silver", "next-opal", "enigma"],
      grip: ["mayfly", "corroder"],
    });
    s = installAll(s, [
      ["next-bronze-1", { ice: "hq" }],
      ["enigma-1", { ice: "rd" }],
      ["next-silver-1", { ice: "rd" }],
      ["next-opal-1", { ice: "archives" }],
    ]);
    s = runnerTurn(s, ["mayfly-1", "corroder-1"]);

    // The other three are installed and unrezzed.
    const alone = encounter(s, "next-bronze-1");
    expectStrength(alone, "next-bronze-1", 1, "mayfly-1");
    s = finishRun(alone);

    s = breakAndPass(encounter(s, "next-silver-1"), "corroder-1");
    s = finishRun(
      walk(s, (x) => encountering(x, "rd") === "enigma-1", {
        rez: ["enigma-1"],
      }),
    );
    expect(s.cards["enigma-1"]?.rezzed).toBe(true);
    expect(s.cards["next-opal-1"]?.rezzed).toBe(false);
    const two = encounter(s, "next-bronze-1");
    expectStrength(two, "next-bronze-1", 2, "mayfly-1");
    s = finishRun(two);

    s = finishRun(
      encounter(s, "next-opal-1"),
      labelled(/decline|do not|no |none|don't/i),
    );
    expect(s.cards["next-opal-1"]?.rezzed).toBe(true);
    expectStrength(
      encounter(s, "next-bronze-1"),
      "next-bronze-1",
      3,
      "mayfly-1",
    );
  });

  it("counts a rezzed Mother Goddess, which gains NEXT from it, and not an unrezzed one: 2 and 1 (CR 9.12.1b, 9.4.1)", () => {
    let s = corpTurn({
      hq: ["next-bronze", "mother-goddess"],
      grip: ["mayfly"],
    });
    s = installAll(s, [
      ["next-bronze-1", { ice: "hq" }],
      ["mother-goddess-1", { ice: "rd" }],
    ]);
    s = runnerTurn(s, ["mayfly-1"]);

    const before = encounter(s, "next-bronze-1");
    expect(before.cards["mother-goddess-1"]?.rezzed).toBe(false);
    expectStrength(before, "next-bronze-1", 1, "mayfly-1");

    s = finishRun(encounter(finishRun(before), "mother-goddess-1"));
    expect(strength(s, "mother-goddess-1")).toBe(4);
    expectStrength(
      encounter(s, "next-bronze-1"),
      "next-bronze-1",
      2,
      "mayfly-1",
    );
  });
});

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

// Conundrum: "+3 strength if there is an installed AI."
describe("Conundrum's bonus for an installed AI", () => {
  const conundrum = (cards: Deal) =>
    corpInstall(corpTurn({ hq: ["conundrum"], ...cards }), "conundrum-1", {
      ice: "hq",
    });

  it("is 4 with only Gordian Blade installed, and 7 with Mayfly (an AI) installed too (CR 9.4.2)", () => {
    const s = runnerTurn(conundrum({ grip: ["gordian-blade", "mayfly"] }), [
      "gordian-blade-1",
    ]);
    expectStrength(
      encounter(s, "conundrum-1"),
      "conundrum-1",
      4,
      "gordian-blade-1",
    );
    expectStrength(
      encounter(runnerInstall(s, "mayfly-1"), "conundrum-1"),
      "conundrum-1",
      7,
      "gordian-blade-1",
    );
  });

  it("is 4 while Mayfly is installed facedown by Apex: a facedown card has no subtypes (CR 8.1.4a, 9.4.2)", () => {
    let s = apexTurn(
      conundrum({ grip: ["gordian-blade", "mayfly"], runnerIdentity: APEX }),
      /Mayfly/,
    );
    s = runnerInstall(s, "gordian-blade-1");
    expect(s.runner.installed).toContain("mayfly-1");
    expect(s.cards["mayfly-1"]?.faceup).toBe(false);
    expectStrength(
      encounter(s, "conundrum-1"),
      "conundrum-1",
      4,
      "gordian-blade-1",
    );
  });
});

// Gatekeeper: "+6 strength if you rezzed it this turn." IQ: "The rez cost of
// IQ is increased by 1 for each card in HQ. IQ has +1 strength for each card
// in HQ." Resistor: "+1 strength for each tag the Runner has."
describe("ice whose strength follows the turn, HQ or the Runner's tags", () => {
  it("Gatekeeper is 6 in both runs of the turn it is rezzed, and 0 on the Runner's next turn (CR 9.4.2)", () => {
    let s = corpTurn({ hq: ["gatekeeper"], grip: ["mayfly"] });
    s = corpInstall(s, "gatekeeper-1", { ice: "archives" });
    s = runnerTurn(s, ["mayfly-1"]);
    // The Corp draws nothing and reveals nothing for the first subroutine.
    const nothing = (x: GameState) =>
      x.pendingChoice!.options.find((o) => /:0$|done|decline/.test(o.id))?.id;

    const first = encounter(s, "gatekeeper-1");
    expectStrength(first, "gatekeeper-1", 6, "mayfly-1");
    s = finishRun(first, nothing);
    const second = encounter(s, "gatekeeper-1");
    expectStrength(second, "gatekeeper-1", 6, "mayfly-1");
    s = finishRun(second, nothing);

    s = toCorpAction(s);
    expect(strength(s, "gatekeeper-1")).toBe(0);
    s = encounter(runnerTurn(s), "gatekeeper-1");
    expectStrength(s, "gatekeeper-1", 0, "mayfly-1");
  });

  /** IQ protects Archives; HQ holds two Hedge Funds and the PAD Campaign drawn. */
  const iqTurn = () =>
    corpInstall(
      corpTurn({
        hq: ["iq", "hedge-fund", "hedge-fund"],
        rd: ["pad-campaign", "pad-campaign"],
        grip: ["mayfly"],
      }),
      "iq-1",
      { ice: "archives" },
    );
  const iqRez = (legal: readonly Action[]) =>
    legal.find((a) => a.type === "rez_ice" && a.cardId === "iq-1");
  /** At the Runner's action with Mayfly installed, the Corp at `credits`. */
  const iqRun = (s: GameState, credits: number) => {
    s = runnerTurn(s, ["mayfly-1"]);
    s.corp.credits = credits;
    return step(toRunnerAction(s), {
      type: "basic_run",
      serverId: "archives",
    });
  };

  it("IQ with 3 cards in HQ costs 3 to rez and is 3; the Corp may not rez it with 2 credits (CR 8.1.2d, 9.4.1)", () => {
    const poor = walk(iqRun(iqTurn(), 2), (x) => !x.run, {
      record: (x) => {
        expect(x.corp.hand).toHaveLength(3);
        expect(iqRez(legalActions(x)), x.timingKey).toBeUndefined();
      },
    });
    expect(poor.cards["iq-1"]?.rezzed).toBe(false);
    expect(poor.corp.credits).toBe(2);

    let s = walkAndTake(iqRun(iqTurn(), 3), iqRez);
    expect(s.cards["iq-1"]?.rezzed).toBe(true);
    expect(s.corp.credits).toBe(0);
    s = walk(s, (x) => encountering(x, "archives") === "iq-1");
    expect(s.corp.hand).toHaveLength(3);
    expectStrength(s, "iq-1", 3, "mayfly-1");
  });

  it("a rezzed IQ loses 1 strength for each card that leaves HQ: 4, 3, then 2 in the next run (CR 9.4.1)", () => {
    let s = finishRun(walkAndTake(iqRun(iqTurn(), 3), iqRez));
    s = toCorpAction(s);
    s.corp.credits = 10;
    // The mandatory draw made it 4 cards.
    expect(s.corp.hand).toHaveLength(4);
    expect(strength(s, "iq-1")).toBe(4);
    s = play(s, "hedge-fund-1");
    expect(strength(s, "iq-1")).toBe(3);
    s = play(s, "hedge-fund-2");
    expect(strength(s, "iq-1")).toBe(2);
    s = encounter(runnerTurn(s), "iq-1");
    expect(s.corp.hand).toHaveLength(2);
    expectStrength(s, "iq-1", 2, "mayfly-1");
  });

  it("IQ with an empty HQ costs 0 to rez and is 0 (CR 8.1.2d, 9.4.1)", () => {
    let s = play(play(iqTurn(), "hedge-fund-1"), "hedge-fund-2");
    s = corpInstall(s, "pad-campaign-1", "new");
    s = walkAndTake(iqRun(s, 0), iqRez);
    expect(s.corp.hand).toEqual([]);
    expect(s.cards["iq-1"]?.rezzed).toBe(true);
    expect(s.corp.credits).toBe(0);
    s = walk(s, (x) => encountering(x, "archives") === "iq-1");
    expectStrength(s, "iq-1", 0, "mayfly-1");
  });

  it("Resistor is 2 with 2 tags, 1 after the Runner removes one, 0 after the other (CR 9.4.1)", () => {
    let s = corpTurn({ hq: ["resistor"], grip: ["mayfly", "corroder"] });
    s = corpInstall(s, "resistor-1", { ice: "hq" });
    s = runnerTurn(s, ["mayfly-1", "corroder-1"]);
    // How the Runner got the tags is not what this test is about.
    s.runner.tags = 2;
    for (const tags of [2, 1]) {
      expect(s.runner.tags).toBe(tags);
      const met = encounter(s, "resistor-1");
      expectStrength(met, "resistor-1", tags, "mayfly-1");
      s = finishRun(breakAndPass(met, "corroder-1"));
      s = act(s, { type: "basic_remove_tag" });
      expect(strength(s, "resistor-1")).toBe(tags - 1);
    }
    expect(s.runner.tags).toBe(0);
    expectStrength(encounter(s, "resistor-1"), "resistor-1", 0, "mayfly-1");
  });
});

// Akhet: "While there are 3 or more hosted advancement counters, this ice
// gets +3 strength and the Runner cannot break more than 1 of its printed
// subroutines during each encounter."
describe("Akhet at its threshold of 3 advancement counters", () => {
  /** The encounter with Akhet, holding `counters` advancement counters. */
  function akhet(counters: number): GameState {
    let s = corpTurn({ hq: ["akhet"], grip: ["corroder"] });
    s = corpInstall(s, "akhet-1", { ice: "hq" });
    for (let i = 0; i < counters; i++) s = advance(s, "akhet-1");
    s = encounter(runnerTurn(s, ["corroder-1"]), "akhet-1");
    expect(s.cards["akhet-1"]?.advancementCounters).toBe(counters);
    return s;
  }
  const breakSub = (s: GameState, subIndex: number) =>
    step(s, { type: "break_subroutine", breakerId: "corroder-1", subIndex });

  it("with 2 counters it is 2, and Corroder at 4 breaks both printed subroutines (CR 9.4.2)", () => {
    let s = akhet(2);
    expectStrength(s, "akhet-1", 2, "corroder-1");
    s = raise(s, "corroder-1", 2);
    expect(mayBreak(s, "corroder-1", 0)).toBe(true);
    expect(mayBreak(s, "corroder-1", 1)).toBe(true);
    const corpCredits = s.corp.credits;
    s = breakSub(s, 0);
    expect(mayBreak(s, "corroder-1", 1)).toBe(true);
    s = breakAndPass(s, "corroder-1");
    expect(s.corp.credits).toBe(corpCredits);
    expect(s.cards["akhet-1"]?.advancementCounters).toBe(2);
  });

  it.each([3, 4])(
    "with %i counters it is 5: Corroder at 4 breaks neither subroutine, and at 5 either one but not both (CR 9.4.2)",
    (counters) => {
      let s = akhet(counters);
      expectStrength(s, "akhet-1", 5, "corroder-1");
      s = raise(s, "corroder-1", 2);
      expect(mayBreak(s, "corroder-1", 0)).toBe(false);
      expect(mayBreak(s, "corroder-1", 1)).toBe(false);
      s = raise(s, "corroder-1");
      expect(mayBreak(s, "corroder-1", 0)).toBe(true);
      expect(mayBreak(s, "corroder-1", 1)).toBe(true);
      expect(mayBreak(breakSub(s, 0), "corroder-1", 1)).toBe(false);
      expect(mayBreak(breakSub(s, 1), "corroder-1", 0)).toBe(false);
      // The unbroken "End the run." ends the run.
      const after = finishRun(breakSub(s, 0));
      expect(after.corp.credits).toBe(s.corp.credits);
      expect(after.cards["akhet-1"]?.advancementCounters).toBe(counters);
    },
  );
});

// Helheim Servers: "Trash 1 card from HQ: All ice protecting this server has
// +2 strength until the end of the run. Use this ability only during a run
// on this server."
describe("Helheim Servers raises the ice of its own server for the run", () => {
  const use = (legal: readonly Action[]) =>
    legal.find(
      (a) => a.type === "use_paid_ability" && a.cardId === "helheim-servers-1",
    );

  it("HQ's Enigma is 4 after one use and 6 after two, R&D's stays 2, and HQ's is 2 again in the next run (CR 9.10.1, 9.1.5a)", () => {
    let s = corpTurn({
      hq: [
        "helheim-servers",
        "enigma",
        "enigma",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
      ],
      rd: ["hedge-fund"],
      grip: ["gordian-blade"],
    });
    s = installAll(s, [
      ["enigma-1", { ice: "hq" }],
      ["enigma-2", { ice: "rd" }],
      ["helheim-servers-1", { root: "hq" }],
    ]);
    s = runnerTurn(s, ["gordian-blade-1"]);
    // A run on R&D first: its Enigma is rezzed, and so is Helheim Servers,
    // which may not be used during a run on another server.
    s = encounter(s, "enigma-2", ["helheim-servers-1"]);
    expect(s.cards["helheim-servers-1"]?.rezzed).toBe(true);
    s = walkToListed(s, use);
    expect(s.run).toBeNull();

    s = encounter(s, "enigma-1");
    expectStrength(s, "enigma-1", 2, "gordian-blade-1");
    const hand = s.corp.hand.length;
    expect(hand).toBe(4);
    for (const uses of [1, 2]) {
      s = walkAndTake(s, use);
      while (s.pendingChoice) {
        expect(s.pendingChoice.chooser).toBe("corp");
        s = step(s, {
          type: "choose_option",
          optionId: s.pendingChoice.options[0]!.id,
        });
      }
      expect(s.corp.hand).toHaveLength(hand - uses);
      expect(s.corp.discardPile).toHaveLength(uses);
      expect(strength(s, "enigma-1")).toBe(2 + 2 * uses);
      expect(strength(s, "enigma-2")).toBe(2);
    }
    expectStrength(s, "enigma-1", 6, "gordian-blade-1");

    s = finishRun(s);
    expect(strength(s, "enigma-1")).toBe(2);
    expectStrength(encounter(s, "enigma-1"), "enigma-1", 2, "gordian-blade-1");
  });
});

// Isaac Liberdade: "Each advanced piece of ice protecting this server gets +2
// strength." Experiential Data: "All ice protecting this server has +1
// strength."
describe("upgrades that raise the ice protecting their server", () => {
  /**
   * The encounter with `ice` protecting a remote server, holding `counters`
   * advancement counters. `root` is in that server's root, `hqRoot` in HQ's,
   * and the Corp rezzes the cards in `rez` in the run.
   */
  function met(
    ice: "mausolus" | "enigma",
    counters: number,
    cards: { root?: string[]; hqRoot?: string[]; rez?: string[] } = {},
  ): GameState {
    const { root = [], hqRoot = [], rez = [] } = cards;
    const id = `${ice}-1`;
    let s = corpTurn({
      hq: [ice, ...[...root, ...hqRoot].map((x) => x.replace(/-\d$/, ""))],
      grip: ["gordian-blade"],
    });
    s = corpInstall(s, id, "new");
    const server = serverOf(s, id);
    for (const x of root) s = corpInstall(s, x, { root: server });
    for (const x of hqRoot) s = corpInstall(s, x, { root: "hq" });
    for (let i = 0; i < counters; i++) s = advance(s, id);
    s = encounter(runnerTurn(s, ["gordian-blade-1"]), id, rez);
    expect(s.cards[id]?.advancementCounters ?? 0).toBe(counters);
    for (const x of root) expect(serverOf(s, x)).toBe(server);
    for (const x of hqRoot) expect(serverOf(s, x)).toBe("hq");
    for (const x of [...root, ...hqRoot]) {
      expect(s.cards[x]?.rezzed, `${x} rezzed`).toBe(rez.includes(x));
    }
    return s;
  }
  const ISAAC = "isaac-liberdade-1";
  const DATA = "experiential-data-1";
  const DATA_2 = "experiential-data-2";
  const mausolus = (s: GameState, n: number) =>
    expectStrength(s, "mausolus-1", n, "gordian-blade-1");
  const enigma = (s: GameState, n: number) =>
    expectStrength(s, "enigma-1", n, "gordian-blade-1");

  it("Isaac Liberdade rezzed in the root makes an advanced Mausolus 7, and leaves one with no counter at 5 (CR 9.4.2)", () => {
    mausolus(met("mausolus", 1, { root: [ISAAC], rez: [ISAAC] }), 7);
    mausolus(met("mausolus", 0, { root: [ISAAC], rez: [ISAAC] }), 5);
  });

  it("Isaac Liberdade unrezzed, or rezzed in HQ's root, leaves an advanced Mausolus in a remote at 5 (CR 9.4.1)", () => {
    mausolus(met("mausolus", 1, { root: [ISAAC] }), 5);
    mausolus(met("mausolus", 1, { hqRoot: [ISAAC], rez: [ISAAC] }), 5);
  });

  it("Experiential Data rezzed in the root makes Enigma 3, and two copies make it 4 (CR 9.12.1a)", () => {
    enigma(met("enigma", 0, { root: [DATA], rez: [DATA] }), 3);
    const both = [DATA, DATA_2];
    enigma(met("enigma", 0, { root: both, rez: both }), 4);
    // The second one unrezzed adds nothing.
    enigma(met("enigma", 0, { root: both, rez: [DATA] }), 3);
  });

  it("Experiential Data unrezzed, or rezzed in HQ's root, leaves Enigma in a remote at 2 (CR 9.4.1)", () => {
    enigma(met("enigma", 0, { root: [DATA] }), 2);
    enigma(met("enigma", 0, { hqRoot: [DATA], rez: [DATA] }), 2);
  });

  it("both upgrades rezzed in the root make an advanced Mausolus 8 (CR 9.12.1a)", () => {
    const both = [ISAAC, DATA];
    mausolus(met("mausolus", 1, { root: both, rez: both }), 8);
  });
});

// Rime: "During runs against this server, you can rez this ice any time you
// could rez non-ice cards. Each piece of ice protecting this server gets +1
// strength." Hagen: "This ice gets -1 strength for each installed
// icebreaker."
describe("Rime and Hagen", () => {
  /** Rime on `server` and Enigma on HQ, Rime inside it when both are there. */
  function withRime(server: "hq" | "rd"): GameState {
    const s = corpTurn({
      hq: ["rime", "enigma"],
      grip: ["gordian-blade", "mayfly"],
    });
    return runnerTurn(
      installAll(s, [
        ["rime-1", { ice: server }],
        ["enigma-1", { ice: "hq" }],
      ]),
      ["gordian-blade-1", "mayfly-1"],
    );
  }

  it("Rime rezzed on HQ makes Enigma there 3 and itself 1; unrezzed it leaves Enigma at 2 (CR 9.4.1)", () => {
    const base = withRime("hq");
    const unrezzed = encounter(base, "enigma-1");
    expect(unrezzed.cards["rime-1"]?.rezzed).toBe(false);
    expectStrength(unrezzed, "enigma-1", 2, "gordian-blade-1");

    // Rezzed before the Runner reaches it, as its text allows.
    let s = encounter(base, "enigma-1", ["rime-1"]);
    expect(s.cards["rime-1"]?.rezzed).toBe(true);
    expect(strength(s, "rime-1")).toBe(1);
    expectStrength(s, "enigma-1", 3, "gordian-blade-1");
    s = breakAndPass(raise(s, "gordian-blade-1"), "gordian-blade-1");
    s = walk(s, (x) => encountering(x, "hq") === "rime-1");
    expectStrength(s, "rime-1", 1, "mayfly-1");
  });

  it("Rime rezzed on R&D is 1 and leaves HQ's Enigma at 2 (CR 9.4.1)", () => {
    let s = encounter(withRime("rd"), "rime-1");
    expectStrength(s, "rime-1", 1, "mayfly-1");
    s = encounter(finishRun(s), "enigma-1");
    expect(strength(s, "rime-1")).toBe(1);
    expectStrength(s, "enigma-1", 2, "gordian-blade-1");
  });

  const HAGEN_RIG = ["corroder-1", "baba-yaga-1", "datasucker-1"];
  const hagen = (cards: Deal) =>
    corpInstall(corpTurn({ hq: ["hagen"], ...cards }), "hagen-1", {
      ice: "rd",
    });
  const RIG_GRIP = ["corroder", "baba-yaga", "datasucker", "mimic"];

  it("Hagen is 3 with Corroder, Mimic, Baba Yaga and Datasucker installed: Datasucker is no icebreaker (CR 3.9.5a, 9.12.1a)", () => {
    let s = runnerTurn(hagen({ grip: RIG_GRIP }), HAGEN_RIG);
    expectStrength(encounter(s, "hagen-1"), "hagen-1", 4, "corroder-1");
    s = runnerInstall(s, "mimic-1");
    expect(s.runner.installed).toHaveLength(4);
    expectStrength(encounter(s, "hagen-1"), "hagen-1", 3, "corroder-1");
  });

  it("Hagen is 4 when Mimic is installed facedown by Apex instead: a facedown card has no subtypes (CR 8.1.4a)", () => {
    let s = apexTurn(hagen({ grip: RIG_GRIP, runnerIdentity: APEX }), /Mimic/);
    for (const id of HAGEN_RIG) s = runnerInstall(s, id);
    expect(s.runner.installed).toHaveLength(4);
    expect(s.cards["mimic-1"]?.faceup).toBe(false);
    expectStrength(encounter(s, "hagen-1"), "hagen-1", 4, "corroder-1");
  });
});

// Haas-Bioroid: Stronger Together: "All bioroid ice has +1 strength."
// Surveyor: "X is twice the number of ice protecting this server."
describe("a bonus for one subtype, and ice that counts its own server", () => {
  it("Haas-Bioroid: Stronger Together makes Eli 1.0 5 and leaves Enigma, no bioroid, at 2 (CR 9.4.1)", () => {
    const cards = { hq: ["eli-1-0", "enigma"], grip: ["mayfly"] };
    const met = (corpIdentity: string, ice: string) =>
      encounter(
        runnerTurn(
          installAll(corpTurn({ ...cards, corpIdentity }), [
            ["eli-1-0-1", { ice: "hq" }],
            ["enigma-1", { ice: "rd" }],
          ]),
          ["mayfly-1"],
        ),
        ice,
      );
    const together = "haas-bioroid-stronger-together";
    expectStrength(met(together, "eli-1-0-1"), "eli-1-0-1", 5, "mayfly-1");
    expectStrength(met(together, "enigma-1"), "enigma-1", 2, "mayfly-1");
    // Control: with another identity Eli 1.0 has its printed strength.
    expectStrength(met(PLAIN_CORP, "eli-1-0-1"), "eli-1-0-1", 4, "mayfly-1");
  });

  it("Surveyor is 4 with Ice Wall beside it on a remote, whatever protects HQ, and 2 alone there (CR 9.12.2e)", () => {
    let s = corpTurn({
      hq: ["surveyor", "ice-wall", "enigma", "enigma", "enigma"],
      grip: ["mayfly"],
    });
    s = corpInstall(s, "surveyor-1", "new");
    s = installAll(s, [
      ["enigma-1", { ice: "hq" }],
      ["enigma-2", { ice: "hq" }],
      ["enigma-3", { ice: "hq" }],
    ]);
    const alone = encounter(runnerTurn(s, ["mayfly-1"]), "surveyor-1");
    expectStrength(alone, "surveyor-1", 2, "mayfly-1");

    // Ice Wall outside it, unrezzed: it counts all the same.
    s = corpInstall(s, "ice-wall-1", { ice: serverOf(s, "surveyor-1") });
    const beside = encounter(runnerTurn(s, ["mayfly-1"]), "surveyor-1");
    expect(beside.cards["ice-wall-1"]?.rezzed).toBe(false);
    expectStrength(beside, "surveyor-1", 4, "mayfly-1");
  });
});
