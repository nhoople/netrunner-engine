/**
 * Blanked Apex: Invasive Predator, Vulnerability Audit and Gene
 * Conditioning Shoppe lose their locks and their genetics rule
 * (CR 9.12.1d). Each test sets the game up by legal actions
 * (tests/helpers/game.ts), takes the action the card changes with the card
 * as printed and then blanked (`unblankedThenBlanked`), and checks what a
 * player sees: cards in the rig or a score area, and credits.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  applyAction,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  newGame,
  endTurn,
  play,
  runnerInstall,
} from "../helpers/game.js";
import { putCard, replaceIdentity } from "../helpers/setup.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * Play on passively to the Runner's first action, as `toRunnerAction` does,
 * declining each optional ability offered on the way (Apex's "When your
 * turn begins, you may install 1 card from your grip facedown").
 */
function toRunnerActionDeclining(s: GameState): GameState {
  for (let step = 0; step < 200; step++) {
    if (
      s.activeSide === "runner" &&
      s.timingKey === "runner.takeAction" &&
      !s.run &&
      !s.pendingChoice
    ) {
      return s;
    }
    const legal = legalActions(s);
    const next = s.pendingChoice
      ? legal.find(
          (a) => a.type === "choose_option" && a.optionId === "decline",
        )
      : (legal.find((a) => a.type === "keep_starting_hand") ??
        legal.find((a) => a.type === "basic_gain_credit") ??
        legal.find((a) => a.type === "discard_to_hand_size") ??
        legal.find((a) => a.type === "pass_window"));
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(result.error);
    s = result.state;
  }
  throw new Error("the Runner's action was not reached");
}

/** Take `action` when it is legal: the state after it, or the state given when it is refused. */
function tryAction(
  s: GameState,
  action: Parameters<typeof applyAction>[1],
): GameState {
  const result = applyAction(s, action);
  return result.ok ? result.state : s;
}

describe("blanked install and score locks (CR 9.12.1d)", () => {
  it("Apex: the Runner cannot install a non-virtual resource, and can once Apex is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ grip: ["armitage-codebusting"] });
        // The Runner's identity is a starting zone (CR 1.6.1); Apex takes
        // it before the Runner's first turn.
        const apex = putCard(s, "apex-invasive-predator", "runner:identity");
        replaceIdentity(s, "runner", apex.id);
        s = toRunnerActionDeclining(s);
        return s;
      },
      "apex-invasive-predator-1",
      // Armitage Codebusting is a job resource, not virtual. It costs 1.
      (s) =>
        tryAction(s, {
          type: "basic_install",
          cardId: "armitage-codebusting-1",
          destination: { kind: "installed" },
        }),
    );
    expect(unblanked.after.runner.installed).not.toContain(
      "armitage-codebusting-1",
    );
    expect(unblanked.after.runner.hand).toContain("armitage-codebusting-1");
    expect(blanked.after.runner.installed).toContain("armitage-codebusting-1");
  });

  it("Vulnerability Audit: it cannot be scored the turn it was installed, and can once it is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["vulnerability-audit", "biotic-labor", "biotic-labor"],
        });
        // Each Biotic Labor costs 4; how the Corp got the credits is not
        // what this is about.
        s.corp.credits = 15;
        // Biotic Labor: "Gain [click][click]." Two of them leave the Corp 5
        // clicks: one to install, four to advance.
        s = play(s, "biotic-labor-1");
        s = play(s, "biotic-labor-2");
        s = corpInstall(s, "vulnerability-audit-1", "new");
        for (let i = 0; i < 4; i++) s = advance(s, "vulnerability-audit-1");
        expect(s.cards["vulnerability-audit-1"]!.advancementCounters).toBe(4);
        return s;
      },
      "vulnerability-audit-1",
      (s) =>
        tryAction(s, { type: "score_agenda", cardId: "vulnerability-audit-1" }),
    );
    expect(unblanked.after.corp.scoreArea).not.toContain(
      "vulnerability-audit-1",
    );
    expect(blanked.after.corp.scoreArea).toContain("vulnerability-audit-1");
  });
});

describe("blanked genetics rule (CR 9.12.1d)", () => {
  it("Gene Conditioning Shoppe: Symmetrical Visage also gains 1 credit the second time the Runner clicks to draw in a turn, and not once Gene Conditioning Shoppe is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(
          newGame({ grip: ["gene-conditioning-shoppe", "symmetrical-visage"] }),
        );
        s = runnerInstall(s, "gene-conditioning-shoppe-1");
        s = runnerInstall(s, "symmetrical-visage-1");
        expect(s.runner.deck.length).toBeGreaterThanOrEqual(2);
        return s;
      },
      "gene-conditioning-shoppe-1",
      // Symmetrical Visage (genetics): "The first time you spend [click] to
      // draw 1 card (not through a card ability) each turn, gain 1[credit]."
      (s) => act(act(s, { type: "basic_draw" }), { type: "basic_draw" }),
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits + 2,
    );
    expect(blanked.after.runner.credits).toBe(
      blanked.before.runner.credits + 1,
    );
  });
});
