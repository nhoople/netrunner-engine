/**
 * Mycoweb's first subroutine (TL-backfill-6), written from the CR and the
 * printed text alone: "[subroutine] You may install 1 piece of ice from
 * Archives, ignoring all costs."
 *
 * As part of any install the Corp chooses the destination: an existing
 * server or a new remote (CR 8.5.2a), and ice goes outermost protecting it
 * (CR 8.5.2d). "Ignoring all costs" includes the install cost of 1 credit
 * per ice already protecting the server (CR 8.5.10, 8.5.11).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { snapshot } from "../../effects/kind-coverage.js";

const HQ = "hq" as ServerId;

/**
 * Mycoweb protecting HQ and Ice Wall in Archives, with the Runner
 * encountering the rezzed Mycoweb on the Runner's turn 1 and its first
 * subroutine resolving: the Corp is asked which ice to install.
 */
function mycowebFirstSubroutine(): GameState {
  // Hand of 7 after the turn 1 draw (Ice Wall from R&D); installing
  // Mycoweb leaves 6, and the discard to 5 (CR 5.6.3a) puts the last card
  // drawn, Ice Wall, in Archives.
  let s = newGame({
    corpIdentity: "nbn-making-news",
    hq: [
      "mycoweb",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
    ],
    rd: ["ice-wall"],
  });
  s = corpInstall(s, "mycoweb-1", { ice: HQ });
  s = toRunnerAction(endTurn(s));
  expect(s.corp.discardPile).toEqual(["ice-wall-1"]);
  // Credits to rez Mycoweb (8); how the Corp got them is not under test.
  s.corp.credits = 10;
  s = act(s, { type: "basic_run", serverId: HQ });
  // The Corp rezzes Mycoweb on approach (CR 6.9.2b); the Runner breaks
  // nothing, so its subroutines resolve (CR 6.9.3d).
  for (let step = 0; step < 50 && !s.pendingChoice; step++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && a.cardId === "mycoweb-1") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(result.error);
    s = result.state;
  }
  return s;
}

/** Choose Ice Wall from Archives; returns the state with the destination choice open. */
function iceWallChosen(): GameState {
  let s = mycowebFirstSubroutine();
  const pick = (s.pendingChoice?.options ?? []).find((o) =>
    o.id.includes("ice-wall-1"),
  );
  expect(pick).toBeDefined();
  s = act(s, { type: "choose_option", optionId: pick!.id });
  return s;
}

function destinationLabels(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.label);
}

describe("Mycoweb installs 1 piece of ice from Archives, ignoring all costs (CR 8.5.2a)", () => {
  it("a new remote server is among the destinations (CR 8.5.2a)", () => {
    const s = iceWallChosen();
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(destinationLabels(s).some((l) => /new remote/i.test(l))).toBe(true);
  });

  it("control: each central server is among the destinations (CR 8.5.2a)", () => {
    const labels = destinationLabels(iceWallChosen());
    for (const server of [/\bHQ\b/, /R&D/, /Archives/]) {
      expect(labels.some((l) => server.test(l))).toBe(true);
    }
  });

  it("choosing a new remote installs the ice protecting a new remote server, paying nothing (CR 8.5.2a, 8.5.2d)", () => {
    let s = iceWallChosen();
    const before = snapshot(s);
    const remotesBefore = engineIdView(s, "corp").servers.filter(
      (sv) => sv.kind === "remote",
    ).length;
    const newRemote = (s.pendingChoice?.options ?? []).find((o) =>
      /new remote/i.test(o.label),
    );
    expect(newRemote).toBeDefined();
    s = act(s, { type: "choose_option", optionId: newRemote!.id });
    const remotes = engineIdView(s, "corp").servers.filter(
      (sv) => sv.kind === "remote",
    );
    expect(remotes).toHaveLength(remotesBefore + 1);
    expect(
      remotes.some((sv) => sv.ice.some((i) => i.id === "ice-wall-1")),
    ).toBe(true);
    expect(s.corp.discardPile).not.toContain("ice-wall-1");
    expect(s.corp.credits).toBe(before.corp.credits);
  });

  it("installing protecting HQ, outermost in front of Mycoweb, ignores the 1 credit install cost (CR 8.5.2d)", () => {
    let s = iceWallChosen();
    const before = snapshot(s);
    const toHq = (s.pendingChoice?.options ?? []).find(
      (o) => /\bHQ\b/.test(o.label) && !/trash/i.test(o.label),
    );
    expect(toHq).toBeDefined();
    s = act(s, { type: "choose_option", optionId: toHq!.id });
    const hq = engineIdView(s, "corp").servers.find((sv) => sv.id === HQ);
    // Outermost first (index 0 is outermost, CR 8.5.2d).
    expect(hq?.ice.map((i) => i.id)).toEqual(["ice-wall-1", "mycoweb-1"]);
    expect(s.corp.discardPile).not.toContain("ice-wall-1");
    expect(s.corp.credits).toBe(before.corp.credits);
  });
});
