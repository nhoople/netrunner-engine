/**
 * A list of cards in the run can hold one card's id twice: once for the card
 * before it left play and once for the new object it came back as
 * (CR 1.12.1). What reads the list acts on that card once. The second entry
 * is written here by hand, so that each reader is checked alone.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { offerDelayedRunEndOrder } from "../../../src/timing/graph/stepHelpers.js";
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
import { pick } from "../../rulings/rulings-helpers.js";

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

const breaks = (s: GameState, breakerId: string, subIndex = 0): GameState =>
  act(s, { type: "break_subroutine", breakerId, subIndex });

describe("a run list that holds one card twice counts it once (CR 1.12.1)", () => {
  // Tycoon: "Whenever an encounter ends, if you used this program to break a
  // subroutine during that encounter, the Corp gains 2[credit]."
  it("Tycoon gives the Corp 2 credits, once", () => {
    let s = breaks(encounter("ice-wall", "tycoon"), "tycoon-1");
    const list = s.run!.encounter!.breakersThatBrokeThisEncounter!;
    expect(list).toEqual(["tycoon-1"]);
    list.push("tycoon-1");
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
    s = breaks(s, "corroder-1");
    s.run!.breakersThatBroke!.push("corroder-1");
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
    s.run!.iceRezzedThisRunIds!.push("pup-1");
    s = walk(s, (x) => !x.run || x.pendingChoice?.sourceId === "run-amok-1", {
      answer: () => "unless-pay",
    });
    expect(s.pendingChoice?.sourceId).not.toBe("run-amok-1");
    expect(s.corp.discardPile).toContain("pup-1");
  });

  // Mayfly: "Break 1 subroutine. When this run ends, trash this program."
  it("the order of Compile's and Mayfly's run-end abilities names Mayfly once (CR 9.1.4)", () => {
    const s = breaks(encounter("ice-wall", "mayfly"), "mayfly-1");
    const run = s.run!;
    expect(run.breakersThatBroke).toEqual(["mayfly-1"]);
    run.breakersThatBroke!.push("mayfly-1");
    run.winCompileInstalledProgramId = "mayfly-1";
    run.onRunEndEffect = {
      op: "do",
      action: { kind: "win_compile_bottom_of_stack" },
    };
    expect(offerDelayedRunEndOrder(s)).toBe(true);
    expect(s.pendingChoice?.options.map((o) => o.label)).toContain(
      "Resolve Mayfly first",
    );
  });
});

// Mongoose: "You cannot use this program to break subroutines on more than one
// ice per run." The run records the ice for it.
it("Mongoose breaking the same ice again shows the seats both cards again (CR 1.12.1)", () => {
  const s = breaks(encounter("pup", "mongoose"), "mongoose-1");
  expect(s.run!.kgBreakerUsedOnIceIds).toEqual({ "mongoose-1": "pup-1" });
  const shown = (x: GameState): string[] =>
    Object.entries(
      getPublicView(x, "spectator").run!.kgBreakerUsedOnIceIds ?? {},
    ).flat();
  const both = shown(s);
  expect(both).toHaveLength(2);
  s.run!.earlierObjectNames = (
    [
      ["kgBreakerUsedOnIceIds{}", "mongoose-1"],
      ["kgBreakerUsedOnIceIds.*", "pup-1"],
    ] as const
  ).map(([place, cardId]) => ({
    place,
    cardId,
    count: 1,
    lost: { corp: 1, runner: 1, spectator: 1 },
  }));
  expect(shown(s), "control: hidden").not.toEqual(both);
  expect(shown(breaks(s, "mongoose-1", 1))).toEqual(both);
});

// CR 1.12.1, 10.2.2b: Mongoose B broke the ice before it went back to HQ and
// Mongoose A breaks it since. A's second break names it for A alone.
it("a Mongoose breaking the same ice again does not show the ice another Mongoose broke", () => {
  let s = encounter("pup", "mongoose", 2);
  s = breaks(s, "mongoose-1");
  const used = { "mongoose-2": "pup-1", "mongoose-1": "pup-1" };
  // A broke it as the new object, then as the earlier one.
  for (const lost of [1, 2]) {
    s.run!.kgBreakerUsedOnIceIds = { ...used };
    s.run!.earlierObjectNames = [
      {
        place: "kgBreakerUsedOnIceIds.*",
        cardId: "pup-1",
        count: lost,
        lost: { runner: lost, spectator: lost },
      },
    ];
    const after = breaks(s, "mongoose-1", 1);
    for (const viewer of ["runner", "spectator"] as const) {
      const view = getPublicView(after, viewer);
      const pairs = view.run!.kgBreakerUsedOnIceIds!;
      const [a] = (viewer === "runner" ? view.self : view.opponent).installed;
      const { [a!]: byA, ...others } = pairs;
      expect(byA, `${viewer}, ${lost} hidden`).toMatch(/^obj/);
      expect(Object.values(others), `${viewer}, ${lost} hidden`).toEqual([
        null,
      ]);
    }
  }
});

// Mongoose A broke the ice, then both became new objects, and Mongoose B
// breaks it now: a spectator who lost track of both watched B's break.
it("a hidden Mongoose does not hide the ice another Mongoose broke since (CR 10.2.3b)", () => {
  const s = encounter("pup", "mongoose", 2);
  s.run!.kgBreakerUsedOnIceIds = { "mongoose-1": "pup-1" };
  s.run!.earlierObjectNames = (
    [
      ["kgBreakerUsedOnIceIds{}", "mongoose-1"],
      ["kgBreakerUsedOnIceIds.*", "pup-1"],
    ] as const
  ).map(([place, cardId]) => ({
    place,
    cardId,
    count: 1,
    lost: { spectator: 1 },
  }));
  const view = getPublicView(breaks(s, "mongoose-2"), "spectator");
  expect(Object.values(view.run!.kgBreakerUsedOnIceIds!)).toEqual([
    expect.stringMatching(/^obj/),
  ]);
});

// Panchatantra: the subtype is for the ice as the object it was (CR 1.12.2).
it("Panchatantra's record of an ice as a new object leaves out what it gained before", () => {
  const s = encounter("pup", "mongoose");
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
  s.run!.earlierObjectNames = [
    {
      place: "kgEncounterBonusSubtypes{}",
      cardId: "pup-1",
      count: 1,
      lost: { runner: 1, spectator: 1 },
    },
  ];
  gain("barrier");
  for (const viewer of ["runner", "spectator"] as const) {
    expect(
      Object.values(getPublicView(s, viewer).run!.kgEncounterBonusSubtypes!),
      viewer,
    ).toEqual([["barrier"]]);
  }
});
