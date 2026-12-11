/**
 * Architect's second subroutine installs from Archives as a normal Corp
 * install (CR 8.5). Expected values come from the rules and the printed
 * text only:
 *
 * - Architect: "[subroutine] You may install 1 card from Archives or HQ."
 *   No destination is named and no cost is waived (rez cost 4).
 * - CR 1.16.4a: install costs "are automatically applied to any ability
 *   that performs the corresponding effects ... unless that ability
 *   stipulates otherwise." CR 8.5.11a: "The install cost of a piece of ice
 *   is 1 credit for each piece of ice already installed protecting the
 *   destination server".
 * - CR 8.5.2a: the Corp may choose "an already existing server as the
 *   destination or announces that the card will create a new remote
 *   server." CR 4.6.6d: "All servers can have ice installed protecting
 *   them." CR 4.6.6e: assets and agendas cannot go in a central root.
 * - CR 8.5.6a: "If the card to be installed is an asset or agenda, the Corp
 *   must trash any other asset or agenda from that server."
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
 * in `rez` on approach, the Runner breaks a subroutine in `breaks` with
 * `breakerId` while they can pay for it, every window is passed, until a
 * choice opens or the run ends.
 */
function runUntilChoice(
  s: GameState,
  server: ServerId,
  rez: readonly string[],
  breakerId: string,
  breaks: readonly number[],
): GameState {
  s = must(toRunnerAction(s), { type: "basic_run", serverId: server });
  for (let i = 0; i < 100 && s.run && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && rez.includes(a.cardId)) ??
      legal.find(
        (a) =>
          a.type === "break_subroutine" &&
          a.breakerId === breakerId &&
          breaks.includes(a.subIndex),
      ) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`runUntilChoice: stuck at ${s.timingKey}`);
    s = must(s, next);
  }
  return s;
}

/**
 * Turn 1: Architect protecting HQ and PAD Campaign in a new remote
 * (remote-1); the discard to hand size puts Enigma and Melange Mining Corp.
 * facedown in Archives (CR 5.5.2a). On the Runner's turn the Runner
 * installs Astrolabe and Mimic and runs HQ; the Corp rezzes Architect, the
 * Runner breaks its first subroutine with Mimic (spending their last
 * credit) and lets the second resolve. Returns the second subroutine's
 * choice.
 */
function secondSubroutine(): GameState {
  let s = newGame({
    hq: [
      "architect",
      "pad-campaign",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "enigma",
      "melange-mining-corp",
    ],
    rd: [
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
    ],
    grip: ["astrolabe", "mimic"],
    stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  // HQ is unordered (CR 4.3.3): the cards to discard go last.
  const last = ["enigma-1", "melange-mining-corp-1"];
  setZone(s, "corp:hq", [
    ...s.corp.hand.filter((id) => !last.includes(id)),
    ...last,
  ]);
  s = corpInstall(s, "architect-1", { ice: "hq" });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = endTurn(s);
  expect(s.corp.discardPile).toEqual(expect.arrayContaining(last));
  s = runnerInstall(s, "astrolabe-1");
  s = runnerInstall(s, "mimic-1");
  s = runUntilChoice(s, "hq", ["architect-1"], "mimic-1", [0]);
  expect(s.pendingChoice?.sourceId).toBe("architect-1");
  return s;
}

describe("Architect's second subroutine installs from Archives as a normal install (CR 8.5.2a)", () => {
  it("offers each card in Archives that can be installed (Architect)", () => {
    const ids = secondSubroutine().pendingChoice!.options.map((o) => o.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "choose-card:enigma-1",
        "choose-card:melange-mining-corp-1",
      ]),
    );
  });

  it("ice from Archives may protect any existing server or a new remote (CR 8.5.2a, 4.6.6d)", () => {
    const s = choose(secondSubroutine(), "choose-card:enigma-1");
    expect(destinations(s)).toEqual(
      anyOrder(["hq", "rd", "archives", "remote-1", "new"]),
    );
  });

  it("an asset from Archives may go in the existing remote or a new remote, and in the existing remote trashes the asset there (CR 8.5.2a, 8.5.6a)", () => {
    let s = choose(secondSubroutine(), "choose-card:melange-mining-corp-1");
    expect(destinations(s)).toEqual(anyOrder(["remote-1", "new"]));
    s = choose(s, "install-dest-trash:remote-1");
    s = choose(s, "choose-card:pad-campaign-1");
    expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:archives");
    const melange = s.cards["melange-mining-corp-1"]!;
    expect(melange.zone).toBe("server:remote-1:root");
    expect(melange.faceup).toBe(false);
    expect(melange.rezzed).toBe(false);
  });

  it("ice from Archives protecting HQ pays 1 credit for Architect already there (CR 1.16.4a, 8.5.11a)", () => {
    const start = choose(secondSubroutine(), "choose-card:enigma-1");
    const before = snapshot(start);
    const s = choose(start, "install-dest:hq");
    expectStateDelta(before, s, { "corp.credits": -1 });
    expect(s.servers.hq!.ice).toEqual(["enigma-1", "architect-1"]);
    expect(s.cards["enigma-1"]!.faceup).toBe(false);
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
  });

  it("an asset from Archives in a new remote creates a server, and the Runner's Astrolabe draws 1 card (CR 8.5.16e)", () => {
    const start = choose(
      secondSubroutine(),
      "choose-card:melange-mining-corp-1",
    );
    const before = snapshot(start);
    const s = choose(start, "install-dest:__new_remote__");
    expect(s.cards["melange-mining-corp-1"]!.zone).toMatch(
      /^server:remote-\d+:root$/,
    );
    expect(s.cards["melange-mining-corp-1"]!.zone).not.toBe(
      "server:remote-1:root",
    );
    expect(s.cards["pad-campaign-1"]!.zone).toBe("server:remote-1:root");
    expectStateDelta(before, s, { "runner.hand.length": 1 });
  });
});
