/**
 * An install from a card effect follows the same install procedure as the
 * install action (CR 8.5.16), including the trash step (CR 8.5.16c): when
 * the program being installed would take the Runner over their memory limit,
 * the Runner must first trash installed programs of their choice so it fits
 * (CR 3.9.3b, 8.5.6c). The install is not refused.
 *
 * Every test here starts the Runner at the default memory limit of 4 MU
 * with two Magnum Opus installed (2 MU each, so 4 of 4 MU in use) and has a
 * card install Corroder or another Magnum Opus. Each control installs one
 * Magnum Opus fewer, so the new program fits and nothing is trashed.
 *
 * Written from the rules and printed text alone (TL-backfill-3).
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

type Fill = "full" | "room";

/** Both Magnum Opus (4 of 4 MU), or only the first (2 of 4 MU). */
function fillRig(s: GameState, fill: Fill): GameState {
  s = runnerInstall(s, "magnum-opus-1");
  if (fill === "full") s = runnerInstall(s, "magnum-opus-2");
  return s;
}

function grip(fill: Fill, ...rest: string[]): string[] {
  return fill === "full"
    ? ["magnum-opus", "magnum-opus", ...rest]
    : ["magnum-opus", ...rest];
}

/** The open choice's options, as ids. */
function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/** The option of the open choice that names `cardId`. */
function optionNaming(s: GameState, cardId: string): string {
  const id = optionIds(s).find(
    (o) => o === cardId || o.endsWith(`:${cardId}`) || o.endsWith(`-${cardId}`),
  );
  if (!id) {
    throw new Error(
      `no option names ${cardId} at ${s.timingKey}: ${optionIds(s).join(", ")}`,
    );
  }
  return id;
}

/** Choose the option of the open choice that names `cardId`. */
function choose(s: GameState, cardId: string): GameState {
  return act(s, { type: "choose_option", optionId: optionNaming(s, cardId) });
}

/** The installed programs the open choice offers to trash. */
function offeredToTrash(s: GameState): string[] {
  return s.runner.installed.filter((id) =>
    optionIds(s).some((o) => o.endsWith(`:${id}`)),
  );
}

/**
 * Trash `programId` to make room, then stop choosing (the one Magnum Opus
 * frees enough memory for the new program).
 */
function makeRoom(s: GameState, programId: string): GameState {
  s = choose(s, programId);
  const done = optionIds(s).find((o) => o.endsWith("done"));
  return done ? act(s, { type: "choose_option", optionId: done }) : s;
}

/**
 * The outcome both checks share: `installed` is in the rig, and with a full
 * rig the Runner was offered both Magnum Opus, trashed the first, and kept
 * the second; with room, nothing was trashed and no trash was forced.
 */
function expectInstalledOverMemory(
  s: GameState,
  fill: Fill,
  installed: string,
  offered: string[],
) {
  if (fill === "full") {
    expect(anyOrder(offered)).toEqual(
      anyOrder(["magnum-opus-1", "magnum-opus-2"]),
    );
    expect(s.runner.installed).toContain(installed);
    expect(s.runner.installed).toContain("magnum-opus-2");
    expect(s.runner.installed).not.toContain("magnum-opus-1");
    expect(s.runner.discardPile).toContain("magnum-opus-1");
  } else {
    expect(s.runner.installed).toContain(installed);
    expect(s.runner.installed).toContain("magnum-opus-1");
    expect(s.runner.discardPile).not.toContain("magnum-opus-1");
  }
}

/**
 * The Runner may trash any number of installed programs as they install
 * one (CR 8.5.6c); with room they decline, when the step is offered.
 */
function trashNone(s: GameState): GameState {
  if (offeredToTrash(s).length === 0) return s;
  const done = optionIds(s).find((o) => o.endsWith("done"));
  return done ? act(s, { type: "choose_option", optionId: done }) : s;
}

/**
 * After the install option is chosen: with a full rig, the trash step is
 * open (record what it offers and trash the first Magnum Opus); with room,
 * the Runner trashes nothing.
 */
