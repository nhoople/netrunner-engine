/**
 * A list of cards in the run can hold one card's id twice: once for the card
 * before it left play and once for the new object it came back as
 * (CR 1.12.1). What reads the list acts on that card once.
 *
 * No printed card is known to take these cards away and bring them back in
 * the middle of the run, so `moveCard` moves them (`leavesAndReturns`).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { evalEffect } from "../../../src/effects/eval.js";
import {
  listCardInRun,
  nameCardInRun,
  pairCardsInRun,
} from "../../../src/state/visibility/runCardNames.js";
import { moveCard, settleObjects } from "../../../src/state/zones.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { walk } from "../../helpers/walk.js";
import { optionIds, pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The Runner, with `copies` of `breaker` installed, encounters `ice` protecting HQ. */
function encounter(ice: string, breaker: string, copies = 1): GameState {
  let s = newGame({ hq: [ice], grip: Array<string>(copies).fill(breaker) });
  s = corpInstall(s, `${ice}-1`, { ice: "hq" });
  s = endTurn(s);
  s.runner.credits = 20;
  for (let n = 1; n <= copies; n++) s = runnerInstall(s, `${breaker}-${n}`);
  s.runner.credits = 10;
  s.corp.credits = 10;
  return startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
}

/**
 * Each card goes to its player's hand and back to where it was, so it is a
 * new object and a seat that may not see that hand lost track of it
 * (CR 1.12.1, 10.2.2a).
 */
function leavesAndReturns(s: GameState, ...ids: string[]): GameState {
  s = structuredClone(s);
  for (const id of ids) {
    const { side, zone } = s.cards[id]!;
    moveCard(s, id, side === "corp" ? "corp:hq" : "runner:grip");
    settleObjects(s);
    moveCard(s, id, zone);
    settleObjects(s);
  }
  return s;
}

/** What a spectator's view calls the ice protecting HQ and the programs. */
function shownRefs(s: GameState): { ice: string; programs: string[] } {
  const view = getPublicView(s, "spectator");
  const hq = view.servers.find((server) => server.id === "hq")!;
  return { ice: hq.ice[0]!.id, programs: [...view.opponent.installed] };
}

const breaks = (s: GameState, breakerId: string, subIndex = 0): GameState =>
  act(s, { type: "break_subroutine", breakerId, subIndex });

const COMPILE_FIRST = "delayed-run-end:compile-first";

/** Raise `breakerId`'s strength once. */
const pumped = (s: GameState, breakerId: string): GameState =>
  act(s, {
    type: "use_paid_ability",
    cardId: breakerId,
    abilityId: legalActions(s).flatMap((a) =>
      a.type === "use_paid_ability" && a.cardId === breakerId
        ? [a.abilityId]
        : [],
    )[0]!,
  });

/** Have Compile search the stack for Mayfly and install it. */
const compileInstalls = (s: GameState): string | undefined =>
  optionIds(s).find((id) => id.includes("mayfly-1")) ??
  optionIds(s).find((id) => !id.includes("decline"));

