/**
 * A program installed by a card ability still offers the optional trash of
 * installed programs, as the basic install action does (CR 8.5.6c,
 * 8.5.16c). Expected values come from the rules and the printed text only:
 *
 * - CR 8.5.6c: "When installing a program, the Runner may first trash any
 *   number of programs already installed. They must do so if installing the
 *   new program would exceed their memory limit." The first sentence holds
 *   for any install of a program, by any effect.
 * - The Artist: "Once per turn → [click]: Install 1 program or piece of
 *   hardware from your grip, paying 1[credit] less."
 * - Rigging Up: "Install 1 program or piece of hardware from your grip,
 *   paying 3[credit] less."
 * - Gordian Blade takes 1[mu]; with Corroder (1[mu]) installed it fits
 *   under the Runner's 4[mu] limit.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  newGame,
  play,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";

const zoneOf = (s: GameState, id: string) => s.cards[id]?.zone;

/** The Runner's action with Corroder (and `others`) installed. */
function withCorroder(grip: readonly string[], others: readonly string[]) {
  let s = newGame({ grip: ["corroder", "gordian-blade", ...grip] });
  s = toRunnerAction(s);
  // Credits and clicks for the setup installs: not what the test is about.
  s.runner.credits = 30;
  s.runner.clicks = 2 + others.length;
  s = toRunnerAction(runnerInstall(s, "corroder-1"));
  for (const id of others) s = toRunnerAction(runnerInstall(s, id));
  return s;
}

/** Choose the first open option whose id names `part`. */
function choose(s: GameState, part: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(part));
  expect(option, `an option naming ${part}`).toBeTruthy();
  return act(s, { type: "choose_option", optionId: option!.id });
}

/** The open choice offers to trash Corroder and to trash nothing. */
function expectOptionalTrashOfCorroder(s: GameState): void {
  const choice = s.pendingChoice;
  expect(choice, "a choice of programs to trash first is open").toBeTruthy();
  expect(choice!.chooser).toBe("runner");
  expect(
    choice!.options.some((o) => o.id.includes("corroder-1")),
    "trashing Corroder is offered",
  ).toBe(true);
  expect(
    choice!.options.some((o) => !o.id.includes("corroder-1")),
    "trashing nothing is offered",
  ).toBe(true);
}

/** From the trash-first choice, trash Corroder and finish the install. */
function trashCorroder(s: GameState): GameState {
  s = choose(s, "corroder-1");
  const done = s.pendingChoice?.options.find(
    (o) => !o.id.includes("corroder-1"),
  );
  if (done) s = act(s, { type: "choose_option", optionId: done.id });
  return s;
}

/** From the trash-first choice, trash nothing. */
function keepCorroder(s: GameState): GameState {
  const none = s.pendingChoice?.options.find(
    (o) => !o.id.includes("corroder-1"),
  );
  return act(s, { type: "choose_option", optionId: none!.id });
}

describe("The Artist's install of a program that fits (CR 8.5.6c)", () => {
  function artistChoosesGordian(): GameState {
    let s = withCorroder(["the-artist"], ["the-artist-1"]);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "the-artist-1",
      abilityId: "the-artist-install",
    });
    return choose(s, "gordian-blade-1");
  }

  it("the Runner may first trash an installed program (CR 8.5.6c)", () => {
    expectOptionalTrashOfCorroder(artistChoosesGordian());
  });

  it("trashing Corroder first puts it in the heap and installs Gordian Blade (CR 8.5.6c)", () => {
    const s = trashCorroder(artistChoosesGordian());
    expect(zoneOf(s, "corroder-1")).toBe("runner:heap");
    expect(zoneOf(s, "gordian-blade-1")).toBe("runner:installed");
  });

  it("trashing nothing keeps Corroder and installs Gordian Blade (CR 8.5.6c)", () => {
    const s = keepCorroder(artistChoosesGordian());
    expect(zoneOf(s, "corroder-1")).toBe("runner:installed");
    expect(zoneOf(s, "gordian-blade-1")).toBe("runner:installed");
  });
});

describe("Rigging Up's install of a program that fits (CR 8.5.6c)", () => {
  function riggingUpChoosesGordian(): GameState {
    const s = play(withCorroder(["rigging-up"], []), "rigging-up-1");
    return choose(s, "gordian-blade-1");
  }

  it("the Runner may first trash an installed program (CR 8.5.6c)", () => {
    expectOptionalTrashOfCorroder(riggingUpChoosesGordian());
  });

  it("trashing Corroder first puts it in the heap and installs Gordian Blade (CR 8.5.6c)", () => {
    const s = trashCorroder(riggingUpChoosesGordian());
    expect(zoneOf(s, "corroder-1")).toBe("runner:heap");
    expect(zoneOf(s, "gordian-blade-1")).toBe("runner:installed");
  });
});

describe("control: the basic install action (CR 8.5.6c)", () => {
  it("the basic install of a program that fits lists the optional trash of installed programs", () => {
    const s = withCorroder([], []);
    expect(
      legalActions(s).some(
        (a) =>
          a.type === "basic_install" &&
          a.cardId === "gordian-blade-1" &&
          a.trashFirst === true,
      ),
    ).toBe(true);
  });
});
