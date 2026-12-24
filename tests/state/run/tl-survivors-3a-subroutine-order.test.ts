/**
 * Street Magic: "Unbroken subroutines resolve in the order of your choice."
 * CR 9.8.7d: the Runner declares an order for the unbroken subroutines
 * before any of them resolves, and the Corp resolves them in it.
 *
 * Credits and tags are set directly: how the players got them is not what
 * these tests are about. Everything else is played.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { unblankedThenBlanked } from "../../blanked/blanked-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";

const answer = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

const optionIds = (s: GameState) =>
  anyOrder(s.pendingChoice?.options.map((o) => o.id));

/** Corp with `ice` installed on R&D, outermost last; Runner with `grip` installed. */
function table(ice: readonly string[], grip: readonly string[]): GameState {
  let s = newGame({ hq: ice, grip });
  s.corp.credits = 40;
  for (const defId of ice) s = corpInstall(s, `${defId}-1`, { ice: "rd" });
  s = endTurn(s);
  s.runner.credits = 20;
  const dealt: Record<string, number> = {};
  for (const defId of grip) {
    dealt[defId] = (dealt[defId] ?? 0) + 1;
    s = runnerInstall(s, `${defId}-${dealt[defId]}`);
  }
  return s;
}

/** Run R&D to the encounter with the outermost ice, rezzed on approach if `rez`. */
const encounter = (s: GameState, rez: readonly string[]) =>
  startRun(s, "rd" as ServerId, "encounter_ice", 0, { rez });

/** Pass until the subroutines are due: a choice opens or the encounter is over. */
function toSubroutines(s: GameState): GameState {
  for (
    let i = 0;
    i < 6 && !s.pendingChoice && s.run?.phase === "encounter_ice";
    i++
  ) {
    s = act(s, { type: "pass_window" });
  }
  return s;
}

/**
 * Declare `order` (subroutine indexes on the ice). The Runner is asked for
 * each place but the last, is offered exactly the subroutines not placed
 * yet, and nothing resolves until the order is complete (CR 9.8.7d).
 */
function declareOrder(s: GameState, order: readonly number[]): GameState {
  const before = snapshot(s);
  for (let i = 0; i < order.length - 1; i++) {
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(optionIds(s)).toEqual(
      anyOrder(order.slice(i).map((n) => `resolve-next:${n}`)),
    );
    expect(legalActions(s).every((a) => a.type === "choose_option")).toBe(true);
    expect([s.corp.credits, s.runner.credits, s.runner.clicks]).toEqual([
      before.corp.credits,
      before.runner.credits,
      before.runner.clicks,
    ]);
    s = answer(s, `resolve-next:${order[i]}`);
  }
  return s;
}

/** The programs that may be trashed for the subroutine resolving now. */
const programsOffered = (s: GameState) =>
  anyOrder(
    legalActions(s).flatMap((a) =>
      a.type === "choose_trash_program" ? [a.cardId] : [],
    ),
  );

const trashProgram = (s: GameState, cardId: string) =>
  act(s, { type: "choose_trash_program", cardId });

const askedForOrder = (s: GameState) =>
  s.pendingChoice?.options.some((o) => o.id.startsWith("resolve-next")) ??
  false;

/** The labels of the subroutines the Runner is asked to order. */
const offeredLabels = (s: GameState) =>
  anyOrder(s.pendingChoice?.options.map((o) => o.label));

/** Valentão encountered with these credits, at its subroutines. */
function valentao(corp: number, runner: number, copies = 1): GameState {
  let s = encounter(
    table(["valentao"], Array<string>(copies).fill("street-magic")),
    ["valentao-1"],
  );
  s.corp.credits = corp;
  s.runner.credits = runner;
  s = toSubroutines(s);
  return s;
}