describe("a run list that holds one card twice counts it once (CR 1.12.1)", () => {
  // Tycoon: "Whenever an encounter ends, if you used this program to break a
  // subroutine during that encounter, the Corp gains 2[credit]."
  it("Tycoon gives the Corp 2 credits, once", () => {
    let s = pumped(encounter("eli-1-0", "tycoon"), "tycoon-1");
    s = leavesAndReturns(breaks(s, "tycoon-1"), "tycoon-1");
    s = breaks(pumped(s, "tycoon-1"), "tycoon-1", 1);
    expect(s.run!.encounter!.breakersThatBrokeThisEncounter).toEqual([
      "tycoon-1",
      "tycoon-1",
    ]);
    const before = s.corp.credits;
    s = walk(s, (x) => !x.run?.encounter);
    expect(s.corp.credits).toBe(before + 2);
  });

  // Will-o'-the-Wisp: "Whenever the Runner makes a successful run on this
  // server, you may trash this upgrade. If you do, choose 1 installed
  // icebreaker that was used to break at least 1 subroutine during this run.
  // The Runner adds that icebreaker to the bottom of the stack."
  it("Will-o'-the-Wisp moves the only icebreaker used, with nothing to choose", () => {
    let s = newGame({
      hq: ["will-o-the-wisp", "ice-wall"],
      grip: ["corroder"],
    });
    s.corp.credits = 20;
    s.runner.credits = 20;
    s = corpInstall(s, "will-o-the-wisp-1", { root: "hq" });
    s = rez(s, "will-o-the-wisp-1");
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = runnerInstall(toRunnerAction(s), "corroder-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = leavesAndReturns(breaks(s, "corroder-1"), "corroder-1");
    listCardInRun(s.run!, "breakersThatBroke", "corroder-1");
    expect(s.run!.breakersThatBroke).toEqual(["corroder-1", "corroder-1"]);
    s = walk(s, (x) => x.pendingChoice?.sourceId === "will-o-the-wisp-1");
    s = pick(s, "trash");
    expect(s.pendingChoice?.sourceId).not.toBe("will-o-the-wisp-1");
    expect(s.runner.deck.at(-1)).toBe("corroder-1");
  });

  // Run Amok: "Make a run. When the run ends, trash 1 piece of ice that was
  // rezzed during this run."
  it("Run Amok trashes the only ice rezzed, with nothing to choose", () => {
    let s = newGame({ hq: ["pup"], grip: ["run-amok"] });
    s = corpInstall(s, "pup-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10;
    s.corp.credits = 10;
    s = act(s, { type: "play_event", cardId: "run-amok-1", serverId: "hq" });
    s = walk(s, (x) => !!x.run?.encounter, { rez: ["pup-1"] });
    expect(s.run!.iceRezzedThisRunIds).toEqual(["pup-1"]);
    s = leavesAndReturns(s, "pup-1");
    listCardInRun(s.run!, "iceRezzedThisRunIds", "pup-1");
    expect(s.run!.iceRezzedThisRunIds).toEqual(["pup-1", "pup-1"]);
    s = walk(s, (x) => !x.run || x.pendingChoice?.sourceId === "run-amok-1", {
      answer: () => "unless-pay",
    });
    expect(s.pendingChoice?.sourceId).not.toBe("run-amok-1");
    expect(s.corp.discardPile).toContain("pup-1");
  });

  // Mayfly: "Break 1 subroutine. When this run ends, trash this program."
  it("the order of Compile's and Mayfly's run-end abilities names Mayfly once (CR 9.1.4)", () => {
    let s = newGame({ hq: ["pup"], grip: ["compile"], stack: ["mayfly"] });
    s = endTurn(corpInstall(s, "pup-1", { ice: "hq" }));
    s.runner.credits = 10;
    s.corp.credits = 10;
    s = act(s, { type: "play_event", cardId: "compile-1", serverId: "hq" });
    s = walk(
      s,
      (x) => !x.pendingChoice && x.runner.installed.includes("mayfly-1"),
      { rez: ["pup-1"], answer: compileInstalls },
    );
    s = leavesAndReturns(breaks(s, "mayfly-1"), "mayfly-1");
    // Compile's program is the one it installed, so it is named as such again.
    nameCardInRun(s.run!, "winCompileInstalledProgramId", "mayfly-1");
    s = breaks(s, "mayfly-1", 1);
    expect(s.run!.breakersThatBroke).toEqual(["mayfly-1", "mayfly-1"]);
    s = walk(s, (x) => !x.run || optionIds(x).includes(COMPILE_FIRST));
    expect(s.pendingChoice?.options.map((o) => o.label)).toContain(
      "Resolve Mayfly first",
    );
  });
});

// Mongoose: "You cannot use this program to break subroutines on more than one
// ice per run." The run records the ice for it.
it("Mongoose breaking the same ice again shows the seats both cards again (CR 1.12.1)", () => {
  let s = breaks(encounter("pup", "mongoose"), "mongoose-1");
  const shown = (): Record<string, string | null> =>
    getPublicView(s, "spectator").run!.kgBreakerUsedOnIceIds!;
  const both = (): Record<string, string> => {
    const { ice, programs } = shownRefs(s);
    return { [programs[0]!]: ice };
  };
  expect(shown(), "control: not moved").toEqual(both());
  s = leavesAndReturns(s, "mongoose-1", "pup-1");
  expect(shown(), "control: hidden").toEqual({});
  s = breaks(s, "mongoose-1", 1);
  expect(shown()).toEqual(both());
});

// CR 1.12.1, 10.2.2b: Mongoose B broke the ice before it went back to HQ and
// Mongoose A breaks it since. A's second break names it for A alone.
it.each(["before", "after"])(
  "a Mongoose breaking the same ice again does not show the ice another Mongoose broke (first broken %s it moved)",
  (when) => {
    let s = encounter("pup", "mongoose", 2);
    const uses = (id: string): void =>
      pairCardsInRun(s.run!, "kgBreakerUsedOnIceIds", id, "pup-1");
    uses("mongoose-2");
    if (when === "before") uses("mongoose-1");
    s = leavesAndReturns(s, "pup-1");
    if (when === "after") uses("mongoose-1");
    s = breaks(s, "mongoose-1");
    for (const viewer of ["runner", "spectator"] as const) {
      const view = getPublicView(s, viewer);
      const pairs = view.run!.kgBreakerUsedOnIceIds!;
      const [a] = (viewer === "runner" ? view.self : view.opponent).installed;
      const { [a!]: byA, ...others } = pairs;
      expect(byA, viewer).toMatch(/^obj/);
      expect(Object.values(others), viewer).toEqual([null]);
    }
  },
);

// Mongoose A broke the ice, then both became new objects, and Mongoose B
// breaks it now: a spectator who lost track of both watched B's break.
it("a hidden Mongoose does not hide the ice another Mongoose broke since (CR 10.2.3b)", () => {
  let s = breaks(encounter("pup", "mongoose", 2), "mongoose-1");
  s = leavesAndReturns(s, "mongoose-1", "pup-1");
  s = breaks(s, "mongoose-2", 1);
  const view = getPublicView(s, "spectator");
  expect(Object.values(view.run!.kgBreakerUsedOnIceIds!)).toEqual([
    shownRefs(s).ice,
  ]);
});

// Panchatantra: the subtype is for the ice as the object it was (CR 1.12.2).
it("Panchatantra's record of an ice as a new object leaves out what it gained before", () => {
  let s = encounter("pup", "mongoose");
  const gain = (subtype: string): void => {
    const done = evalEffect(
      { state: s, sourceId: "mongoose-1" },
      {
        op: "do",
        action: { kind: "panchatantra_apply_subtype", iceId: "pup-1", subtype },
      },
    );
    expect(done.ok).toBe(true);
  };
  gain("tracer");
  gain("ap");
  expect(s.run!.kgEncounterBonusSubtypes, "control: the same object").toEqual({
    "pup-1": ["tracer", "ap"],
  });
  s = leavesAndReturns(s, "pup-1");
  gain("barrier");
  for (const viewer of ["runner", "spectator"] as const) {
    expect(
      Object.values(getPublicView(s, viewer).run!.kgEncounterBonusSubtypes!),
      viewer,
    ).toEqual([["barrier"]]);
  }
});
