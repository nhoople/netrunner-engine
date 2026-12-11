/**
 * Crick's subroutine installs from Archives as a normal Corp install
 * (CR 8.5). Expected values come from the rules and the printed text only:
 *
 * - Crick: "[subroutine] Install a card from Archives (paying its install
 *   cost)." No destination is named.
 * - CR 8.5.2a: the Corp may choose "an already existing server as the
 *   destination or announces that the card will create a new remote
 *   server." CR 4.6.6d: "All servers can have ice installed protecting
 *   them." CR 4.6.6e: assets and agendas cannot go in a central root.
 * - CR 8.5.6a: "If the card to be installed is an asset or agenda, the Corp
 *   must trash any other asset or agenda from that server." CR 8.5.6b: the
 *   Corp may first trash ice protecting that server; "Ice trashed in this
 *   way will not be counted when determining the install cost".
 * - CR 8.5.11a: "The install cost of a piece of ice is 1 credit for each
 *   piece of ice already installed protecting the destination server".
 * - CR 8.5.2: "Corp cards are installed facedown, unrezzed".
 * - CR 8.5.16e: a new remote server "is created" for the first card in it.
 *   Astrolabe: "Draw 1 card whenever the Corp creates a server."
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { must } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";

/** Take the open choice's option `optionId`, which must be offered. */
function choose(s: GameState, optionId: string): GameState {
  const ids = s.pendingChoice?.options.map((o) => o.id) ?? [];
  expect(ids, `option ${optionId} is offered`).toContain(optionId);
  return act(s, { type: "choose_option", optionId } as Action);
}

/** The servers the open destination choice offers ("new" for a new remote). */
function destinations(s: GameState): string[] {
  const out = new Set<string>();
  for (const o of s.pendingChoice?.options ?? []) {
    const m = /^install-dest(?:-trash)?:(.+)$/.exec(o.id);
    if (m) out.add(m[1] === "__new_remote__" ? "new" : m[1]!);
  }
  return anyOrder([...out]);
}

/**
 * Test-local run walker: the Runner runs `server`, the Corp rezzes the ice
 * in `rez` on approach, every window is passed and no subroutine is broken,
 * until a choice opens or the run ends.
 */
function runUntilChoice(
  s: GameState,
  server: ServerId,
  rez: readonly string[],
): GameState {
  s = must(toRunnerAction(s), { type: "basic_run", serverId: server });
  for (let i = 0; i < 100 && s.run && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && rez.includes(a.cardId)) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`runUntilChoice: stuck at ${s.timingKey}`);
    s = must(s, next);
  }
  return s;
}

/**
 * Turn 1: Crick protecting HQ, Ice Wall protecting R&D, PAD Campaign in a
 * new remote (remote-1); the discard to hand size puts Enigma and Melange
 * Mining Corp. facedown in Archives (CR 5.5.2a). On the Runner's turn the
 * Runner installs Astrolabe and runs HQ; the Corp rezzes Crick, and its
 * subroutine resolves unbroken. Returns the subroutine's choice of a card
 * from Archives, which must name `cardId`, with `cardId` chosen.
 */
function crickInstalls(cardId: string): GameState {
  let s = newGame({
    hq: [
      "crick",
      "ice-wall",
      "pad-campaign",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "enigma",
      "melange-mining-corp",
    ],
    rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
    grip: ["astrolabe"],
    stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  // HQ is unordered (CR 4.3.3): the cards to discard go last.
  const last = ["enigma-1", "melange-mining-corp-1"];
  setZone(s, "corp:hq", [
    ...s.corp.hand.filter((id) => !last.includes(id)),
    ...last,
  ]);
  s = corpInstall(s, "crick-1", { ice: "hq" });
  s = corpInstall(s, "ice-wall-1", { ice: "rd" });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = endTurn(s);
  expect(s.corp.discardPile).toEqual(expect.arrayContaining(last));
  s = runnerInstall(s, "astrolabe-1");
  s = runUntilChoice(s, "hq", ["crick-1"]);
  expect(s.pendingChoice?.sourceId).toBe("crick-1");
  return choose(s, `choose-card:${cardId}`);
}

describe("Crick installs from Archives as a normal install (CR 8.5.2a)", () => {
  it("ice may protect any existing server or a new remote (CR 8.5.2a, 4.6.6d)", () => {
    expect(destinations(crickInstalls("enigma-1"))).toEqual(
      anyOrder(["hq", "rd", "archives", "remote-1", "new"]),
    );
  });

  it("an asset installed in the existing remote trashes the asset in its root, and goes in facedown and unrezzed (CR 8.5.6a, 8.5.2)", () => {
    let s = crickInstalls("melange-mining-corp-1");
    expect(destinations(s)).toEqual(anyOrder(["remote-1", "new"]));
    s = choose(s, "install-dest-trash:remote-1");
    s = choose(s, "choose-card:pad-campaign-1");
    expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:archives");
    const melange = s.cards["melange-mining-corp-1"]!;
    expect(melange.zone).toBe("server:remote-1:root");
    expect(melange.faceup).toBe(false);
    expect(melange.rezzed).toBe(false);
  });

  it("ice protecting R&D pays 1 credit for the Ice Wall already there (CR 8.5.11a)", () => {
    const start = crickInstalls("enigma-1");
    const before = snapshot(start);
    const s = choose(start, "install-dest:rd");
    expectStateDelta(before, s, { "corp.credits": -1 });
    expect(s.servers.rd!.ice).toEqual(["enigma-1", "ice-wall-1"]);
    expect(s.cards["enigma-1"]!.faceup).toBe(false);
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
  });

  it("the Corp may first trash the Ice Wall protecting R&D, and then pays nothing (CR 8.5.6b)", () => {
    const start = crickInstalls("enigma-1");
    let s = choose(start, "install-dest-trash:rd");
    s = choose(s, "choose-card:ice-wall-1");
    expect(s.cards["ice-wall-1"]!.zone).toBe("corp:archives");
    expect(s.servers.rd!.ice).toEqual(["enigma-1"]);
    expect(s.corp.credits).toBe(start.corp.credits);
  });

  it("ice protecting a new remote creates a server, and the Runner's Astrolabe draws 1 card (CR 8.5.16e)", () => {
    const start = crickInstalls("enigma-1");
    const before = snapshot(start);
    const s = choose(start, "install-dest:__new_remote__");
    expect(s.cards["enigma-1"]!.zone).toMatch(/^server:remote-\d+:ice$/);
    expect(s.cards["enigma-1"]!.zone).not.toBe("server:remote-1:ice");
    expectStateDelta(before, s, { "runner.hand.length": 1 });
    expect(s.corp.credits).toBe(start.corp.credits);
  });
});