describe("Street Magic: the Runner orders three different subroutines", () => {
  // Valentão: 0 the Corp gains 2; 1 the Runner loses 2; 2 end the run if the
  // Corp has more credits. From Corp 5, Runner 8 the Corp has more only once
  // both 0 and 1 have resolved.
  it.each([
    [[0, 1, 2], true],
    [[1, 0, 2], true],
    [[0, 2, 1], false],
    [[1, 2, 0], false],
    [[2, 0, 1], false],
    [[2, 1, 0], false],
  ])(
    "Valentão from Corp 5 and Runner 8 in the order %j: the run ends is %s (CR 9.8.7b, 9.8.7d)",
    (order, ends) => {
      const s = declareOrder(valentao(5, 8), order);
      expect(s.corp.credits).toBe(7);
      expect(s.runner.credits).toBe(6);
      if (ends) {
        expect(s.run).toBeNull();
      } else {
        expect(s.run).toMatchObject({
          phase: "movement",
          attackedServerId: "rd",
        });
      }
      expect(s.pendingChoice).toBeNull();
    },
  );

  it("Valentão with the Corp ahead: “end the run” first ends it, and neither credit subroutine resolves (CR 9.8.7c, 9.8.7d)", () => {
    const s = declareOrder(valentao(10, 8), [2, 0, 1]);
    expect(s.run).toBeNull();
    expect(s.corp.credits).toBe(10);
    expect(s.runner.credits).toBe(8);
  });

  const conundrum = () =>
    toSubroutines(
      encounter(table(["conundrum"], ["street-magic", "datasucker"]), [
        "conundrum-1",
      ]),
    );

  it.each([
    ["last", [1, 0, 2], "runner:heap", -1],
    ["second", [1, 2, 0], "runner:installed", -1],
    ["first", [2, 0, 1], "runner:installed", 0],
  ] as const)(
    "Conundrum with “End the run” %s: only the subroutines before it resolve (CR 9.8.7c, 9.8.7d)",
    (_place, order, programZone, clicks) => {
      let s = conundrum();
      const before = snapshot(s);
      s = declareOrder(s, order);
      // The Runner picks the program to trash if asked (only one here).
      if (programsOffered(s).length > 0) s = trashProgram(s, "datasucker-1");
      expect(s.run).toBeNull();
      expect(s.cards["datasucker-1"]!.zone).toBe(programZone);
      expect(s.runner.clicks).toBe(before.runner.clicks + clicks);
      expect(s.cards["street-magic-1"]!.zone).toBe("runner:installed");
    },
  );
});

describe("Street Magic: only unbroken subroutines are ordered", () => {
  /** Conundrum encountered, with these subroutines broken by Gordian Blade. */
  function broken(indexes: readonly number[]): GameState {
    let s = encounter(table(["conundrum"], ["street-magic", "gordian-blade"]), [
      "conundrum-1",
    ]);
    for (let i = 0; i < 2; i++) {
      s = act(s, {
        type: "use_paid_ability",
        cardId: "gordian-blade-1",
        abilityId: "gordian-pump",
      });
    }
    for (const subIndex of indexes) {
      const action = legalActions(s).find(
        (a) =>
          a.type === "break_subroutine" &&
          a.breakerId === "gordian-blade-1" &&
          a.subIndex === subIndex,
      );
      expect(action, `break subroutine ${subIndex}`).toBeDefined();
      s = act(s, action!);
    }
    return s;
  }

  it("one broken: the Runner orders the other two, and the broken one does not resolve (CR 9.8.7, 9.8.7d)", () => {
    // 1, the click loss, is broken; the program trash goes after the end.
    let s = broken([1]);
    const before = snapshot(s);
    s = declareOrder(toSubroutines(s), [2, 0]);
    expect(s.run).toBeNull();
    expect(s.runner.clicks).toBe(before.runner.clicks);
    expect(s.cards["gordian-blade-1"]!.zone).toBe("runner:installed");
  });

  it("two broken: no order to choose, and the last one resolves (CR 9.8.7, 9.8.7d)", () => {
    let s = broken([0, 2]);
    const before = snapshot(s);
    s = toSubroutines(s);
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, { "runner.clicks": -1 });
    expect(s.cards["gordian-blade-1"]!.zone).toBe("runner:installed");
    expect(s.run?.phase).toBe("movement");
  });

  it("all broken: nothing to order and nothing resolves; the Runner passes the ice (CR 6.9.3c, 9.8.7)", () => {
    let s = broken([0, 1, 2]);
    const before = snapshot(s);
    s = toSubroutines(s);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.clicks).toBe(before.runner.clicks);
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(s.cards["gordian-blade-1"]!.zone).toBe("runner:installed");
    expect(s.run?.phase).toBe("movement");
  });

  it("ice with a single subroutine: Ice Wall ends the run with no choice (CR 9.8.7d)", () => {
    const s = toSubroutines(
      encounter(table(["ice-wall"], ["street-magic"]), ["ice-wall-1"]),
    );
    expect(s.pendingChoice).toBeNull();
    expect(s.run).toBeNull();
  });
});

