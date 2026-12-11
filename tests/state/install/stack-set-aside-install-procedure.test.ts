/**
 * An install from a card effect follows the same install procedure as the
 * install action (CR 8.5.16), whether the card comes from a search of the
 * stack or from cards set aside off its top:
 *
 * - the trash step (CR 8.5.16c): when the program being installed would take
 *   the Runner over their memory limit, they must first trash installed
 *   programs so it fits (CR 3.9.3b, 8.5.6c). The install is not refused;
 * - the destination (CR 8.5.16b): Egret reads "Install only on a rezzed
 *   piece of ice.", so it is installed hosted on a rezzed piece of ice, and
 *   while there is none it cannot be installed (CR 1.13.6c), so a search
 *   followed by "Install it" cannot find it (CR 8.7.2b).
 *
 * The cards: Into the Depths, Spark of Inspiration, World Tree, Gachapon and
 * Self-modifying Code. The memory tests start at the default limit of 4 MU
 * (two Magnum Opus, 2 MU each, in most of them); each control leaves room,
 * so the new program fits and nothing is trashed. The rezzed ice is an Ice
 * Wall protecting HQ that the Corp rezzes as the Runner approaches it on a
 * run; its "End the run." ends that run. Each Egret control leaves the Ice
 * Wall unrezzed.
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

type Fill = "full" | "room";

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

/** Whether the open choice offers `cardId`. */
function offers(s: GameState, cardId: string): boolean {
  return optionIds(s).some((o) => names(o, cardId));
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

/** Trash `programId` to make room, then stop choosing when asked. */
function makeRoom(s: GameState, programId: string): GameState {
  s = choose(s, programId);
  const done = optionIds(s).find((o) => o.endsWith("done"));
  return done ? act(s, { type: "choose_option", optionId: done }) : s;
}

/**
 * With room, the Runner may still trash programs (CR 8.5.6c): they trash
 * none, when the step is offered.
 */
function trashNone(s: GameState): GameState {
  if (offeredToTrash(s).length === 0) return s;
  const done = optionIds(s).find((o) => o.endsWith("done"));
  return done ? act(s, { type: "choose_option", optionId: done }) : s;
}

/**
 * The Corp installs Ice Wall protecting HQ (and, with `rdIce`, a second Ice
 * Wall protecting R&D); with `rezzed`, the Runner runs HQ and the Corp
 * rezzes it on approach (CR 6.9.2b), and its subroutine ends the run.
 * Returns at the Runner's next action.
 */
function board(rezzed: boolean, deal: Deal, rdIce = false): GameState {
  let s = newGame({
    ...deal,
    hq: rdIce ? ["ice-wall", "ice-wall"] : ["ice-wall"],
  });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  if (rdIce) s = corpInstall(s, "ice-wall-2", { ice: "rd" });
  s = toRunnerAction(s);
  // Credits for the installs; how they got there is not under test.
  s.runner.credits = 20;
  if (rezzed) {
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = passRun(s);
    s = toRunnerAction(s);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
  } else {
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(false);
  }
  return s;
}

/** A new game at the Runner's first action, with credits for the installs. */
function runnerTurn(deal: Deal): GameState {
  let s = newGame(deal);
  s = toRunnerAction(s);
  // Credits for the installs; how they got there is not under test.
  s.runner.credits = 20;
  return s;
}

/** Install both Magnum Opus (4 of 4 MU) or only the first (2 of 4 MU). */
function fillRig(s: GameState, fill: Fill): GameState {
  s = runnerInstall(s, "magnum-opus-1");
  return fill === "full" ? runnerInstall(s, "magnum-opus-2") : s;
}

function magnumOpus(fill: Fill): string[] {
  return fill === "full" ? ["magnum-opus", "magnum-opus"] : ["magnum-opus"];
}

/** If the engine asks where Egret goes, it goes on Ice Wall. */
function hostOnIceWall(s: GameState): GameState {
  return offers(s, "ice-wall-1") ? choose(s, "ice-wall-1") : s;
}

/**
 * Once Egret is chosen: its destination, if the engine asks (CR 8.5.16b),
 * then the trash step, where the Runner may trash programs but need not
 * (CR 8.5.16c, 8.5.6c): they trash none.
 */
function installEgret(s: GameState): GameState {
  return hostOnIceWall(trashNone(hostOnIceWall(s)));
}

function expectEgretOnIceWall(s: GameState) {
  expect(s.cards["egret-1"]?.hostId).toBe("ice-wall-1");
  expect(s.runner.deck).not.toContain("egret-1");
}

/**
 * The shared outcome of a Corroder install over two Magnum Opus: with a
 * full rig the Runner was offered both Magnum Opus and trashed the first;
 * with room nothing was trashed.
 */
function expectCorroderOverMemory(s: GameState, fill: Fill, offered: string[]) {
  expect(s.runner.installed).toContain("corroder-1");
  expect(s.runner.deck).not.toContain("corroder-1");
  if (fill === "full") {
    expect(anyOrder(offered)).toEqual(
      anyOrder(["magnum-opus-1", "magnum-opus-2"]),
    );
    expect(s.runner.installed).toContain("magnum-opus-2");
    expect(s.runner.installed).not.toContain("magnum-opus-1");
    expect(s.runner.discardPile).toContain("magnum-opus-1");
  } else {
    expect(s.runner.installed).toContain("magnum-opus-1");
    expect(s.runner.discardPile).not.toContain("magnum-opus-1");
  }
}

/** After the install is chosen: the trash step, as `fill` needs it. */
function trashStep(s: GameState, fill: Fill) {
  if (fill === "room") return { s: trashNone(s), offered: [] as string[] };
  const offered = offeredToTrash(s);
  return { s: makeRoom(s, "magnum-opus-1"), offered };
}

// ---------------------------------------------------------------- Into the Depths

describe("Into the Depths installs the program it finds in the stack through the install procedure (CR 8.5.16, 8.5.6c, 3.9.3b, 1.13.6c)", () => {
  /**
   * Into the Depths on R&D passes the unrezzed Ice Wall there once, so the
   * Runner resolves 1 of its options: "Search your stack for a program.
   * Install it."
   */
  function toSearch(s: GameState, server: "hq" | "rd"): GameState {
    s = act(s, {
      type: "play_event",
      cardId: "into-the-depths-1",
      serverId: server,
    });
    s = passRun(s);
    return act(s, { type: "choose_option", optionId: "search" });
  }

  function memory(fill: Fill) {
    let s = board(false, {
      grip: [...magnumOpus(fill), "into-the-depths"],
      stack: ["sure-gamble", "corroder", "sure-gamble"],
    });
    s = fillRig(s, fill);
    s = toSearch(s, "hq");
    s = choose(s, "corroder-1");
    return trashStep(s, fill);
  }

  it("Into the Depths installs Corroder into a full rig once the Runner trashes the Magnum Opus they choose (CR 8.5.6c, 3.9.3b)", () => {
    const { s, offered } = memory("full");
    expectCorroderOverMemory(s, "full", offered);
  });

  it("control: with room for Corroder, Into the Depths installs it and trashes nothing (CR 8.5.6c)", () => {
    const { s } = memory("room");
    expectCorroderOverMemory(s, "room", []);
  });

  it("Into the Depths finds Egret and installs it hosted on the rezzed Ice Wall (CR 1.13.6c, 8.5.16b)", () => {
    let s = board(
      true,
      { grip: ["into-the-depths"], stack: ["sure-gamble", "egret"] },
      true,
    );
    s = toSearch(s, "rd");
    expect(offers(s, "egret-1")).toBe(true);
    s = installEgret(choose(s, "egret-1"));
    expectEgretOnIceWall(s);
  });

  it("with no rezzed ice, Into the Depths cannot find Egret to install it (CR 1.13.6c, 8.7.2b)", () => {
    let s = board(
      false,
      { grip: ["into-the-depths"], stack: ["egret", "corroder"] },
      true,
    );
    s = toSearch(s, "rd");
    // The search is open, offering Corroder.
    expect(offers(s, "corroder-1")).toBe(true);
    expect(offers(s, "egret-1")).toBe(false);
  });
});

// ---------------------------------------------------------------- Spark of Inspiration

describe("Spark of Inspiration installs the program it sets aside through the install procedure (CR 8.5.16, 8.5.6c, 3.9.3b, 1.13.6c)", () => {
  function memory(fill: Fill) {
    let s = runnerTurn({
      grip: [...magnumOpus(fill), "spark-of-inspiration"],
      stack: ["sure-gamble", "corroder", "sure-gamble"],
    });
    s = fillRig(s, fill);
    s = play(s, "spark-of-inspiration-1");
    // "You may install that program": the Runner does.
    s = act(s, { type: "choose_option", optionId: "install" });
    return trashStep(s, fill);
  }

  it("Spark of Inspiration installs Corroder into a full rig once the Runner trashes the Magnum Opus they choose (CR 8.5.6c, 3.9.3b)", () => {
    const { s, offered } = memory("full");
    expectCorroderOverMemory(s, "full", offered);
  });

  it("control: with room for Corroder, Spark of Inspiration installs it and trashes nothing (CR 8.5.6c)", () => {
    const { s } = memory("room");
    expectCorroderOverMemory(s, "room", []);
  });

  it("Spark of Inspiration sets aside Egret and installs it hosted on the rezzed Ice Wall (CR 1.13.6c, 8.5.16b)", () => {
    let s = board(true, {
      grip: ["spark-of-inspiration"],
      stack: ["egret", "sure-gamble"],
    });
    s = play(s, "spark-of-inspiration-1");
    s = act(s, { type: "choose_option", optionId: "install" });
    s = installEgret(s);
    expectEgretOnIceWall(s);
  });

  it("with no rezzed ice, Spark of Inspiration cannot install Egret, and Egret is shuffled back into the stack (CR 1.13.6c)", () => {
    let s = board(false, {
      grip: ["spark-of-inspiration"],
      stack: ["egret", "sure-gamble"],
    });
    s = play(s, "spark-of-inspiration-1");
    expect(offers(s, "egret-1")).toBe(false);
    expect(optionIds(s)).not.toContain("install");
    expect(s.runner.installed).not.toContain("egret-1");
    expect(s.runner.deck).toContain("egret-1");
  });
});

// ---------------------------------------------------------------- World Tree

describe("World Tree installs the card it finds in the stack through the install procedure (CR 8.5.16, 8.5.6c, 3.9.3b, 1.13.6c)", () => {
  /**
   * World Tree (2 MU) with Corroder 1 (1 MU) and, for a full rig, Corroder
   * 2 (1 MU). The Runner trashes Corroder 1 to search for a program and
   * finds Magnum Opus (2 MU): 5 of 4 MU with Corroder 2, 4 of 4 without.
   */
  function memory(fill: Fill) {
    let s = runnerTurn({
      grip:
        fill === "full"
          ? ["world-tree", "corroder", "corroder"]
          : ["world-tree", "corroder"],
      stack: ["sure-gamble", "magnum-opus", "sure-gamble"],
    });
    s = runnerInstall(s, "world-tree-1");
    s = runnerInstall(s, "corroder-1");
    if (fill === "full") s = runnerInstall(s, "corroder-2");
    s = startRun(s, "archives", "movement", null);
    s = passRun(s);
    s = choose(s, "corroder-1");
    return choose(s, "magnum-opus-1");
  }

  it("World Tree installs Magnum Opus into a full rig once the Runner trashes the program they choose (CR 8.5.6c, 3.9.3b)", () => {
    let s = memory("full");
    // World Tree or Corroder 2: either one frees enough memory.
    expect(anyOrder(offeredToTrash(s))).toEqual(
      anyOrder(["world-tree-1", "corroder-2"]),
    );
    s = makeRoom(s, "corroder-2");
    expect(s.runner.installed).toContain("magnum-opus-1");
    expect(s.runner.installed).toContain("world-tree-1");
    expect(s.runner.installed).not.toContain("corroder-2");
    expect(s.runner.discardPile).toContain("corroder-2");
  });

  it("control: with room for Magnum Opus, World Tree installs it and trashes no further program (CR 8.5.6c)", () => {
    const s = trashNone(memory("room"));
    expect(s.runner.installed).toContain("magnum-opus-1");
    expect(s.runner.installed).toContain("world-tree-1");
    expect(s.runner.discardPile).not.toContain("world-tree-1");
  });

  /**
   * World Tree and Corroder installed, then a run on HQ to have the Corp
   * rez Ice Wall (when `rezzed`), then a successful run on Archives: the
   * Runner trashes Corroder to search for a program.
   */
  function egret(rezzed: boolean): GameState {
    let s = board(false, {
      grip: ["world-tree", "corroder"],
      stack: ["sure-gamble", "egret", "magnum-opus"],
    });
    s = runnerInstall(s, "world-tree-1");
    s = runnerInstall(s, "corroder-1");
    if (rezzed) {
      s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      s = passRun(s);
      s = toRunnerAction(s);
      expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
    }
    s = startRun(s, "archives", "movement", null);
    s = passRun(s);
    return choose(s, "corroder-1");
  }

  it("World Tree finds Egret and installs it hosted on the rezzed Ice Wall (CR 1.13.6c, 8.5.16b)", () => {
    let s = egret(true);
    expect(offers(s, "egret-1")).toBe(true);
    s = installEgret(choose(s, "egret-1"));
    expectEgretOnIceWall(s);
  });

  it("with no rezzed ice, World Tree cannot find Egret to install it (CR 1.13.6c, 8.7.2b)", () => {
    const s = egret(false);
    // The search is open, offering Magnum Opus.
    expect(offers(s, "magnum-opus-1")).toBe(true);
    expect(offers(s, "egret-1")).toBe(false);
  });
});

// ---------------------------------------------------------------- Gachapon

describe("Gachapon installs the program it sets aside through the install procedure (CR 8.5.16, 8.5.6c, 3.9.3b, 1.13.6c)", () => {
  const SIX = ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"];

  function useGachapon(s: GameState): GameState {
    s = runnerInstall(s, "gachapon-1");
    return act(s, {
      type: "use_paid_ability",
      cardId: "gachapon-1",
      abilityId: "gachapon-resolve",
    });
  }

  /** "Shuffle 3 of the remaining cards into your stack": the first offered. */
  function finishGachapon(s: GameState): GameState {
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = act(s, {
        type: "choose_option",
        optionId: s.pendingChoice.options[0]!.id,
      });
    }
    return s;
  }

  function memory(fill: Fill) {
    let s = runnerTurn({
      grip: [...magnumOpus(fill), "gachapon"],
      stack: ["sure-gamble", "corroder", ...SIX, "sure-gamble"],
    });
    s = fillRig(s, fill);
    s = useGachapon(s);
    s = choose(s, "corroder-1");
    const step = trashStep(s, fill);
    return { s: finishGachapon(step.s), offered: step.offered };
  }

  it("Gachapon installs Corroder into a full rig once the Runner trashes the Magnum Opus they choose (CR 8.5.6c, 3.9.3b)", () => {
    const { s, offered } = memory("full");
    expectCorroderOverMemory(s, "full", offered);
  });

  it("control: with room for Corroder, Gachapon installs it and trashes nothing (CR 8.5.6c)", () => {
    const { s } = memory("room");
    expectCorroderOverMemory(s, "room", []);
  });

  it("Gachapon sets aside Egret and installs it hosted on the rezzed Ice Wall (CR 1.13.6c, 8.5.16b)", () => {
    let s = board(true, {
      grip: ["gachapon"],
      stack: ["egret", "corroder", ...SIX],
    });
    s = useGachapon(s);
    expect(offers(s, "egret-1")).toBe(true);
    s = installEgret(choose(s, "egret-1"));
    expectEgretOnIceWall(s);
  });

  it("with no rezzed ice, Gachapon cannot install Egret (CR 1.13.6c)", () => {
    let s = board(false, {
      grip: ["gachapon"],
      stack: ["egret", "corroder", ...SIX],
    });
    s = useGachapon(s);
    // The choice is open, offering Corroder.
    expect(offers(s, "corroder-1")).toBe(true);
    expect(offers(s, "egret-1")).toBe(false);
  });
});

