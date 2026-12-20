/**
 * TL-rulings batch G5: the Runner's memory (CR 1.20, 3.9.3, 8.5.6c, 10.3.1d,
 * 10.3.1e). Expected values come from the rules and the printed text only:
 *
 * - CR 1.20.2: "If the Runner's identity card does not specify a starting
 *   memory limit, their starting memory limit is 4[mu]. An ability of the
 *   form "+N[mu]" increases the Runner's memory limit by N[mu]."
 * - CR 1.20.4a: "If a calculated value refers directly to the Runner's
 *   memory limit or to their unused [mu], that calculation ignores
 *   requirements about how that [mu] can be filled."
 * - CR 1.20.4b: each 1[mu] of each program is mapped to a source; "all
 *   programs with [mu] assigned to a given source must meet all restrictions
 *   imposed on that [mu]".
 * - CR 3.9.3b: installing a program over the limit, the Runner "must trash
 *   one or more installed programs such that the total memory cost of
 *   installed programs including the new program will not exceed their
 *   memory limit." CR 8.5.6c: "They must do so if installing the new
 *   program would exceed their memory limit."
 * - CR 3.9.3c: when the limit decreases below the programs, or the programs'
 *   cost increases "for any reason other than installing another program",
 *   the Runner trashes programs at the next checkpoint.
 * - CR 8.5.16a: the card being installed is placed in the play area first.
 * - CR 9.12.1a: a value is set first, then increased, then lowered.
 * - CR 10.3.1d: of two installed consoles, "all of those cards except the
 *   one that became active most recently are trashed."
 * - CR 10.3.1e: the trashed set is minimal; the player who controls every
 *   object in the sets chooses which set.
 * - CR 4.6.5h: a card hosted without being installed "is not installed and
 *   thus not active."
 *
 * Printed text: MemStrips "+3[mu] Use the MU on MemStrips only for virus
 * programs." Cortex Lock "[subroutine] Do 1 net damage for each unused MU
 * the Runner has." Data Folding "When your turn begins, gain 1[credit] if
 * you have 2 or more unused MU." Overmind "When you install this program,
 * place 1 power counter on it for each unused MU. (Place counters after
 * this program's MU cost applies.)" Ekomind "Your memory limit is equal to
 * the number of cards in your grip." Akamatsu Mem Chip "+1[mu]". Bad Times
 * "The Runner's memory limit is reduced by 2 until the end of the turn."
 * Brain Chip "+X[mu] ... X is equal to the number of agenda points you
 * have." Data Dealer "[click], forfeit 1 agenda: Gain 9[credit]." Puffer
 * "This program ... costs +1[mu] for each hosted power counter ...
 * [click]: Place 1 power counter on this program". Knobkierie "+3[mu] Use
 * the MU on Knobkierie only for virus programs. ... Limit 1 console per
 * player." Box-E "+2[mu] ... Limit 1 console per player." Personal Workshop
 * "[click]: Host a program or piece of hardware from your grip on Personal
 * Workshop and place power counters on it equal to its install cost. ...
 * When your turn begins, remove 1 power counter from a hosted card. When
 * there are no power counters left on a hosted card, install it, ignoring
 * all costs." Sure Gamble "Gain 9[credit]."
 *
 * Memory costs (printed): Corroder, Mimic, Gordian Blade, Ninja, Aurora,
 * Datasucker (virus), Overmind and Puffer (before counters) are 1[mu] each.
 * Project Atlas is worth 2 agenda points.
 *
 * Every test sets the Runner's credits and clicks directly where it installs
 * many cards: how they got there is not what the test is about.
 */
import { describe, expect, it } from "vitest";
import { applyAction } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { snapshot, expectStateDelta } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";

const zoneOf = (s: GameState, id: string) => s.cards[id]?.zone;

/** Install each card in turn at the Runner's action. */
function installAll(s: GameState, ids: readonly string[]): GameState {
  for (const id of ids) s = runnerInstall(toRunnerAction(s), id);
  return s;
}

