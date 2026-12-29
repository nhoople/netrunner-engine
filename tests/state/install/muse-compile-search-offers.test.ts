/**
 * Muse and Compile: a search followed by an install offers only programs
 * that can be installed, and may find nothing only where the rules allow
 * (CR 8.7.2b, 8.7.2e, 4.1.1a, 1.13.6c, 10.2.2a).
 *
 * Written from the rules and the printed text alone (TL-backfill-3).
 *
 * - CR 8.7.2b: "When a search is followed by an install instruction
 *   referring to the found card(s), then the player must be able to install
 *   the card(s) they find." Its example: "They also cannot find a program,
 *   hardware, or resource that they cannot afford to install."
 * - CR 8.7.2e: "If a player is searching a deck for one or more cards with
 *   specified criteria, they may choose to fail to find anything, even if
 *   one or more cards matching the criteria exist in that deck."
 * - CR 4.1.1a: "There are 8 zone types: deck, hand, discard pile, ..." The
 *   grip is a hand and the heap a discard pile, not a deck.
 * - CR 1.13.6c: "If no such destination exists before the installation
 *   process begins, the card cannot be installed." Its example: Egret needs
 *   "an installed, rezzed piece of ice".
 * - CR 10.2.2a: cards in "the Runner's grip or stack" are hidden
 *   information.
 * - Muse: "When you install this program, search your stack, heap, or grip
 *   for 1 non-daemon program. (Shuffle your stack after searching it.) If
 *   that program is a trojan, install it on a piece of ice. Otherwise,
 *   install it on this program."
 * - Compile: "Make a run. The first time you encounter a piece of ice
 *   during this run, you may search your stack or heap for a program and
 *   install it, ignoring all costs. When the run ends, add that program to
 *   the bottom of your stack if it is still installed."
 * - Egret: "Install only on a rezzed piece of ice." (program: trojan, 2¢)
 * - Imp (program: virus, 2¢), Corroder (program: icebreaker, 2¢), Gordian
 *   Blade (program: icebreaker, 4¢), Muse (program: daemon), Sure Gamble
 *   (event).
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  queryLegality,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  passRun,
  startRun,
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

/** The open choice has an option that names no card: finding nothing. */
function nothingOffered(s: GameState): boolean {
  return (s.pendingChoice?.options ?? []).some(
    (o) => cardOf(s, o.id) === undefined,
  );
}

function choose(s: GameState, optionId: string): GameState {
  return apply(s, { type: "choose_option", optionId });
}

/** Choose the option of the open choice that names `cardId`. */
function chooseCard(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find(
    (o) => cardOf(s, o.id) === cardId,
  );
  if (!option) throw new Error(`no option names ${cardId}`);
  return choose(s, option.id);
}

/** Choose the option that names no card (find nothing, done, decline). */
function chooseNoCard(s: GameState): GameState {
  const option = s.pendingChoice?.options.find(
    (o) => cardOf(s, o.id) === undefined,
  );
  if (!option) throw new Error("no option names no card");
  return choose(s, option.id);
}

/** Choose where Muse or Compile searches: the option naming that zone. */
function chooseZone(s: GameState, zone: "stack" | "grip" | "heap"): GameState {
  const option = s.pendingChoice?.options.find(
    (o) =>
      cardOf(s, o.id) === undefined &&
      `${o.id} ${o.label}`.toLowerCase().includes(zone),
  );
  if (!option) {
    throw new Error(
      `no option searches the ${zone}: ${s.pendingChoice?.options.map((o) => o.id).join(", ")}`,
    );
  }
  return choose(s, option.id);
}

/**
 * Before the install completes the Runner may trash installed programs
 * (CR 8.5.6c); with free memory left they trash none.
 */
function trashNone(s: GameState): GameState {
  while (
    s.pendingChoice &&
    offered(s).every((id) => s.runner.installed.includes(id))
  ) {
    s = chooseNoCard(s);
  }
  return s;
}

/**
 * The search must find `cardId`, the one program there that can be
 * installed: if the Runner is asked, it is the only option and finding
 * nothing is not one; then it is installed. (With one card to find the
 * engine may find it without asking.)
 */