describe("Street Magic: each encounter asks for its own order", () => {
  it("a second piece of ice in the run asks again, for its own subroutines (CR 9.8.7d)", () => {
    let s = encounter(
      table(["conundrum", "valentao"], ["street-magic", "datasucker"]),
      ["valentao-1"],
    );
    s.corp.credits = 15;
    s.runner.credits = 40;
    s = declareOrder(toSubroutines(s), [2, 1, 0]);
    expect(s.corp.credits).toBe(17);
    expect(s.runner.credits).toBe(38);
    for (let i = 0; i < 12 && s.run && !askedForOrder(s); i++) {
      const legal = legalActions(s);
      s = act(
        s,
        legal.find((a) => a.type === "rez_ice") ??
          legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "pass_window")!,
      );
    }
    expect(s.run?.phase).toBe("encounter_ice");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(offeredLabels(s)).toEqual(
      anyOrder([
        "The Runner trashes an installed program.",
        "The Runner loses [click], if able.",
        "End the run.",
      ]),
    );
    s = declareOrder(s, [2, 0, 1]);
    expect(s.run).toBeNull();
    expect(s.cards["datasucker-1"]!.zone).toBe("runner:installed");
  });

  it("the same ice in a later run asks again, and may be ordered differently (CR 9.8.7d)", () => {
    let s = declareOrder(valentao(5, 8), [0, 1, 2]);
    expect(s.run).toBeNull();
    s = encounter(s, []);
    s.corp.credits = 5;
    s.runner.credits = 8;
    s = declareOrder(toSubroutines(s), [2, 0, 1]);
    expect(s.run?.phase).toBe("movement");
    expect([s.corp.credits, s.runner.credits]).toEqual([7, 6]);
  });

  it("two copies installed: the Runner is asked for one order, and each subroutine resolves once (CR 9.8.7d)", () => {
    const s = declareOrder(valentao(5, 8, 2), [2, 1, 0]);
    expect(s.pendingChoice).toBeNull();
    expect([s.corp.credits, s.runner.credits]).toEqual([7, 6]);
    expect(s.run?.phase).toBe("movement");
  });
});

describe("Street Magic gone or blank: the printed order", () => {
  it("trashed by the Corp between runs, the next encounter asks nothing and resolves top to bottom (CR 9.8.2, 9.8.7b, 9.8.7d)", () => {
    let s = declareOrder(valentao(5, 8), [0, 1, 2]);
    s.runner.tags = 1;
    s = act(toCorpAction(s), {
      type: "basic_trash_resource",
      cardId: "street-magic-1",
    });
    expect(s.cards["street-magic-1"]!.zone).toBe("runner:heap");
    s = encounter(endTurn(s), []);
    s.corp.credits = 5;
    s.runner.credits = 8;
    s = toSubroutines(s);
    expect(s.pendingChoice).toBeNull();
    // Printed order: 7 against 6 when “end the run” resolves last.
    expect([s.corp.credits, s.runner.credits]).toEqual([7, 6]);
    expect(s.run).toBeNull();
  });

  it("blank, the Runner is not asked and the subroutines resolve top to bottom (CR 9.12.1d, 9.8.7b)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        const s = encounter(table(["valentao"], ["street-magic"]), [
          "valentao-1",
        ]);
        s.corp.credits = 5;
        s.runner.credits = 8;
        return s;
      },
      "street-magic-1",
      toSubroutines,
    );
    expect(askedForOrder(unblanked.after)).toBe(true);
    expect(unblanked.after.pendingChoice?.chooser).toBe("runner");
    expect(blanked.after.pendingChoice).toBeNull();
    expect(blanked.after.run).toBeNull();
    expectStateDelta(blanked.before, blanked.after, {
      "corp.credits": 2,
      "runner.credits": -2,
    });
  });

  it("trashed by the first subroutine in the declared order, the rest still follow that order (CR 9.8.7d)", () => {
    // Hammer: 0 a tag; 1 trash a resource or hardware; 2 trash a program.
    let s = toSubroutines(
      encounter(table(["hammer"], ["street-magic", "datasucker", "djinn"]), [
        "hammer-1",
      ]),
    );
    s = declareOrder(s, [1, 2, 0]);
    // The Corp trashes the only resource, asked or not.
    if (s.pendingChoice?.options.some((o) => o.id.includes("street-magic"))) {
      s = answer(
        s,
        s.pendingChoice.options.find((o) => o.id.includes("street-magic"))!.id,
      );
    }
    expect(s.cards["street-magic-1"]!.zone).toBe("runner:heap");
    // Then the program, before the tag (the printed order has the tag first).
    expect(askedForOrder(s)).toBe(false);
    expect(s.pendingTrashProgram?.chooser).toBe("corp");
    expect(programsOffered(s)).toEqual(["datasucker-1", "djinn-1"]);
    expect(s.runner.tags).toBe(0);
    s = trashProgram(s, "djinn-1");
    expect(s.cards["djinn-1"]!.zone).toBe("runner:heap");
    expect(s.cards["datasucker-1"]!.zone).toBe("runner:installed");
    expect(s.runner.tags).toBe(1);
    expect(s.run?.phase).toBe("movement");
  });
});

