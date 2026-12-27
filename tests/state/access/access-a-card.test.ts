/**
 * CR adherence G6: access-a-card appendix steps (11.6_1–_4 / §7.2).
 */
import { describe, expect, it, beforeAll } from "vitest";
import {
  applyAction,
  assertPinnedTag,
  createInitialState,
  CR,
  crDataPresent,
  legalActions,
  BREACH_STEPS,
} from "../../../src/index.js";
import type { Action } from "../../../src/state/types/actions.js";
import type { GameState } from "../../../src/state/types/game.js";
import {
  putCard,
  testCard,
  type TestCardOptions,
} from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  assertPinnedTag("v26.03");
});

function must(state: GameState, action: Action): GameState {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.cites)}`);
  return r.state;
}

/**
 * A breach of remote-1 waiting for the Runner to access `cardId`, alone in
 * its root. With `madeUp`, the card is a made-up one built from `defId`
 * (`testCard`).
 */
function breachAwaiting(
  cardId: string,
  defId: string,
  madeUp?: Omit<TestCardOptions, "id">,
): GameState {
  let s = createInitialState();
  s = structuredClone(s);
  s.servers["remote-1"] = {
    id: "remote-1",
    kind: "remote",
    ice: [],
    root: [],
  };
  if (madeUp) {
    testCard(s, defId, "server:remote-1:root", { id: cardId, ...madeUp });
  } else {
    putCard(s, defId, "server:remote-1:root", { id: cardId });
  }
  s.runner.credits = 10;
  s.runner.clicks = 4;
  s.activeSide = "runner";
  s.timingKey = "breach.awaitAccess";
  s.run = {
    attackedServerId: "remote-1",
    phase: "success",
    breaching: true,
    position: null,
    successful: true,
    accessedCardIds: [],
    accessCandidates: [cardId],
    randomAccessLimit: 1,
    encounter: null,
    endedTheRun: false,
    cannotJackOut: false,
    accessingCardId: null,
    cannotStealOrTrash: false,
    accessCandidatesPreset: true,
  };
  return s;
}

describe("CR G6 — access-a-card (11.6 / 7.2)", () => {
  it("cites resolve for §7.2 / appendix 11.6", () => {
    expect(CR.cardAccessed).toEqual({
      number: "7.2.1",
      id: "step_card_accessed",
    });
    expect(CR.midAccessAbility).toEqual({
      number: "7.2.2",
      id: "step_mid_access_ability",
    });
    expect(CR.accessAgenda).toEqual({
      number: "7.2.3",
      id: "step_access_agenda",
    });
    expect(CR.accessComplete).toEqual({
      number: "7.2.4",
      id: "step_access_complete",
    });
    expect(CR.accessAppendix1.number).toBe("11.6_1");
    expect(CR.accessAppendix4.number).toBe("11.6_4");
    expect(BREACH_STEPS.cardAccessed.stepNumber).toBe("11.6_1");
    expect(BREACH_STEPS.midAccess.stepNumber).toBe("11.6_2");
    expect(BREACH_STEPS.stealAgenda.stepNumber).toBe("11.6_3");
    expect(BREACH_STEPS.accessComplete.stepNumber).toBe("11.6_4");
  });

  it("a faceup non-agenda without mid-access options walks 11.6 then completes", () => {
    let s = breachAwaiting("pad-1", "pad-campaign");
    // The Runner cannot pay its trash cost, so mid-access auto-passes. Every
    // seat sees a faceup card, so the access needs no stop to look the same.
    s.runner.credits = 0;
    s.cards["pad-1"].faceup = true;
    s.cards["pad-1"].rezzed = true;
    const r = applyAction(s, { type: "access_card", cardId: "pad-1" });
    if (!r.ok) throw new Error(r.error);
    s = r.state;
    expect(r.events).toContainEqual({
      kind: "access_card",
      card: "pad-1",
      from: "server:remote-1:root",
    });
    expect(s.run?.accessingCardId ?? null).toBeNull();
  });

  it("a facedown card with nothing to do still stops at mid-access, so the stop tells no seat about it (CR 7.1.4, 10.2.2b)", () => {
    let s = breachAwaiting("pad-1", "pad-campaign");
    // The Runner cannot pay its trash cost: nothing to do mid-access.
    s.runner.credits = 0;
    s = must(s, { type: "access_card", cardId: "pad-1" });
    expect(s.timingKey).toBe("access.midAccess");
    expect(legalActions(s)).toEqual([{ type: "finish_access" }]);
    s = must(s, { type: "finish_access" });
    expect(s.run?.accessingCardId ?? null).toBeNull();
  });

  it("a faceup agenda: steal illegal during mid-access; legal on 11.6_3", () => {
    // Force a park on 11.6_2 via trash opportunity: no agenda prints a
    // trash cost, so a made-up one.
    let s = breachAwaiting("test-ag-1", "hostile-takeover", {
      title: "Test card: agenda with a trash cost",
      trashCost: 1,
    });
    s.cards["test-ag-1"].faceup = true;
    s = must(s, { type: "access_card", cardId: "test-ag-1" });
    expect(s.timingKey).toBe("access.midAccess");
    expect(s.timing.stepNumber).toBe("11.6_2");
    let legal = legalActions(s);
    expect(legal.some((a) => a.type === "steal_agenda")).toBe(false);
    expect(legal.some((a) => a.type === "finish_access")).toBe(true);
    expect(legal.some((a) => a.type === "trash_accessed")).toBe(true);

    const stealEarly = applyAction(s, {
      type: "steal_agenda",
      cardId: "test-ag-1",
    });
    expect(stealEarly.ok).toBe(false);

    s = must(s, { type: "finish_access" });
    expect(s.timingKey).toBe("access.stealAgenda");
    expect(s.timing.stepNumber).toBe("11.6_3");
    legal = legalActions(s);
    expect(legal.some((a) => a.type === "steal_agenda")).toBe(true);
    expect(legal.some((a) => a.type === "finish_access")).toBe(false);

    s = must(s, { type: "steal_agenda", cardId: "test-ag-1" });
    expect(s.runner.scoreArea).toContain("test-ag-1");
    expect(s.run?.accessingCardId ?? null).toBeNull();
  });

  it("a facedown agenda's steal comes at the one mid-access stop, after its trash option and in place of passing (CR 7.1.4, 7.1.6, 10.2.2b)", () => {
    let s = breachAwaiting("test-ag-1", "hostile-takeover", {
      title: "Test card: agenda with a trash cost",
      trashCost: 1,
    });
    s = must(s, { type: "access_card", cardId: "test-ag-1" });
    expect(s.timingKey).toBe("access.midAccess");
    const legal = legalActions(s);
    expect(legal.some((a) => a.type === "trash_accessed")).toBe(true);
    expect(legal.some((a) => a.type === "steal_agenda")).toBe(true);
    // The steal is mandatory (CR 7.1.6): passing is not offered, and refused.
    expect(legal.some((a) => a.type === "finish_access")).toBe(false);
    const passed = applyAction(s, { type: "finish_access" });
    if (passed.ok) throw new Error("passing was accepted");
    expect(passed.error).toBe("The Runner must steal the accessed agenda.");
    expect(passed.cites.map((c) => c.number)).toEqual(["7.1.6"]);
    s = must(s, { type: "steal_agenda", cardId: "test-ag-1" });
    expect(s.runner.scoreArea).toContain("test-ag-1");
    expect(s.run?.accessingCardId ?? null).toBeNull();
  });

  it("a faceup agenda without mid-access options auto-advances to steal step", () => {
    let s = breachAwaiting("ag-2", "hostile-takeover");
    s.cards["ag-2"].faceup = true;
    s = must(s, { type: "access_card", cardId: "ag-2" });
    expect(s.timingKey).toBe("access.stealAgenda");
    s = must(s, { type: "steal_agenda", cardId: "ag-2" });
    expect(s.runner.scoreArea).toContain("ag-2");
  });

  it("a facedown agenda without mid-access options stops at mid-access like any facedown card, offering the steal (CR 7.1.6, 10.2.2b)", () => {
    let s = breachAwaiting("ag-2", "hostile-takeover");
    s = must(s, { type: "access_card", cardId: "ag-2" });
    expect(s.timingKey).toBe("access.midAccess");
    expect(legalActions(s)).toEqual([{ type: "steal_agenda", cardId: "ag-2" }]);
    s = must(s, { type: "steal_agenda", cardId: "ag-2" });
    expect(s.runner.scoreArea).toContain("ag-2");
  });
});