function trashStep(
  s: GameState,
  fill: Fill,
): { s: GameState; offered: string[] } {
  if (fill === "room") return { s: trashNone(s), offered: [] };
  const offered = offeredToTrash(s);
  return { s: makeRoom(s, "magnum-opus-1"), offered };
}

describe("Rigging Up installs a program over the memory limit after the Runner trashes one (CR 8.5.16c, 8.5.6c, 3.9.3b)", () => {
  function run(fill: Fill) {
    let s = newGame({ grip: grip(fill, "corroder", "rigging-up") });
    s = toRunnerAction(s);
    // Credits to install both Magnum Opus; how they got there is not under test.
    s.runner.credits = 20;
    s = fillRig(s, fill);
    const before = snapshot(s);
    s = play(s, "rigging-up-1");
    s = choose(s, "corroder-1");
    const step = trashStep(s, fill);
    return { before, after: step.s, offered: step.offered };
  }

  it("Rigging Up installs Corroder into a full rig once the Runner trashes the Magnum Opus they choose (CR 8.5.6c)", () => {
    const { before, after, offered } = run("full");
    expectInstalledOverMemory(after, "full", "corroder-1", offered);
    // Corroder costs 2, paying 3 less (Rigging Up costs 0 to play).
    expectStateDelta(before, after, { "runner.clicks": -1 });
    expect(after.runner.credits).toBe(before.runner.credits);
  });

  it("control: with room for Corroder, Rigging Up installs it and trashes nothing (CR 8.5.6c)", () => {
    const { after } = run("room");
    expectInstalledOverMemory(after, "room", "corroder-1", []);
  });
});

describe("The Artist installs a program over the memory limit after the Runner trashes one (CR 8.5.16c, 8.5.6c, 3.9.3b)", () => {
  function run(fill: Fill) {
    let s = newGame({ grip: grip(fill, "corroder", "the-artist") });
    s = toRunnerAction(s);
    // Credits for the installs; how they got there is not under test.
    s.runner.credits = 20;
    s = fillRig(s, fill);
    s = runnerInstall(s, "the-artist-1");
    const before = snapshot(s);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "the-artist-1",
      abilityId: "the-artist-install",
    });
    if (s.pendingChoice && !offeredToTrash(s).length)
      s = choose(s, "corroder-1");
    const step = trashStep(s, fill);
    return { before, after: step.s, offered: step.offered };
  }

  it("The Artist installs Corroder into a full rig once the Runner trashes the Magnum Opus they choose (CR 8.5.6c)", () => {
    const { before, after, offered } = run("full");
    expectInstalledOverMemory(after, "full", "corroder-1", offered);
    // [click], and Corroder's 2 credits paying 1 less.
    expectStateDelta(before, after, {
      "runner.clicks": -1,
      "runner.credits": -1,
    });
  });

  it("control: with room for Corroder, The Artist installs it and trashes nothing (CR 8.5.6c)", () => {
    const { after } = run("room");
    expectInstalledOverMemory(after, "room", "corroder-1", []);
  });
});

describe("Rejig installs a program over the memory limit after the Runner trashes one (CR 8.5.16c, 8.5.6c, 3.9.3b)", () => {
  function run(fill: Fill) {
    let s = newGame({
      grip: grip(fill, "plascrete-carapace", "corroder", "rejig"),
    });
    s = toRunnerAction(s);
    // Credits for the installs; how they got there is not under test.
    s.runner.credits = 20;
    s = fillRig(s, fill);
    s = runnerInstall(s, "plascrete-carapace-1");
    const before = snapshot(s);
    // The additional cost: Plascrete Carapace (printed install cost 3) back to the grip.
    s = play(s, "rejig-1");
    s = choose(s, "plascrete-carapace-1");
    s = choose(s, "corroder-1");
    const step = trashStep(s, fill);
    return { before, after: step.s, offered: step.offered };
  }

  it("Rejig installs Corroder into a full rig once the Runner trashes the Magnum Opus they choose (CR 8.5.6c)", () => {
    const { before, after, offered } = run("full");
    expectInstalledOverMemory(after, "full", "corroder-1", offered);
    expect(after.runner.hand).toContain("plascrete-carapace-1");
    // Corroder costs 2, paying 3 less (X is Plascrete's printed cost).
    expectStateDelta(before, after, { "runner.clicks": -1 });
    expect(after.runner.credits).toBe(before.runner.credits);
  });

  it("control: with room for Corroder, Rejig installs it and trashes nothing (CR 8.5.6c)", () => {
    const { after } = run("room");
    expectInstalledOverMemory(after, "room", "corroder-1", []);
  });
});