function mustFind(s: GameState, cardId: string): GameState {
  if (s.pendingChoice) {
    expect(offered(s)).toEqual([cardId]);
    expect(nothingOffered(s)).toBe(false);
    s = chooseCard(s, cardId);
  }
  s = trashNone(s);
  expect(s.cards[cardId]!.zone).toBe("runner:installed");
  return s;
}

/** What the Corp sees and may do now. */
function corpSide(s: GameState) {
  return {
    view: getPublicView(s, "corp"),
    legal: queryLegality(s)
      .legal.filter((e) => e.actor === "corp")
      .map((e) => e.action),
  };
}

interface MuseBoard {
  /** The Runner's grip besides Muse (the game's default program is taken out). */
  grip?: readonly string[];
  stack?: readonly string[];
  /** The Corp rezzes its Ice Wall as the Runner approaches it first. */
  rezIce?: boolean;
  /** The Runner is tagged against Harishchandra Ent., which shows the grip. */
  gripShown?: boolean;
  /** The heap, by definition id. */
  heap?: readonly string[];
}

/**
 * The Corp installs Ice Wall protecting HQ on turn 1. On the Runner's turn
 * the Runner, with 5¢, runs HQ and the Corp rezzes Ice Wall on approach
 * (its subroutine ends the run), or skips the run; then the Runner installs
 * Muse (2¢) and Muse's search is open, with 3¢ left.
 */
function installMuse(board: MuseBoard): GameState {
  const grip = board.grip ?? [];
  const heap = board.heap ?? [];
  let s = newGame({
    ...(board.gripShown
      ? { corpIdentity: "harishchandra-ent-where-youre-the-star" }
      : {}),
    hq: ["ice-wall"],
    grip: ["muse", ...grip, ...heap],
    stack: board.stack ?? [],
  });
  if (board.gripShown) s.runner.tags = 1;
  setZone(
    s,
    "runner:heap",
    heap.map((defId) => `${defId}-1`),
  );
  // The game's default grip program (Marjanah) leaves, so the grip holds
  // only the cards the test names.
  setZone(s, "runner:grip", ["muse-1", ...grip.map((defId) => `${defId}-1`)]);
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = endTurn(s);
  if (board.rezIce) {
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = passRun(s);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
  }
  s = toRunnerAction(s);
  return apply(s, {
    type: "basic_install",
    cardId: "muse-1",
    destination: { kind: "installed" },
  });
}

describe("Muse offers only programs that can be installed (CR 8.7.2b, 1.13.6c)", () => {
  it("Muse does not offer Egret from the stack while no piece of ice is rezzed (CR 1.13.6c, 8.7.2b)", () => {
    let s = installMuse({ stack: ["egret", "imp"] });
    s = chooseZone(s, "stack");
    expect(offered(s)).toEqual(["imp-1"]);
  });

  it("Muse offers Egret from the stack once a piece of ice is rezzed (CR 1.13.6c, 8.7.2b) (control)", () => {
    let s = installMuse({ stack: ["egret", "imp"], rezIce: true });
    s = chooseZone(s, "stack");
    expect(offered(s)).toEqual(anyOrder(["egret-1", "imp-1"]));
  });

  it("Muse never offers a daemon program, nor one the Runner cannot afford (CR 8.7.2b)", () => {
    // 3¢ after Muse: Imp (2¢) can be installed, Gordian Blade (4¢) cannot;
    // a second Muse is a daemon.
    let s = installMuse({ stack: ["muse", "gordian-blade", "imp"] });
    s = chooseZone(s, "stack");
    expect(offered(s)).toEqual(["imp-1"]);
  });
});

