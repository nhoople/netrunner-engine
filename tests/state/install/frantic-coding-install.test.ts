/**
 * Frantic Coding: "Look at the top 10 cards of your stack. If any of those
 * cards are programs, you may install one of them, lowering the install
 * cost by 5. Trash the rest of those cards."
 *
 * The install goes through the install procedure (CR 8.5.16): a program
 * over the Runner's free memory makes the Runner trash installed programs
 * first (8.5.16c, 8.5.6c, 3.9.3b), its install cost is paid lowered by 5
 * (8.5.16d, 1.16.4b), and its own "when you install" ability triggers
 * (8.5.16f). A program that cannot be installed, such as Egret ("Install
 * only on a rezzed piece of ice.") with no rezzed ice, is not offered
 * (CR 1.13.6c). The other cards go to the heap; declining sends all 10.
 *
 * Leviathan: program, install cost 6, 1 MU. Cerberus "Rex" H2: program,
 * install cost 3, 1 MU, "When you install this program, place 4 power
 * counters on it." Two Magnum Opus (2 MU each) fill the Runner's 4 MU.
 *
 * Written from the rules and printed text alone (TL-backfill-3).
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** The open choice's option ids. */
function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/** Whether an option of the open choice names `cardId`. */
function offers(s: GameState, cardId: string): boolean {
  return optionIds(s).some(
    (o) => o === cardId || o.endsWith(`:${cardId}`) || o.endsWith(`-${cardId}`),
  );
}