/** The ids of `cards` that an option of the open choice names. */
function named(optionId: string, cards: readonly string[]): string[] {
  return cards.filter((id) => optionId.includes(id));
}

/** Each option of the open choice, as the sorted ids of `cards` it names. */
function sets(s: GameState, cards: readonly string[]): string[] {
  return anyOrder(
    (s.pendingChoice?.options ?? []).map((o) =>
      named(o.id, cards).sort().join(","),
    ),
  );
}

/** Choose the option that names exactly `chosen` of `cards`. */
function chooseSet(
  s: GameState,
  cards: readonly string[],
  chosen: readonly string[],
): GameState {
  const want = [...chosen].sort().join(",");
  const option = s.pendingChoice?.options.find(
    (o) => named(o.id, cards).sort().join(",") === want,
  );
  expect(option, `an option trashes ${want}`).toBeTruthy();
  return act(s, { type: "choose_option", optionId: option!.id });
}

/**
 * A new game whose grip holds exactly `grip` (the default card dealt to the
 * Runner left out), so the grip count Ekomind reads is the test's.
 */
function gameWithGrip(grip: string[], hq: string[] = []): GameState {
  const s = newGame({ grip, hq });
  setZone(
    s,
    "runner:grip",
    s.runner.hand.filter((id) => grip.includes(s.cards[id]!.defId ?? "")),
  );
  return s;
}

