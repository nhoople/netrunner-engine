/**
 * Patchwork on a program install that fits in free memory, beside the
 * Runner's optional trash of installed programs (CR 8.5.6c, 9.6.9).
 * Expected values come from the rules and the printed text only:
 *
 * - Patchwork: "[interrupt], once per turn → When you would play or install
 *   a card, you may trash 1 card from your grip. If you do, instead play or
 *   install that card paying 2[credit] less." It applies to any install,
 *   whether or not the program needs memory freed.
 * - CR 9.6.9: an ability with "may" is optional; the Runner may decline it.
 * - CR 8.5.6c: "When installing a program, the Runner may first trash any
 *   number of programs already installed."
 * - The Artist: "[click]: Install 1 program or piece of hardware from your
 *   grip, paying 1[credit] less."
 * - Gordian Blade costs 4[credit] and takes 1[mu]; with Corroder (1[mu])
 *   installed, it fits under the 5[mu] limit Patchwork's "+1[mu]" gives.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const zoneOf = (s: GameState, id: string) => s.cards[id]?.zone;

const gordianInstalls = (s: GameState) =>
  legalActions(s).filter(
    (a): a is Extract<Action, { type: "basic_install" }> =>
      a.type === "basic_install" &&
      a.cardId === "gordian-blade-1" &&
      a.destination.kind === "installed",
  );

/** The Runner's action with Corroder and Patchwork installed. */
function withPatchwork(extraGrip: readonly string[] = []): GameState {
  let s = newGame({
    grip: [
      "corroder",
      "patchwork",
      "gordian-blade",
      "sure-gamble",
      ...extraGrip,
    ],
  });
  s = toRunnerAction(s);
  // Credits and clicks for the setup installs: not what the test is about.
  s.runner.credits = 30;
  s.runner.clicks = 3 + extraGrip.length;
  s = toRunnerAction(runnerInstall(s, "corroder-1"));
  s = toRunnerAction(runnerInstall(s, "patchwork-1"));
  for (const id of extraGrip) s = toRunnerAction(runnerInstall(s, `${id}-1`));
  return s;
}

/** Choose the first open option whose id names `part`. */
function choose(s: GameState, part: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(part));
  expect(option, `an option naming ${part}`).toBeTruthy();
  return act(s, { type: "choose_option", optionId: option!.id });
}

