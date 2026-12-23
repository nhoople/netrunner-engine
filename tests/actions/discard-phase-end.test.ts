/**
 * The discard step (CR 5.6.3d, 5.7.2d, 5.1.4b): a "when your discard phase ends"
 * ability that asks a question pauses the step, and the answer lets the
 * step go on past it. Méliès U: Only the Brightest asks the Corp to set its
 * face secretly once, not again each time the step resumes (the bots' full
 * games with Méliès U stopped there for 1,700 steps).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  corpTurn,
  drive,
  fresh,
  installRunner,
  must,
  runnerTurn,
  setIdentity,
} from "../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run `npm run fetch-cr` before tests.");
  if (!cardsDataPresent()) throw new Error("Run `npm run fetch-cards`.");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The Corp's turn with Méliès U, at its discard step. */
function atCorpDiscard(): GameState {
  let s = corpTurn(fresh());
  setIdentity(s, "corp", "melies-u-only-the-brightest");
  s.corp.clicks = 1;
  s = must(s, { type: "basic_gain_credit" });
  return drive(s, (x) => x.timingKey === "corp.discard");
}

describe("the discard step resumes past a discard-phase-end choice (CR 5.6.3d)", () => {
  it("asks Méliès U's secret face once, then the Corp's turn goes on", () => {
    let s = atCorpDiscard();
    expect(s.timingKey).toBe("corp.discard");
    s = must(s, { type: "discard_to_hand_size" });
    // "When your discard phase ends, secretly set your identity": one choice.
    const faces = (s.pendingChoice?.options ?? []).map((o) => o.id);
    expect(faces).toEqual([
      "melies-face:hq",
      "melies-face:rd",
      "melies-face:archives",
    ]);
    const r = applyAction(s, {
      type: "choose_option",
      optionId: "melies-face:rd",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.cards[r.state.corp.identityId]!.meliesChosenBackFace).toBe(
      "rd",
    );
    // The step is over: the Corp is not asked to discard, or to choose, again.
    expect(r.state.pendingChoice ?? null).toBeNull();
    expect(r.state.timingKey).not.toBe("corp.discard");
    expect(
      legalActions(r.state).some((a) => a.type === "discard_to_hand_size"),
    ).toBe(false);
    expect(r.state.turn.discardStepDone).toBeUndefined();
  });
});

/**
 * The Runner's discard step with Mammon installed and 3 power counters on
 * it ("When your discard phase ends, remove all hosted power counters"), at
 * `done`: how far the step got before a choice paused it.
 */
function runnerDiscardWithMammon(done?: "flipBack"): GameState {
  const s = runnerTurn(fresh());
  s.timingKey = "runner.discard";
  installRunner(s, "mammon", "mammon").powerCounters = 3;
  s.turn.discardStepDone = done;
  return s;
}

describe("the Runner's discard step resumes past flipped Méliès U (CR 5.7.2d, 5.1.4b, 9.6.2)", () => {
  it("fires the Runner's discard-phase-end abilities when the step first runs", () => {
    const after = must(runnerDiscardWithMammon(), {
      type: "discard_to_hand_size",
    });
    expect(after.cards["mammon"]!.powerCounters ?? 0).toBe(0);
  });

  it("does not fire them again when the step resumes after the flip-back", () => {
    // The phase-end abilities fired, then Méliès U's "when the Runner's
    // discard phase ends, flip this identity" paused the step.
    const after = must(runnerDiscardWithMammon("flipBack"), {
      type: "discard_to_hand_size",
    });
    expect(after.cards["mammon"]!.powerCounters).toBe(3);
    expect(after.timingKey).not.toBe("runner.discard");
  });
});
