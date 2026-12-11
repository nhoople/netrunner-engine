/**
 * Mutual Favor: "Search your stack for 1 icebreaker and reveal it. (Shuffle
 * your stack after searching it.) If you made a successful run this turn,
 * you may install that program. If you do not, add it to your grip."
 *
 * - After a successful run this turn the Runner chooses whether to install
 *   the icebreaker; the install goes through the install procedure
 *   (CR 8.5.16), so over free memory the Runner trashes installed programs
 *   first (CR 8.5.6c, 3.9.3b). Declining adds it to the grip.
 * - With no successful run this turn it is added to the grip.
 * - A search of a deck with criteria may find nothing (CR 8.7.2e).
 * - The stack is hidden from the Corp (CR 10.2.2a): nothing the Corp sees
 *   during or after the search tells it how many icebreakers the stack held.
 *
 * The successful run is on Archives, which has no ice and no cards. The
 * full rig is two Magnum Opus (2 MU each) at the default limit of 4 MU.
 *
 * Written from the rules and printed text alone (TL-backfill-3).
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { getPublicView } from "../../../src/index.js";
import {
  act,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";

/** The open choice's options, as ids. */
function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

function names(optionId: string, cardId: string): boolean {
  return (
    optionId === cardId ||
    optionId.endsWith(`:${cardId}`) ||
    optionId.endsWith(`-${cardId}`)
  );
}