// ---------------------------------------------------------------- Self-modifying Code

describe("Self-modifying Code installs the program it finds in the stack through the install procedure (CR 8.5.16, 8.5.6c, 3.9.3b, 1.13.6c)", () => {
  function useSmc(s: GameState): GameState {
    s = runnerInstall(s, "self-modifying-code-1");
    return act(s, {
      type: "use_paid_ability",
      cardId: "self-modifying-code-1",
      abilityId: "smc-search",
    });
  }

  /**
   * Self-modifying Code (2 MU) trashes itself as its cost, so the program it
   * finds must need more than the 2 MU it frees: Hyperdriver (3 MU). Beside
   * Magnum Opus (2 MU) that is 5 of 4 MU; beside Corroder (1 MU), 4 of 4.
   */
  function memory(fill: Fill) {
    const other = fill === "full" ? "magnum-opus" : "corroder";
    let s = runnerTurn({
      grip: [other, "self-modifying-code"],
      stack: ["sure-gamble", "hyperdriver", "sure-gamble"],
    });
    s = runnerInstall(s, `${other}-1`);
    s = useSmc(s);
    return choose(s, "hyperdriver-1");
  }

  it("Self-modifying Code installs Hyperdriver into a full rig once the Runner trashes Magnum Opus (CR 8.5.6c, 3.9.3b)", () => {
    let s = memory("full");
    expect(offeredToTrash(s)).toEqual(["magnum-opus-1"]);
    s = makeRoom(s, "magnum-opus-1");
    expect(s.runner.installed).toContain("hyperdriver-1");
    expect(s.runner.installed).not.toContain("magnum-opus-1");
    expect(s.runner.discardPile).toContain("magnum-opus-1");
  });

  it("control: with room for Hyperdriver, Self-modifying Code installs it and trashes nothing (CR 8.5.6c)", () => {
    const s = trashNone(memory("room"));
    expect(s.runner.installed).toContain("hyperdriver-1");
    expect(s.runner.installed).toContain("corroder-1");
    expect(s.runner.discardPile).not.toContain("corroder-1");
  });

  it("Self-modifying Code finds Egret and installs it hosted on the rezzed Ice Wall (CR 1.13.6c, 8.5.16b)", () => {
    let s = board(true, {
      grip: ["self-modifying-code"],
      stack: ["sure-gamble", "egret"],
    });
    s = useSmc(s);
    expect(offers(s, "egret-1")).toBe(true);
    s = installEgret(choose(s, "egret-1"));
    expectEgretOnIceWall(s);
  });

  it("with no rezzed ice, Self-modifying Code cannot find Egret to install it (CR 1.13.6c, 8.7.2b)", () => {
    let s = board(false, {
      grip: ["self-modifying-code"],
      stack: ["egret", "corroder"],
    });
    s = useSmc(s);
    // The search is open, offering Corroder.
    expect(offers(s, "corroder-1")).toBe(true);
    expect(offers(s, "egret-1")).toBe(false);
  });
});
