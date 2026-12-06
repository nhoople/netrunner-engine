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
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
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

  it("the Corp passes with a card that is not Tyr's Hand, and the subroutine is broken", () => {
    let t = breakIchi("breaker-bay-grid");
    t = step(t, { type: "pass_window" });
    expect(t.pendingSubroutineBreak ?? null).toBeNull();
    expect(t.run?.encounter?.broken[0]).toBe(true);
  });

  it("the Corp may still rez a facedown Tyr's Hand in the window (CR 8.1.2b)", () => {
    let t = breakIchi("tyrs-hand");
    t = step(t, { type: "rez_asset", cardId: "root-card" });
    expect(t.cards["root-card"]!.rezzed).toBe(true);
    expect(t.pendingSubroutineBreak).toBeTruthy();
  });
});
