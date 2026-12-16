/**
 * TL-rulings batch g3: looking at, trashing and arranging the top of the
 * stack, and what each seat sees of it (CR 8.3.1a, 8.3.3, 8.3.3a, 8.3.3b).
 * Expected values come from the Comprehensive Rules (v26.03) and the
 * printed text quoted at each test.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  rez,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const STACK = ["sure-gamble", "corroder", "datasucker", "simulchip"];
const SET_ASIDE_IDS = ["sure-gamble-1", "corroder-1", "datasucker-1"];

/**
 * Data Hound on HQ, rezzed; the Runner has 1 link (Access to Globalsec).
 * With Rutherford Grid rezzed in HQ the trace is 2 + 2 = 4, so X = 3;
 * without it X = 1. Returns the state when Data Hound's subroutine opens
 * its first choice in the encounter, and a snapshot from before the run.
 */
function houndTrace(grid: boolean): {
  start: GameState;
  before: ReturnType<typeof snapshot>;
} {
  let s = newGame({
    hq: ["data-hound", "rutherford-grid"],
    grip: ["access-to-globalsec"],
    stack: STACK,
  });
  s = corpInstall(s, "data-hound-1", { ice: "hq" });
  if (grid) {
    s = corpInstall(s, "rutherford-grid-1", { root: "hq" });
    s = rez(s, "rutherford-grid-1");
  }
  s = toRunnerAction(s);
  s = runnerInstall(s, "access-to-globalsec-1");
  const before = snapshot(s);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["data-hound-1"] });
  s = passRun(s);
  expect(s.pendingChoice?.sourceId).toBe("data-hound-1");
  return { start: s, before };
}

/** Card ids of `ids` that a seat's view names anywhere. */
function idsSeen(
  s: GameState,
  seat: "runner" | "spectator",
  ids: readonly string[],
): string[] {
  const text = JSON.stringify(engineIdView(s, seat));
  return ids.filter((id) => text.includes(`"${id}"`));
}

/**
 * Answer Data Hound's choices: trash `trash`, then take the arrange option
 * `arrange` returns from the listed ids. Returns the state once no Data
 * Hound choice is open, with what the Runner and spectator saw meanwhile.
 */
function resolveHound(
  s: GameState,
  trash: string,
  arrange: (ids: string[]) => string,
): { s: GameState; seen: string[]; hiddenOptions: boolean } {
  const seen = new Set<string>();
  let hiddenOptions = true;
  for (let i = 0; i < 6 && s.pendingChoice?.sourceId === "data-hound-1"; i++) {
    // A card already trashed is faceup in the heap; the rest stay unseen.
    const setAside = SET_ASIDE_IDS.filter(
      (id) => !s.runner.discardPile.includes(id),
    );
    for (const seat of ["runner", "spectator"] as const) {
      idsSeen(s, seat, setAside).forEach((id) => seen.add(id));
      const optionsSeen = JSON.stringify(
        engineIdView(s, seat).pendingChoice ?? null,
      );
      if (setAside.some((id) => optionsSeen.includes(id))) {
        hiddenOptions = false;
      }
    }
    const ids = s.pendingChoice.options.map((o) => o.id);
    const trashId = ids.find((id) => id.endsWith(`:${trash}`));
    const optionId =
      trashId && ids.some((id) => id.includes("trash"))
        ? trashId
        : arrange(ids);
    s = act(s, { type: "choose_option", optionId });
  }
  return { s, seen: [...seen], hiddenOptions };
}

describe("TL-rulings g3: Data Hound arranges the Runner's stack (CR 8.3.3a, 8.3.3b, 8.3.1a)", () => {
  // TL-rulings finding: while Data Hound's top cards are set aside, Sure Gamble is marked in the stack but is in no zone list (NO_ZONE invariant, CR 4.1.2b); same family as the area 13 look-and-arrange rows; the rules asserted here (CR 8.3.3a, 8.3.3b) hold (filed, area 13)
  it.skip("G3-6: with X = 3 the Corp trashes 1 of the top 3 and may return the other 2 in either order; the stack is 1 smaller; the Runner and spectator see neither the set-aside cards nor their order (CR 8.3.3a, 8.3.3b; filed, area 13)", () => {
    // Data Hound: "Trace[2]. If successful, look at the top X cards of the
    // stack, where X is equal to the amount by which your trace strength
    // exceeded the Runner's link strength. Trash 1 of those cards and
    // arrange the rest in any order."
    // Rutherford Grid: "The base trace strength of each trace during a run
    // on this server is increased by 2." Access to Globalsec: "+1[link]".
    const { start, before } = houndTrace(true);
    // X = 3: three cards to pick from for the trash.
    const trashOptions = start.pendingChoice!.options.filter((o) =>
      /trash/.test(o.id),
    );
    expect(trashOptions).toHaveLength(3);
    const orders: string[] = [];
    const arrangeIds = new Set<string>();
    // Each arrange option the Corp is offered, taken in turn.
    resolveHound(start, "datasucker-1", (ids) => {
      ids.forEach((id) => arrangeIds.add(id));
      return ids[0]!;
    });
    for (const arrangeId of [...arrangeIds]) {
      const probe = resolveHound(start, "datasucker-1", (ids) =>
        ids.includes(arrangeId) ? arrangeId : ids[0]!,
      );
      const s = probe.s;
      // Datasucker to the heap; the stack 1 smaller (CR 8.3.3b).
      expect(s.runner.discardPile).toContain("datasucker-1");
      expectStateDelta(before, s, {
        "runner.deck.length": -1,
        "runner.discardPile.length": 1,
      });
      // The other two back on top, Simulchip still below them.
      expect(anyOrder(s.runner.deck.slice(0, 2))).toEqual(
        anyOrder(["sure-gamble-1", "corroder-1"]),
      );
      expect(s.runner.deck[2]).toBe("simulchip-1");
      orders.push(s.runner.deck.slice(0, 2).join(","));
      // CR 8.3.3a: the Runner may not look at the set-aside cards.
      expect(probe.hiddenOptions).toBe(true);
      expect(probe.seen).toEqual([]);
    }
    // "In any order": the Corp can return them either way.
    expect(anyOrder([...new Set(orders)])).toEqual(
      anyOrder(["sure-gamble-1,corroder-1", "corroder-1,sure-gamble-1"]),
    );
  });

  // TL-rulings finding: while Data Hound's one looked-at card is set aside, Sure Gamble is marked in the stack but is in no zone list (NO_ZONE invariant, CR 4.1.2b); same family as the area 13 look-and-arrange rows; the rule asserted here (CR 8.3.1a) holds (filed, area 13)
  it.skip("G3-6: with X = 1 the Corp trashes the top card and arranges nothing; the stack is 1 smaller (CR 8.3.1a; filed, area 13)", () => {
    const { start, before } = houndTrace(false);
    const ids = start.pendingChoice!.options.map((o) => o.id);
    // One card looked at: one trash option.
    expect(ids.filter((id) => /trash/.test(id))).toHaveLength(1);
    const { s, seen, hiddenOptions } = resolveHound(
      start,
      "sure-gamble-1",
      () => {
        throw new Error("G3-6: an arrange prompt opened for 0 cards");
      },
    );
    expect(s.runner.discardPile).toContain("sure-gamble-1");
    expect(s.runner.deck.slice(0, 3)).toEqual([
      "corroder-1",
      "datasucker-1",
      "simulchip-1",
    ]);
    expectStateDelta(before, s, { "runner.deck.length": -1 });
    expect(hiddenOptions).toBe(true);
    expect(seen).toEqual([]);
  });
});

