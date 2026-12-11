/**
 * Breaching a remote with Full Immersion RecStudio: the cards installed on
 * it are accessed in the breach of its server (written from the rules, the
 * printed text and a recorded decision alone, TL-backfill-2).
 *
 * Full Immersion RecStudio: "Full Immersion RecStudio can host up to 2
 * assets and/or agendas. The trash cost of Full Immersion RecStudio is
 * increased by 3 for each card hosted on it."
 *
 * CR 7.4.1a: "Each card in the root of the breached server is a candidate."
 * CR 4.1.7c: "The location of a hosted object is its host card." The CR
 * does not say outright whether a card installed onto a root card is in the
 * root; the project recorded the decision (Nathaniel, 2026-12-06, plan
 * "cr-audit-standardization-program", decisions table) that "A Corp card
 * installed onto a root card (Full Immersion RecStudio) is "in the root"
 * for every area 8 check: breach candidates, ...". So both RecStudio and
 * the cards on it are candidates, and each is accessed as normal: CR 7.1.5,
 * the basic trash ability; CR 7.2.3, "If the accessed card is an agenda,
 * the Runner must steal it."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const STUDIO = "full-immersion-recstudio-1";
const PAD = "pad-campaign-1";
const SLEEPERS = "domestic-sleepers-1";

function take(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

function accessOffers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

/**
 * RecStudio rezzed in a new remote with PAD Campaign and Domestic Sleepers
 * installed on it, the Runner breaching that server.
 */
function breachingStudio(): GameState {
  let s = newGame({
    hq: ["full-immersion-recstudio", "pad-campaign", "domestic-sleepers"],
  });
  setZone(s, "corp:hq", [STUDIO, PAD, SLEEPERS]);
  setZone(s, "runner:grip", []);
  s = corpInstall(s, STUDIO, "new");
  s = rez(s, STUDIO);
  for (const card of [PAD, SLEEPERS]) {
    s = act(s, {
      type: "basic_install",
      cardId: card,
      destination: { kind: "host_card", hostId: STUDIO },
    });
  }
  s = startRun(s, serverOf(s, STUDIO), "breach", null);
  // Enough credits to pay a trash cost of 4 (not what this test is about).
  s.runner.credits = 10;
  return s;
}

describe("Cards installed on Full Immersion RecStudio are accessed in the breach of its server (CR 4.1.7c, 7.4.1a; decision 2026-12-06)", () => {
  it("the breach offers RecStudio and both cards installed on it", () => {
    const s = breachingStudio();
    expect(s.cards[PAD]?.hostId).toBe(STUDIO);
    expect(s.cards[SLEEPERS]?.hostId).toBe(STUDIO);
    expect(anyOrder(accessOffers(s))).toEqual(
      anyOrder([STUDIO, PAD, SLEEPERS]),
    );
  });

  it("the asset on RecStudio is accessed: the Runner may pay its trash cost of 4 to trash it (CR 7.1.5)", () => {
    let s = breachingStudio();
    s = take(s, { type: "access_card", cardId: PAD });
    expect(legalActions(s)).toContainEqual({
      type: "trash_accessed",
      cardId: PAD,
    });
    const before = snapshot(s);
    const after = take(s, { type: "trash_accessed", cardId: PAD });
    expect(after.corp.discardPile).toContain(PAD);
    expectStateDelta(before, after, { "runner.credits": -4 });
  });

  it("the agenda on RecStudio is accessed: the Runner steals it (CR 7.2.3)", () => {
    let s = breachingStudio();
    s = take(s, { type: "access_card", cardId: SLEEPERS });
    s = act(s, { type: "steal_agenda", cardId: SLEEPERS });
    expect(s.runner.scoreArea).toContain(SLEEPERS);
  });
});
