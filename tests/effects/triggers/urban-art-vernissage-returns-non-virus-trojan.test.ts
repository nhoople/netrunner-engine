/**
 * Urban Art Vernissage adds an installed non-virus trojan to the grip when
 * the Runner's turn begins (written from the rules and the printed text
 * alone).
 *
 * Urban Art Vernissage: "When your turn begins, you may add 1 installed
 * non-virus trojan program to your grip. If you do, place 2[credit] on this
 * resource."
 * Hush: program, trojan. Tranquilizer: program, virus, trojan. Corroder:
 * program, icebreaker, fracter.
 *
 * CR 1.14.5: the Runner, who controls the ability, chooses. CR 1.15.2b:
 * only a valid target, an installed non-virus trojan program, may be
 * chosen, so only Hush is. "may" makes it optional (CR 9.6.9). Tranquilizer
 * also has a "when your turn begins" ability; with both pending in the same
 * reaction window the Runner triggers them in any order (CR 9.2.8d).
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { atRunnerAction, drive, must } from "../../rulings/rulings-helpers.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";

const UAV = "urban-art-vernissage-1";

/**
 * Corp turn 1: Ice Wall protecting HQ and Enigma protecting R&D (both
 * unrezzed). Runner turn 1: Hush on Ice Wall (when `withHush`),
 * Tranquilizer on Enigma and Corroder. Runner turn 2: Urban Art
 * Vernissage. Then play goes on to the start of Runner turn 3, where the
 * Runner chooses which pending turn-begin ability to trigger first.
 */
function toRunnerTurnThree(withHush: boolean): GameState {
  let s = newGame({
    hq: ["ice-wall", "enigma"],
    grip: [
      ...(withHush ? ["hush"] : []),
      "tranquilizer",
      "corroder",
      "urban-art-vernissage",
    ],
  });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "enigma-1", { ice: "rd" });
  s = toRunnerAction(s);
  if (withHush) {
    s = act(s, {
      type: "basic_install",
      cardId: "hush-1",
      destination: { kind: "host_ice", iceId: "ice-wall-1" },
    });
  }
  s = act(s, {
    type: "basic_install",
    cardId: "tranquilizer-1",
    destination: { kind: "host_ice", iceId: "enigma-1" },
  });
  s = runnerInstall(s, "corroder-1");
  s = toRunnerAction(endTurn(s));
  s = act(s, { type: "basic_gain_credit" });
  s = runnerInstall(s, UAV);
  s = toCorpAction(endTurn(s));
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atRunnerAction);

  expect(s.activeSide).toBe("runner");
  expect(s.runner.installed).toEqual([
    ...(withHush ? ["hush-1"] : []),
    "tranquilizer-1",
    "corroder-1",
    UAV,
  ]);
  expect(s.cards[UAV]!.hostedCredits ?? 0).toBe(0);
  return s;
}

/** Trigger Urban Art Vernissage first of the pending turn-begin abilities. */
function triggerVernissage(s: GameState): GameState {
  expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("runner");
  const labels = (s.pendingChoice?.options ?? []).map((o) => o.label);
  expect(anyOrder(labels)).toEqual(
    anyOrder(["Tranquilizer", "Urban Art Vernissage"]),
  );
  const option = s.pendingChoice!.options.find(
    (o) => o.label === "Urban Art Vernissage",
  )!;
  return must(s, { type: "choose_option", optionId: option.id });
}

describe("Urban Art Vernissage at the start of the Runner's turn (Urban Art Vernissage, CR 1.14.5, 1.15.2b, 9.6.9, 9.2.8d)", () => {
  it("the Runner is offered Hush or decline, not Tranquilizer (a virus) or Corroder (not a trojan); picking Hush adds it to the grip and places exactly 2 credits", () => {
    let s = triggerVernissage(toRunnerTurnThree(true));

    expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.sourceId).toBe(UAV);
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["return:hush-1", "decline"]),
    );
    for (const option of s.pendingChoice?.options ?? []) {
      expect(option.id).not.toContain("tranquilizer");
      expect(option.id).not.toContain("corroder");
    }

    s = must(s, { type: "choose_option", optionId: "return:hush-1" });

    expect(s.pendingChoice).toBeNull();
    expect(s.cards["hush-1"]!.zone).toBe("runner:grip");
    expect(s.runner.hand).toContain("hush-1");
    expect(s.runner.installed).not.toContain("hush-1");
    expect(s.cards[UAV]!.hostedCredits).toBe(2);
    expect(s.runner.installed).toEqual(["tranquilizer-1", "corroder-1", UAV]);
  });

  it("control: the Runner declines; Hush stays installed and Urban Art Vernissage holds 0 credits", () => {
    let s = triggerVernissage(toRunnerTurnThree(true));
    expect(s.pendingChoice?.sourceId).toBe(UAV);

    s = must(s, { type: "choose_option", optionId: "decline" });

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toContain("hush-1");
    expect(s.cards["hush-1"]!.hostId).toBe("ice-wall-1");
    expect(s.runner.hand).not.toContain("hush-1");
    expect(s.cards[UAV]!.hostedCredits ?? 0).toBe(0);
  });

  it("control: with only Tranquilizer and Corroder installed, triggering Urban Art Vernissage asks nothing, and nothing moves", () => {
    let s = triggerVernissage(toRunnerTurnThree(false));

    expect(s.pendingChoice).toBeNull();
    s = toRunnerAction(s);
    expect(s.runner.installed).toEqual(["tranquilizer-1", "corroder-1", UAV]);
    expect(s.runner.hand).not.toContain("tranquilizer-1");
    expect(s.runner.hand).not.toContain("corroder-1");
    expect(s.cards[UAV]!.hostedCredits ?? 0).toBe(0);
  });
});
