/**
 * Tyr's Hand's break interrupt does not tell the Runner what a facedown
 * card is (CR 10.2.2a). When the Runner breaks a subroutine on bioroid ice,
 * the engine opens a window for the Corp before the break when the
 * server's root holds a card that could prevent it. Before slice 7b it
 * opened only for a facedown Tyr's Hand the Corp could afford to rez, so
 * the window itself named the card. Now any facedown card in the root
 * opens it, the same way, and the Corp rezzes Tyr's Hand in it only when
 * it can.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  getPublicView,
  queryLegality,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { engineIdView } from "../../helpers/seatView.js";
import {
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.5");
});

function step(state: GameState, action: Action): GameState {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(`${state.timingKey}: ${result.error}`);
  return result.state;
}

/**
 * The Runner breaks Ichi 1.0's first subroutine on HQ, whose root holds
 * `rootDefId` facedown (or nothing). Returns the state just after.
 */
function breakIchi(rootDefId: string | null): GameState {
  const s = createInitialState();
  // The engine's default board marks Marjanah in the grip rezzed, which
  // no Runner card can be (CR 8.1.4f; area 16): undone here.
  for (const c of Object.values(s.cards)) {
    if (c.side === "runner") c.rezzed = false;
  }
  const ichi = putCard(s, "ichi-1-0", "server:hq:ice", { id: "ichi" });
  ichi.rezzed = true;
  ichi.faceup = true;
  if (rootDefId) putCard(s, rootDefId, "server:hq:root", { id: "root-card" });
  let t = startRunAt(playToRunnerAction(s), "hq", "encounter_ice", 0);
  t.corp.credits = 5;
  t = step(t, { type: "break_bioroid_subroutine", subIndex: 0 });
  return t;
}

describe("a bioroid break looks the same whatever facedown card is in the root (CR 10.2.2a)", () => {
  it("a facedown Tyr's Hand and a facedown Breaker Bay Grid give the Runner and a spectator the same view", () => {
    const tyr = breakIchi("tyrs-hand");
    const other = breakIchi("breaker-bay-grid");
    expect(tyr.pendingSubroutineBreak).toBeTruthy();
    expect(other.pendingSubroutineBreak).toBeTruthy();
    for (const viewer of ["runner", "spectator"] as const) {
      expect(getPublicView(other, viewer)).toEqual(getPublicView(tyr, viewer));
    }
  });

  it("with an empty root no window opens: the Runner already knows nothing there can prevent the break", () => {
    const empty = breakIchi(null);
    expect(empty.pendingSubroutineBreak ?? null).toBeNull();
    expect(empty.run?.encounter?.broken[0]).toBe(true);
  });

  it("at each pass, the priority holder and the Runner's legal actions are the same whatever the facedown card is (CR 9.2.9c, 10.2.2a)", () => {
    const runnerActs = (s: GameState) =>
      queryLegality(s)
        .legal.filter((e) => e.actor !== "corp")
        .map((e) => e.action);
    let tyr = breakIchi("tyrs-hand");
    let other = breakIchi("breaker-bay-grid");
    for (let pass = 0; pass < 2; pass += 1) {
      expect(queryLegality(other).priority).toBe(queryLegality(tyr).priority);
      expect(runnerActs(other)).toEqual(runnerActs(tyr));
      for (const viewer of ["runner", "spectator"] as const) {
        expect(getPublicView(other, viewer)).toEqual(
          getPublicView(tyr, viewer),
        );
      }
      if (pass === 0) {
        tyr = step(tyr, { type: "pass_window" });
        other = step(other, { type: "pass_window" });
      }
    }
  });

  it("every seat sees that the window is open, on which subroutine, and who holds priority (CR 10.2.3a, 9.2.9c)", () => {
    const t = breakIchi("tyrs-hand");
    for (const viewer of ["runner", "corp", "spectator"] as const) {
      expect(engineIdView(t, viewer).pendingSubroutineBreak).toEqual({
        iceId: "ichi",
        subIndex: 0,
        priorityHolder: "runner",
      });
    }
  });

  it("after the Runner passes, the Corp holds priority, and the views still match (CR 9.2.9c, 10.2.2a)", () => {
    const tyr = step(breakIchi("tyrs-hand"), { type: "pass_window" });
    const other = step(breakIchi("breaker-bay-grid"), { type: "pass_window" });
    expect(tyr.pendingSubroutineBreak?.priorityHolder).toBe("corp");
    for (const viewer of ["runner", "spectator"] as const) {
      expect(getPublicView(other, viewer)).toEqual(getPublicView(tyr, viewer));
    }
  });
});

describe("Tyr's Hand's break window gives both players priority (CR 9.2.9c)", () => {
  it("the Runner, the active player, gets priority first, and the Corp cannot rez until the Runner passes", () => {
    const t = breakIchi("tyrs-hand");
    expect(t.pendingSubroutineBreak?.priorityHolder).toBe("runner");
    expect(queryLegality(t).priority).toBe("runner");
    expect(applyAction(t, { type: "rez_asset", cardId: "root-card" }).ok).toBe(
      false,
    );
  });

  it("the Runner's pass gives the Corp priority instead of closing the window, so the Corp can still rez Tyr's Hand (CR 9.2.9c, 8.1.2b)", () => {
    let t = breakIchi("tyrs-hand");
    t = step(t, { type: "pass_window" });
    expect(t.pendingSubroutineBreak).toBeTruthy();
    expect(t.run?.encounter?.broken[0]).toBe(false);
    expect(queryLegality(t).priority).toBe("corp");
    t = step(t, { type: "rez_asset", cardId: "root-card" });
    expect(t.cards["root-card"]!.rezzed).toBe(true);
    expect(t.pendingSubroutineBreak).toBeTruthy();
  });

  it("the Corp passes after receiving priority from the Runner: the window closes and the subroutine is broken", () => {
    let t = breakIchi("breaker-bay-grid");
    t = step(t, { type: "pass_window" });
    t = step(t, { type: "pass_window" });
    expect(t.pendingSubroutineBreak ?? null).toBeNull();
    expect(t.run?.encounter?.broken[0]).toBe(true);
  });

  it("after the Corp rezzes Tyr's Hand it keeps priority; its pass gives the Runner priority, and the Runner's pass closes the window", () => {
    let t = breakIchi("tyrs-hand");
    t = step(t, { type: "pass_window" });
    t = step(t, { type: "rez_asset", cardId: "root-card" });
    expect(t.pendingSubroutineBreak?.priorityHolder).toBe("corp");
    t = step(t, { type: "pass_window" });
    expect(t.pendingSubroutineBreak?.priorityHolder).toBe("runner");
    expect(t.run?.encounter?.broken[0]).toBe(false);
    t = step(t, { type: "pass_window" });
    expect(t.pendingSubroutineBreak ?? null).toBeNull();
    expect(t.run?.encounter?.broken[0]).toBe(true);
  });

  it("the Corp rezzes Tyr's Hand and trashes it: the subroutine is not broken", () => {
    let t = breakIchi("tyrs-hand");
    t = step(t, { type: "pass_window" });
    t = step(t, { type: "rez_asset", cardId: "root-card" });
    const trash = queryLegality(t).legal.find(
      (e) =>
        e.action.type === "use_paid_ability" && e.action.cardId === "root-card",
    );
    expect(trash).toBeDefined();
    t = step(t, trash!.action);
    expect(t.pendingSubroutineBreak ?? null).toBeNull();
    expect(t.run?.encounter?.broken[0]).toBe(false);
  });
});
