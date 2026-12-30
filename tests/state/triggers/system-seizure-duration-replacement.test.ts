/**
 * System Seizure: mandatory strength-increase interrupt grants a run-duration
 * rewrite on the first would-increase each turn (CR 9.9.5a / 9.9.9).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  effectiveBreakerStrength,
  evalEffect,
  fx,
  instantiateCard,
} from "../../../src/index.js";
import {
  LINGERING_KIND_BREAKER_STRENGTH_CHECKPOINT,
  LINGERING_KIND_BREAKER_STRENGTH_ENCOUNTER,
  LINGERING_KIND_BREAKER_STRENGTH_RUN,
  lingeringBreakerStrengthOfKind,
} from "../../../src/state/continuous/lingeringEffects.js";

import type { GameState } from "../../../src/index.js";
import { CR } from "../../../src/timing/labels.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function encounterRun(s: GameState): void {
  s.run = {
    attackedServerId: "hq",
    phase: "encounter_ice",
    position: 0,
    successful: false,
    accessedCardIds: [],
    accessCandidates: [],
    randomAccessLimit: null,
    encounter: { iceId: "ice-1", broken: [false] },
    endedTheRun: false,
    cannotJackOut: false,
    accessingCardId: null,
  };
}

describe("System Seizure duration replacement (CR 9.9.9)", () => {
  it("opens an interrupt window and rewrites the first pump to run duration", () => {
    let s = createInitialState();
    s = structuredClone(s);
    const corr = instantiateCard("corroder", "corr-1", "runner:installed");
    const seizure = instantiateCard(
      "system-seizure",
      "ss-1",
      "runner:play-area",
    );
    s.cards["corr-1"] = corr;
    s.cards["ss-1"] = seizure;
    s.runner.installed = ["corr-1"];
    s.runner.playArea = ["ss-1"];
    encounterRun(s);

    const first = evalEffect(
      { state: s, sourceId: "corr-1" },
      fx.do({ kind: "pump_strength", amount: 1 }),
    );
    expect(first.ok).toBe(true);
    expect(s.pendingStrengthIncrease).toBeNull();
    expect(s.turn.systemSeizureFiredThisTurn).toBe(true);
    expect(s.run?.strengthDurationRunInsteadBreakerIds).toContain("corr-1");
    expect(
      lingeringBreakerStrengthOfKind(
        s,
        "corr-1",
        LINGERING_KIND_BREAKER_STRENGTH_RUN,
      ),
    ).toBe(1);
    expect(
      lingeringBreakerStrengthOfKind(
        s,
        "corr-1",
        LINGERING_KIND_BREAKER_STRENGTH_ENCOUNTER,
      ),
    ).toBe(0);
    const joined = s.log.join("\n");
    expect(joined).toContain("interrupt window");
    expect(joined).toContain(CR.ordinalWould.number);
    expect(joined).toContain("System Seizure");

    const second = evalEffect(
      { state: s, sourceId: "corr-1" },
      fx.do({ kind: "pump_strength", amount: 1 }),
    );
    expect(second.ok).toBe(true);
    expect(
      lingeringBreakerStrengthOfKind(
        s,
        "corr-1",
        LINGERING_KIND_BREAKER_STRENGTH_RUN,
      ),
    ).toBe(2);
    expect(
      lingeringBreakerStrengthOfKind(
        s,
        "corr-1",
        LINGERING_KIND_BREAKER_STRENGTH_ENCOUNTER,
      ),
    ).toBe(0);
  });

  it("does not rewrite a second icebreaker's pumps until its own first increase", () => {
    let s = createInitialState();
    s = structuredClone(s);
    const corr = instantiateCard("corroder", "corr-1", "runner:installed");
    const yog = instantiateCard("gordian-blade", "gord-1", "runner:installed");
    const seizure = instantiateCard(
      "system-seizure",
      "ss-1",
      "runner:play-area",
    );
    s.cards["corr-1"] = corr;
    s.cards["gord-1"] = yog;
    s.cards["ss-1"] = seizure;
    s.runner.installed = ["corr-1", "gord-1"];
    s.runner.playArea = ["ss-1"];
    encounterRun(s);

    expect(
      evalEffect(
        { state: s, sourceId: "corr-1" },
        fx.do({ kind: "pump_strength", amount: 1 }),
      ).ok,
    ).toBe(true);
    expect(s.run?.strengthDurationRunInsteadBreakerIds).toEqual(["corr-1"]);

    // First increase this turn already happened — Gordian does not get the grant.
    expect(
      evalEffect(
        { state: s, sourceId: "gord-1" },
        fx.do({ kind: "pump_strength", amount: 1 }),
      ).ok,
    ).toBe(true);
    expect(s.run?.strengthDurationRunInsteadBreakerIds).toEqual(["corr-1"]);
    expect(
      lingeringBreakerStrengthOfKind(
        s,
        "gord-1",
        LINGERING_KIND_BREAKER_STRENGTH_ENCOUNTER,
      ),
    ).toBe(1);
    expect(
      lingeringBreakerStrengthOfKind(
        s,
        "gord-1",
        LINGERING_KIND_BREAKER_STRENGTH_RUN,
      ),
    ).toBe(0);
  });

  it("counts the first would-increase outside a run without attaching a grant (CR 9.9.5a)", () => {
    let s = createInitialState();
    s = structuredClone(s);
    const corr = instantiateCard("corroder", "corr-1", "runner:installed");
    const seizure = instantiateCard(
      "system-seizure",
      "ss-1",
      "runner:play-area",
    );
    s.cards["corr-1"] = corr;
    s.cards["ss-1"] = seizure;
    s.runner.installed = ["corr-1"];
    s.runner.playArea = ["ss-1"];
    // No run.

    expect(
      evalEffect(
        { state: s, sourceId: "corr-1" },
        fx.do({ kind: "pump_strength", amount: 1 }),
      ).ok,
    ).toBe(true);
    expect(s.turn.systemSeizureFiredThisTurn).toBe(true);
    // Outside a run, encounter pumps fall back to checkpoint duration.
    expect(
      lingeringBreakerStrengthOfKind(
        s,
        "corr-1",
        LINGERING_KIND_BREAKER_STRENGTH_CHECKPOINT,
      ),
    ).toBe(1);
    expect(s.log.join("\n")).toContain("no run");

    encounterRun(s);
    expect(
      evalEffect(
        { state: s, sourceId: "corr-1" },
        fx.do({ kind: "pump_strength", amount: 1 }),
      ).ok,
    ).toBe(true);
    // Already fired this turn — no grant on the later in-run pump.
    expect(s.run?.strengthDurationRunInsteadBreakerIds ?? []).toEqual([]);
    expect(
      lingeringBreakerStrengthOfKind(
        s,
        "corr-1",
        LINGERING_KIND_BREAKER_STRENGTH_ENCOUNTER,
      ),
    ).toBe(1);
  });

  /** Dean Lister gives Corroder +1 for each card in a grip of `cards`, with System Seizure in play. */
  function deanListerBoost(cards: number): GameState {
    const s = structuredClone(createInitialState());
    s.cards["corr-1"] = instantiateCard(
      "corroder",
      "corr-1",
      "runner:installed",
    );
    s.cards["ss-1"] = instantiateCard(
      "system-seizure",
      "ss-1",
      "runner:play-area",
    );
    s.runner.installed = ["corr-1"];
    s.runner.playArea = ["ss-1"];
    s.runner.hand = [];
    encounterRun(s);
    for (let n = 0; n < cards; n++) addToGrip(s, n);
    const boost = evalEffect(
      { state: s, sourceId: "corr-1" },
      fx.do({ kind: "boost_breakers", cardIds: ["corr-1"], per: "grip_card" }),
    );
    expect(boost.ok).toBe(true);
    return s;
  }

  function addToGrip(s: GameState, n: number): void {
    const id = `gamble-${n}`;
    s.cards[id] = instantiateCard("sure-gamble", id, "runner:grip");
    s.runner.hand.push(id);
  }

  it("+1 for each card in an empty grip increases nothing, so the first increase is still to come", () => {
    const s = deanListerBoost(0);
    expect(s.turn.systemSeizureFiredThisTurn ?? false).toBe(false);
    expect(effectiveBreakerStrength(s, "corr-1")).toBe(2);
    // The boost lasts, and counts a card drawn later in the run.
    addToGrip(s, 0);
    expect(effectiveBreakerStrength(s, "corr-1")).toBe(3);
  });

  it("+1 for the one card in the grip is the first increase of the turn", () => {
    const s = deanListerBoost(1);
    expect(s.turn.systemSeizureFiredThisTurn).toBe(true);
    expect(effectiveBreakerStrength(s, "corr-1")).toBe(3);
  });
});
