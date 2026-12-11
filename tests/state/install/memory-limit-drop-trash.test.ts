/**
 * The Runner's memory limit falling below the programs already installed,
 * other than by installing a program (CR 3.9.3c, 10.3.1e), and the console
 * limit (CR 3.8.5b, 10.3.1d). Expected values come from the rules and the
 * printed text only:
 *
 * - CR 3.9.3c: "If the Runner's memory limit decreases below the total
 *   memory cost of installed programs ... the Runner must trash one or more
 *   installed programs such that the total memory cost of the remaining
 *   programs does not exceed their memory limit. This occurs during the next
 *   checkpoint after the memory limit is exceeded."
 * - CR 10.3.1e: an appropriate set is one no object can be removed from
 *   while leaving the rest legal; "If there are multiple distinct appropriate
 *   sets, and one player controls all the objects in each of those sets,
 *   that player chooses which set to trash." Its Bad Times example: the
 *   Runner "cannot trash any 0[mu] programs".
 * - CR 3.8.5b: "If a player ever controls more than one installed console,
 *   all but the most recently active console are trashed."
 * - Bad Times: "Play only if the Runner is tagged. The Runner's memory limit
 *   is reduced by 2 until the end of the turn."
 * - Desperado: "+1[mu] ... Limit 1 console per player." Dinosaurus and
 *   Desperado are consoles; Akamatsu Mem Chip is a chip ("+1[mu]").
 *
 * The Runner's memory limit is 4 (CR 3.9.2; The Catalyst prints no change).
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  play,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

const zoneOf = (s: GameState, id: string) => s.cards[id]?.zone;

/** The ids of `cards` that an option of the open choice names. */
function named(optionId: string, cards: readonly string[]): string[] {
  return cards.filter((id) => optionId.includes(id));
}

/** Install each card in turn at the Runner's action. */
function installAll(s: GameState, ids: readonly string[]): GameState {
  for (const id of ids) s = runnerInstall(toRunnerAction(s), id);
  return toRunnerAction(s);
}

const ONE_MU = ["corroder-1", "datasucker-1", "mimic-1", "gordian-blade-1"];

/**
 * The Runner installs `programs` on turn 1, then the Corp plays Bad Times
 * on turn 2 with the Runner tagged.
 */
function badTimesWith(grip: readonly string[], programs: readonly string[]) {
  let s = newGame({ hq: ["bad-times"], grip });
  s = toRunnerAction(s);
  // Credits and clicks to install the programs: how they got there is not
  // what the test is about.
  s.runner.credits = 30;
  s.runner.clicks = programs.length;
  s = installAll(s, programs);
  s = toCorpAction(endTurn(s));
  // Bad Times needs the Runner tagged; how the tag came is not under test.
  s.runner.tags = 1;
  s.corp.credits = 10;
  return play(s, "bad-times-1");
}

describe("Bad Times lowers the memory limit below the installed programs (CR 3.9.3c, 10.3.1e)", () => {
  it("the Runner, not the active Corp, chooses which programs to trash, and only sets of exactly 2[mu] of 1[mu] programs are offered, never the 0[mu] program (CR 10.3.1e)", () => {
    const s = badTimesWith(
      ["corroder", "datasucker", "mimic", "gordian-blade", "dhegdheer"],
      [...ONE_MU, "dhegdheer-1"],
    );
    const choice = s.pendingChoice;
    expect(choice, "a choice of programs to trash is open").toBeTruthy();
    expect(choice!.chooser).toBe("runner");
    const sets = choice!.options.map((o) =>
      named(o.id, [...ONE_MU, "dhegdheer-1"]).sort(),
    );
    // Every pair of the four 1[mu] programs, and nothing else.
    const pairs: string[][] = [];
    for (let i = 0; i < ONE_MU.length; i++) {
      for (let j = i + 1; j < ONE_MU.length; j++) {
        pairs.push([ONE_MU[i]!, ONE_MU[j]!].sort());
      }
    }
    expect(sets.map((x) => x.join(",")).sort()).toEqual(
      pairs.map((x) => x.join(",")).sort(),
    );
  });

  it("the programs the Runner chooses go to the heap and the rest stay installed (CR 3.9.3c)", () => {
    let s = badTimesWith(
      ["corroder", "datasucker", "mimic", "gordian-blade", "dhegdheer"],
      [...ONE_MU, "dhegdheer-1"],
    );
    const chosen = ["mimic-1", "gordian-blade-1"];
    const option = s.pendingChoice?.options.find(
      (o) =>
        named(o.id, ONE_MU).sort().join(",") === [...chosen].sort().join(","),
    );
    expect(option, "the Mimic and Gordian Blade set is offered").toBeTruthy();
    s = act(s, { type: "choose_option", optionId: option!.id });
    expect(zoneOf(s, "mimic-1")).toBe("runner:heap");
    expect(zoneOf(s, "gordian-blade-1")).toBe("runner:heap");
    expect(zoneOf(s, "corroder-1")).toBe("runner:installed");
    expect(zoneOf(s, "datasucker-1")).toBe("runner:installed");
    expect(zoneOf(s, "dhegdheer-1")).toBe("runner:installed");
  });

  it("control: programs that still fit under the lowered limit are all kept (CR 3.9.3c)", () => {
    const s = badTimesWith(
      ["corroder", "datasucker"],
      ["corroder-1", "datasucker-1"],
    );
    expect(s.pendingChoice).toBeNull();
    expect(zoneOf(s, "corroder-1")).toBe("runner:installed");
    expect(zoneOf(s, "datasucker-1")).toBe("runner:installed");
  });
});

