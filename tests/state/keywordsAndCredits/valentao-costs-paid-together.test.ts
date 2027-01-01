/**
 * Valentão's additional rez cost is paid together with its credits, and the
 * ability it sets off resolves after the whole cost (CR 1.16.10b, 1.16.3).
 *
 * - Valentão (rez cost 5): "As an additional cost to rez this ice, take 1 bad
 *   publicity or remove 1 tag."
 * - Raymond Flint: "Whenever the Corp takes bad publicity, breach HQ. You
 *   cannot access cards in the root of HQ during this breach."
 * - Executive Boot Camp: "When your turn begins, you may rez a card, lowering
 *   the rez cost by 1[credit]."
 *
 * CR 1.16.10b: "A player must pay all additional costs simultaneously with
 * the cost that is being added to [...]. If they cannot pay for all of the
 * costs at once, then they do not pay any of the costs and the corresponding
 * effects cannot occur."
 * CR 8.1.2e: "To resolve rezzing a card, the Corp pays its rez cost
 * (accounting for any modifiers or additional costs), a checkpoint occurs (as
 * required by rule 10.3.4), then the Corp turns the card faceup."
 * CR 9.6.5a: "If any have, a reaction window opens to resolve those abilities
 * (See section 10.3). This reaction window is fully resolved and closed
 * before the game proceeds to the next instruction of the original effect or
 * game rule."
 *
 * So Raymond Flint's breach comes right after the 5 credits and the bad
 * publicity, and before Valentão is turned faceup.
 */