describe("G5-1: unused MU counts MemStrips' virus-only MU (CR 1.20.4a)", () => {
  /** Cortex Lock rezzed on HQ; the Runner encounters it with 9 cards in the grip. */
  function encounterCortexLock(withMemStrips: boolean) {
    const fill = Array<string>(8).fill("sure-gamble");
    let s = newGame({
      hq: ["cortex-lock"],
      grip: withMemStrips ? ["memstrips", ...fill] : fill,
    });
    s = corpInstall(s, "cortex-lock-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 20;
    if (withMemStrips) s = runnerInstall(s, "memstrips-1");
    // Credits to rez Cortex Lock: not what the test is about.
    s.corp.credits = 10;
    return startRun(s, "hq", "encounter_ice", 0, { rez: ["cortex-lock-1"] });
  }

  // TL-rulings finding (filed, cut C; area 6's MU rules, CR 1.20.4a): the
  // Runner with MemStrips and no programs has 7 unused MU, but Cortex Lock
  // does only 4 net damage: the engine leaves MemStrips' restricted MU out of
  // unused MU.
  it.skip("G5-1: with MemStrips and no programs, Cortex Lock does 7 net damage: unused MU ignores MemStrips' virus-only restriction (CR 1.20.4a) (filed, cut C)", () => {
    const s = encounterCortexLock(true);
    expect(s.runner.hand.length, "9 cards in the grip").toBe(9);
    const before = snapshot(s);
    const after = passRun(s);
    expectStateDelta(before, after, {
      "runner.hand.length": -7,
      "runner.discardPile.length": 7,
    });
  });

  it("control: with no MemStrips and no programs, Cortex Lock does 4 net damage (CR 1.20.2)", () => {
    const s = encounterCortexLock(false);
    expect(s.runner.hand.length, "9 cards in the grip").toBe(9);
    const before = snapshot(s);
    const after = passRun(s);
    expectStateDelta(before, after, {
      "runner.hand.length": -4,
      "runner.discardPile.length": 4,
    });
  });
});

describe("G5-2: calculated values of unused MU count MemStrips' MU (CR 1.20.4a)", () => {
  /** The Runner's credits gained at the start of their next turn, with Data Folding and `others` installed. */
  function dataFoldingGain(others: readonly string[]) {
    let s = newGame({
      grip: ["data-folding", ...others.map((id) => id.replace(/-\d+$/, ""))],
    });
    s = toRunnerAction(s);
    s.runner.credits = 40;
    // One click more than the installs, so the turn does not end on the last one.
    s.runner.clicks = others.length + 2;
    s = toRunnerAction(installAll(s, ["data-folding-1", ...others]));
    s = toCorpAction(endTurn(s));
    const before = snapshot(s);
    return { before, after: toRunnerAction(s) };
  }

  // TL-rulings finding (filed, cut C; area 6's MU rules, CR 1.20.4a): with
  // MemStrips and 4[mu] of non-virus programs the Runner has 3 unused MU, so
  // Data Folding gains 1; the engine gains nothing.
  it.skip("G5-2: with MemStrips and non-virus programs filling all 4 general MU, Data Folding gains 1 when the Runner's turn begins: 3 unused MU (CR 1.20.4a) (filed, cut C)", () => {
    const { before, after } = dataFoldingGain([
      "memstrips-1",
      "corroder-1",
      "mimic-1",
      "gordian-blade-1",
      "ninja-1",
    ]);
    expectStateDelta(before, after, { "runner.credits": 1 });
  });

  it("control: with 2 general MU unused and no MemStrips, Data Folding gains 1 (CR 1.20.2)", () => {
    const { before, after } = dataFoldingGain(["corroder-1", "mimic-1"]);
    expectStateDelta(before, after, { "runner.credits": 1 });
  });

  function overmindCounters(withMemStrips: boolean) {
    let s = newGame({
      grip: withMemStrips ? ["memstrips", "overmind"] : ["overmind"],
    });
    s = toRunnerAction(s);
    s.runner.credits = 40;
    return installAll(s, [
      ...(withMemStrips ? ["memstrips-1"] : []),
      "overmind-1",
    ]);
  }

  // TL-rulings finding (filed, cut C; area 6's MU rules, CR 1.20.4a): with
  // MemStrips and no other program, Overmind (1[mu]) should get 4 + 3 - 1 = 6
  // power counters; the engine places 3.
  it.skip("G5-2: Overmind installed with only MemStrips gets 6 power counters: 7 MU less its own 1 (CR 1.20.4a) (filed, cut C)", () => {
    const s = overmindCounters(true);
    expect(zoneOf(s, "overmind-1")).toBe("runner:installed");
    expect(s.cards["overmind-1"]!.powerCounters).toBe(6);
  });

  it("control: Overmind installed with no other program and no MemStrips gets 3 power counters (CR 1.20.2)", () => {
    const s = overmindCounters(false);
    expect(zoneOf(s, "overmind-1")).toBe("runner:installed");
    expect(s.cards["overmind-1"]!.powerCounters).toBe(3);
  });
});

describe("G5-3: Ekomind sets the limit, then +[mu] adds and Bad Times subtracts (CR 9.12.1a, 1.20.2)", () => {
  const THREE = ["corroder-1", "corroder-2", "mimic-1"];

  /**
   * Ekomind and 3[mu] of programs installed, Gordian Blade and 3 more cards
   * in the grip, with or without Akamatsu Mem Chip.
   */
  function beforeFourth(withChip: boolean) {
    let s = gameWithGrip([
      "ekomind",
      ...(withChip ? ["akamatsu-mem-chip"] : []),
      "corroder",
      "corroder",
      "mimic",
      "gordian-blade",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
    ]);
    s = toRunnerAction(s);
    s.runner.credits = 40;
    s.runner.clicks = 8;
    s = toRunnerAction(
      installAll(s, [
        ...(withChip ? ["akamatsu-mem-chip-1"] : []),
        ...THREE,
        "ekomind-1",
      ]),
    );
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder([
        "gordian-blade-1",
        "sure-gamble-1",
        "sure-gamble-2",
        "sure-gamble-3",
      ]),
    );
    return s;
  }

  // TL-rulings finding (filed, cut C; area 6's MU rules, CR 9.12.1a, 1.20.2):
  // Ekomind sets the limit to 3 (the grip once Gordian Blade is in the play
  // area, CR 8.5.16a), the Mem Chip adds 1: 4[mu] fits 4 programs. The engine
  // refuses the install ("Not enough memory").
  it.skip("G5-3: with Ekomind, Akamatsu Mem Chip and 3 cards left in the grip, a 4th 1[mu] program installs with no trash: limit 3 + 1 = 4 (CR 9.12.1a) (filed, cut C)", () => {
    const s = beforeFourth(true);
    const result = applyAction(s, {
      type: "basic_install",
      cardId: "gordian-blade-1",
      destination: { kind: "installed" },
    });
    expect(result.ok, result.ok ? "" : result.error).toBe(true);
    const after = toRunnerAction(result.ok ? result.state : s);
    for (const id of [...THREE, "gordian-blade-1"]) {
      expect(zoneOf(after, id), id).toBe("runner:installed");
    }
    expect(after.runner.discardPile).toEqual([]);
  });

  it("control: with Ekomind and no Mem Chip, the 4th program does not fit beside the 3 without a trash: limit 3 (CR 3.9.3b, 8.5.6c)", () => {
    const s = beforeFourth(false);
    const result = applyAction(s, {
      type: "basic_install",
      cardId: "gordian-blade-1",
      destination: { kind: "installed" },
    });
    const keptAllFour =
      result.ok &&
      !result.state.pendingChoice &&
      [...THREE, "gordian-blade-1"].every(
        (id) => zoneOf(result.state, id) === "runner:installed",
      );
    expect(keptAllFour).toBe(false);
    // Refused for memory, not for credits, clicks or a wrong target.
    if (!result.ok) expect(result.error).toMatch(/memory/i);
  });

  const FOUR = ["corroder-1", "corroder-2", "mimic-1", "gordian-blade-1"];

  /** Ekomind and 4[mu] of programs, 5 cards in the grip; the Corp plays Bad Times. */
  function badTimes(withChip: boolean) {
    let s = gameWithGrip(
      [
        "ekomind",
        ...(withChip ? ["akamatsu-mem-chip"] : []),
        "corroder",
        "corroder",
        "mimic",
        "gordian-blade",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
      ],
      ["bad-times"],
    );
    s = toRunnerAction(s);
    s.runner.credits = 40;
    s.runner.clicks = withChip ? 6 : 5;
    s = installAll(s, [
      ...(withChip ? ["akamatsu-mem-chip-1"] : []),
      ...FOUR,
      "ekomind-1",
    ]);
    s = toCorpAction(s);
    expect(s.runner.hand.length, "5 cards in the grip").toBe(5);
    // Bad Times needs the Runner tagged; how the tag came is not under test.
    s.runner.tags = 1;
    s.corp.credits = 10;
    return play(s, "bad-times-1");
  }

  it("G5-3: with Ekomind, Akamatsu Mem Chip and 5 cards in the grip, Bad Times leaves a limit of 5 + 1 - 2 = 4: the 4[mu] of programs stay (CR 9.12.1a)", () => {
    const s = badTimes(true);
    expect(s.pendingChoice).toBeNull();
    for (const id of FOUR) expect(zoneOf(s, id), id).toBe("runner:installed");
  });

  // TL-rulings finding (filed, cut C; area 6's MU rules, CR 9.12.1a, 3.9.3c):
  // Ekomind with 5 cards in the grip, then Bad Times: the limit is 5 - 2 = 3
  // against 4[mu], so the Runner trashes 1[mu] at the checkpoint. The engine
  // opens no choice and keeps all four programs.
  it.skip("G5-3: with Ekomind, no Mem Chip and 5 cards in the grip, Bad Times leaves a limit of 3: the Runner chooses one 1[mu] program to trash (CR 9.12.1a, 3.9.3c) (filed, cut C)", () => {
    const s = badTimes(false);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(sets(s, FOUR)).toEqual(anyOrder(FOUR));
  });
});