describe("Muse installs a trojan on a piece of ice and any other program on Muse", () => {
  it("Muse installs Egret it finds on the rezzed Ice Wall (CR 1.13.6c)", () => {
    let s = installMuse({ stack: ["egret"], rezIce: true });
    s = chooseZone(s, "stack");
    s = trashNone(chooseCard(s, "egret-1"));
    expect(s.cards["egret-1"]!.zone).toBe("runner:installed");
    expect(s.cards["egret-1"]!.hostId).toBe("ice-wall-1");
  });

  it("Muse installs Imp it finds hosted on Muse, paying Imp's install cost", () => {
    let s = installMuse({ stack: ["imp"] });
    s = chooseZone(s, "stack");
    const before = snapshot(s);
    s = trashNone(chooseCard(s, "imp-1"));
    expectStateDelta(before, s, {
      "cards.imp-1.zone": { from: "runner:stack", to: "runner:installed" },
      "runner.credits": -2,
    });
    expect(s.cards["imp-1"]!.hostId).toBe("muse-1");
  });
});

describe("Muse may find nothing in the stack, but not in the grip or heap while a program there can be installed (CR 8.7.2e, 4.1.1a)", () => {
  it("Muse's search of the stack may find nothing although Imp there can be installed (CR 8.7.2e)", () => {
    let s = installMuse({ stack: ["imp"] });
    s = chooseZone(s, "stack");
    expect(offered(s)).toEqual(["imp-1"]);
    expect(nothingOffered(s)).toBe(true);
    expect(s.pendingChoice!.options.at(-1)).toMatchObject({
      id: "muse-none",
      label: "Find nothing",
    });
  });

  it("Muse's search of the grip must find Corroder, which can be installed: the grip is not a deck (CR 8.7.2e, 4.1.1a)", () => {
    let s = installMuse({ grip: ["corroder"] });
    s = mustFind(chooseZone(s, "grip"), "corroder-1");
    expect(s.cards["corroder-1"]!.hostId).toBe("muse-1");
  });

  it("Muse's search of the grip finds nothing when its only program cannot be afforded (CR 8.7.2b) (control)", () => {
    // 3¢ after Muse: Gordian Blade (4¢) cannot be installed.
    let s = installMuse({ grip: ["gordian-blade", "sure-gamble"] });
    s = chooseZone(s, "grip");
    expect(offered(s)).toEqual([]);
    expect(nothingOffered(s)).toBe(true);
    s = chooseNoCard(s);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["gordian-blade-1"]!.zone).toBe("runner:grip");
  });

  it("Muse's search of the heap must find Imp, which can be installed: the heap is not a deck (CR 8.7.2e, 4.1.1a)", () => {
    // Imp reaches the heap by the Runner's discard to hand size at the end
    // of turn 1 (CR 5.5.4c): the builder discards the card added last.
    let s = newGame({
      grip: [
        "muse",
        "easy-mark",
        "infiltration",
        "dirty-laundry",
        "overclock",
        "imp",
      ],
    });
    setZone(s, "runner:grip", [
      "muse-1",
      "easy-mark-1",
      "infiltration-1",
      "dirty-laundry-1",
      "overclock-1",
      "imp-1",
    ]);
    s = endTurn(endTurn(s));
    expect(s.runner.discardPile).toEqual(["imp-1"]);
    s = toRunnerAction(s);
    s = apply(s, {
      type: "basic_install",
      cardId: "muse-1",
      destination: { kind: "installed" },
    });
    s = mustFind(chooseZone(s, "heap"), "imp-1");
    expect(s.cards["imp-1"]!.hostId).toBe("muse-1");
  });
});

/** A heap of Imp and Corroder; the Runner has just chosen to search it. */
function searchHeapOfTwo(): GameState {
  return chooseZone(installMuse({ heap: ["imp", "corroder"] }), "heap");
}

