/**
 * A facedown installed Runner card has no active abilities, so trashing it
 * does not fire its "when this is trashed" ability (CR 8.1.4a, 9.1.8g).
 *
 * Tri-maf Contact: "When this resource is trashed, suffer 3 meat damage."
 * Apex: Invasive Predator: "When your turn begins, you may install 1 card
 * from your grip facedown."
 * Endless Hunger: "Interface → Trash 1 installed card: Break 1 '[subroutine]
 * End the run.' subroutine."
 *
 * CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 * characteristics ..., and their abilities are not active."
 * CR 9.1.8g: "If an active card moves to a zone where it is inactive, an
 * ability of that card with a trigger condition that is met by this zone
 * change remains active in the card's new location until any corresponding
 * instances of the ability resolve." The exception is for an active card
 * only: a facedown Tri-maf Contact's ability was not active when it was
 * trashed, so it does not become pending, and the Runner suffers no meat
 * damage. A faceup one, trashed the same way, deals the 3 meat damage.
 */
import { describe, expect, it } from "vitest";
import { trashCard, type GameState } from "../../../src/index.js";
import { checkpointAfterInstruction } from "../../../src/legality/checkpoints.js";
import {
  act,
  corpInstall,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { atRunnerAction, drive } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const GRIP = [
  "tri-maf-contact",
  "endless-hunger",
  "sure-gamble",
  "sure-gamble",
  "sure-gamble",
  "sure-gamble",
];

/** Ice Wall protecting HQ, installed by the Corp on its first turn. */
function withIceWall(runnerIdentity?: string): GameState {
  const s = newGame({
    hq: ["ice-wall"],
    grip: GRIP,
    ...(runnerIdentity ? { runnerIdentity } : {}),
  });
  return corpInstall(s, "ice-wall-1", { ice: "hq" });
}

/**
 * Encounter the rezzed Ice Wall and pay Endless Hunger's cost by trashing
 * Tri-maf Contact. Returns the state before the payment and after it.
 */
function trashTriMafWithEndlessHunger(s: GameState) {
  s = runnerInstall(s, "endless-hunger-1");
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  s = act(s, {
    type: "use_paid_ability",
    cardId: "endless-hunger-1",
    abilityId: "endless-hunger-break",
  });
  const option = s.pendingChoice?.options.find((o) =>
    o.id.includes("tri-maf-contact-1"),
  );
  expect(
    option,
    "Tri-maf Contact is offered as the card to trash",
  ).toBeDefined();
  const before = snapshot(s);
  const after = act(s, { type: "choose_option", optionId: option!.id });
  expect(after.runner.discardPile).toContain("tri-maf-contact-1");
  return { before, after };
}

/** Apex installs Tri-maf Contact facedown at the start of the Runner's turn. */
function withFacedownTriMaf(): GameState {
  let s = withIceWall("apex-invasive-predator");
  // The Corp takes its other clicks as credits; at the Runner's turn
  // Apex offers its facedown install.
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atRunnerAction);
  s = act(s, { type: "choose_option", optionId: "accept" });
  const facedown = s.pendingChoice?.options.find((o) =>
    o.id.includes("tri-maf-contact-1"),
  );
  expect(facedown).toBeDefined();
  s = act(s, { type: "choose_option", optionId: facedown!.id });
  expect(s.runner.installed).toContain("tri-maf-contact-1");
  expect(s.cards["tri-maf-contact-1"]?.faceup).toBe(false);
  return s;
}

/**
 * A checkpoint trashes Tri-maf Contact (CR 10.3.1e), and the next
 * checkpoint marks any "when this is trashed" pending (CR 10.3.1a, 9.1.8g).
 */
function trashTriMafAtCheckpoint(s: GameState) {
  const before = snapshot(s);
  trashCard(s, "tri-maf-contact-1", { by: null, cause: "checkpoint" });
  checkpointAfterInstruction(s, "test.trash");
  checkpointAfterInstruction(s, "test.after");
  expect(s.runner.discardPile).toContain("tri-maf-contact-1");
  return { before, after: s };
}

describe("Tri-maf Contact trashed while facedown deals no meat damage (CR 8.1.4a, 9.1.8g)", () => {
  it("a facedown Tri-maf Contact installed by Apex and then trashed does not deal 3 meat damage (CR 8.1.4a, 9.1.8g)", () => {
    const s = withFacedownTriMaf();

    const { before, after } = trashTriMafWithEndlessHunger(s);
    expect(after.runner.hand, "no meat damage: the grip is unchanged").toEqual(
      before.runner.hand,
    );
    expect(after.runner.discardPile).toEqual([
      ...before.runner.discardPile,
      "tri-maf-contact-1",
    ]);
  });

  it("control: a faceup Tri-maf Contact trashed the same way deals 3 meat damage", () => {
    let s = toRunnerAction(withIceWall());
    s = runnerInstall(s, "tri-maf-contact-1");
    expect(s.cards["tri-maf-contact-1"]?.faceup).toBe(true);

    const { before, after } = trashTriMafWithEndlessHunger(s);
    // 3 meat damage trashes 3 cards from the grip, and Tri-maf Contact
    // itself goes to the heap.
    expectStateDelta(before, after, {
      "runner.hand.length": -3,
      "runner.discardPile.length": 4,
    });
  });

  it("a facedown Tri-maf Contact trashed by a checkpoint does not deal 3 meat damage either (CR 8.1.4a, 9.1.8g, 10.3.1e)", () => {
    const { before, after } = trashTriMafAtCheckpoint(withFacedownTriMaf());
    expect(after.pendingAbilities ?? []).toEqual([]);
    expect(after.runner.hand, "no meat damage: the grip is unchanged").toEqual(
      before.runner.hand,
    );
  });

  it("control: a faceup Tri-maf Contact trashed by a checkpoint deals 3 meat damage", () => {
    let s = toRunnerAction(withIceWall());
    s = runnerInstall(s, "tri-maf-contact-1");
    expect(s.cards["tri-maf-contact-1"]?.faceup).toBe(true);
    const { before, after } = trashTriMafAtCheckpoint(s);
    expectStateDelta(before, after, {
      "runner.hand.length": -3,
      "runner.discardPile.length": 4,
    });
  });
});