describe("Simulchip installs a program from the heap over the memory limit after the Runner trashes one (CR 8.5.16c, 8.5.6c, 3.9.3b)", () => {
  /**
   * Magnum Opus 1 reaches the heap by the install action: Corroder is
   * installed into the full rig and the Runner trashes Magnum Opus 1 for it
   * (CR 8.5.6c), which also meets Simulchip's "an installed program has
   * already been trashed this turn", so its additional cost is ignored.
   * Simulchip then installs Magnum Opus 1 (2 MU) beside Magnum Opus 2 and
   * Corroder (3 MU): over 4. In the control the Runner trashes both Magnum
   * Opus for Corroder (they may trash any number, CR 8.5.6c), so Magnum
   * Opus 1 fits beside Corroder alone.
   */
  function run(fill: Fill) {
    let s = newGame({
      grip: ["magnum-opus", "magnum-opus", "corroder", "simulchip"],
    });
    s = toRunnerAction(s);
    // Credits for the installs; how they got there is not under test.
    s.runner.credits = 20;
    s = runnerInstall(s, "magnum-opus-1");
    s = runnerInstall(s, "magnum-opus-2");
    s = runnerInstall(s, "corroder-1");
    if (fill === "full") {
      s = makeRoom(s, "magnum-opus-1");
    } else {
      s = choose(s, "magnum-opus-1");
      s = makeRoom(s, "magnum-opus-2");
    }
    s = runnerInstall(s, "simulchip-1");
    const before = snapshot(s);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "simulchip-1",
      abilityId: "simulchip-install",
    });
    if (s.pendingChoice && !offeredToTrash(s).length) {
      s = choose(s, "magnum-opus-1");
    }
    if (fill === "room") s = trashNone(s);
    return { before, s };
  }

  it("Simulchip installs Magnum Opus from the heap into a full rig once the Runner trashes the program they choose (CR 8.5.6c)", () => {
    const { before, s } = run("full");
    // Magnum Opus 2 or Corroder: either one frees enough memory.
    expect(anyOrder(offeredToTrash(s))).toEqual(
      anyOrder(["magnum-opus-2", "corroder-1"]),
    );
    const after = makeRoom(s, "magnum-opus-2");
    expect(after.runner.installed).toContain("magnum-opus-1");
    expect(after.runner.installed).toContain("corroder-1");
    expect(after.runner.installed).not.toContain("magnum-opus-2");
    expect(after.runner.discardPile).toContain("magnum-opus-2");
    expect(after.runner.discardPile).toContain("simulchip-1");
    // Magnum Opus costs 5, paying 3 less.
    expectStateDelta(before, after, { "runner.credits": -2 });
  });

  it("control: with room for Magnum Opus, Simulchip installs it from the heap and trashes no program (CR 8.5.6c)", () => {
    const after = run("room").s;
    expect(after.runner.installed).toContain("magnum-opus-1");
    expect(after.runner.installed).toContain("corroder-1");
    expect(after.runner.discardPile).not.toContain("corroder-1");
  });
});

