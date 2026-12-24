// Sample for tests/repo/inactive-card-reads.test.ts: ways to read a Corp
// card's ability with and without the shared check. Not a test file; never run.
import type { GameState } from "../../src/index.js";
import { installedAbilitiesActive } from "../../src/state/continuous/abilities.js";

declare const state: GameState;

export function ownTest(id: string): number {
  const card = state.cards[id]!;
  if (!card.rezzed) return 0;
  return card.rootTrashCostIncreaseThisServer ?? 0;
}

export function noTestAtAll(id: string): boolean {
  return Boolean(state.cards[id]?.trashAdditionalCost);
}

export function destructured(id: string): unknown {
  const { onAgendaScoredOrStolen: hook } = state.cards[id]!;
  return hook;
}

export function checkedAfterTheField(ids: string[]): number {
  let total = 0;
  for (const id of ids) {
    const bonus = state.cards[id]?.rootTrashCostIncreaseThisServer;
    if (!bonus) continue;
    if (!installedAbilitiesActive(state, id)) continue;
    total += bonus;
  }
  return total;
}

export function checkedInline(id: string): unknown {
  return installedAbilitiesActive(state, id)
    ? state.cards[id]?.trashAdditionalCost
    : undefined;
}

export function checksOnlyOneOfTwo(id: string, other: string): unknown[] {
  const out: unknown[] = [];
  if (installedAbilitiesActive(state, id)) {
    out.push(state.cards[id]?.trashAdditionalCost);
  }
  out.push(state.cards[other]?.trashAdditionalCost);
  return out;
}