describe("What the Corp sees of Muse's search (CR 10.2.2a)", () => {
  it("how many programs Muse can find is hidden in the stack and in the grip, but not in the heap or in a grip everyone sees (CR 10.2.2a, 10.2.3a)", () => {
    const hidden = (s: GameState) =>
      Boolean(s.pendingChoice?.optionCountHidden);
    const grip = ["corroder"];
    const stack = ["imp"];
    expect(hidden(chooseZone(installMuse({ stack }), "stack"))).toBe(true);
    expect(hidden(chooseZone(installMuse({ grip }), "grip"))).toBe(true);
    const shown = installMuse({ grip, stack, gripShown: true });
    expect(hidden(chooseZone(shown, "grip"))).toBe(false);
    expect(hidden(chooseZone(shown, "stack"))).toBe(true);
    // A stack with nothing to find looks the same (CR 8.7.2e).
    const nothing = installMuse({
      grip,
      stack: ["sure-gamble"],
      gripShown: true,
    });
    expect(hidden(chooseZone(nothing, "stack"))).toBe(true);
    expect(hidden(searchHeapOfTwo())).toBe(false);
  });

  it("with two programs in the heap the Runner picks one, and may not find nothing (CR 8.7.2e, 4.1.1a)", () => {
    const s = searchHeapOfTwo();
    expect(offered(s)).toEqual(anyOrder(["imp-1", "corroder-1"]));
    expect(nothingOffered(s)).toBe(false);
  });

  it("The Corp sees and may do the same whether or not the stack holds a program Muse can install (CR 10.2.2a, 8.7.2e)", () => {
    const seen = [
      ["imp", "sure-gamble"],
      ["sure-gamble", "sure-gamble"],
    ].map((stack) => {
      let s = installMuse({ stack });
      const atZone = corpSide(s);
      s = chooseZone(s, "stack");
      return { atZone, atSearch: corpSide(s) };
    });
    expect(seen[1]).toEqual(seen[0]);
  });

  it("The Corp sees and may do the same whether or not the grip holds a program Muse can install (CR 10.2.2a)", () => {
    const seen = [["corroder"], ["gordian-blade"]].map((grip) => {
      let s = installMuse({ grip });
      const atZone = corpSide(s);
      s = chooseZone(s, "grip");
      return { atZone, atSearch: corpSide(s) };
    });
    expect(seen[1]).toEqual(seen[0]);
  });
});

describe("Compile installs a program at the first encounter, ignoring all costs", () => {
  /**
   * The Corp installs Ice Wall protecting HQ on turn 1; the Runner plays
   * Compile (2¢) on HQ, the Corp rezzes Ice Wall on approach, and the
   * Runner encounters it with Compile's offer open.
   */
  function compileEncounter(): GameState {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["compile"],
      stack: ["egret", "sure-gamble", "corroder"],
    });
    setZone(s, "runner:grip", ["compile-1"]);
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    s = apply(s, { type: "play_event", cardId: "compile-1", serverId: "hq" });
    for (let step = 0; step < 40 && !s.pendingChoice; step++) {
      const legal = queryLegality(s).legal.map((e) => e.action);
      const next =
        legal.find((a) => a.type === "rez_ice" && a.cardId === "ice-wall-1") ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) throw new Error(`stuck at ${s.timingKey}`);
      s = apply(s, next);
    }
    expect(s.run?.phase).toBe("encounter_ice");
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    return s;
  }

  /** Accept Compile's offer: the option that is not the decline. */
  function accept(s: GameState): GameState {
    const option = s.pendingChoice?.options.find(
      (o) => !/decline/i.test(`${o.id} ${o.label}`),
    );
    if (!option) throw new Error("no accept option");
    return choose(s, option.id);
  }

  it("Compile offers Egret, since the encountered ice is rezzed, and no event (CR 1.13.6c, 8.7.2b)", () => {
    let s = compileEncounter();
    s = chooseZone(accept(s), "stack");
    expect(offered(s)).toEqual(anyOrder(["corroder-1", "egret-1"]));
  });

  it("Compile installs Egret on the rezzed ice it encounters without paying its cost, and puts it on the bottom of the stack when the run ends", () => {
    let s = compileEncounter();
    s = chooseZone(accept(s), "stack");
    const before = snapshot(s);
    s = trashNone(chooseCard(s, "egret-1"));
    expect(s.cards["egret-1"]!.zone).toBe("runner:installed");
    expect(s.cards["egret-1"]!.hostId).toBe("ice-wall-1");
    expect(s.runner.credits).toBe(before.runner.credits);
    // Ice Wall's subroutine ends the run (nothing breaks it).
    s = passRun(s);
    expect(s.run).toBeNull();
    expect(s.runner.deck.at(-1)).toBe("egret-1");
  });
});