describe("Arissana Rocha Nahu installs a program over the memory limit during a run after the Runner trashes one (CR 8.5.16c, 8.5.6c, 3.9.3b)", () => {
  function run(fill: Fill) {
    let s = newGame({
      grip: grip(fill, "corroder"),
      runnerIdentity: "arissana-rocha-nahu-street-artist",
    });
    s = toRunnerAction(s);
    // Credits for the installs; how they got there is not under test.
    s.runner.credits = 20;
    s = fillRig(s, fill);
    // "Use this ability only during a run": Archives, which has no ice.
    s = startRun(s, "archives", "movement", null);
    const before = snapshot(s);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "arissana-rocha-nahu-street-artist-1",
      abilityId: "arissana-install-program",
    });
    s = choose(s, "corroder-1");
    const step = trashStep(s, fill);
    return { before, after: step.s, offered: step.offered };
  }

  it("Arissana installs Corroder into a full rig once the Runner trashes the Magnum Opus they choose (CR 8.5.6c)", () => {
    const { before, after, offered } = run("full");
    expect(after.run).toBeTruthy();
    expectInstalledOverMemory(after, "full", "corroder-1", offered);
    // 0 credits for the ability, then Corroder's install cost of 2.
    expectStateDelta(before, after, { "runner.credits": -2 });
  });

  it("control: with room for Corroder, Arissana installs it and trashes nothing (CR 8.5.6c)", () => {
    const { after } = run("room");
    expectInstalledOverMemory(after, "room", "corroder-1", []);
  });
});

describe("Bahia Bands installs a program over the memory limit after the Runner trashes one (CR 8.5.16c, 8.5.6c, 3.9.3b)", () => {
  function run(fill: Fill) {
    let s = newGame({ grip: grip(fill, "corroder", "bahia-bands") });
    s = toRunnerAction(s);
    // Credits for the installs; how they got there is not under test.
    s.runner.credits = 20;
    s = fillRig(s, fill);
    const before = snapshot(s);
    s = act(s, {
      type: "play_event",
      cardId: "bahia-bands-1",
      serverId: "archives",
    });
    s = passRun(s);
    // "Resolve 2 of the following in any order": the install first.
    s = act(s, { type: "choose_option", optionId: "install-discount" });
    s = choose(s, "corroder-1");
    const step = trashStep(s, fill);
    return { before, after: step.s, offered: step.offered };
  }

  it("Bahia Bands installs Corroder into a full rig once the Runner trashes the Magnum Opus they choose (CR 8.5.6c)", () => {
    const { before, after, offered } = run("full");
    expectInstalledOverMemory(after, "full", "corroder-1", offered);
    // Bahia Bands costs 2; Corroder costs 2, paying 1 less.
    expectStateDelta(before, after, { "runner.credits": -3 });
  });

  it("control: with room for Corroder, Bahia Bands installs it and trashes nothing (CR 8.5.6c)", () => {
    const { after } = run("room");
    expectInstalledOverMemory(after, "room", "corroder-1", []);
  });
});