describe("Patchwork on the basic install of a program that fits (CR 8.5.6c, 9.6.9)", () => {
  it("Patchwork may be used: Sure Gamble goes from the grip to the heap and Gordian Blade costs 2[credit] less", () => {
    let s = withPatchwork();
    expect(
      gordianInstalls(s).some(
        (a) => a.trashGripForDiscountCardId === "sure-gamble-1",
      ),
      "an install trashing Sure Gamble with Patchwork is listed",
    ).toBe(true);
    const before = snapshot(s);
    s = act(s, {
      type: "basic_install",
      cardId: "gordian-blade-1",
      destination: { kind: "installed" },
      trashGripForDiscountCardId: "sure-gamble-1",
    });
    expectStateDelta(before, s, {
      "runner.credits": -2,
      "cards.sure-gamble-1.zone": { to: "runner:heap" },
      "cards.gordian-blade-1.zone": { to: "runner:installed" },
    });
    expect(zoneOf(s, "corroder-1")).toBe("runner:installed");
  });

  it("Patchwork may be used together with the optional trash of an installed program (CR 8.5.6c)", () => {
    let s = withPatchwork();
    expect(
      gordianInstalls(s).some(
        (a) =>
          a.trashFirst === true &&
          a.trashGripForDiscountCardId === "sure-gamble-1",
      ),
      "an install with both the trash of programs and Patchwork is listed",
    ).toBe(true);
    const before = snapshot(s);
    s = act(s, {
      type: "basic_install",
      cardId: "gordian-blade-1",
      destination: { kind: "installed" },
      trashFirst: true,
      trashGripForDiscountCardId: "sure-gamble-1",
    });
    s = choose(s, "corroder-1");
    const done = s.pendingChoice?.options.find(
      (o) => !o.id.includes("corroder-1"),
    );
    if (s.pendingChoice && done) {
      s = act(s, { type: "choose_option", optionId: done.id });
    }
    expectStateDelta(before, s, {
      "runner.credits": -2,
      "cards.sure-gamble-1.zone": { to: "runner:heap" },
      "cards.corroder-1.zone": { to: "runner:heap" },
      "cards.gordian-blade-1.zone": { to: "runner:installed" },
    });
  });

  it("with 0 credits, Gordian Blade is paid for by Patchwork's 2 less and Sahasrara's 2 credits, so the Runner may trash Corroder first and stop there (CR 1.16.1, 8.5.6c)", () => {
    let s = withPatchwork();
    putCard(s, "sahasrara", "runner:installed", { id: "sahasrara" });
    s.cards["sahasrara"]!.recurringCredits = 2;
    s.runner.credits = 0;
    s = act(s, {
      type: "basic_install",
      cardId: "gordian-blade-1",
      destination: { kind: "installed" },
      trashFirst: true,
      trashGripForDiscountCardId: "sure-gamble-1",
    });
    s = choose(s, "corroder-1");
    const done = s.pendingChoice?.options.find(
      (o) => !o.id.includes("sahasrara"),
    );
    expect(done, "the Runner may stop with Corroder picked").toBeDefined();
    s = act(s, { type: "choose_option", optionId: done!.id });
    expect(zoneOf(s, "gordian-blade-1")).toBe("runner:installed");
    expect(zoneOf(s, "corroder-1")).toBe("runner:heap");
    expect(zoneOf(s, "sure-gamble-1")).toBe("runner:heap");
    expect(zoneOf(s, "sahasrara")).toBe("runner:installed");
    expect(s.cards["sahasrara"]!.recurringCredits).toBe(0);
  });

  it("once Patchwork was used this turn, no install trashing a card with it is listed (CR 9.3.6g)", () => {
    let s = withPatchwork();
    s.runner.clicks = 3;
    const spare = putCard(s, "diesel", "runner:grip", { id: "diesel" });
    s = toRunnerAction(
      act(s, {
        type: "play_event",
        cardId: "sure-gamble-1",
        trashGripForDiscountCardId: spare.id,
      }),
    );
    expect(zoneOf(s, "diesel")).toBe("runner:heap");
    putCard(s, "diesel", "runner:grip", { id: "diesel-2" });
    expect(gordianInstalls(s).length).toBeGreaterThan(0);
    expect(
      gordianInstalls(s).filter((x) => x.trashGripForDiscountCardId),
    ).toEqual([]);
  });

  it("with no Patchwork installed, an install that asks for its discount and a trash first is refused (CR 1.16.1)", () => {
    const s = withPatchwork();
    setZone(
      s,
      "runner:installed",
      s.runner.installed.filter((id) => !id.startsWith("patchwork")),
    );
    const result = applyAction(s, {
      type: "basic_install",
      cardId: "gordian-blade-1",
      destination: { kind: "installed" },
      trashFirst: true,
      trashGripForDiscountCardId: "sure-gamble-1",
    });
    expect(result.ok).toBe(false);
  });

  it("control: Patchwork may be declined, and the full cost is paid with the grip kept (CR 9.6.9)", () => {
    let s = withPatchwork();
    const before = snapshot(s);
    s = runnerInstall(s, "gordian-blade-1");
    expectStateDelta(before, s, {
      "runner.credits": -4,
      "cards.gordian-blade-1.zone": { to: "runner:installed" },
    });
    expect(zoneOf(s, "sure-gamble-1")).toBe("runner:grip");
  });
});

describe("Patchwork on The Artist's install (CR 9.6.9)", () => {
  function artistInstallsGordian(): GameState {
    let s = withPatchwork(["the-artist"]);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "the-artist-1",
      abilityId: "the-artist-install",
    });
    s = choose(s, "gordian-blade-1");
    // Decline the optional trash of Corroder (CR 8.5.6c) if offered.
    const keep = s.pendingChoice?.options.find(
      (o) => !o.id.includes("corroder-1") && !o.id.includes("sure-gamble-1"),
    );
    if (
      keep &&
      s.pendingChoice?.options.some((o) => o.id.includes("corroder-1"))
    ) {
      s = act(s, { type: "choose_option", optionId: keep.id });
    }
    return s;
  }

  it("Patchwork is offered, and using it trashes Sure Gamble and takes 2[credit] more off the cost", () => {
    const start = withPatchwork(["the-artist"]);
    const before = snapshot(start);
    let s = artistInstallsGordian();
    s = choose(s, "sure-gamble-1");
    // Gordian Blade 4[credit], 1 less for The Artist, 2 less for Patchwork.
    expectStateDelta(before, s, {
      "runner.credits": -1,
      "cards.sure-gamble-1.zone": { to: "runner:heap" },
      "cards.gordian-blade-1.zone": { to: "runner:installed" },
    });
  });

  it("control: Patchwork can be declined, and only The Artist's 1[credit] is taken off", () => {
    const start = withPatchwork(["the-artist"]);
    const before = snapshot(start);
    let s = artistInstallsGordian();
    const decline = s.pendingChoice?.options.find(
      (o) =>
        !o.id.includes("sure-gamble-1") && !o.id.includes("runner-program-1"),
    );
    expect(decline, "an option to decline Patchwork").toBeTruthy();
    s = act(s, { type: "choose_option", optionId: decline!.id });
    expectStateDelta(before, s, {
      "runner.credits": -3,
      "cards.gordian-blade-1.zone": { to: "runner:installed" },
    });
    expect(zoneOf(s, "sure-gamble-1")).toBe("runner:grip");
  });
});