import { describe, expect, it } from "vitest";
import {
  HQ_RANDOM_CANDIDATE,
  applyAction,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { answerBreachOnly } from "../../../src/demo/passIdle.js";
import {
  corpInstall,
  newGame,
  optionFor,
  rez,
  runnerInstall,
  startRun,
  takeOffer,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { putCard, replaceIdentity, setZone } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const VALENTAO = "valentao-1";
const FLINT = "raymond-flint-1";
const CAMP = "executive-boot-camp-1";
const REZ: Action = { type: "rez_ice", cardId: VALENTAO };
const ACCESS_HQ: Action = { type: "access_card", cardId: HQ_RANDOM_CANDIDATE };
const TAKE_BP = "Take 1 bad publicity";
const REMOVE_TAG = "Remove 1 tag";

const canRez = (s: GameState): boolean =>
  legalActions(s).some((a) => a.type === "rez_ice" && a.cardId === VALENTAO);

/**
 * The Runner, with Raymond Flint installed, approaches the unrezzed Valentão
 * protecting R&D and has passed: the Corp has priority and may rez it.
 */
function approachingValentao(o: { credits: number; tags: number }): GameState {
  let s = newGame({
    hq: ["valentao", "hedge-fund", "hedge-fund"],
    grip: ["raymond-flint"],
  });
  s = corpInstall(s, VALENTAO, { ice: "rd" });
  s = runnerInstall(toRunnerAction(s), FLINT);
  // Set directly: how the Corp came by its credits and the Runner by the tag
  // is not what these tests are about.
  s.corp.credits = o.credits;
  s.runner.tags = o.tags;
  s = startRun(s, "rd", "approach_ice", 0);
  return step(s, { type: "pass_window" });
}

describe("Valentão's credits and its bad publicity or tag are paid together (CR 1.16.10b)", () => {
  it("Raymond Flint's breach of HQ comes at once after the Corp takes the bad publicity, with the 5 credits already spent (CR 1.16.10b, 1.16.3, 9.6.5a)", () => {
    const at = approachingValentao({ credits: 7, tags: 0 });
    const before = snapshot(at);
    const s = answerBreachOnly(step(at, REZ));
    expectStateDelta(before, s, {
      "corp.credits": -5,
      "corp.badPublicity": { to: 1 },
    });
    expect(legalActions(s)).toEqual([ACCESS_HQ]);
  });

  it("the same with a tag to remove, when the Corp chooses to take the bad publicity (CR 1.16.10b, 9.6.5a)", () => {
    const at = approachingValentao({ credits: 7, tags: 1 });
    const before = snapshot(at);
    let s = step(at, REZ);
    s = answerBreachOnly(step(s, optionFor(s, TAKE_BP)));
    expectStateDelta(before, s, {
      "corp.credits": -5,
      "corp.badPublicity": { to: 1 },
    });
    expect(s.runner.tags).toBe(1);
    expect(legalActions(s)).toEqual([ACCESS_HQ]);
  });

  it("Bribery's additional cost is still paid after the Corp has chosen the bad publicity (CR 1.16.10b)", () => {
    let s = newGame({ hq: ["valentao"], grip: ["bribery"] });
    s = corpInstall(s, VALENTAO, { ice: "rd" });
    s = toRunnerAction(s);
    s.corp.credits = 10;
    s.runner.tags = 1;
    s = step(s, { type: "play_event", cardId: "bribery-1", serverId: "rd" });
    s = step(s, optionFor(s, "X = 2"));
    for (let i = 0; i < 10 && !canRez(s); i += 1) {
      s = step(s, { type: "pass_window" });
    }
    const before = snapshot(s);
    s = step(s, REZ);
    s = step(s, optionFor(s, TAKE_BP));
    expect(s.cards[VALENTAO]!.rezzed).toBe(true);
    expect(s.runner.tags).toBe(1);
    // Rez cost 5 and Bribery's 2.
    expectStateDelta(before, s, {
      "corp.credits": -7,
      "corp.badPublicity": { to: 1 },
      [`cards.${VALENTAO}.rezzed`]: { to: true },
    });
  });

  it("Valentão is still facedown while Raymond Flint's breach resolves, and is rezzed when the breach is over (CR 8.1.2e, 9.6.5a)", () => {
    let s = answerBreachOnly(
      step(approachingValentao({ credits: 7, tags: 0 }), REZ),
    );
    expect(legalActions(s)).toEqual([ACCESS_HQ]);
    expect(s.cards[VALENTAO]!.rezzed).toBe(false);
    s = step(s, ACCESS_HQ);
    s = step(s, { type: "finish_access" });
    expect(s.cards[VALENTAO]!.rezzed).toBe(true);
    expect(s.run?.attackedServerId).toBe("rd");
  });

  it("The Outfit's 3 credits wait for Raymond Flint's breach, and are gained once, before the rez goes on (CR 9.2.8b, 9.2.8d)", () => {
    const at = approachingValentao({ credits: 7, tags: 0 });
    const OUTFIT = "the-outfit-family-owned-and-operated";
    replaceIdentity(at, "corp", putCard(at, OUTFIT, "corp:identity").id);
    let s = answerBreachOnly(step(at, REZ));
    expect(legalActions(s)).toEqual([ACCESS_HQ]);
    expect(s.corp.credits).toBe(2);
    s = step(s, ACCESS_HQ);
    s = step(s, { type: "finish_access" });
    expect(s.corp.credits).toBe(5);
    expect(s.cards[VALENTAO]!.rezzed).toBe(true);
  });

  it("control: until the Corp chooses which additional cost to pay, no part of the cost is paid (CR 1.16.10b)", () => {
    const at = approachingValentao({ credits: 7, tags: 1 });
    const s = step(at, REZ);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.label))).toEqual(
      anyOrder([TAKE_BP, REMOVE_TAG]),
    );
    expect(s.corp.credits).toBe(7);
    expect(s.corp.badPublicity ?? 0).toBe(0);
    expect(s.runner.tags).toBe(1);
    expect(s.cards[VALENTAO]!.rezzed).toBe(false);
  });

  it("control: removing the tag instead spends the 5 credits with it, takes no bad publicity and breaches nothing (CR 1.16.10b)", () => {
    const at = approachingValentao({ credits: 7, tags: 1 });
    const before = snapshot(at);
    let s = step(at, REZ);
    s = step(s, optionFor(s, REMOVE_TAG));
    expectStateDelta(before, s, {
      "corp.credits": -5,
      "runner.tags": -1,
      [`cards.${VALENTAO}.rezzed`]: { from: false, to: true },
    });
    expect(s.corp.badPublicity ?? 0).toBe(0);
    expect(legalActions(s)).not.toContainEqual(ACCESS_HQ);
    expect(s.pendingChoice).toBeNull();
  });

  it.each([0, 1])(
    "control: with 4 credits and %i tags the Corp cannot rez Valentão, and an attempt takes no bad publicity, tag or credits (CR 1.16.10b)",
    (tags) => {
      const s = approachingValentao({ credits: 4, tags });
      expect(legalActions(s)).not.toContainEqual(REZ);
      expect(applyAction(s, REZ).ok).toBe(false);
      expect(s.corp.credits).toBe(4);
      expect(s.corp.badPublicity ?? 0).toBe(0);
      expect(s.runner.tags).toBe(tags);
      expect(s.cards[VALENTAO]!.rezzed).toBe(false);
    },
  );
});

