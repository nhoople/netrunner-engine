/**
 * "Forfeit this agenda:" as a paid ability's cost (False Lead). Forfeiting
 * moves the agenda from the score area to the removed-from-game zone and its
 * points stop counting (CR 8.2.5, 4.9.3). It is not trashed, so it never
 * reaches Archives. A cost that cannot be paid stops the ability (CR 1.16.1).
 * A "when you forfeit" ability still becomes pending (CR 9.3.7c).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyIntent,
  assertPinnedTag,
  crDataPresent,
  createGame,
  instantiateCard,
  loadCardCatalog,
  queryLegality,
} from "../../../src/index.js";
import { agendaPointsFor } from "../../../src/state/turnAndActions/scoring.js";
import type { GameState } from "../../../src/state/types/game.js";
import {
  syncPaidAbilitiesFromRecords,
  type AbilityRecord,
} from "../../../src/effects/abilityRecord.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  assertPinnedTag("v26.03");
  loadCardCatalog(true);
});

/** False Lead's ability record as the corrected card data writes it. */
const FALSE_LEAD_ABILITY: AbilityRecord = {
  class: "paid",
  rule: "9.3.7b",
  id: "false-lead-forfeit",
  label: "Forfeit: if Runner has 2+ [click], they lose [click][click]",
  cost: { forfeitSelf: true },
  windows: ["corp_action_paw"],
  instructions: {
    op: "if",
    cond: { op: "clicks_gte", side: "runner", amount: 2 },
    then: {
      op: "do",
      action: { kind: "lose_clicks", side: "runner", amount: 2 },
    },
  },
} as AbilityRecord;

/** A fresh game without the fixture's rezzed Runner card (CR 8.1.4f). */
function newGame(): GameState {
  const state = createGame({
    stopAfterFirstCycle: false,
    agendaPointsToWin: 7,
  });
  return state;
}

function scoredFalseLead(runnerClicks: number): GameState {
  const state = newGame();
  const lead = instantiateCard("false-lead", "fl-1", "corp:score");
  lead.abilities = [structuredClone(FALSE_LEAD_ABILITY)];
  syncPaidAbilitiesFromRecords(lead);
  state.cards["fl-1"] = lead;
  state.corp.scoreArea = ["fl-1"];
  state.activeSide = "corp";
  state.corp.clicks = 3;
  state.runner.clicks = runnerClicks;
  state.timingKey = "corp.actionPaw";
  return state;
}

function offered(state: GameState, cardId: string, abilityId: string): boolean {
  return queryLegality(state).legal.some(
    (e) =>
      e.action.type === "use_paid_ability" &&
      e.action.cardId === cardId &&
      e.action.abilityId === abilityId,
  );
}

function useLead(state: GameState): GameState {
  const r = applyIntent(state, {
    type: "use_paid_ability",
    cardId: "fl-1",
    abilityId: "false-lead-forfeit",
  });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("forfeitSelf cost (False Lead)", () => {
  it("removes the agenda from the game, drops its point, and takes 2 Runner clicks", () => {
    const state = scoredFalseLead(3);
    expect(agendaPointsFor(state, "corp")).toBe(1);
    expect(offered(state, "fl-1", "false-lead-forfeit")).toBe(true);

    const after = useLead(state);
    const lead = after.cards["fl-1"]!;
    expect(lead.zone).toBe("removed-from-game");
    expect(after.removedFromGame).toContain("fl-1");
    expect(after.corp.scoreArea).not.toContain("fl-1");
    expect(after.corp.discardPile).not.toContain("fl-1");
    expect(agendaPointsFor(after, "corp")).toBe(0);
    expect(after.runner.clicks).toBe(1);
  });

  it("still forfeits when the Runner has fewer than 2 clicks, but they lose none", () => {
    const after = useLead(scoredFalseLead(1));
    expect(after.cards["fl-1"]!.zone).toBe("removed-from-game");
    expect(agendaPointsFor(after, "corp")).toBe(0);
    expect(after.runner.clicks).toBe(1);
  });

  it("cannot be paid by an agenda that cannot be forfeited", () => {
    const state = scoredFalseLead(3);
    state.cards["fl-1"]!.cannotForfeit = true;
    expect(offered(state, "fl-1", "false-lead-forfeit")).toBe(false);
  });
});
