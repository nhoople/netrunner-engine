/**
 * Kraken: the Runner chooses a server protected by ice, written from the
 * CR and the printed text alone.
 *
 * Kraken: "Play only if you stole an agenda this turn. Choose a server.
 * The Corp trashes 1 piece of ice protecting that server."
 *
 * - CR 1.14.5: the controller of an ability makes its choices unless a
 *   player is named. "Choose a server" names no player, so the Runner
 *   chooses; "The Corp trashes" names the Corp for the trash only.
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction. A target is valid for an
 *   instruction if it meets any specified requirements of that instruction
 *   or can otherwise be acted upon by that instruction." A server with no
 *   ice cannot be acted on by "trashes 1 piece of ice protecting that
 *   server".
 * - CR 1.15.2e: with not enough valid targets, the player chooses as many
 *   as possible; CR 1.2.4: the parts not possible to carry out are ignored.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

/** The server an option names, read from the end of its id. */
function serverNamed(optionId: string): string | undefined {
  return /(hq|rd|archives|remote[-\w]*)$/.exec(optionId)?.[1];
}

/** The ice protecting `server`, as the Corp sees it. */
function iceOn(s: GameState, server: ServerId): string[] {
  return (
    engineIdView(s, "corp")
      .servers.find((x) => x.id === server)
      ?.ice.map((i) => i.id) ?? []
  );
}

/**
 * Corp turn 1: Ice Wall protecting HQ, Enigma protecting R&D, Hostile
 * Takeover in a remote. Runner turn 1: the Runner steals Hostile Takeover
 * from the unprotected remote.
 */
function agendaStolen(withIce: boolean): GameState {
  let s = newGame({
    hq: withIce
      ? ["ice-wall", "enigma", "hostile-takeover"]
      : ["hostile-takeover"],
    grip: ["kraken"],
  });
  if (withIce) {
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
  }
  s = corpInstall(s, "hostile-takeover-1", "new");
  s = toRunnerAction(endTurn(s));
  s = act(s, {
    type: "basic_run",
    serverId: serverOf(s, "hostile-takeover-1"),
  });
  s = passRun(s);
  expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
  return s;
}

/** Play Kraken and choose `server`; a Corp choice of the one ice there, if asked, takes it. */
function krakenOn(ready: GameState, server: "hq" | "rd"): GameState {
  let s = play(ready, "kraken-1");
  const option = s.pendingChoice?.options.find(
    (o) => serverNamed(o.id) === server,
  );
  expect(option).toBeDefined();
  s = act(s, { type: "choose_option", optionId: option!.id });
  if (s.pendingChoice) {
    // "The Corp trashes 1 piece of ice": only the Corp may pick it.
    expect(s.pendingChoice.chooser).toBe("corp");
    expect(s.pendingChoice.options).toHaveLength(1);
    s = act(s, {
      type: "choose_option",
      optionId: s.pendingChoice.options[0]!.id,
    });
  }
  return s;
}

describe("Kraken: the Runner chooses a server protected by ice (CR 1.14.5, 1.15.2b)", () => {
  it("the Runner, not the Corp, chooses, and the servers offered are exactly HQ and R&D (CR 1.15.2b)", () => {
    const s = play(agendaStolen(true), "kraken-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    const named = (s.pendingChoice?.options ?? []).map((o) =>
      serverNamed(o.id),
    );
    expect(anyOrder(named as string[])).toEqual(anyOrder(["hq", "rd"]));
  });

  it("choosing R&D trashes Enigma and leaves Ice Wall protecting HQ (CR 1.15.2b)", () => {
    const s = krakenOn(agendaStolen(true), "rd");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.discardPile).toContain("enigma-1");
    expect(s.corp.discardPile).not.toContain("ice-wall-1");
    expect(iceOn(s, "rd")).toEqual([]);
    expect(iceOn(s, "hq")).toEqual(["ice-wall-1"]);
    expect(s.runner.discardPile).toContain("kraken-1");
  });

  it("choosing HQ trashes Ice Wall and leaves Enigma protecting R&D (CR 1.15.2b)", () => {
    const s = krakenOn(agendaStolen(true), "hq");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.discardPile).toContain("ice-wall-1");
    expect(s.corp.discardPile).not.toContain("enigma-1");
    expect(iceOn(s, "hq")).toEqual([]);
    expect(iceOn(s, "rd")).toEqual(["enigma-1"]);
    expect(s.runner.discardPile).toContain("kraken-1");
  });

  it("control: with no ice installed Kraken still plays, its cost is paid and nothing is trashed (CR 1.2.4, 1.15.2e)", () => {
    const ready = agendaStolen(false);
    const before = snapshot(ready);
    const s = play(ready, "kraken-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toContain("kraken-1");
    expect(s.corp.discardPile).toEqual(ready.corp.discardPile);
    expectStateDelta(before, s, {
      "runner.credits": -3,
      "runner.clicks": -1,
    });
  });
});
