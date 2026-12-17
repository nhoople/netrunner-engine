/**
 * En Passant: only an unrezzed piece of ice the Runner passed may be
 * chosen, written from the CR and the printed text alone.
 *
 * En Passant: "Play only if you made a successful run this turn. Trash 1
 * unrezzed piece of ice you passed during your last run."
 *
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction. A target is valid for an
 *   instruction if it meets any specified requirements of that
 *   instruction." Rezzed ice does not meet "unrezzed".
 * - CR 1.19.1: "Trashing is the act of moving an object to its owner's
 *   discard pile." Trashed Corp ice goes to Archives.
 */
import { describe, expect, it } from "vitest";
import type { GameState, ServerId } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** The card an option of the open choice names, if any. */
function cardOf(s: GameState, optionId: string): string | undefined {
  return Object.keys(s.cards).find(
    (id) => optionId === id || optionId.endsWith(`:${id}`),
  );
}

function offeredCards(s: GameState): string[] {
  return (s.pendingChoice?.options ?? [])
    .map((o) => cardOf(s, o.id))
    .filter((id): id is string => id !== undefined);
}

/**
 * Corp turn 1: the ice of Server 1 from the innermost out, each installed
 * outermost (CR 8.5.13). Runner turn 1: the Runner installs Corroder, runs
 * Server 1, the Corp rezzes the innermost Ice Wall on approach, the Runner
 * breaks its subroutine with Corroder and the run succeeds.
 */
function afterRun(outer: readonly string[]): {
  s: GameState;
  server: ServerId;
} {
  let s = newGame({
    hq: ["ice-wall", ...outer],
    grip: ["corroder", "en-passant"],
  });
  s = corpInstall(s, "ice-wall-1", "new");
  const server = serverOf(s, "ice-wall-1");
  for (const defId of [...outer].reverse()) {
    const id = defId === "ice-wall" ? "ice-wall-2" : `${defId}-1`;
    s = corpInstall(s, id, { ice: server });
  }
  s = endTurn(s);
  s = runnerInstall(s, "corroder-1");
  const inner = s.servers[server]!.ice.length - 1;
  s = startRun(s, server, "encounter_ice", inner, { rez: ["ice-wall-1"] });
  expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
  s = act(s, {
    type: "break_subroutine",
    breakerId: "corroder-1",
    subIndex: 0,
  });
  s = passRun(s);
  expect(s.run).toBeNull();
  return { s, server };
}

describe("En Passant trashes only an unrezzed piece of ice the Runner passed (CR 1.15.2b)", () => {
  it("offers exactly the two unrezzed passed ice, never the rezzed one, and trashes the one picked (CR 1.15.2b, 1.19.1)", () => {
    const { s: ready, server } = afterRun(["ice-wall", "enigma"]);
    // Outermost first: unrezzed Ice Wall, unrezzed Enigma, rezzed Ice Wall.
    expect(ready.servers[server]!.ice).toEqual([
      "ice-wall-2",
      "enigma-1",
      "ice-wall-1",
    ]);
    expect(ready.cards["ice-wall-2"]?.rezzed).toBe(false);
    expect(ready.cards["enigma-1"]?.rezzed).toBe(false);

    const before = snapshot(ready);
    let s = play(ready, "en-passant-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(offeredCards(s))).toEqual(
      anyOrder(["ice-wall-2", "enigma-1"]),
    );
    expect(s.pendingChoice?.options).toHaveLength(2);

    const enigma = s.pendingChoice!.options.find(
      (o) => cardOf(s, o.id) === "enigma-1",
    )!;
    s = act(s, { type: "choose_option", optionId: enigma.id });
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["enigma-1"]?.zone).toBe("corp:archives");
    expect(s.corp.discardPile).toEqual(["enigma-1"]);
    expect(s.servers[server]!.ice).toEqual(["ice-wall-2", "ice-wall-1"]);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
    expect(s.runner.discardPile).toEqual(["en-passant-1"]);
    // En Passant costs 0 and a click.
    expect(s.runner.credits).toBe(before.runner.credits);
    expectStateDelta(before, s, { "runner.clicks": -1 });
  });

  it("control: with one unrezzed passed ice, that ice is trashed and the rezzed one stays (CR 1.15.2b)", () => {
    const { s: ready, server } = afterRun(["ice-wall"]);
    expect(ready.servers[server]!.ice).toEqual(["ice-wall-2", "ice-wall-1"]);
    let s = play(ready, "en-passant-1");
    if (s.pendingChoice) {
      // Only one valid target: at most a choice of that one.
      expect(offeredCards(s)).toEqual(["ice-wall-2"]);
      expect(s.pendingChoice.options).toHaveLength(1);
      s = act(s, {
        type: "choose_option",
        optionId: s.pendingChoice.options[0]!.id,
      });
    }
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.discardPile).toEqual(["ice-wall-2"]);
    expect(s.servers[server]!.ice).toEqual(["ice-wall-1"]);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
  });
});
