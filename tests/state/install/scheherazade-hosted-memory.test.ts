/**
 * A program hosted on Scheherazade still uses memory (CR 3.9.3, 1.13.6a,
 * 8.5.6c).
 *
 * Written from the rules and the printed text alone (TL-backfill-sample,
 * behavior 17). Scheherazade: "Scheherazade can host any number of
 * programs. Whenever you install a program on Scheherazade, gain 1[credit]."
 * It says nothing about memory, so a program installed on it is an
 * installed program like any other: CR 3.9.3 "A program's memory cost is
 * the number of memory units that program requires while it is installed",
 * and CR 8.5.6c "When installing a program, the Runner may first trash any
 * number of programs already installed. They must do so if installing the
 * new program would exceed their memory limit."
 *
 * Printed memory costs used below: Scheherazade 0, Keyhole 2, Sneakdoor
 * Beta 2, Datasucker 1. The Runner's memory limit is 4 (no card changes it).
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { InstallDestination } from "../../../src/state/types/actions.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const SCHEHERAZADE = "scheherazade-1";
const KEYHOLE = "keyhole-1";
const SNEAKDOOR = "sneakdoor-beta-1";
const DATASUCKER = "datasucker-1";

/** Printed memory costs (MU) of the programs in these tests. */
const PRINTED_MU: Record<string, number> = {
  [SCHEHERAZADE]: 0,
  [KEYHOLE]: 2,
  [SNEAKDOOR]: 2,
  [DATASUCKER]: 1,
};
const MEMORY_LIMIT = 4;

const ON_SCHEHERAZADE: InstallDestination = {
  kind: "host_card",
  hostId: SCHEHERAZADE,
};
const IN_RIG: InstallDestination = { kind: "installed" };

/** The Runner's installed cards, as the Runner's seat sees them. */
function installed(s: GameState): string[] {
  return engineIdView(s, "runner").self.installed;
}

/** The Runner's heap, as the Runner's seat sees it. */
function heap(s: GameState): string[] {
  return engineIdView(s, "runner").self.discardPile;
}

/** Memory units the installed programs use, from their printed memory costs. */
function memoryInUse(s: GameState): number {
  return installed(s).reduce((sum, id) => sum + (PRINTED_MU[id] ?? 0), 0);
}

/**
 * At the Runner's first action, install Scheherazade, then Keyhole (onto
 * Scheherazade when `keyholeOn` says so, else in the rig), then, when
 * `sneakdoor` is set, Sneakdoor Beta in the rig, each with the basic install
 * action. The Runner has one click left after three installs.
 */
function board(keyholeOn: InstallDestination, sneakdoor: boolean): GameState {
  let s = newGame({
    grip: ["scheherazade", "keyhole", "sneakdoor-beta", "datasucker"],
  });
  s = toRunnerAction(endTurn(s));
  // Credits for the installs (4 + 4 + 1); how they were gained is not what
  // this test is about.
  s.runner.credits = 20;
  s = toRunnerAction(runnerInstall(s, SCHEHERAZADE));
  s = toRunnerAction(
    act(s, { type: "basic_install", cardId: KEYHOLE, destination: keyholeOn }),
  );
  if (sneakdoor) s = toRunnerAction(runnerInstall(s, SNEAKDOOR));
  return s;
}

/** The Runner's choice to trash `cardId` before the install, if offered. */
function trashOption(s: GameState, cardId: string): string | undefined {
  return legalActions(s)
    .map((a) => (a.type === "choose_option" ? a.optionId : undefined))
    .find((id) => id !== undefined && id.endsWith(`:${cardId}`));
}

/**
 * Install Datasucker to `to` with the basic install action. Returns the
 * state right after the action, before any program is trashed.
 */
function installDatasucker(s: GameState, to: InstallDestination): GameState {
  return act(s, { type: "basic_install", cardId: DATASUCKER, destination: to });
}

/** Trash `cardId` for the install in progress and finish choosing. */
function makeRoom(s: GameState, cardId: string): GameState {
  const option = trashOption(s, cardId);
  expect(option, `the Runner may trash ${cardId} to make room`).toBeDefined();
  s = act(s, { type: "choose_option", optionId: option! });
  const done = legalActions(s).find(
    (a) => a.type === "choose_option" && a.optionId.endsWith("done"),
  );
  return done ? act(s, done) : s;
}

describe("A program hosted on Scheherazade uses memory units (CR 3.9.3, 8.5.6c)", () => {
  it("Keyhole on Scheherazade counts against memory: installing Datasucker in the rig with 4 MU in use needs a program trashed (CR 3.9.3, 8.5.6c)", () => {
    let s = board(ON_SCHEHERAZADE, true);
    expect(memoryInUse(s)).toBe(MEMORY_LIMIT);

    s = installDatasucker(s, IN_RIG);
    // Datasucker is not installed over the limit beside Keyhole and Sneakdoor.
    expect(installed(s)).not.toContain(DATASUCKER);
    expect(memoryInUse(s)).toBeLessThanOrEqual(MEMORY_LIMIT);

    s = makeRoom(s, KEYHOLE);
    expect(heap(s)).toContain(KEYHOLE);
    expect(installed(s)).toContain(DATASUCKER);
    expect(memoryInUse(s)).toBeLessThanOrEqual(MEMORY_LIMIT);
  });

  it("with no free memory, installing Datasucker onto Scheherazade needs a program trashed (CR 3.9.3, 1.13.6a, 8.5.6c)", () => {
    let s = board(IN_RIG, true);
    expect(memoryInUse(s)).toBe(MEMORY_LIMIT);

    s = installDatasucker(s, ON_SCHEHERAZADE);
    expect(installed(s)).not.toContain(DATASUCKER);
    expect(memoryInUse(s)).toBeLessThanOrEqual(MEMORY_LIMIT);

    s = makeRoom(s, SNEAKDOOR);
    expect(heap(s)).toContain(SNEAKDOOR);
    expect(installed(s)).toContain(DATASUCKER);
    expect(s.cards[DATASUCKER]!.hostId).toBe(SCHEHERAZADE);
    expect(memoryInUse(s)).toBeLessThanOrEqual(MEMORY_LIMIT);
  });

  it("control: with 2 MU free, Datasucker installs onto Scheherazade with no program trashed, and the Runner gains 1 credit (CR 1.13.6a)", () => {
    let s = board(ON_SCHEHERAZADE, false);
    expect(memoryInUse(s)).toBe(2);
    const credits = s.runner.credits;

    s = installDatasucker(s, ON_SCHEHERAZADE);
    expect(installed(s)).toContain(DATASUCKER);
    expect(s.cards[DATASUCKER]!.hostId).toBe(SCHEHERAZADE);
    expect(heap(s)).toEqual([]);
    expect(memoryInUse(s)).toBe(3);
    // Install cost 1, and Scheherazade's "gain 1[credit]".
    expect(s.runner.credits).toBe(credits - 1 + 1);
  });
});
