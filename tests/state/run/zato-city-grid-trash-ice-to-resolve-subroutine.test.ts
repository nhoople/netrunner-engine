/**
 * ZATO City Grid: on encounter the Corp chooses a subroutine and may trash
 * the ice to resolve it. Written from the CR and the printed text alone.
 *
 * ZATO City Grid: "Each piece of ice protecting this server gains 'When the
 * Runner encounters this ice, choose 1 subroutine on it. You may trash this
 * ice to resolve that subroutine.'"
 * Enigma: "[subroutine] The Runner loses [click]. [subroutine] End the run."
 *
 * - CR 1.14.5: the controller of an ability makes its choices. The ability
 *   is gained by the Corp's ice, so the Corp chooses the subroutine and
 *   whether to trash.
 * - CR 1.19.1: trashed ice goes to Archives.
 * - CR 10.3.4: an ability that the cost triggers (Ob Superheavy Logistics:
 *   "When you trash a rezzed card, ... you may search R&D for 1 card") resolves
 *   before the subroutine does.
 */
import { describe, expect, it } from "vitest";
import type { GameState, ServerId } from "../../../src/index.js";
import {
  act,
  actWithEvents,
  corpInstall,
  endTurn,
  newGame,
  rez,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { ofKind } from "../../helpers/events.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/**
 * Corp turn 1: ZATO City Grid in Server 1, rezzed, and Enigma protecting
 * Server 1. Runner turn 1: the Runner runs Server 1, the Corp rezzes Enigma
 * on approach, and the Runner encounters it.
 */
function atEncounter(deal: { corpIdentity?: string; rd?: string[] } = {}): {
  s: GameState;
  server: ServerId;
} {
  let s = newGame({ hq: ["zato-city-grid", "enigma"], ...deal });
  s = corpInstall(s, "zato-city-grid-1", "new");
  const server = serverOf(s, "zato-city-grid-1");
  s = rez(s, "zato-city-grid-1");
  s = corpInstall(s, "enigma-1", { ice: server });
  s = startRun(endTurn(s), server, "encounter_ice", 0, { rez: ["enigma-1"] });
  expect(s.cards["enigma-1"]?.rezzed).toBe(true);
  expect(s.cards["zato-city-grid-1"]?.rezzed).toBe(true);
  return { s, server };
}

describe("ZATO City Grid: the Corp chooses a subroutine and may trash the ice to resolve it (CR 1.14.5)", () => {
  it("on encounter the Corp is offered each of Enigma's 2 subroutines or to decline (CR 1.14.5)", () => {
    const { s } = atEncounter();
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options).toHaveLength(3);
    const labels = s.pendingChoice!.options.map((o) => o.label).join("\n");
    expect(labels).toContain("The Runner loses [click]");
    expect(labels).toContain("End the run");
    expect(s.pendingChoice!.options.at(-1)!.label).toBe("Decline");
  });

  it("the Corp trashes Enigma to resolve 'The Runner loses [click]': Enigma is in Archives and the Runner loses a click (CR 1.19.1)", () => {
    const { s: open, server } = atEncounter();
    const before = snapshot(open);
    const loseClick = open.pendingChoice!.options.find((o) =>
      o.label.includes("The Runner loses [click]"),
    )!;
    const { state: s, events } = actWithEvents(open, {
      type: "choose_option",
      optionId: loseClick.id,
    });
    // The Corp trashed it, as the cost of resolving the subroutine (CR 1.16.11a).
    expect(ofKind(events, "trash_card")).toEqual([
      { kind: "trash_card", card: "enigma-1", by: "corp", cause: "cost" },
    ]);
    expect(s.cards["enigma-1"]?.zone).toBe("corp:archives");
    expect(s.corp.discardPile).toEqual(["enigma-1"]);
    expect(s.servers[server]!.ice).toEqual([]);
    expectStateDelta(before, s, { "runner.clicks": -1 });
    // "End the run" was not chosen: the run goes on.
    expect(s.run?.attackedServerId).toBe(server);
  });

  it("control: the Corp declines: Enigma stays rezzed protecting the server and no subroutine resolves", () => {
    const { s: open, server } = atEncounter();
    const decline = open.pendingChoice!.options.find(
      (o) =>
        !o.label.includes("The Runner loses [click]") &&
        !o.label.includes("End the run"),
    )!;
    const s = act(open, { type: "choose_option", optionId: decline.id });
    expect(s.cards["enigma-1"]?.zone).toBe(`server:${server}:ice`);
    expect(s.cards["enigma-1"]?.rezzed).toBe(true);
    expect(s.corp.discardPile).toEqual([]);
    expect(s.runner.clicks).toBe(open.runner.clicks);
    expect(s.run?.phase).toBe("encounter_ice");
    expect(s.run?.position).toBe(0);
  });

  it("Ob Superheavy Logistics searches for the trashed Enigma first, and only then does the Runner lose the click (CR 10.3.4)", () => {
    const { s: open } = atEncounter({
      corpIdentity: "ob-superheavy-logistics-extract-export-excel",
      rd: ["hedge-fund", "hedge-fund", "cortex-lock"],
    });
    const clicks = open.runner.clicks;
    const loseClick = open.pendingChoice!.options.find((o) =>
      o.label.includes("The Runner loses [click]"),
    )!;
    let s = act(open, { type: "choose_option", optionId: loseClick.id });
    expect(s.corp.discardPile).toEqual(["enigma-1"]);
    expect(s.pendingChoice?.sourceId).toBe(s.corp.identityId);
    // No subroutine is left to resolve, and the Runner broke none (CR 6.5.7a).
    expect(s.run?.encounter?.broken).toEqual([true, true]);
    expect(s.run?.encounter?.notBrokenByRunner).toEqual([0, 1]);
    expect(s.runner.clicks).toBe(clicks);
    const steps = ["search", "choose-card:cortex-lock-1", "install-dest:"];
    for (const step of steps) {
      expect(s.runner.clicks).toBe(clicks);
      const option = s.pendingChoice!.options.find((o) =>
        o.id.startsWith(step),
      )!;
      s = act(s, { type: "choose_option", optionId: option.id });
    }
    expect(s.cards["cortex-lock-1"]?.rezzed).toBe(true);
    expect(s.runner.clicks).toBe(clicks - 1);
    // Enigma no longer has a server to call "this server" (CR 4.6.6i).
    expect(s.cards["enigma-1"]?.thisServerWhileResolving).toBeUndefined();
  });

  it("Border Control trashed for 'Gain 1[credit] for each piece of ice protecting this server' still means Server 1 after Ob Superheavy Logistics' search (CR 4.6.6i)", () => {
    let s = newGame({
      corpIdentity: "ob-superheavy-logistics-extract-export-excel",
      hq: ["zato-city-grid", "border-control", "ice-wall"],
      rd: ["hedge-fund", "hedge-fund", "enigma"],
    });
    s.corp.credits = 20;
    s = corpInstall(s, "zato-city-grid-1", "new");
    const server = serverOf(s, "zato-city-grid-1");
    s = rez(s, "zato-city-grid-1");
    s = corpInstall(s, "ice-wall-1", { ice: server });
    s = corpInstall(s, "border-control-1", { ice: server });
    s = startRun(endTurn(s), server, "encounter_ice", 0, {
      rez: ["border-control-1"],
    });
    const gain = s.pendingChoice!.options.find((o) =>
      o.label.includes("for each piece of ice"),
    )!;
    s = act(s, { type: "choose_option", optionId: gain.id });
    const credits = s.corp.credits;
    // Enigma (rez cost 3) goes to a new server, so it does not count.
    for (const step of ["search", "choose-card:enigma-1", "install-dest:__"]) {
      expect(s.corp.credits).toBe(credits);
      const option = s.pendingChoice!.options.find((o) =>
        o.id.startsWith(step),
      )!;
      s = act(s, { type: "choose_option", optionId: option.id });
    }
    expect(s.cards["enigma-1"]?.rezzed).toBe(true);
    // Only Ice Wall is left protecting Server 1.
    expect(s.corp.credits).toBe(credits + 1);
  });
});
