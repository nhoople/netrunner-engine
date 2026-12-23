/**
 * Hunting Grounds installs the top 3 cards of the stack facedown, and a
 * facedown program uses no memory (CR 8.1.4a, 3.9.3, 8.5.6c, 8.5.11a,
 * 1.16.5).
 *
 * - Hunting Grounds: "[trash]: Install the top 3 cards of your stack
 *   facedown."
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active." A facedown card is not a
 *   program and has no memory cost (CR 3.9.3: "Programs are the only card
 *   type that have a memory cost").
 * - CR 8.5.11a: "facedown Runner cards have no install cost."
 * - CR 3.9.3b, 8.5.6c: installing a program over the memory limit makes the
 *   Runner trash installed programs first; CR 3.9.3c: going over the limit
 *   any other way makes them trash programs at the next checkpoint.
 * - The [trash] symbol is the cost: Hunting Grounds goes to the heap.
 *
 * Every game is set up by legal actions (tests/helpers/game.ts). Sage and
 * Magnum Opus use the Runner's whole 4 MU, so the control shows a faceup
 * program could not be installed without trashing one.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const FACEDOWN = ["battering-ram-1", "corroder-1", "gordian-blade-1"];

/**
 * The Runner's first turn: Sage and Magnum Opus installed (4 MU, the whole
 * limit), then each card of `grip` installed; `keep` stays in the grip.
 */
function fullRig(
  grip: readonly string[],
  keep: readonly string[] = [],
): GameState {
  let s = endTurn(
    newGame({
      grip: ["sage", "magnum-opus", ...grip, ...keep],
      stack: ["battering-ram", "corroder", "gordian-blade", "mimic"],
    }),
  );
  // Set directly: enough credits for Sage (4), Magnum Opus (5) and the
  // rest; how the Runner came by them is not what this test is about.
  s.runner.credits = 14;
  s = runnerInstall(s, "sage-1");
  s = runnerInstall(s, "magnum-opus-1");
  for (const id of grip) s = runnerInstall(s, `${id}-1`);
  expect(s.runner.memoryLimit).toBe(4);
  return s;
}

describe("Hunting Grounds installs the top 3 cards of the stack facedown (CR 8.1.4a)", () => {
  it("three programs installed facedown with the memory already full: no program is trashed, the Runner pays nothing, and Hunting Grounds is trashed as the cost (CR 8.1.4a, 3.9.3c, 8.5.11a)", () => {
    let s = fullRig(["hunting-grounds"]);
    const before = snapshot(s);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "hunting-grounds-1",
      abilityId: "hunting-grounds-install",
    });
    expect(s.pendingChoice ?? null).toBeNull();
    // Take another action, so a checkpoint has passed since the install
    // (CR 3.9.3c).
    s = toRunnerAction(s);
    s = act(s, { type: "basic_gain_credit" });
    expect(s.pendingChoice ?? null).toBeNull();
    expectStateDelta(before, s, {
      "cards.hunting-grounds-1.zone": {
        from: "runner:installed",
        to: "runner:heap",
      },
      "cards.battering-ram-1.zone": {
        from: "runner:stack",
        to: "runner:installed",
      },
      "cards.corroder-1.zone": { from: "runner:stack", to: "runner:installed" },
      "cards.gordian-blade-1.zone": {
        from: "runner:stack",
        to: "runner:installed",
      },
      // The basic action's credit; the facedown installs cost nothing.
      "runner.credits": 1,
    });
    for (const id of FACEDOWN) expect(s.cards[id]!.faceup).toBe(false);
    expect(s.cards["mimic-1"]!.zone).toBe("runner:stack");
    expect(s.runner.installed).toEqual(
      expect.arrayContaining(["sage-1", "magnum-opus-1", ...FACEDOWN]),
    );
    expect(s.runner.discardPile).toEqual(["hunting-grounds-1"]);
    // Trashed, Hunting Grounds offers its ability no more.
    expect(
      legalActions(s).some(
        (a) =>
          a.type === "use_paid_ability" && a.cardId === "hunting-grounds-1",
      ),
    ).toBe(false);
  });

  it("control: with the same full memory, installing Mimic faceup from the grip makes the Runner trash Sage or Magnum Opus first (CR 3.9.3b, 8.5.6c)", () => {
    let s = fullRig([], ["mimic"]);
    s = act(s, {
      type: "basic_install",
      cardId: "mimic-1",
      destination: { kind: "installed" },
    });
    // Mimic needs 1 MU of 4 already used: the Runner must trash one of the
    // two, and may not go on without trashing (CR 3.9.3b).
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["cost-card:sage-1", "cost-card:magnum-opus-1"]),
    );
    expect(s.runner.installed).not.toContain("mimic-1");
  });
});
