/**
 * choose_card binds the announced card into one effect (CR 1.15.2, 1.15.4).
 * A hidden zone is not a choice (CR 1.21.2). No valid target skips the
 * instruction (CR 1.15.3).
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
  instantiateCard,
  validateEffectTree,
} from "../../../src/index.js";
import type { Action } from "../../../src/state/types/actions.js";
import type { GameState } from "../../../src/state/types/game.js";
import { newRemote, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  assertPinnedTag("v26.03");
});

function must(state: GameState, action: Action): GameState {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.cites)}`);
  return r.state;
}

function hqState(): GameState {
  const s = structuredClone(createInitialState());
  const agenda = instantiateCard("hostile-takeover", "agenda-1", "corp:hq");
  const op = instantiateCard("hedge-fund", "op-1", "corp:hq");
  s.cards["agenda-1"] = agenda;
  s.cards["op-1"] = op;
  s.corp.hand.push("agenda-1", "op-1");
  return s;
}

describe("choose_card (CR 1.15.2)", () => {
  it("cites target announcement", () => {
    expect(CR.announceTargets.number).toBe("1.15.2");
    expect(CR.targetsGone.number).toBe("1.15.3");
    expect(CR.look.number).toBe("1.21.2");
  });

  it("substitutes the chosen card into the following effect", () => {
    let s = hqState();
    const r = evalEffect(
      { state: s, sourceId: s.corp.identityId },
      fx.do({
        kind: "choose_card",
        chooser: "corp",
        zone: "hq",
        then: fx.do({ kind: "trash_hq_card", cardId: "$chosen" }),
      }),
    );
    expect(r.ok).toBe(true);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const agenda = s.pendingChoice?.options.find(
      (o) => o.id === "choose-card:agenda-1",
    );
    expect(agenda?.label).toBe("Hostile Takeover");
    expect(agenda?.effect).toEqual(
      fx.do({ kind: "trash_hq_card", cardId: "agenda-1" }),
    );
    s = must(s, { type: "choose_option", optionId: "choose-card:agenda-1" });
    expect(s.corp.hand).toEqual(["op-1"]);
    expect(s.corp.discardPile).toContain("agenda-1");
  });

  it("offers only cards of the requested type", () => {
    const s = hqState();
    evalEffect(
      { state: s, sourceId: s.corp.identityId },
      fx.do({
        kind: "choose_card",
        chooser: "corp",
        zone: "hq",
        cardType: "agenda",
        then: fx.do({ kind: "trash_hq_card", cardId: "$chosen" }),
      }),
    );
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual([
      "choose-card:agenda-1",
    ]);
  });

  it("does not resolve the following effect when the player declines", () => {
    let s = hqState();
    evalEffect(
      { state: s, sourceId: s.corp.identityId },
      fx.do({
        kind: "choose_card",
        chooser: "corp",
        zone: "hq",
        optional: true,
        then: fx.do({ kind: "trash_hq_card", cardId: "$chosen" }),
      }),
    );
    expect(
      s.pendingChoice?.options.some((o) => o.id === "choose-card-decline"),
    ).toBe(true);
    s = must(s, { type: "choose_option", optionId: "choose-card-decline" });
    expect(s.corp.hand).toEqual(["agenda-1", "op-1"]);
  });

  it("does not let the Runner choose a hidden card in HQ", () => {
    const s = hqState();
    const r = evalEffect(
      { state: s, sourceId: s.corp.identityId },
      fx.do({
        kind: "choose_card",
        chooser: "runner",
        zone: "hq",
        then: fx.do({ kind: "trash_hq_card", cardId: "$chosen" }),
      }),
    );
    expect(r.ok).toBe(false);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.hand).toEqual(["agenda-1", "op-1"]);
  });

  it("a subtype filter with no match in HQ still asks, offering only none: which cards have the subtype is hidden (CR 10.2.2a, 10.2.2b)", () => {
    const s = hqState();
    evalEffect(
      { state: s, sourceId: s.corp.identityId },
      fx.do({
        kind: "choose_card",
        chooser: "corp",
        zone: "hq",
        includeSubtypes: ["bioroid"],
        then: fx.do({ kind: "trash_hq_card", cardId: "$chosen" }),
      }),
    );
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual([
      "hidden-zone:none",
    ]);
  });

  it("a 'may' with no valid target in HQ offers one way to take nothing, not a second decline (CR 10.2.2b)", () => {
    const s = hqState();
    evalEffect(
      { state: s, sourceId: s.corp.identityId },
      fx.do({
        kind: "choose_card",
        chooser: "corp",
        zone: "hq",
        cardType: "ice",
        optional: true,
        then: fx.do({ kind: "trash_hq_card", cardId: "$chosen" }),
      }),
    );
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual([
      "hidden-zone:none",
    ]);
  });

  it("a rezzed-only choice with no rezzed card is not asked: whether a card is rezzed is open (CR 10.2.3a)", () => {
    const s = structuredClone(createInitialState());
    newRemote(s, "remote-1");
    const pad = putCard(s, "pad-campaign", "server:remote-1:root");
    const r = evalEffect(
      { state: s, sourceId: s.corp.identityId },
      fx.do({
        kind: "choose_card",
        chooser: "corp",
        zone: "remote_root",
        rezzedOnly: true,
        then: fx.do({ kind: "trash_hq_card", cardId: "$chosen" }),
      }),
    );
    expect(r.ok).toBe(true);
    expect(pad.rezzed).toBe(false);
    expect(s.pendingChoice ?? null).toBeNull();
  });

  it("with no valid target in HQ, still asks, offering only none: skipping would tell the Runner HQ holds no ice (CR 10.2.2b)", () => {
    const s = hqState();
    const r = evalEffect(
      { state: s, sourceId: s.corp.identityId },
      fx.do({
        kind: "choose_card",
        chooser: "corp",
        zone: "hq",
        cardType: "ice",
        then: fx.do({ kind: "trash_hq_card", cardId: "$chosen" }),
      }),
    );
    expect(r.ok).toBe(true);
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual([
      "hidden-zone:none",
    ]);
    expect(s.corp.hand).toEqual(["agenda-1", "op-1"]);
  });

  it("rejects an unknown primitive in the bound effect", () => {
    const err = validateEffectTree({
      op: "do",
      action: {
        kind: "choose_card",
        chooser: "corp",
        zone: "hq",
        then: { op: "do", action: { kind: "not_a_real_effect" } },
      },
    });
    expect(err).toMatch(/not_a_real_effect/);
  });
});