describe("Valentão rezzed by an ability, with no run in progress (CR 8.1.2d, 8.1.2e)", () => {
  it("control: Raymond Flint's breach of HQ resolves after the 4 credits and the bad publicity are paid and before Valentão is turned faceup (CR 1.16.10b, 8.1.2e)", () => {
    let s = newGame({
      hq: ["valentao", "executive-boot-camp", "hedge-fund", "hedge-fund"],
      grip: ["raymond-flint"],
    });
    s = corpInstall(s, VALENTAO, { ice: "rd" });
    s = rez(corpInstall(s, CAMP, "new"), CAMP);
    s = runnerInstall(toRunnerAction(s), FLINT);
    // Set directly: how the Corp came by its credits is not what this is about.
    s.corp.credits = 7;
    s = toTurnBeginChoice(s, "corp");
    const before = snapshot(s);
    const offers = s.pendingChoice!.options.filter((o) =>
      o.label.startsWith("Rez Valentão for 4¢"),
    );
    expect(offers).toHaveLength(1);
    s = answerBreachOnly(
      step(s, { type: "choose_option", optionId: offers[0]!.id }),
    );
    expectStateDelta(before, s, {
      "corp.credits": -4,
      "corp.badPublicity": { to: 1 },
    });
    expect(legalActions(s)).toEqual([ACCESS_HQ]);
    expect(s.cards[VALENTAO]!.rezzed).toBe(false);
    s = step(step(s, ACCESS_HQ), { type: "finish_access" });
    expect(s.cards[VALENTAO]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(before.corp.credits - 4);
  });
});

describe("what waits for the breach that Valentão's cost caused (CR 9.2.8d, 10.3.2)", () => {
  it("The Outfit's 3 credits come once the breach is over, not when a question asked during it is answered", () => {
    let s = newGame({
      hq: ["valentao", "snare"],
      grip: ["raymond-flint", "sure-gamble", "sure-gamble", "sure-gamble"],
      corpIdentity: "the-outfit-family-owned-and-operated",
    });
    s = corpInstall(s, VALENTAO, { ice: "rd" });
    s = runnerInstall(toRunnerAction(s), FLINT);
    // Set directly: Snare! is the only card the breach can access.
    setZone(s, "corp:hq", ["snare-1"]);
    s.corp.credits = 20;
    s = startRun(s, "rd", "approach_ice", 0);
    s = step(step(s, { type: "pass_window" }), REZ);
    s = walk(s, (x) => x.pendingChoice?.sourceId === "snare-1");
    expect(s.corp.credits).toBe(20 - 5);
    s = takeOffer(s);
    // Snare! is paid for and resolves; the breach is not over yet.
    expect(s.corp.credits).toBe(20 - 5 - 4);
    expect(s.cards[VALENTAO]!.rezzed).toBe(false);
    s = walk(s, (x) => x.cards[VALENTAO]!.rezzed === true);
    expect(s.corp.credits).toBe(20 - 5 - 4 + 3);
    expect(s.run?.attackedServerId).toBe("rd");
  });
});
