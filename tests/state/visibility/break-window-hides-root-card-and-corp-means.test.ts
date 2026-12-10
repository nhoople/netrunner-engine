/**
 * TL-backfill-1, D3. A facedown card is hidden information (CR 10.2.2a,
 * 1.21.1): the Runner and a spectator may not learn what it is, nor whether
 * the Corp could afford to rez it. When the Runner breaks a subroutine on
 * bioroid ice, whether the break window opens and what the Runner and a
 * spectator see while it is open must therefore be the same when the
 * server's root holds an unrezzed Tyr's Hand as when it holds another
 * unrezzed card, and the same whether or not the Corp can pay Tyr's Hand's
 * rez cost (CR 10.2.2a, 10.2.2b).
 *
 * Each pair of games differs only in that hidden fact (the root card gets the
 * same id in both). The Corp's credits are open information, so in the
 * credits pair that one number is left out of the comparison.
 */
import { describe, expect, it } from "vitest";
import { applyAction, getPublicView } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import {
  corpInstall,
  newGame,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

const ROOT = "facedown-root";
const ELI = "eli-1-0-1";

/**
 * Turn 1: the Corp installs `rootDefId` (as `facedown-root`) in a new remote
 * and Eli 1.0 (bioroid) protecting it. On the Runner's turn the Corp has
 * `corpCredits` (set directly: how it got them is not what is tested), rezzes
 * Eli (3 credits) on approach, and the Runner encounters it.
 */
function atEliEncounter(rootDefId: string, corpCredits: number): GameState {
  let s = newGame({ hq: ["eli-1-0"] });
  putCard(s, rootDefId, "corp:hq", { id: ROOT });
  s = corpInstall(s, ROOT, "new");
  const server = serverOf(s, ROOT);
  s = corpInstall(s, ELI, { ice: server });
  s = toRunnerAction(s);
  s.corp.credits = corpCredits;
  return startRun(s, server, "encounter_ice", 0, { rez: [ELI] });
}

/** The Runner breaks Eli's first subroutine, then each player passes. */
const BREAK_THEN_PASSES: Action[] = [
  { type: "break_bioroid_subroutine", subIndex: 0 },
  { type: "pass_window" },
  { type: "pass_window" },
  { type: "pass_window" },
];

function withoutCorpCredits(view: PublicView): PublicView {
  const copy = structuredClone(view);
  const corpPool = view.viewer === "runner" ? copy.opponent : copy.self;
  (corpPool as { credits?: number }).credits = undefined;
  return copy;
}

/**
 * Take the same actions in both games and, before the first and after each,
 * expect the Runner's and a spectator's views to be the same.
 */
function expectSameViews(
  a: GameState,
  b: GameState,
  actions: readonly Action[],
  shape: (v: PublicView) => PublicView = (v) => v,
): void {
  const compare = (label: string) => {
    for (const viewer of ["runner", "spectator"] as Viewer[]) {
      expect(
        shape(getPublicView(b, viewer)),
        `${viewer}'s view ${label}`,
      ).toEqual(shape(getPublicView(a, viewer)));
    }
  };
  compare("before the break");
  for (const action of actions) {
    const ra = applyAction(a, action);
    const rb = applyAction(b, action);
    expect(ra.ok, `${action.type} in the first game`).toBe(true);
    expect(rb.ok, `${action.type} in the second game`).toBe(true);
    if (!ra.ok || !rb.ok) return;
    a = ra.state;
    b = rb.state;
    compare(`after ${action.type}`);
  }
}

describe("The bioroid break window shows the Runner nothing of the facedown root card (CR 10.2.2a)", () => {
  it("the Corp has Tyr's Hand's interrupt, so the window opens with Tyr's Hand in the root (CR 9.2.9)", () => {
    const s = atEliEncounter("tyrs-hand", 10);
    const r = applyAction(s, BREAK_THEN_PASSES[0]!);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(getPublicView(r.state, "runner").pendingSubroutineBreak).not.toBe(
        null,
      );
    }
  });

  it("the Runner and a spectator see the same with Tyr's Hand or PAD Campaign facedown in the root (CR 10.2.2a, 1.21.1)", () => {
    expectSameViews(
      atEliEncounter("tyrs-hand", 6),
      atEliEncounter("pad-campaign", 6),
      BREAK_THEN_PASSES,
    );
  });

  it("the Runner and a spectator see the same whether or not the Corp can pay to rez Tyr's Hand (CR 10.2.2a)", () => {
    // After Eli's 3: 7 credits in one game, 0 in the other (Tyr's Hand costs 1).
    expectSameViews(
      atEliEncounter("tyrs-hand", 10),
      atEliEncounter("tyrs-hand", 3),
      BREAK_THEN_PASSES,
      withoutCorpCredits,
    );
  });
});