describe("G5-4: Ekomind's limit moves with the grip (CR 1.20.2, 3.9.3c, 8.5.16a, 8.5.6c)", () => {
  const THREE = ["corroder-1", "mimic-1", "gordian-blade-1"];

  /** Ekomind and 3[mu] of programs installed; `grip` left in the grip. */
  function ekomindFull(grip: string[]) {
    let s = gameWithGrip([
      "ekomind",
      "corroder",
      "mimic",
      "gordian-blade",
      ...grip,
    ]);
    s = toRunnerAction(s);
    s.runner.credits = 40;
    s.runner.clicks = 6;
    return toRunnerAction(installAll(s, [...THREE, "ekomind-1"]));
  }

  /** Sure Gamble played from a 3-card grip, and the trash chosen. */
  function sureGambleThenTrash() {
    let s = ekomindFull(["sure-gamble", "sure-gamble", "sure-gamble"]);
    expect(s.runner.hand.length).toBe(3);
    const before = snapshot(s);
    s = play(s, "sure-gamble-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(sets(s, THREE)).toEqual(anyOrder(THREE));
    return { before, after: toRunnerAction(chooseSet(s, THREE, ["mimic-1"])) };
  }

  it("G5-4: with 3 cards in the grip, playing Sure Gamble drops the limit to 2: the Runner chooses one 1[mu] program to trash at the checkpoint (CR 3.9.3c, 10.3.1e)", () => {
    const { after: s } = sureGambleThenTrash();
    expect(zoneOf(s, "mimic-1")).toBe("runner:heap");
    expect(zoneOf(s, "corroder-1")).toBe("runner:installed");
    expect(zoneOf(s, "gordian-blade-1")).toBe("runner:installed");
  });

  // TL-rulings finding (filed, area 11; CR 8.6.1, 8.6.7): after the Runner
  // trashes a program at the checkpoint that follows paying Sure Gamble's
  // cost, Sure Gamble never resolves: it stays in the play area and the
  // Runner does not gain 9 (credits change by -5, the cost, not +4).
  it.skip("G5-4: Sure Gamble still resolves after that trash: the Runner gains 9 and the event is trashed (CR 8.6.1, 8.6.7) (filed, area 11)", () => {
    const { before, after } = sureGambleThenTrash();
    expectStateDelta(before, after, { "runner.credits": 4 });
    expect(zoneOf(after, "sure-gamble-1")).toBe("runner:heap");
  });

  it("control: with 4 cards in the grip, playing Sure Gamble leaves a limit of 3: nothing is trashed (CR 1.20.2)", () => {
    let s = ekomindFull([
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
    ]);
    const before = snapshot(s);
    s = toRunnerAction(play(s, "sure-gamble-1"));
    expect(s.pendingChoice).toBeNull();
    for (const id of THREE) expect(zoneOf(s, id), id).toBe("runner:installed");
    expectStateDelta(before, s, { "runner.credits": 4 });
  });

  it("G5-4: installing a 1[mu] program from a 3-card grip makes the limit 2: the Runner must trash 2[mu] of installed programs first, and 1[mu] is not enough (CR 8.5.16a, 8.5.6c)", () => {
    const s = ekomindFull(["ninja", "sure-gamble", "sure-gamble"]);
    const one = applyAction(s, {
      type: "basic_install",
      cardId: "ninja-1",
      destination: { kind: "installed" },
      trashFirstIds: ["corroder-1"],
    });
    const oneKeptAll =
      one.ok &&
      !one.state.pendingChoice &&
      zoneOf(one.state, "ninja-1") === "runner:installed" &&
      zoneOf(one.state, "mimic-1") === "runner:installed" &&
      zoneOf(one.state, "gordian-blade-1") === "runner:installed";
    expect(oneKeptAll, "3[mu] against a limit of 2").toBe(false);

    const two = applyAction(s, {
      type: "basic_install",
      cardId: "ninja-1",
      destination: { kind: "installed" },
      trashFirstIds: ["corroder-1", "mimic-1"],
    });
    expect(two.ok, two.ok ? "" : two.error).toBe(true);
    const after = toRunnerAction(two.ok ? two.state : s);
    expect(zoneOf(after, "ninja-1")).toBe("runner:installed");
    expect(zoneOf(after, "gordian-blade-1")).toBe("runner:installed");
    expect(zoneOf(after, "corroder-1")).toBe("runner:heap");
    expect(zoneOf(after, "mimic-1")).toBe("runner:heap");
  });
});

describe("G5-5: forfeiting an agenda lowers Brain Chip's MU (CR 1.20.2, 3.9.3c)", () => {
  const SIX = [
    "corroder-1",
    "corroder-2",
    "mimic-1",
    "mimic-2",
    "gordian-blade-1",
    "gordian-blade-2",
  ];

  /**
   * Brain Chip, Data Dealer and 6[mu] of programs installed after stealing
   * Project Atlas; the Runner forfeits it to Data Dealer and trashes
   * Corroder and Mimic at the checkpoint.
   */
  function forfeitAtlas() {
    let s = newGame({
      hq: ["project-atlas"],
      grip: [
        "brain-chip",
        "data-dealer",
        "corroder",
        "corroder",
        "mimic",
        "mimic",
        "gordian-blade",
        "gordian-blade",
      ],
    });
    s = corpInstall(s, "project-atlas-1", "new");
    const server = serverOf(s, "project-atlas-1");
    s = toRunnerAction(s);
    // One click more than the run, eight installs and Data Dealer.
    s.runner.clicks = 11;
    s.runner.credits = 50;
    s = passRun(act(s, { type: "basic_run", serverId: server }));
    expect(s.runner.scoreArea).toEqual(["project-atlas-1"]);
    s = toRunnerAction(
      installAll(s, ["brain-chip-1", "data-dealer-1", ...SIX]),
    );
    for (const id of SIX) {
      expect(zoneOf(s, id), `${id} fits under 6[mu]`).toBe("runner:installed");
    }
    const before = snapshot(s);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "data-dealer-1",
      abilityId: "data-dealer-forfeit",
    });
    expect(s.pendingChoice?.chooser).toBe("runner");
    const pairs: string[] = [];
    for (let i = 0; i < SIX.length; i++) {
      for (let j = i + 1; j < SIX.length; j++) {
        pairs.push([SIX[i]!, SIX[j]!].sort().join(","));
      }
    }
    expect(sets(s, SIX)).toEqual(anyOrder(pairs));
    return {
      before,
      after: toRunnerAction(chooseSet(s, SIX, ["corroder-1", "mimic-2"])),
    };
  }

  it("G5-5: with Brain Chip, a stolen 2-point agenda and 6[mu] of programs, forfeiting it to Data Dealer drops the limit to 4: the Runner chooses 2[mu] of programs to trash (CR 3.9.3c, 10.3.1e)", () => {
    const { after: s } = forfeitAtlas();
    expect(zoneOf(s, "corroder-1")).toBe("runner:heap");
    expect(zoneOf(s, "mimic-2")).toBe("runner:heap");
    for (const id of [
      "corroder-2",
      "mimic-1",
      "gordian-blade-1",
      "gordian-blade-2",
    ]) {
      expect(zoneOf(s, id), id).toBe("runner:installed");
    }
  });

  // TL-rulings finding (filed, area 11; CR 9.5, 1.16): after the Runner
  // trashes programs at the checkpoint that follows forfeiting the agenda
  // (the cost), Data Dealer's effect never resolves: no 9 credits.
  it.skip("G5-5: Data Dealer still resolves after that trash: the Runner gains 9 (CR 9.5, 1.16) (filed, area 11)", () => {
    const { before, after } = forfeitAtlas();
    expectStateDelta(before, after, { "runner.credits": 9 });
  });
});

