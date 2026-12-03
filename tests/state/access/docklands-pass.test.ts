/**
 * CR adherence C2: Docklands Pass via field, not defId hardcode (CR 7.4.2).
 */
import { describe, expect, it } from "vitest";
import { createInitialState } from "../../../src/index.js";
import { instantiateCard } from "../../../src/cards/instantiateCard.js";
import { beginBreachAccess } from "../../../src/state/access/access.js";
import { HQ_RANDOM_CANDIDATE } from "../../../src/state/access/candidateZones.js";

describe("CR C2 — Docklands Pass field-driven HQ bonus", () => {
  it("grants +1 on first HQ breach only (defId-agnostic field)", () => {
    let s = createInitialState();
    s = structuredClone(s);
    // Fixture with the field — not docklands-pass defId.
    const pass = instantiateCard(
      "aesops-pawnshop",
      "pass-1",
      "runner:installed",
    );
    pass.bonusAccessOnFirstHqBreachThisTurn = 1;
    pass.title = "Test HQ Pass";
    s.cards["pass-1"] = pass;
    s.runner.installed = ["pass-1"];
    const c1 = instantiateCard("hedge-fund", "c1", "corp:hq");
    const c2 = instantiateCard("hedge-fund", "c2", "corp:hq");
    const c3 = instantiateCard("hedge-fund", "c3", "corp:hq");
    s.cards["c1"] = c1;
    s.cards["c2"] = c2;
    s.cards["c3"] = c3;
    s.corp.hand = ["c1", "c2", "c3"];
    s.turn.hqBreachesThisTurn = 0;
    s.run = {
      attackedServerId: "hq",
      phase: "success",
      breaching: true,
      position: null,
      successful: true,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: null,
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
    };
    beginBreachAccess(s);
    // Two hand accesses, offered as one random choice from HQ at a time.
    expect(s.run!.randomAccessLimit).toBe(2);
    expect(s.run!.accessCandidates).toEqual([HQ_RANDOM_CANDIDATE]);
    expect(
      s.log.some((l) => l.includes("Test HQ Pass") && l.includes("+1")),
    ).toBe(true);
    expect(s.turn.hqBreachesThisTurn).toBe(1);

    // Second HQ breach same turn — no bonus.
    s.run = {
      attackedServerId: "hq",
      phase: "success",
      breaching: true,
      position: null,
      successful: true,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: null,
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
    };
    const logLen = s.log.length;
    beginBreachAccess(s);
    expect(s.run!.randomAccessLimit).toBe(1);
    expect(s.run!.accessCandidates).toEqual([HQ_RANDOM_CANDIDATE]);
    expect(s.log.slice(logLen).some((l) => l.includes("Test HQ Pass"))).toBe(
      false,
    );
  });

  it("docklands-pass grants +1 from its declaration, not its id", () => {
    let s = createInitialState();
    s = structuredClone(s);
    const pass = instantiateCard("docklands-pass", "dp-1", "runner:installed");
    expect(pass.bonusAccessOnFirstHqBreachThisTurn).toBe(1);
    s.cards["dp-1"] = pass;
    s.runner.installed = ["dp-1"];
    const c1 = instantiateCard("hedge-fund", "c1", "corp:hq");
    const c2 = instantiateCard("hedge-fund", "c2", "corp:hq");
    s.cards["c1"] = c1;
    s.cards["c2"] = c2;
    s.corp.hand = ["c1", "c2"];
    s.turn.hqBreachesThisTurn = 0;
    s.run = {
      attackedServerId: "hq",
      phase: "success",
      breaching: true,
      position: null,
      successful: true,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: null,
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
    };
    beginBreachAccess(s);
    expect(s.run!.randomAccessLimit).toBe(2);
    expect(s.log.some((l) => l.includes("Docklands Pass"))).toBe(true);

    pass.bonusAccessOnFirstHqBreachThisTurn = undefined;
    s.turn.hqBreachesThisTurn = 0;
    s.run = {
      attackedServerId: "hq",
      phase: "success",
      breaching: true,
      position: null,
      successful: true,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: null,
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
    };
    beginBreachAccess(s);
    expect(s.run!.randomAccessLimit).toBe(1);
  });
});