/** Choose the option of the open choice that names `cardId`. */
function choose(s: GameState, cardId: string): GameState {
  const id = optionIds(s).find(
    (o) => o === cardId || o.endsWith(`:${cardId}`) || o.endsWith(`-${cardId}`),
  );
  if (!id) {
    throw new Error(
      `no option names ${cardId} at ${s.timingKey}: ${optionIds(s).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: id });
}

/** The installed programs the open choice offers to trash. */
function offeredToTrash(s: GameState): string[] {
  return s.runner.installed.filter((id) => offers(s, id));
}

/** Stop choosing cards to trash, when the choice offers to stop. */
function trashNoMore(s: GameState): GameState {
  const done = optionIds(s).find((o) => o.endsWith("done"));
  return done ? act(s, { type: "choose_option", optionId: done }) : s;
}

/** The top 10 of the stack: `program` first, then 9 others. */
function topTen(program: string): string[] {
  return [program, "corroder", ...Array<string>(8).fill("sure-gamble")];
}

/** The 9 other cards' ids, as dealt by `topTen`. */
const NINE_OTHERS = [
  "corroder-1",
  ...Array.from({ length: 8 }, (_, i) => `sure-gamble-${i + 1}`),
];

/** At the Runner's action with `opus` Magnum Opus installed, Frantic Coding played. */
function playFrantic(program: string, opus: 0 | 1 | 2) {
  let s = newGame({
    grip: [...Array<string>(opus).fill("magnum-opus"), "frantic-coding"],
    stack: topTen(program),
  });
  s = toRunnerAction(s);
  // Credits for the installs; how they got there is not under test.
  s.runner.credits = 20;
  for (let i = 1; i <= opus; i++) s = runnerInstall(s, `magnum-opus-${i}`);
  const before = snapshot(s);
  s = play(s, "frantic-coding-1");
  return { before, s };
}

describe("Frantic Coding installs a program through the install procedure (CR 8.5.16)", () => {
  it("Frantic Coding installs Leviathan into a full rig once the Runner trashes a Magnum Opus, paying 6 lowered by 5, and the other 9 cards go to the heap (CR 8.5.16c, 8.5.16d, 8.5.6c)", () => {
    const { before, s: at } = playFrantic("leviathan", 2);
    let s = choose(at, "leviathan-1");
    // Over the limit, the Runner must trash: only installed programs, no way to stop.
    expect(offeredToTrash(s).sort()).toEqual([
      "magnum-opus-1",
      "magnum-opus-2",
    ]);
    expect(optionIds(s)).toHaveLength(2);
    s = trashNoMore(choose(s, "magnum-opus-1"));
    s = toRunnerAction(s);
    expect(s.runner.installed).toContain("leviathan-1");
    expect(s.runner.installed).toContain("magnum-opus-2");
    expect(s.runner.discardPile).toContain("magnum-opus-1");
    for (const id of NINE_OTHERS) expect(s.runner.discardPile).toContain(id);
    expect(s.runner.discardPile).not.toContain("leviathan-1");
    // Frantic Coding costs 3; Leviathan costs 6, lowered by 5.
    expectStateDelta(before, s, {
      "runner.credits": -4,
      "runner.clicks": -1,
    });
  });

  it("control: with room, Frantic Coding installs Leviathan and no Magnum Opus is trashed (CR 8.5.6c)", () => {
    const { s: at } = playFrantic("leviathan", 1);
    let s = choose(at, "leviathan-1");
    if (offeredToTrash(s).length > 0) {
      expect(optionIds(s).some((o) => o.endsWith("done"))).toBe(true);
    }
    s = toRunnerAction(trashNoMore(s));
    expect(s.runner.installed).toContain("leviathan-1");
    expect(s.runner.installed).toContain("magnum-opus-1");
  });

  it("Cerberus installed by Frantic Coding gets its 4 power counters (CR 8.5.16f)", () => {
    const { s: at } = playFrantic("cerberus-rex-h2", 0);
    let s = choose(at, "cerberus-rex-h2-1");
    s = toRunnerAction(trashNoMore(s));
    expect(s.runner.installed).toContain("cerberus-rex-h2-1");
    expect(s.cards["cerberus-rex-h2-1"]?.powerCounters).toBe(4);
  });

  it("when the Runner declines, all 10 cards go to the heap and nothing is installed (Frantic Coding: 'you may install ... Trash the rest')", () => {
    const { s: at } = playFrantic("cerberus-rex-h2", 0);
    const decline = optionIds(at).find((o) => !namesTopProgram(o));
    expect(decline).toBeDefined();
    let s = act(at, { type: "choose_option", optionId: decline! });
    s = toRunnerAction(s);
    expect(s.runner.installed).not.toContain("cerberus-rex-h2-1");
    expect(s.runner.discardPile).toContain("cerberus-rex-h2-1");
    for (const id of NINE_OTHERS) expect(s.runner.discardPile).toContain(id);
  });
});

/** Whether an option id names one of the programs in the top 10. */
function namesTopProgram(optionId: string): boolean {
  return ["cerberus-rex-h2-1", "corroder-1"].some(
    (id) => optionId === id || optionId.endsWith(`:${id}`),
  );
}

describe("Frantic Coding offers only programs that can be installed (CR 1.13.6c, 1.16.4b)", () => {
  function toFranticChoice(rezzed: boolean): GameState {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["frantic-coding"],
      stack: topTen("egret"),
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    if (rezzed) {
      s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      s = passRun(s);
      s = toRunnerAction(s);
    }
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(rezzed);
    return play(s, "frantic-coding-1");
  }

  it("with no rezzed ice, Frantic Coding does not offer Egret, but offers Corroder (CR 1.13.6c)", () => {
    const s = toFranticChoice(false);
    expect(offers(s, "corroder-1")).toBe(true);
    expect(offers(s, "egret-1")).toBe(false);
  });

  it("control: with Ice Wall rezzed, Frantic Coding offers Egret and installs it hosted on Ice Wall (CR 1.13.6c)", () => {
    let s = toFranticChoice(true);
    expect(offers(s, "egret-1")).toBe(true);
    s = choose(s, "egret-1");
    if (offers(s, "ice-wall-1")) s = choose(s, "ice-wall-1");
    s = toRunnerAction(s);
    expect(s.runner.installed).toContain("egret-1");
    const hq = engineIdView(s, "runner").servers.find((v) => v.id === "hq");
    expect(hq?.ice.flatMap((i) => i.hostedCards.map((c) => c.id))).toEqual([
      "egret-1",
    ]);
  });
});
