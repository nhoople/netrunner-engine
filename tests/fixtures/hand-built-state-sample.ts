/**
 * Hand-built state that tests/repo/hand-built-state.ts must see, and writes
 * it must not count, for the scanner check in
 * tests/repo/hand-built-state.test.ts. Not imported by anything.
 */
import { expect } from "vitest";
import type { GameState } from "../../src/state/types/game.js";
import type { RunState } from "../../src/state/types/run.js";

declare function runState(server: string): RunState;

export function sampleSetup(state: GameState, saved: RunState): void {
  // A run object written by hand, over several lines.
  state.run = {
    ...saved,
    phase: "encounter_ice",
  };
  // A run object from a local factory.
  state.run = runState("hq");
  // A run object through a cast.
  (state as { run: RunState | null }).run = saved;
  // A card's zone written by hand, through an element access and Object.assign.
  state.cards["sample"]!.zone = "corp:hq";
  state.cards["sample"]!["zone"] = "corp:rd";
  Object.assign(state.cards["sample"]!, { zone: "corp:archives" as const });
  // Ending a run, comparing a zone, and a local zone are not counted.
  state.run = null;
  if (state.cards["other"]!.zone === "corp:hq") state.run = undefined as never;
  const zone = "corp:hq";
  void zone;
  // Run fields written by hand: a field, a field under the encounter, an
  // index, a counter, and an array changed in place.
  state.run!.phase = "encounter_ice";
  state.run!.encounter!.broken = [true];
  state.run!.encounter!.broken[0] = false;
  state.run!.netDamageWould! += 1;
  state.run!.accessedCardIds.push("sample");
  // Zone lists written directly: changed in place, replaced, by index, by
  // length, through Object.assign, and a card's hosted list.
  state.corp.hand.push("sample");
  state.servers.hq.ice.unshift("sample");
  state.runner.deck.splice(0, 1);
  state.runner.installed = ["sample"];
  state.corp.deck[0] = "sample";
  state.runner.discardPile.length = 0;
  Object.assign(state.corp, { scoreArea: ["sample"] });
  state.cards["sample"]!.hostedCardIds = ["other"];
  // Not counted: reading a run field or a list, a sorted copy, a list sorted
  // for an assertion, and a variable bound to a list.
  if (state.run!.phase === "encounter_ice") void state.corp.hand.includes("x");
  void [...state.corp.deck].sort();
  expect(state.runner.hand.sort()).toEqual([]);
  const ice = state.servers.hq.ice;
  ice.push("sample");
  // Remote servers built whole by hand, by index and by name.
  state.servers["remote-1"] = {
    id: "remote-1",
    kind: "remote",
    ice: [],
    root: [],
  };
  (state.servers as Record<string, unknown>).hq = { id: "hq" };
  // A card written into state.cards by hand, by index and by name.
  state.cards["sample"] = state.cards["other"]!;
  (state.cards as Record<string, unknown>).named = {};
  // A host written by hand, directly and through Object.assign.
  state.cards["sample"]!.hostId = "other";
  Object.assign(state.cards["sample"]!, { hostId: "other" });
  // A real card's printed characteristics written: its type, a cost, its
  // subroutines, a paid ability deleted, its strength through Object.assign,
  // its title.
  state.cards["sample"]!.type = "hardware";
  state.cards["sample"]!.rezCost = 0;
  state.cards["sample"]!.subroutines = [];
  delete state.cards["sample"]!.paidAbilities;
  Object.assign(state.cards["sample"]!, { strength: 9 });
  state.cards["sample"]!.title = "Tremolo";
  // Not counted: reading them.
  void state.cards["other"]!.type;
  void state.cards["sample"]!.hostId;
}