describe("a subroutine that opens a choice finishes before the next one", () => {
  it("Conundrum, click loss first: the Runner picks the program to trash with the click already lost and the run still on (CR 9.8.7b, 9.8.7d)", () => {
    let s = toSubroutines(
      encounter(table(["conundrum"], ["street-magic", "datasucker", "djinn"]), [
        "conundrum-1",
      ]),
    );
    // The installs and the run spent all four clicks: give one to lose.
    s.runner.clicks = 1;
    s = declareOrder(s, [1, 0, 2]);
    expect(s.pendingTrashProgram?.chooser).toBe("runner");
    expect(programsOffered(s)).toEqual(["datasucker-1", "djinn-1"]);
    expect(s.runner.clicks).toBe(0);
    expect(s.run?.phase).toBe("encounter_ice");
    s = trashProgram(s, "djinn-1");
    expect(s.cards["djinn-1"]!.zone).toBe("runner:heap");
    expect(s.cards["datasucker-1"]!.zone).toBe("runner:installed");
    expect(s.run).toBeNull();
  });

  it("Conundrum, program first: the click is not lost until the program is trashed (CR 9.8.7b, 9.8.7d)", () => {
    let s = toSubroutines(
      encounter(table(["conundrum"], ["street-magic", "datasucker", "djinn"]), [
        "conundrum-1",
      ]),
    );
    s.runner.clicks = 1;
    s = declareOrder(s, [0, 1, 2]);
    expect(s.pendingTrashProgram?.chooser).toBe("runner");
    expect(s.runner.clicks).toBe(1);
    s = trashProgram(s, "djinn-1");
    expect(s.runner.clicks).toBe(0);
    expect(s.run).toBeNull();
  });

  it("Sleipnir, the shuffle between the draw and the end: the Runner orders, the Corp makes each “may” choice, one at a time (CR 1.14.5, 9.8.7b, 9.8.7d)", () => {
    let s = toSubroutines(
      encounter(table(["sleipnir"], ["street-magic"]), ["sleipnir-1"]),
    );
    const before = snapshot(s);
    s = declareOrder(s, [1, 0, 2]);
    // The shuffle, first in the Runner's order.
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options.some((o) => /draw/i.test(o.label))).toBe(
      false,
    );
    s = answer(
      s,
      s.pendingChoice!.options.find((o) => /from HQ/.test(o.label))!.id,
    );
    if (s.corp.hand.length === before.corp.hand.length) {
      expect(s.pendingChoice?.chooser).toBe("corp");
      s = answer(s, s.pendingChoice!.options[0]!.id);
    }
    expectStateDelta(before, s, {
      "corp.hand.length": -1,
      "corp.deck.length": 1,
    });
    // Then the draw.
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.run?.phase).toBe("encounter_ice");
    s = answer(
      s,
      s.pendingChoice!.options.find((o) => /draw/i.test(o.label))!.id,
    );
    expect(s.corp.hand).toHaveLength(before.corp.hand.length);
    expect(s.corp.deck).toHaveLength(before.corp.deck.length);
    expect(s.run).toBeNull();
  });
});
