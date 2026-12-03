/**
 * Shared nested cost "unless" (CR 1.16.11b).
 * An unpayable cost resolves the instruction (CR 1.16.1b for tags).
 */
import { describe, expect, it, beforeAll } from "vitest";
import {
  applyAction,
  assertPinnedTag,
  createInitialState,
  CR,
  crDataPresent,
  evalEffect,
  fx,
  validateEffectTree,
} from "../../../src/index.js";
import type { Action } from "../../../src/state/types/actions.js";
import type { GameState } from "../../../src/state/types/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  assertPinnedTag("v26.03");
});

function must(state: GameState, action: Action): GameState {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.cites)}`);
  return r.state;
}

function withRun(credits = 5): GameState {
  const s = structuredClone(createInitialState());
  s.runner.credits = credits;
  s.run = {
    attackedServerId: "hq",
    phase: "encounter_ice",
    position: 0,
    successful: null,
    accessedCardIds: [],
    accessCandidates: [],
    randomAccessLimit: null,
    encounter: {
      iceId: "ice-1",
      broken: [false],
    },
    endedTheRun: false,
    cannotJackOut: false,
    accessingCardId: null,
  };
  s.cards["ice-1"] = {
    id: "ice-1",
    defId: "ice-1",
    title: "Unless Ice",
    type: "ice",
    side: "corp",
    zone: "server:hq:ice",
    installCost: 0,
    faceup: true,
    rezzed: true,
  };
  s.servers.hq.ice = ["ice-1"];
  return s;
}

describe("nested cost unless (CR 1.16.11b)", () => {
  it("cites the nested-cost rules", () => {
    expect(CR.nestedCostUnless.number).toBe("1.16.11b");
    expect(CR.costInterruptStaticMandatory.number).toBe("1.16.1b");
  });

  it("paying the cost does not resolve the instruction", () => {
    let s = withRun(5);
    const r = evalEffect(
      { state: s, sourceId: "ice-1" },
      fx.do({
        kind: "unless",
        payer: "runner",
        cost: fx.do({ kind: "lose_credits", side: "runner", amount: 1 }),
        instruction: fx.do({ kind: "end_the_run" }),
      }),
    );
    expect(r.ok).toBe(true);
    expect(s.pendingChoice?.options.map((o) => o.id).sort()).toEqual([
      "unless-instruction",
      "unless-pay",
    ]);
    s = must(s, { type: "choose_option", optionId: "unless-pay" });
    expect(s.runner.credits).toBe(4);
    expect(s.run?.endedTheRun).toBe(false);
  });

  it("declining the cost resolves the instruction", () => {
    let s = withRun(5);
    evalEffect(
      { state: s, sourceId: "ice-1" },
      fx.do({
        kind: "unless",
        payer: "runner",
        cost: fx.do({ kind: "lose_credits", side: "runner", amount: 1 }),
        instruction: fx.do({ kind: "end_the_run" }),
      }),
    );
    s = must(s, { type: "choose_option", optionId: "unless-instruction" });
    expect(s.runner.credits).toBe(5);
    expect(s.run).toBeFalsy();
  });

  it("resolves the instruction when the cost cannot be paid", () => {
    const s = withRun(0);
    const r = evalEffect(
      { state: s, sourceId: "ice-1" },
      fx.do({
        kind: "unless",
        payer: "runner",
        cost: fx.do({ kind: "lose_credits", side: "runner", amount: 1 }),
        instruction: fx.do({ kind: "end_the_run" }),
      }),
    );
    expect(r.ok).toBe(true);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.run?.endedTheRun).toBe(true);
  });

  it("treats an empty cost as paid", () => {
    const s = withRun(5);
    const r = evalEffect(
      { state: s, sourceId: "ice-1" },
      fx.do({
        kind: "unless",
        payer: "runner",
        cost: fx.do({ kind: "lose_credits", side: "runner", amount: 0 }),
        instruction: fx.do({ kind: "end_the_run" }),
      }),
    );
    expect(r.ok).toBe(true);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.run?.endedTheRun).toBe(false);
  });

  it("resolves the instruction when a tag cost is unpayable (CR 1.16.1b)", () => {
    const s = withRun(5);
    s.cards[s.runner.identityId]!.preventFirstTagEachRun = true;
    s.turn.tagsGivenThisTurn = 0;
    const r = evalEffect(
      { state: s, sourceId: "ice-1" },
      fx.do({
        kind: "unless",
        payer: "runner",
        cost: fx.do({ kind: "give_tags", amount: 1 }),
        instruction: fx.do({ kind: "end_the_run" }),
      }),
    );
    expect(r.ok).toBe(true);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.runner.tags).toBe(0);
    expect(s.run?.endedTheRun).toBe(true);
  });

  it("treats a credit payment primitive as the nested cost", () => {
    const s = withRun(0);
    const r = evalEffect(
      { state: s, sourceId: "ice-1" },
      fx.do({
        kind: "unless",
        payer: "runner",
        cost: fx.do({ kind: "runner_pay_credits", amount: 1 }),
        instruction: fx.do({ kind: "end_the_run" }),
      }),
    );
    expect(r.ok).toBe(true);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.run?.endedTheRun).toBe(true);
  });

  it("fails closed on a cost that is not a nested payment", () => {
    const s = withRun(5);
    const r = evalEffect(
      { state: s, sourceId: "ice-1" },
      fx.do({
        kind: "unless",
        payer: "runner",
        cost: fx.do({ kind: "draw", side: "runner", amount: 1 }),
        instruction: fx.do({ kind: "end_the_run" }),
      }),
    );
    expect(r.ok).toBe(false);
    expect(s.run?.endedTheRun).toBe(false);
  });

  it("ends the run when the Runner has nothing installed to trash", () => {
    const s = withRun(5);
    s.runner.installed = [];
    const r = evalEffect(
      { state: s, sourceId: "ice-1" },
      fx.do({
        kind: "unless",
        payer: "runner",
        cost: fx.do({ kind: "trash_installed_runner", pick: "choose" }),
        instruction: fx.do({ kind: "end_the_run" }),
      }),
    );
    expect(r.ok).toBe(true);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.run?.endedTheRun).toBe(true);
  });

  it("offers a shuffle of an empty grip (CR 1.16.11b)", () => {
    const s = withRun(5);
    s.runner.hand = [];
    const r = evalEffect(
      { state: s, sourceId: "ice-1" },
      fx.do({
        kind: "unless",
        payer: "runner",
        cost: fx.do({ kind: "shuffle_all_grip_into_stack" }),
        instruction: fx.do({ kind: "end_the_run" }),
      }),
    );
    expect(r.ok).toBe(true);
    expect(s.pendingChoice?.options.map((o) => o.id).sort()).toEqual([
      "unless-instruction",
      "unless-pay",
    ]);
    expect(s.run?.endedTheRun).toBe(false);
  });

  it("treats a zero per-agenda tally as an empty cost", () => {
    const s = withRun(5);
    s.runner.scoreArea = [];
    const effect = {
      op: "do" as const,
      action: {
        kind: "unless" as const,
        payer: "runner" as const,
        cost: {
          op: "do" as const,
          action: {
            kind: "lose_credits" as const,
            side: "runner" as const,
            amount: 0,
            tally: {
              count: "runner_score" as const,
              per: 2,
              side: "runner" as const,
            },
          },
        },
        instruction: {
          op: "do" as const,
          action: { kind: "end_the_run" as const },
        },
      },
    };
    expect(validateEffectTree(effect)).toBeNull();
    const r = evalEffect({ state: s, sourceId: "ice-1" }, effect);
    expect(r.ok).toBe(true);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.run?.endedTheRun).toBe(false);
  });

  it("ends the run when the per-agenda tally cannot be paid", () => {
    const s = withRun(1);
    s.runner.scoreArea = ["agenda-1", "agenda-2"];
    const r = evalEffect(
      { state: s, sourceId: "ice-1" },
      fx.do({
        kind: "unless",
        payer: "runner",
        cost: fx.do({
          kind: "lose_credits",
          side: "runner",
          amount: 0,
          tally: { count: "runner_score", per: 2, side: "runner" },
        }),
        instruction: fx.do({ kind: "end_the_run" }),
      }),
    );
    expect(r.ok).toBe(true);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.run?.endedTheRun).toBe(true);
    expect(s.runner.credits).toBe(1);
  });

  it("rejects an unknown primitive nested in the cost", () => {
    const err = validateEffectTree({
      op: "do",
      action: {
        kind: "unless",
        payer: "runner",
        cost: { op: "do", action: { kind: "not_a_real_cost" } },
        instruction: { op: "do", action: { kind: "end_the_run" } },
      },
    });
    expect(err).toMatch(/not_a_real_cost/);
  });
  describe("a cost with several parts is paid in full or not at all", () => {
    const clickAndCredits = (): ReturnType<typeof fx.do> =>
      fx.do({
        kind: "unless",
        payer: "runner",
        cost: fx.seq(
          fx.do({ kind: "lose_clicks", side: "runner", amount: 1 }),
          fx.do({ kind: "lose_credits", side: "runner", amount: 2 }),
        ),
        instruction: fx.do({ kind: "end_the_run" }),
      });

    it("validates", () => {
      expect(validateEffectTree(clickAndCredits())).toBeNull();
    });

    it("pays every part and skips the instruction", () => {
      let s = withRun(5);
      s.runner.clicks = 2;
      const r = evalEffect({ state: s, sourceId: "ice-1" }, clickAndCredits());
      expect(r.ok).toBe(true);
      expect(s.pendingChoice?.options.map((o) => o.id).sort()).toEqual([
        "unless-instruction",
        "unless-pay",
      ]);
      expect(
        s.pendingChoice?.options.find((o) => o.id === "unless-pay")?.label,
      ).toBe("Spend 1 [click] and pay 2¢");
      s = must(s, { type: "choose_option", optionId: "unless-pay" });
      expect(s.runner.clicks).toBe(1);
      expect(s.runner.credits).toBe(3);
      expect(s.run?.endedTheRun).toBe(false);
    });

    it("resolves the instruction when one part cannot be paid", () => {
      const noClicks = withRun(5);
      noClicks.runner.clicks = 0;
      expect(
        evalEffect({ state: noClicks, sourceId: "ice-1" }, clickAndCredits())
          .ok,
      ).toBe(true);
      expect(noClicks.pendingChoice).toBeNull();
      expect(noClicks.run?.endedTheRun).toBe(true);
      expect(noClicks.runner.credits).toBe(5);

      const noCredits = withRun(1);
      noCredits.runner.clicks = 3;
      expect(
        evalEffect({ state: noCredits, sourceId: "ice-1" }, clickAndCredits())
          .ok,
      ).toBe(true);
      expect(noCredits.pendingChoice).toBeNull();
      expect(noCredits.run?.endedTheRun).toBe(true);
      expect(noCredits.runner.clicks).toBe(3);
      expect(noCredits.runner.credits).toBe(1);
    });
  });
});