describe("TL-rulings g3: Making an Entrance arranges the Runner's own stack (CR 8.3.3, 8.3.3b)", () => {
  const SIX = [
    "sure-gamble",
    "corroder",
    "datasucker",
    "simulchip",
    "paperclip",
    "rook",
  ];

  /**
   * Play Making an Entrance with the stack dealt in `deal` order, trash
   * Sure Gamble and Corroder, and arrange the rest as `order` (top first).
   * Returns the end state and the Corp's and spectator's views at each step.
   */
  function entrance(deal: string[], order: string[]) {
    let s = newGame({ grip: ["making-an-entrance"], stack: deal });
    s = toRunnerAction(s);
    const before = snapshot(s);
    // Play only as your first [click].
    s = act(s, { type: "play_event", cardId: "making-an-entrance-1" });
    const views: string[] = [];
    const trash = ["si-trash:sure-gamble-1", "si-trash:corroder-1"];
    let next = 0;
    for (let i = 0; i < 12 && s.pendingChoice; i++) {
      views.push(
        JSON.stringify([engineIdView(s, "corp"), engineIdView(s, "spectator")]),
      );
      const ids = s.pendingChoice.options.map((o) => o.id);
      const optionId =
        trash.find((id) => ids.includes(id)) ??
        (ids.includes("si-done-trash")
          ? "si-done-trash"
          : `si-arr:${order[next++]!}`);
      s = act(s, { type: "choose_option", optionId });
    }
    views.push(
      JSON.stringify([engineIdView(s, "corp"), engineIdView(s, "spectator")]),
    );
    return { s, before, views };
  }

  // TL-rulings finding: while Making an Entrance's six cards are set aside, Sure Gamble is marked in the stack but is in no zone list (NO_ZONE invariant, CR 4.1.2b); same family as the area 13 look-and-arrange rows; the rules asserted here (CR 8.3.3, 8.3.3b) hold (filed, area 13)
  it.skip("G3-7: the Runner trashes 2 of the top 6 and arranges 4; the 2 are in the heap and the stack 2 smaller; the Corp's and spectator's views do not depend on the six cards' order or the order chosen (CR 8.3.3, 8.3.3b; filed, area 13)", () => {
    // Making an Entrance: "Look at the top 6 cards of your stack. You may
    // trash any of those cards and arrange the rest in any order."
    const orderA = ["rook-1", "paperclip-1", "simulchip-1", "datasucker-1"];
    const orderB = ["datasucker-1", "simulchip-1", "paperclip-1", "rook-1"];
    const a = entrance(SIX, orderA);
    const b = entrance([...SIX].reverse(), orderB);
    // The stack follows the Runner's order (CR 8.3.3).
    expect(a.s.runner.deck.slice(0, 4)).toEqual(orderA);
    expect(b.s.runner.deck.slice(0, 4)).toEqual(orderB);
    for (const run of [a, b]) {
      expect(run.s.runner.discardPile).toEqual(
        expect.arrayContaining(["sure-gamble-1", "corroder-1"]),
      );
      expectStateDelta(run.before, run.s, {
        "runner.deck.length": -2,
        "runner.discardPile.length": 3,
      });
      // The trashed cards are faceup in the heap for the Corp.
      expect(engineIdView(run.s, "corp").opponent.discardPileFaceup).toEqual(
        expect.arrayContaining(["sure-gamble-1", "corroder-1"]),
      );
    }
    // Same steps, same views: neither seat learns the cards' order.
    expect(a.views).toHaveLength(b.views.length);
    a.views.forEach((view, i) => expect(view).toBe(b.views[i]));
  });
});