/** Choose the option of the open choice that names `cardId`. */
function choose(s: GameState, cardId: string): GameState {
  const id = optionIds(s).find((o) => names(o, cardId));
  if (!id) {
    throw new Error(
      `no option names ${cardId} at ${s.timingKey}: ${optionIds(s).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: id });
}

/** The installed cards the open choice offers to trash. */
function offeredToTrash(s: GameState): string[] {
  return s.runner.installed.filter((id) =>
    optionIds(s).some((o) => names(o, id)),
  );
}

/**
 * Mutual Favor played with `magnumOpus` Magnum Opus installed, after a
 * successful run on Archives when `ran`, and Corroder found.
 */
function mutualFavor(
  ran: boolean,
  magnumOpus: 0 | 1 | 2,
  stack = ["sure-gamble", "corroder", "sure-gamble"],
): GameState {
  const grip = [
    ...Array<string>(magnumOpus).fill("magnum-opus"),
    "mutual-favor",
  ];
  let s = newGame({ grip, stack });
  s = toRunnerAction(s);
  // Credits for the installs; how they got there is not under test.
  s.runner.credits = 20;
  for (let i = 1; i <= magnumOpus; i++) {
    s = runnerInstall(s, `magnum-opus-${i}`);
  }
  if (ran) {
    s = startRun(s, "archives", "movement", null);
    s = passRun(s);
    expect(s.run).toBeFalsy();
  }
  return play(s, "mutual-favor-1");
}

const INSTALL = "install:corroder-1";
const TO_GRIP = "add-to-grip:corroder-1";

describe("After a successful run, Mutual Favor lets the Runner install the icebreaker it finds, through the install procedure (CR 8.5.16, 8.5.6c, 3.9.3b)", () => {
  it("the Runner is asked whether to install Corroder, and installing it into a full rig trashes the Magnum Opus they choose first (CR 8.5.6c, 3.9.3b)", () => {
    let s = choose(mutualFavor(true, 2), "corroder-1");
    expect(anyOrder(optionIds(s))).toEqual(anyOrder([INSTALL, TO_GRIP]));
    s = act(s, { type: "choose_option", optionId: INSTALL });
    expect(anyOrder(offeredToTrash(s))).toEqual(
      anyOrder(["magnum-opus-1", "magnum-opus-2"]),
    );
    s = choose(s, "magnum-opus-1");
    const done = optionIds(s).find((o) => o.endsWith("done"));
    if (done) s = act(s, { type: "choose_option", optionId: done });
    expect(s.runner.installed).toContain("corroder-1");
    expect(s.runner.installed).toContain("magnum-opus-2");
    expect(s.runner.installed).not.toContain("magnum-opus-1");
    expect(s.runner.discardPile).toContain("magnum-opus-1");
    expect(s.runner.hand).not.toContain("corroder-1");
  });

  it("control: with room for Corroder, installing it trashes nothing (CR 8.5.6c)", () => {
    let s = choose(mutualFavor(true, 1), "corroder-1");
    s = act(s, { type: "choose_option", optionId: INSTALL });
    if (offeredToTrash(s).length > 0) {
      const done = optionIds(s).find((o) => o.endsWith("done"));
      if (done) s = act(s, { type: "choose_option", optionId: done });
    }
    expect(s.runner.installed).toContain("corroder-1");
    expect(s.runner.installed).toContain("magnum-opus-1");
    expect(s.runner.discardPile).not.toContain("magnum-opus-1");
  });

  it("when the Runner declines to install Corroder, it is added to the grip", () => {
    let s = choose(mutualFavor(true, 0), "corroder-1");
    s = act(s, { type: "choose_option", optionId: TO_GRIP });
    expect(s.runner.hand).toContain("corroder-1");
    expect(s.runner.installed).not.toContain("corroder-1");
    expect(s.runner.deck).not.toContain("corroder-1");
  });
});

describe("Without a successful run this turn, Mutual Favor adds the icebreaker to the grip", () => {
  it("with no successful run, Corroder goes to the grip and the Runner is not offered to install it", () => {
    const s = choose(mutualFavor(false, 0), "corroder-1");
    expect(optionIds(s)).not.toContain(INSTALL);
    expect(s.runner.hand).toContain("corroder-1");
    expect(s.runner.installed).not.toContain("corroder-1");
    expect(s.runner.deck).not.toContain("corroder-1");
  });
});

describe("Mutual Favor may find nothing (CR 8.7.2e)", () => {
  it("with an icebreaker in the stack, the Runner may find nothing: the grip and the rig gain nothing", () => {
    let s = mutualFavor(true, 0);
    const handBefore = [...s.runner.hand];
    const cardOptions = optionIds(s).filter((o) =>
      s.runner.deck.some((id) => names(o, id)),
    );
    expect(cardOptions.some((o) => names(o, "corroder-1"))).toBe(true);
    const nothing = optionIds(s).filter((o) => !cardOptions.includes(o));
    expect(nothing).toHaveLength(1);
    s = act(s, { type: "choose_option", optionId: nothing[0]! });
    expect(s.pendingChoice).toBeFalsy();
    expect(anyOrder(s.runner.hand)).toEqual(anyOrder(handBefore));
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.deck).toContain("corroder-1");
  });
});

describe("The Corp does not learn how many icebreakers the stack held (CR 10.2.2a)", () => {
  /** Two stacks of the same size: one icebreaker, or three. */
  const ONE = ["corroder", "sure-gamble", "sure-gamble"];
  const THREE = ["corroder", "gordian-blade", "gordian-blade"];

  it("the Corp's view is the same while the Runner searches a stack with one icebreaker or three", () => {
    const one = mutualFavor(false, 0, ONE);
    const three = mutualFavor(false, 0, THREE);
    // The Runner's choice differs: three icebreakers to pick from, or one.
    expect(optionIds(three).length).toBeGreaterThan(optionIds(one).length);
    expect(getPublicView(three, "corp")).toEqual(getPublicView(one, "corp"));
  });

  it("the Corp's view is the same once the Runner has found Corroder in either stack", () => {
    const one = choose(mutualFavor(false, 0, ONE), "corroder-1");
    const three = choose(mutualFavor(false, 0, THREE), "corroder-1");
    expect(one.runner.hand).toContain("corroder-1");
    expect(three.runner.hand).toContain("corroder-1");
    expect(getPublicView(three, "corp")).toEqual(getPublicView(one, "corp"));
  });
});
