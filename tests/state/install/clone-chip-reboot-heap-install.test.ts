/**
 * Clone Chip and Reboot install cards from the heap (CR 8.5.6c, 8.5.16,
 * 8.1.4a).
 *
 * Written from the rules and the printed text alone (TL-backfill-3).
 *
 * - CR 8.5.6c: "When installing a program, the Runner may first trash any
 *   number of programs already installed. They must do so if installing the
 *   new program would exceed their memory limit."
 * - CR 8.5.16: the steps of installing a card; 8.5.16c "Trash like cards as
 *   described in section 8.5.6." comes before the card is installed
 *   (8.5.16e).
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active."
 * - Clone Chip: "[trash]: Install a program from your heap (paying the
 *   install cost)."
 * - Reboot: "Run Archives. If successful, instead of breaching Archives,
 *   install up to 5 cards from your heap facedown. Remove this event from
 *   the game."
 * - Corroder, Rezeki, Marjanah, Datasucker, Imp, Mimic: programs, 1 MU each.
 *   Akamatsu Mem Chip: hardware. Daily Casts: resource. Sure Gamble: event.
 *   Hostile Takeover: agenda (1 point).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/**
 * One action through `applyAction`, without `passIdle`, so a choice the
 * Runner has to make stays open for the test to read.
 */
function apply(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(`${JSON.stringify(action)}: ${result.error}`);
  }
  return result.state;
}

/** The card a choice option names, by its id ending in `:<cardId>`. */
function cardOf(s: GameState, optionId: string): string | undefined {
  return Object.keys(s.cards).find((id) => optionId.endsWith(`:${id}`));
}

/** The cards the open choice offers. */
function offered(s: GameState): string[] {
  const ids = (s.pendingChoice?.options ?? []).map((o) => cardOf(s, o.id));
  return anyOrder(ids.filter((id): id is string => id !== undefined));
}

/** The options of the open choice that name no card (done, finish). */
function noCardOptions(s: GameState): string[] {
  return (s.pendingChoice?.options ?? [])
    .filter((o) => cardOf(s, o.id) === undefined)
    .map((o) => o.id);
}

function choose(s: GameState, optionId: string): GameState {
  return apply(s, { type: "choose_option", optionId });
}

/** Choose the option of the open choice that names `cardId`. */
function chooseCard(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find(
    (o) => cardOf(s, o.id) === cardId,
  );
  if (!option) {
    throw new Error(
      `no option names ${cardId}: ${s.pendingChoice?.options.map((o) => o.id).join(", ")}`,
    );
  }
  return choose(s, option.id);
}

/** Five events the Runner keeps in the grip, so the cards dealt after them are discarded. */
const KEEP = [
  "easy-mark",
  "infiltration",
  "dirty-laundry",
  "overclock",
  "creative-commission",
];

const ids = (defIds: readonly string[]) => defIds.map((d) => `${d}-1`);

/** Use Clone Chip's ability in the paid ability window after an action. */
function useCloneChip(s: GameState): GameState {
  const use = legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === "clone-chip-1",
  );
  if (!use) throw new Error("Clone Chip's ability is not listed");
  return apply(s, use);
}

describe("Clone Chip installs a program from the heap (CR 8.5.16, 8.5.6c)", () => {
  it("Clone Chip offers only the programs in the heap, not hardware, a resource or an event", () => {
    // Turn 1: the Runner plays Sure Gamble (to the heap) and installs Clone
    // Chip; at the end of the turn the last four cards dealt to the grip
    // are discarded to hand size (CR 5.5.4c).
    const grip = [
      "clone-chip",
      "sure-gamble",
      ...KEEP,
      "corroder",
      "rezeki",
      "akamatsu-mem-chip",
      "daily-casts",
    ];
    let s = newGame({ grip });
    setZone(s, "runner:grip", ids(grip));
    s = endTurn(s);
    s = play(s, "sure-gamble-1");
    s = runnerInstall(s, "clone-chip-1");
    s = endTurn(endTurn(s));
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder([
        "sure-gamble-1",
        "corroder-1",
        "rezeki-1",
        "akamatsu-mem-chip-1",
        "daily-casts-1",
      ]),
    );
    s = toRunnerAction(s);
    s = apply(s, { type: "basic_gain_credit" });
    s = useCloneChip(s);
    expect(offered(s)).toEqual(anyOrder(["corroder-1", "rezeki-1"]));
    const before = snapshot(s);
    s = chooseCard(s, "rezeki-1");
    expectStateDelta(before, s, {
      "cards.rezeki-1.zone": { from: "runner:heap", to: "runner:installed" },
      "runner.credits": -2,
    });
  });

  /**
   * The Runner installs `programs` on turn 1 and discards Corroder to hand
   * size; on turn 2 installs Clone Chip and uses it, finding Corroder, the
   * only program in the heap.
   */
  function cloneCorroderOver(programs: readonly string[]): GameState {
    // Marjanah is the game's default grip program (runner-program-1).
    const grip = [
      ...programs.filter((p) => p !== "marjanah"),
      "clone-chip",
      ...KEEP,
      "corroder",
    ];
    let s = newGame({ grip });
    const programIds = programs.map((p) =>
      p === "marjanah" ? "runner-program-1" : `${p}-1`,
    );
    setZone(s, "runner:grip", [
      ...programIds,
      ...ids(grip.filter((d) => !programs.includes(d))),
    ]);
    s = endTurn(s);
    // Enough credits for the installs; how the Runner got them is not what
    // the test is about.
    s.runner.credits = 20;
    for (const id of programIds) s = runnerInstall(s, id);
    s = endTurn(endTurn(s));
    expect(s.runner.discardPile).toContain("corroder-1");
    s = toRunnerAction(s);
    s = runnerInstall(s, "clone-chip-1");
    return useCloneChip(s);
  }

  it("Clone Chip installing Corroder with no memory free makes the Runner trash an installed program first (CR 8.5.6c)", () => {
    // Four 1 MU programs fill the Runner's 4 MU.
    let s = cloneCorroderOver(["marjanah", "datasucker", "imp", "mimic"]);
    const installedPrograms = [
      "runner-program-1",
      "datasucker-1",
      "imp-1",
      "mimic-1",
    ];
    expect(s.cards["corroder-1"]!.zone).not.toBe("runner:installed");
    expect(offered(s)).toEqual(anyOrder(installedPrograms));
    // Finishing without trashing a program is not an option.
    expect(noCardOptions(s)).toEqual([]);
    s = chooseCard(s, "imp-1");
    for (const done of noCardOptions(s)) s = choose(s, done);
    expect(s.cards["imp-1"]!.zone).toBe("runner:heap");
    expect(s.cards["corroder-1"]!.zone).toBe("runner:installed");
  });

  it("Clone Chip installing Corroder with memory free needs no program trashed (CR 8.5.6c) (control)", () => {
    let s = cloneCorroderOver(["marjanah", "datasucker", "imp"]);
    if (s.pendingChoice) {
      // The Runner may trash programs, and here may trash none.
      expect(noCardOptions(s)).toHaveLength(1);
      s = choose(s, noCardOptions(s)[0]!);
    }
    expect(s.cards["corroder-1"]!.zone).toBe("runner:installed");
    for (const id of ["runner-program-1", "datasucker-1", "imp-1"]) {
      expect(s.cards[id]!.zone).toBe("runner:installed");
    }
  });
});

