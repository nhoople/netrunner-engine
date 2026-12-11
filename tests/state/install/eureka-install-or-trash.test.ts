/**
 * Eureka!: "As an additional cost to play this event, spend [click]. Reveal
 * the top card of your stack. You may install that card, lowering the
 * install cost by 10[credit], if able; otherwise, trash it."
 *
 * "If able" (CR 1.2.3): a card that cannot be installed is trashed. An
 * event is never installed (CR 8.5.1); Egret ("Install only on a rezzed
 * piece of ice.") cannot be installed while there is no rezzed ice
 * (CR 1.13.6c). An install goes through the install procedure (CR 8.5.16):
 * a program over free memory makes the Runner trash installed programs
 * first (CR 8.5.6c, 3.9.3b). If the Runner declines to install, the card is
 * trashed. The revealed card never stays on the stack.
 *
 * The rezzed ice is an Ice Wall protecting HQ that the Corp rezzes as the
 * Runner approaches it on a run; its "End the run." ends that run.
 *
 * Written from the rules and printed text alone (TL-backfill-3).
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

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

/** The Runner trashes none of the programs they may trash (CR 8.5.6c). */
function trashNone(s: GameState): GameState {
  if (offeredToTrash(s).length === 0) return s;
  const done = optionIds(s).find((o) => o.endsWith("done"));
  return done ? act(s, { type: "choose_option", optionId: done }) : s;
}

const INSTALL = "eureka-install";
const TRASH = "eureka-trash";

/**
 * The Corp installs Ice Wall protecting HQ; with `rezzed`, the Runner runs
 * HQ and the Corp rezzes it on approach (CR 6.9.2b). Returns at the
 * Runner's next action, with credits for the installs.
 */
function board(rezzed: boolean, deal: Deal): GameState {
  let s = newGame({ ...deal, hq: ["ice-wall"] });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = toRunnerAction(s);
  // Credits for the installs; how they got there is not under test.
  s.runner.credits = 20;
  if (rezzed) {
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = passRun(s);
    s = toRunnerAction(s);
  }
  expect(s.cards["ice-wall-1"]?.rezzed).toBe(rezzed);
  return s;
}

describe("Eureka! trashes the revealed card when it cannot be installed (CR 1.2.3, 8.5.1, 1.13.6c)", () => {
  it("an event on top of the stack, Sure Gamble, is trashed", () => {
    let s = board(false, {
      grip: ["eureka"],
      stack: ["sure-gamble", "corroder"],
    });
    s = play(s, "eureka-1");
    expect(optionIds(s)).not.toContain(INSTALL);
    expect(s.runner.discardPile).toContain("sure-gamble-1");
    expect(s.runner.deck).not.toContain("sure-gamble-1");
  });

  it("with no rezzed ice, Egret on top of the stack is trashed", () => {
    let s = board(false, { grip: ["eureka"], stack: ["egret", "corroder"] });
    s = play(s, "eureka-1");
    expect(optionIds(s)).not.toContain(INSTALL);
    expect(s.runner.discardPile).toContain("egret-1");
    expect(s.runner.deck).not.toContain("egret-1");
    expect(s.runner.installed).not.toContain("egret-1");
  });

  it("control: with a rezzed Ice Wall, the Runner may install Egret, hosted on it (CR 1.13.6c, 8.5.16b)", () => {
    let s = board(true, { grip: ["eureka"], stack: ["egret", "corroder"] });
    s = play(s, "eureka-1");
    expect(optionIds(s)).toContain(INSTALL);
    s = act(s, { type: "choose_option", optionId: INSTALL });
    if (optionIds(s).some((o) => names(o, "ice-wall-1"))) {
      s = choose(s, "ice-wall-1");
    }
    s = trashNone(s);
    expect(s.cards["egret-1"]?.hostId).toBe("ice-wall-1");
    expect(s.runner.discardPile).not.toContain("egret-1");
    expect(s.runner.deck).not.toContain("egret-1");
  });
});

describe("Eureka! installs the revealed program through the install procedure (CR 8.5.16, 8.5.6c, 3.9.3b)", () => {
  /** Eureka! reveals Corroder with one or two Magnum Opus installed. */
  function reveal(full: boolean) {
    let s = board(false, {
      grip: full
        ? ["magnum-opus", "magnum-opus", "eureka"]
        : ["magnum-opus", "eureka"],
      stack: ["corroder", "sure-gamble"],
    });
    s = runnerInstall(s, "magnum-opus-1");
    if (full) s = runnerInstall(s, "magnum-opus-2");
    s = play(s, "eureka-1");
    return act(s, { type: "choose_option", optionId: INSTALL });
  }

  it("Eureka! installs Corroder into a full rig once the Runner trashes the Magnum Opus they choose (CR 8.5.6c, 3.9.3b)", () => {
    let s = reveal(true);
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
    expect(s.runner.deck).not.toContain("corroder-1");
  });

  it("control: with room for Corroder, Eureka! installs it and trashes nothing (CR 8.5.6c)", () => {
    const s = trashNone(reveal(false));
    expect(s.runner.installed).toContain("corroder-1");
    expect(s.runner.installed).toContain("magnum-opus-1");
    expect(s.runner.discardPile).not.toContain("magnum-opus-1");
  });

  it("Magnum Opus installed by Eureka! costs 10[credit] less: nothing beyond Eureka!'s own 3[credit]", () => {
    let s = board(false, { grip: ["eureka"], stack: ["magnum-opus"] });
    const before = snapshot(s);
    s = play(s, "eureka-1");
    s = trashNone(act(s, { type: "choose_option", optionId: INSTALL }));
    expect(s.runner.installed).toContain("magnum-opus-1");
    expectStateDelta(before, s, {
      "runner.credits": -3,
      "runner.clicks": -2,
    });
  });
});

describe("Eureka! trashes the revealed card when the Runner declines to install it", () => {
  it("the Runner declines to install Magnum Opus: it is trashed, not left on the stack", () => {
    let s = board(false, {
      grip: ["eureka"],
      stack: ["magnum-opus", "sure-gamble"],
    });
    s = play(s, "eureka-1");
    expect(optionIds(s)).toContain(TRASH);
    s = act(s, { type: "choose_option", optionId: TRASH });
    expect(s.runner.discardPile).toContain("magnum-opus-1");
    expect(s.runner.deck).not.toContain("magnum-opus-1");
    expect(s.runner.installed).not.toContain("magnum-opus-1");
  });
});