describe("G5-5 control: Data Dealer with no program to trash", () => {
  it("control: forfeiting a stolen agenda to Data Dealer with no program installed gains 9 (CR 9.5)", () => {
    let s = newGame({ hq: ["project-atlas"], grip: ["data-dealer"] });
    s = corpInstall(s, "project-atlas-1", "new");
    const server = serverOf(s, "project-atlas-1");
    s = toRunnerAction(s);
    s = passRun(act(s, { type: "basic_run", serverId: server }));
    expect(s.runner.scoreArea).toEqual(["project-atlas-1"]);
    s = toRunnerAction(installAll(s, ["data-dealer-1"]));
    const before = snapshot(s);
    s = toRunnerAction(
      act(s, {
        type: "use_paid_ability",
        cardId: "data-dealer-1",
        abilityId: "data-dealer-forfeit",
      }),
    );
    expectStateDelta(before, s, { "runner.credits": 9 });
  });
});

describe("G5-6: Puffer's power counter raises its memory cost (CR 1.20.3, 3.9.3c)", () => {
  const FOUR = ["puffer-1", "corroder-1", "mimic-1", "gordian-blade-1"];

  it("G5-6: Puffer and 3 other 1[mu] programs fill 4[mu]; a power counter on Puffer makes 5: the Runner chooses one program to trash, Puffer among them, and the counter stays (CR 3.9.3c, 10.3.1e)", () => {
    let s = newGame({ grip: ["puffer", "corroder", "mimic", "gordian-blade"] });
    s = toRunnerAction(s);
    s.runner.clicks = 6;
    s.runner.credits = 50;
    s = toRunnerAction(installAll(s, FOUR));
    for (const id of FOUR) expect(zoneOf(s, id), id).toBe("runner:installed");
    s = act(s, {
      type: "use_paid_ability",
      cardId: "puffer-1",
      abilityId: "puffer-power",
    });
    // Puffer's ability places or removes a counter: place one.
    s = act(s, { type: "choose_option", optionId: "add" });
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(sets(s, FOUR)).toEqual(anyOrder(FOUR));
    s = toRunnerAction(chooseSet(s, FOUR, ["mimic-1"]));
    expect(zoneOf(s, "mimic-1")).toBe("runner:heap");
    expect(zoneOf(s, "puffer-1")).toBe("runner:installed");
    expect(s.cards["puffer-1"]!.powerCounters).toBe(1);
  });
});