describe("The Price installs a program over the memory limit after the Runner trashes one (CR 8.5.16c, 8.5.6c, 3.9.3b)", () => {
  function run(fill: Fill) {
    let s = newGame({
      grip: grip(fill, "the-price"),
      stack: ["corroder", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(s);
    // Credits for the installs; how they got there is not under test.
    s.runner.credits = 20;
    s = fillRig(s, fill);
    const before = snapshot(s);
    s = play(s, "the-price-1");
    s = choose(s, "corroder-1");
    const step = trashStep(s, fill);
    return { before, after: step.s, offered: step.offered };
  }

  it("The Price installs Corroder into a full rig once the Runner trashes the Magnum Opus they choose (CR 8.5.6c)", () => {
    const { before, after, offered } = run("full");
    expectInstalledOverMemory(after, "full", "corroder-1", offered);
    // The Price costs 1; Corroder costs 2, paying 3 less.
    expectStateDelta(before, after, { "runner.credits": -1 });
  });

  it("control: with room for Corroder, The Price installs it and trashes nothing (CR 8.5.6c)", () => {
    const { after } = run("room");
    expectInstalledOverMemory(after, "room", "corroder-1", []);
  });
});

describe("Window of Opportunity installs a program over the memory limit after the Runner trashes one (CR 8.5.16c, 8.5.6c, 3.9.3b)", () => {
  function run(fill: Fill) {
    let s = newGame({ grip: grip(fill, "corroder", "window-of-opportunity") });
    s = toRunnerAction(s);
    // Credits for the installs; how they got there is not under test.
    s.runner.credits = 20;
    s = fillRig(s, fill);
    const before = snapshot(s);
    s = act(s, {
      type: "play_event",
      cardId: "window-of-opportunity-1",
      serverId: "archives",
    });
    s = choose(s, "corroder-1");
    const step = trashStep(s, fill);
    return { before, after: step.s, offered: step.offered };
  }

  it("Window of Opportunity installs Corroder into a full rig once the Runner trashes the Magnum Opus they choose (CR 8.5.6c)", () => {
    const { before, after, offered } = run("full");
    expectInstalledOverMemory(after, "full", "corroder-1", offered);
    // Window of Opportunity costs 1; Corroder costs 2.
    expectStateDelta(before, after, { "runner.credits": -3 });
  });

  it("control: with room for Corroder, Window of Opportunity installs it and trashes nothing (CR 8.5.6c)", () => {
    const { after } = run("room");
    expectInstalledOverMemory(after, "room", "corroder-1", []);
  });
});

describe("Privileged Access installs a program from the heap over the memory limit after the Runner trashes one (CR 8.5.16c, 8.5.6c, 3.9.3b)", () => {
  /**
   * Threat 3 (CR 9.3.6f, 1.17.1a: the greatest score of any player): the
   * Runner steals Vanity Project (4 points) from R&D. Magnum Opus 1 reaches
   * the heap when the Runner installs Corroder into the full rig and trashes
   * it (CR 8.5.6c); in the control the Runner trashes both Magnum Opus, so
   * Magnum Opus 1 fits beside Corroder alone.
   */
  function run(fill: Fill) {
    let s = newGame({
      rd: ["hedge-fund", "vanity-project"],
      grip: ["magnum-opus", "magnum-opus", "corroder", "privileged-access"],
    });
    s = toRunnerAction(s);
    // Credits for the installs; how they got there is not under test.
    s.runner.credits = 20;
    s = startRun(s, "rd", "movement", null);
    s = passRun(s);
    expect(s.runner.scoreArea).toContain("vanity-project-1");
    s = runnerInstall(s, "magnum-opus-1");
    s = runnerInstall(s, "magnum-opus-2");
    s = runnerInstall(s, "corroder-1");
    if (fill === "full") {
      s = makeRoom(s, "magnum-opus-1");
    } else {
      s = choose(s, "magnum-opus-1");
      s = makeRoom(s, "magnum-opus-2");
    }
    s = toRunnerAction(endTurn(s));
    const before = snapshot(s);
    s = act(s, {
      type: "play_event",
      cardId: "privileged-access-1",
      serverId: "archives",
    });
    s = passRun(s);
    return { before, s };
  }

  it("Privileged Access installs Magnum Opus from the heap into a full rig once the Runner trashes the program they choose (CR 8.5.6c)", () => {
    const { before, s: played } = run("full");
    const s = choose(played, "magnum-opus-1");
    // Magnum Opus 2 or Corroder: either one frees enough memory.
    expect(anyOrder(offeredToTrash(s))).toEqual(
      anyOrder(["magnum-opus-2", "corroder-1"]),
    );
    const after = makeRoom(s, "magnum-opus-2");
    expect(after.runner.installed).toContain("magnum-opus-1");
    expect(after.runner.installed).toContain("corroder-1");
    expect(after.runner.installed).not.toContain("magnum-opus-2");
    expect(after.runner.discardPile).toContain("magnum-opus-2");
    // "Take 1 tag"; Magnum Opus costs 5 (this install has no discount).
    expectStateDelta(before, after, {
      "runner.tags": 1,
      "runner.credits": -5,
    });
  });

  it("control: with room for Magnum Opus, Privileged Access installs it from the heap and trashes no program (CR 8.5.6c)", () => {
    let { s } = run("room");
    s = choose(s, "magnum-opus-1");
    const after = trashNone(s);
    expect(after.runner.installed).toContain("magnum-opus-1");
    expect(after.runner.installed).toContain("corroder-1");
    expect(after.runner.discardPile).not.toContain("corroder-1");
  });
});