describe("Limit 1 console per player (CR 3.8.5b, 10.3.1d)", () => {
  function withDesperadoThen(second: string) {
    let s = newGame({ grip: ["desperado", second] });
    s = toRunnerAction(s);
    // Credits to install both: not what the test is about.
    s.runner.credits = 30;
    return installAll(s, ["desperado-1", `${second}-1`]);
  }

  it("installing a second console trashes the console installed earlier and keeps the new one (CR 3.8.5b)", () => {
    const s = withDesperadoThen("dinosaurus");
    expect(zoneOf(s, "desperado-1")).toBe("runner:heap");
    expect(zoneOf(s, "dinosaurus-1")).toBe("runner:installed");
  });

  it("control: installing hardware that is not a console keeps the console (CR 3.8.5c)", () => {
    const s = withDesperadoThen("akamatsu-mem-chip");
    expect(zoneOf(s, "desperado-1")).toBe("runner:installed");
    expect(zoneOf(s, "akamatsu-mem-chip-1")).toBe("runner:installed");
  });
});

describe("A console trashed for the console limit takes its +1[mu] with it (CR 3.8.5b, 3.9.3c, 10.3.1e)", () => {
  const PROGRAMS = [
    "corroder-1",
    "datasucker-1",
    "mimic-1",
    "self-modifying-code-1",
  ];

  function fullRigThenSecondConsole() {
    let s = newGame({
      grip: [
        "desperado",
        "corroder",
        "datasucker",
        "mimic",
        "self-modifying-code",
        "dinosaurus",
      ],
    });
    s = toRunnerAction(s);
    // Credits and clicks for six installs: not what the test is about.
    s.runner.credits = 30;
    s.runner.clicks = 6;
    // Desperado's +1[mu] makes the limit 5: 1 + 1 + 1 + 2 fits.
    s = installAll(s, ["desperado-1", ...PROGRAMS]);
    for (const id of PROGRAMS) {
      expect(zoneOf(s, id), `${id} fits under 5[mu]`).toBe("runner:installed");
    }
    return act(s, {
      type: "basic_install",
      cardId: "dinosaurus-1",
      destination: { kind: "installed" },
    });
  }

  it("the Runner chooses one program with a memory cost to trash (CR 10.3.1e)", () => {
    const s = fullRigThenSecondConsole();
    expect(zoneOf(s, "desperado-1")).toBe("runner:heap");
    const choice = s.pendingChoice;
    expect(choice, "a choice of programs to trash is open").toBeTruthy();
    expect(choice!.chooser).toBe("runner");
    // 5[mu] of programs over a 4[mu] limit: any one program is a minimal set.
    expect(
      choice!.options.map((o) => named(o.id, PROGRAMS).join(",")).sort(),
    ).toEqual([...PROGRAMS].sort());
  });

  it("the program chosen is trashed and the rest stay installed (CR 3.9.3c)", () => {
    let s = fullRigThenSecondConsole();
    const option = s.pendingChoice?.options.find(
      (o) => named(o.id, PROGRAMS).join(",") === "self-modifying-code-1",
    );
    expect(option, "Self-modifying Code alone is offered").toBeTruthy();
    s = act(s, { type: "choose_option", optionId: option!.id });
    expect(zoneOf(s, "self-modifying-code-1")).toBe("runner:heap");
    for (const id of ["corroder-1", "datasucker-1", "mimic-1"]) {
      expect(zoneOf(s, id), id).toBe("runner:installed");
    }
    expect(zoneOf(s, "dinosaurus-1")).toBe("runner:installed");
    expect(
      legalActions(s).some((a) => a.type === "choose_option"),
      "no further trash is asked for",
    ).toBe(false);
  });
});
