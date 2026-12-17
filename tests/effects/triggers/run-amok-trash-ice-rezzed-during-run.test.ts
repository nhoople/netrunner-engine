/**
 * Run Amok: when the run ends, the Runner trashes 1 piece of ice that was
 * rezzed during that run, of their choice; ice rezzed before the run is not
 * a valid target. Expected values come from the printed text and the
 * Comprehensive Rules (v26.03) alone.
 *
 * - Run Amok: "Make a run. When the run ends, trash 1 piece of ice that was
 *   rezzed during this run."
 * - CR 1.14.5: "Unless otherwise noted, the controller of an ability carries
 *   out its effects and makes any choices required."
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction."
 * - CR 1.19.1: "Trashing is the act of moving an object to its owner's
 *   discard pile."
 *
 * Set up by legal actions: the Corp installs Enigma, then Ice Wall, then a
 * second Ice Wall protecting Server 1 (outermost to innermost: Ice Wall,
 * Ice Wall, Enigma). The Runner installs Corroder and runs Server 1; the
 * Corp rezzes the outermost Ice Wall on approach and it ends the run. On
 * the Runner's next turn they play Run Amok on Server 1, break each Ice
 * Wall's subroutine with Corroder, and the Corp rezzes the ice the test
 * names as the Runner approaches it.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";

const ENIGMA = "enigma-1";
const MIDDLE_ICE_WALL = "ice-wall-1";
const OUTER_ICE_WALL = "ice-wall-2";
const CORRODER = "corroder-1";
const RUN_AMOK = "run-amok-1";

/** The Runner's action on their second turn, the outer Ice Wall rezzed. */
function board(): { s: GameState; server1: ServerId } {
  let s = newGame({
    hq: ["enigma", "ice-wall", "ice-wall"],
    grip: ["corroder", "run-amok"],
  });
  s = corpInstall(s, ENIGMA, "new");
  const server1 = serverOf(s, ENIGMA);
  s = corpInstall(s, MIDDLE_ICE_WALL, { ice: server1 });
  s = corpInstall(s, OUTER_ICE_WALL, { ice: server1 });
  s = endTurn(s);
  s = runnerInstall(s, CORRODER);
  s = startRun(s, server1, "encounter_ice", 0, { rez: [OUTER_ICE_WALL] });
  s = passRun(s);
  s = toRunnerAction(toCorpAction(s));
  expect(s.servers[server1]!.ice).toEqual([
    OUTER_ICE_WALL,
    MIDDLE_ICE_WALL,
    ENIGMA,
  ]);
  expect(s.cards[OUTER_ICE_WALL]!.rezzed).toBe(true);
  expect(s.cards[MIDDLE_ICE_WALL]!.rezzed).toBe(false);
  expect(s.cards[ENIGMA]!.rezzed).toBe(false);
  // Enough credits for Run Amok, the breaks and the rezzes: set, not earned.
  s.corp.credits = 10;
  s.runner.credits = 10;
  return { s, server1 };
}

/**
 * Play Run Amok on `server` and go through the run: the Corp rezzes the ice
 * in `rezzes` on approach, Corroder breaks each subroutine it can, every
 * other window is passed. Returns when a choice opens or the run is over.
 */
function runAmok(s: GameState, server: ServerId, rezzes: readonly string[]) {
  s = act(s, { type: "play_event", cardId: RUN_AMOK, serverId: server });
  for (let step = 0; step < 60 && s.run && !s.pendingChoice; step++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && rezzes.includes(a.cardId)) ??
      legal.find(
        (a) => a.type === "break_subroutine" && a.breakerId === CORRODER,
      ) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = act(s, next);
  }
  if (s.run && !s.pendingChoice) s = passRun(s);
  return s;
}

describe("Run Amok: the Runner trashes 1 piece of ice rezzed during the run (card text, CR 1.14.5, 1.15.2b)", () => {
  it("with the middle Ice Wall and Enigma rezzed during the run, the Runner is offered exactly those two, not the Ice Wall rezzed earlier; choosing Enigma trashes it", () => {
    const start = board();
    let s = start.s;
    const { server1 } = start;
    s = runAmok(s, server1, [MIDDLE_ICE_WALL, ENIGMA]);
    expect(s.run).toBeNull();
    expect(s.cards[MIDDLE_ICE_WALL]!.rezzed).toBe(true);
    expect(s.cards[ENIGMA]!.rezzed).toBe(true);
    expect(s.pendingChoice?.chooser).toBe("runner");
    const options = s.pendingChoice!.options;
    expect(anyOrder(options.map((o) => o.label))).toEqual(
      anyOrder(["Trash Ice Wall", "Trash Enigma"]),
    );
    const ids = options.map((o) => o.id);
    expect(ids.some((id) => id.includes(MIDDLE_ICE_WALL))).toBe(true);
    expect(ids.join(" ")).not.toContain(OUTER_ICE_WALL);
    s = act(s, {
      type: "choose_option",
      optionId: ids.find((id) => id.includes(ENIGMA))!,
    });
    expect(s.pendingChoice).toBeNull();
    expect(s.cards[ENIGMA]!.zone).toBe("corp:archives");
    expect(s.servers[server1]!.ice).toEqual([OUTER_ICE_WALL, MIDDLE_ICE_WALL]);
  });

  it("control: with only the middle Ice Wall rezzed during the run, it is trashed with no choice", () => {
    const start = board();
    let s = start.s;
    const { server1 } = start;
    s = runAmok(s, server1, [MIDDLE_ICE_WALL]);
    expect(s.run).toBeNull();
    expect(s.pendingChoice).toBeNull();
    expect(s.cards[MIDDLE_ICE_WALL]!.zone).toBe("corp:archives");
    expect(s.servers[server1]!.ice).toEqual([OUTER_ICE_WALL, ENIGMA]);
  });

  it("control: with no ice rezzed during the run, nothing is trashed", () => {
    const start = board();
    let s = start.s;
    const { server1 } = start;
    s = runAmok(s, server1, []);
    expect(s.run).toBeNull();
    expect(s.pendingChoice).toBeNull();
    expect(s.servers[server1]!.ice).toEqual([
      OUTER_ICE_WALL,
      MIDDLE_ICE_WALL,
      ENIGMA,
    ]);
    expect(s.corp.discardPile).toEqual([]);
  });
});