describe("Reboot installs heap cards facedown instead of breaching Archives (CR 8.1.4a)", () => {
  /**
   * Corp: 4 Hedge Funds in HQ, then Hedge Fund and Hostile Takeover on top
   * of R&D; it draws Hostile Takeover on turn 2 and discards it to hand
   * size at the end of that turn (CR 5.5.4c), so it is in Archives.
   * Runner: on turn 1 plays Sure Gamble (to the heap) and discards the
   * `discards` dealt last to the grip; on turn 2 it has Reboot.
   */
  function rebootBoard(discards: readonly string[]): GameState {
    const grip = ["sure-gamble", "reboot", ...KEEP.slice(0, 4), ...discards];
    let s = newGame({
      hq: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      rd: ["hedge-fund", "hostile-takeover"],
      grip,
    });
    setZone(s, "runner:grip", ids(grip));
    s = endTurn(s);
    s = play(s, "sure-gamble-1");
    s = endTurn(endTurn(s));
    expect(s.corp.discardPile).toEqual(["hostile-takeover-1"]);
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["sure-gamble-1", ...ids(discards)]),
    );
    return toRunnerAction(s);
  }

  /** Play Reboot and walk its run to the successful run's offer. */
  function playReboot(s: GameState): GameState {
    s = apply(s, {
      type: "play_event",
      cardId: "reboot-1",
      serverId: "archives",
    });
    return passRun(s);
  }

  it("A basic run on Archives breaches it and steals Hostile Takeover (control)", () => {
    let s = rebootBoard(["corroder"]);
    s = apply(s, { type: "basic_run", serverId: "archives" });
    s = passRun(s);
    expect(s.run).toBeNull();
    expect(s.cards["hostile-takeover-1"]!.zone).toBe("runner:score");
  });

  it("Reboot installs the chosen heap cards facedown, Sure Gamble (an event) among them, does not breach Archives, and is removed from the game (CR 8.1.4a)", () => {
    let s = rebootBoard(["corroder", "daily-casts", "akamatsu-mem-chip"]);
    s = playReboot(s);
    expect(offered(s)).toEqual(
      anyOrder([
        "sure-gamble-1",
        "corroder-1",
        "daily-casts-1",
        "akamatsu-mem-chip-1",
      ]),
    );
    s = chooseCard(s, "sure-gamble-1");
    s = chooseCard(s, "corroder-1");
    for (const done of noCardOptions(s)) s = choose(s, done);
    if (s.run) s = passRun(s);
    expect(s.run).toBeNull();
    for (const id of ["sure-gamble-1", "corroder-1"]) {
      expect(s.cards[id]!.zone).toBe("runner:installed");
      expect(s.cards[id]!.faceup).toBe(false);
    }
    expect(s.cards["daily-casts-1"]!.zone).toBe("runner:heap");
    expect(s.cards["akamatsu-mem-chip-1"]!.zone).toBe("runner:heap");
    expect(s.cards["reboot-1"]!.zone).toBe("removed-from-game");
    // Archives was not breached: the agenda there was not stolen.
    expect(s.cards["hostile-takeover-1"]!.zone).toBe("corp:archives");
    expect(s.runner.scoreArea).toEqual([]);
  });

  it("Reboot installs at most 5 of the 6 cards in the heap", () => {
    let s = rebootBoard([
      "corroder",
      "rezeki",
      "daily-casts",
      "akamatsu-mem-chip",
      "imp",
    ]);
    s = playReboot(s);
    expect(offered(s)).toHaveLength(6);
    for (const id of [
      "sure-gamble-1",
      "corroder-1",
      "rezeki-1",
      "daily-casts-1",
      "akamatsu-mem-chip-1",
    ]) {
      s = chooseCard(s, id);
    }
    // No sixth card is offered.
    expect(offered(s)).toEqual([]);
    for (const done of noCardOptions(s)) s = choose(s, done);
    if (s.run) s = passRun(s);
    expect(s.cards["imp-1"]!.zone).toBe("runner:heap");
    expect(
      s.runner.installed.filter((id) => !s.cards[id]!.faceup),
    ).toHaveLength(5);
  });
});