describe("G5-7: a console trashed for the console limit takes its restricted MU (CR 1.20.4b, 10.3.1d, 10.3.1e)", () => {
  const VIRUSES = ["datasucker-1", "datasucker-2", "datasucker-3"];
  const OTHERS = ["corroder-1", "mimic-1", "gordian-blade-1", "ninja-1"];

  it("G5-7: with Knobkierie, 3[mu] of viruses and 4[mu] of other programs, installing Box-E trashes Knobkierie, and the Runner then trashes one 1[mu] program for the limit of 6 (CR 1.20.4b, 10.3.1d, 10.3.1e)", () => {
    let s = newGame({
      grip: [
        "knobkierie",
        "datasucker",
        "datasucker",
        "datasucker",
        "corroder",
        "mimic",
        "gordian-blade",
        "ninja",
        "box-e",
      ],
    });
    s = toRunnerAction(s);
    s.runner.clicks = 10;
    s.runner.credits = 60;
    s = toRunnerAction(installAll(s, ["knobkierie-1", ...VIRUSES, ...OTHERS]));
    // 7[mu] fits: the viruses on Knobkierie's 3, the rest on the 4 (CR 1.20.4b).
    for (const id of [...VIRUSES, ...OTHERS]) {
      expect(zoneOf(s, id), id).toBe("runner:installed");
    }
    s = runnerInstall(s, "box-e-1");
    expect(zoneOf(s, "knobkierie-1")).toBe("runner:heap");
    expect(zoneOf(s, "box-e-1")).toBe("runner:installed");
    const all = [...VIRUSES, ...OTHERS];
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(sets(s, all)).toEqual(anyOrder(all));
    s = toRunnerAction(chooseSet(s, all, ["datasucker-2"]));
    expect(zoneOf(s, "datasucker-2")).toBe("runner:heap");
    for (const id of all.filter((x) => x !== "datasucker-2")) {
      expect(zoneOf(s, id), id).toBe("runner:installed");
    }
  });
});

