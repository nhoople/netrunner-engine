/**
 * Kraken: the Runner chooses the server, and the Corp, not the Runner,
 * chooses which piece of ice protecting it is trashed. Expected values come
 * from the printed text and the Comprehensive Rules (v26.03) alone.
 *
 * - Kraken: "Play only if you stole an agenda this turn. Choose a server.
 *   The Corp trashes 1 piece of ice protecting that server."
 * - CR 1.14.5: "If a player is specified to perform all or part of an
 *   effect, the specified player carries out that part of the effect and
 *   makes any choices required instead."
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction."
 * - CR 1.19.1: "Trashing is the act of moving an object to its owner's
 *   discard pile."
 *
 * Set up by legal actions: the Corp installs Enigma then Ice Wall protecting
 * Server 1 (Ice Wall outermost) and an Ice Wall protecting HQ; the Runner
 * runs Server 1 and the Corp rezzes its Ice Wall on approach, ending the
 * run; on the next turns the Corp installs Hostile Takeover in a new remote
 * and the Runner steals it, then plays Kraken.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

const ENIGMA = "enigma-1";
const OUTER_ICE_WALL = "ice-wall-1";
const HQ_ICE_WALL = "ice-wall-2";
const AGENDA = "hostile-takeover-1";
const KRAKEN = "kraken-1";

/** The Runner's action right after stealing Hostile Takeover, Kraken in the grip. */
function afterTheSteal(): { s: GameState; server1: ServerId } {
  let s = newGame({
    hq: ["enigma", "ice-wall", "ice-wall", "hostile-takeover"],
    grip: ["kraken"],
  });
  s = corpInstall(s, ENIGMA, "new");
  const server1 = serverOf(s, ENIGMA);
  s = corpInstall(s, OUTER_ICE_WALL, { ice: server1 });
  s = corpInstall(s, HQ_ICE_WALL, { ice: "hq" });
  s = endTurn(s);
  // The Corp rezzes the outer Ice Wall as the Runner approaches it; its
  // subroutine ends the run.
  s = startRun(s, server1, "encounter_ice", 0, { rez: [OUTER_ICE_WALL] });
  s = passRun(s);
  s = toCorpAction(s);
  s = corpInstall(s, AGENDA, "new");
  const server2 = serverOf(s, AGENDA);
  s = toRunnerAction(s);
  s = act(s, { type: "basic_run", serverId: server2 });
  s = passRun(s);
  expect(s.runner.scoreArea).toEqual([AGENDA]);
  expect(s.servers[server1]!.ice).toEqual([OUTER_ICE_WALL, ENIGMA]);
  expect(s.cards[OUTER_ICE_WALL]!.rezzed).toBe(true);
  expect(s.cards[ENIGMA]!.rezzed).toBe(false);
  expect(s.servers.hq.ice).toEqual([HQ_ICE_WALL]);
  // Kraken's cost: the Runner's credits are set, not earned.
  s.runner.credits = 3;
  return { s, server1 };
}

const optionIds = (s: GameState) =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

describe("Kraken: the Corp chooses which ice protecting the chosen server to trash (card text, CR 1.14.5, 1.15.2b)", () => {
  it("on Server 1 the Corp, not the Runner, is offered exactly its Ice Wall and Enigma; choosing Enigma trashes it to Archives and the Ice Wall stays", () => {
    const start = afterTheSteal();
    let s = start.s;
    const { server1 } = start;
    s = play(s, KRAKEN);
    expect(s.pendingChoice?.chooser, "the Runner chooses the server").toBe(
      "runner",
    );
    s = act(s, {
      type: "choose_option",
      optionId: `kraken-server:${server1}`,
    });
    expect(s.pendingChoice?.chooser, "the Corp chooses the ice").toBe("corp");
    const offered = s.pendingChoice!.options.map((o) => o.label).join(" | ");
    const ids = optionIds(s);
    expect(ids, offered).toHaveLength(2);
    const enigmaOption = ids.find((id) => id.includes(ENIGMA));
    const iceWallOption = ids.find((id) => id.includes(OUTER_ICE_WALL));
    expect(enigmaOption, offered).toBeDefined();
    expect(iceWallOption, offered).toBeDefined();
    expect(ids.join(" ")).not.toContain(HQ_ICE_WALL);

    s = act(s, { type: "choose_option", optionId: enigmaOption! });
    expect(s.pendingChoice).toBeNull();
    expect(s.cards[ENIGMA]!.zone).toBe("corp:archives");
    expect(s.corp.discardPile).toContain(ENIGMA);
    expect(s.servers[server1]!.ice).toEqual([OUTER_ICE_WALL]);
    expect(s.cards[OUTER_ICE_WALL]!.rezzed).toBe(true);
    expect(s.servers.hq.ice).toEqual([HQ_ICE_WALL]);
    expect(s.runner.credits).toBe(0);
    expect(s.cards[KRAKEN]!.zone).toBe("runner:heap");
  });

  it("control: on HQ its single Ice Wall is trashed with no choice offered, and Server 1's ice stays", () => {
    const start = afterTheSteal();
    let s = start.s;
    const { server1 } = start;
    s = play(s, KRAKEN);
    s = act(s, { type: "choose_option", optionId: "kraken-server:hq" });
    expect(s.pendingChoice).toBeNull();
    expect(s.cards[HQ_ICE_WALL]!.zone).toBe("corp:archives");
    expect(s.servers.hq.ice).toEqual([]);
    expect(s.servers[server1]!.ice).toEqual([OUTER_ICE_WALL, ENIGMA]);
  });
});