describe("G5-10: a card hosted without being installed gives no MU (CR 4.6.5h)", () => {
  const FOUR = ["corroder-1", "mimic-1", "gordian-blade-1", "ninja-1"];

  /** Personal Workshop hosting Akamatsu Mem Chip, and 4[mu] of programs installed. */
  function workshopWithChip() {
    let s = newGame({
      grip: [
        "personal-workshop",
        "akamatsu-mem-chip",
        "corroder",
        "mimic",
        "gordian-blade",
        "ninja",
        "aurora",
      ],
    });
    s = toRunnerAction(s);
    // One click more than the six actions, so the turn does not end here.
    s.runner.clicks = 7;
    s.runner.credits = 60;
    s = toRunnerAction(installAll(s, ["personal-workshop-1"]));
    s = act(s, {
      type: "use_paid_ability",
      cardId: "personal-workshop-1",
      abilityId: "personal-workshop-host",
    });
    const host = s.pendingChoice?.options.find((o) =>
      o.id.includes("akamatsu-mem-chip-1"),
    );
    expect(host, "the Mem Chip may be hosted").toBeTruthy();
    s = act(s, { type: "choose_option", optionId: host!.id });
    expect(zoneOf(s, "akamatsu-mem-chip-1")).toBe("hosted:personal-workshop-1");
    s = installAll(s, FOUR);
    for (const id of FOUR) expect(zoneOf(s, id), id).toBe("runner:installed");
    return s;
  }

  it("G5-10: with Akamatsu Mem Chip hosted on Personal Workshop and 4[mu] used, a 5th 1[mu] program does not fit without a trash (CR 4.6.5h, 3.9.3b)", () => {
    const s = toRunnerAction(workshopWithChip());
    const result = applyAction(s, {
      type: "basic_install",
      cardId: "aurora-1",
      destination: { kind: "installed" },
    });
    const keptAllFive =
      result.ok &&
      !result.state.pendingChoice &&
      [...FOUR, "aurora-1"].every(
        (id) => zoneOf(result.state, id) === "runner:installed",
      );
    expect(keptAllFive).toBe(false);
    // Refused for memory, not for credits, clicks or a wrong target.
    if (!result.ok) expect(result.error).toMatch(/memory/i);
  });

  it("control: once the Workshop installs the Mem Chip at the Runner's turn, the limit is 5 and the 5th program fits (CR 1.20.2)", () => {
    let s = workshopWithChip();
    // The Workshop removes the chip's last counter as the turn begins and installs it.
    s = toRunnerAction(endTurn(toRunnerAction(s)));
    expect(zoneOf(s, "akamatsu-mem-chip-1")).toBe("runner:installed");
    s = runnerInstall(s, "aurora-1");
    expect(s.pendingChoice).toBeNull();
    for (const id of [...FOUR, "aurora-1"]) {
      expect(zoneOf(s, id), id).toBe("runner:installed");
    }
  });
});

describe("G5-Q: a question the rules leave open", () => {
  // The rules do not settle it: CR 1.20.4b maps each program's MU to a
  // source, CR 9.12.1a lowers "the value" last, and CR 10.3.1e trashes a
  // minimal set, but no rule says which source Bad Times' -2 comes off.
  // The second reader gives a third reading (inferred): neither source
  // loses MU, only the total of 5 binds, so any 2 programs may be trashed.
  it.skip("G5-Q: with MemStrips, 3[mu] of virus programs and 4[mu] of non-virus programs, does Bad Times' -2 come off the general MU or MemStrips' virus-only MU? (CR 1.20.4b, 9.12.1a, 10.3.1e) (filed, cut C)", () => {
    // No reading is asserted until the question has an answer. Unskipping
    // it before then fails, so it cannot pass while checking nothing.
    throw new Error("open question: write the answer's assertions first");
  });
});
