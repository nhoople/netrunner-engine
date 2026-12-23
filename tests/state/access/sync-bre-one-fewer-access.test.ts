/**
 * SYNC BRE's second subroutine: one fewer access in each breach for the
 * rest of the run (CR 7.3.5, 7.3.5a, 7.3.5b).
 *
 * - SYNC BRE: "[subroutine] Trace[2]. If successful, whenever the Runner
 *   breaches a server for the remainder of this run, they access 1 fewer
 *   card."
 * - The Maker's Eye: "Run R&D. If successful, access 2 additional cards
 *   when you breach R&D."
 * - CR 7.3.5: "Before the Runner begins accessing cards during a breach of
 *   HQ or R&D, the random access limit for that breach is determined".
 *   CR 7.3.5a: "By default, the random access limit is 1." CR 7.3.5b: "access
 *   additional cards" increases it, here to 1 + 2 = 3. SYNC BRE takes one
 *   access off that breach, so 2 are left.
 *
 * The brief named SYNC BRE's "flipped side"; SYNC BRE is a piece of ice and
 * has no other side, so this follows its printed subroutine (CR 1.2.1).
 *
 * R&D's top cards are all Breaking News, so each access steals one. The
 * Runner has no link and boosts nothing, so both traces succeed
 * (CR 10.8.4). Every game is set up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  toRunnerAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SYNC_BRE = "sync-bre-1";

/**
 * Walk the run to its end with the passive step (access the first card
 * offered, steal, finish, continue, pass; the lone "breach" step).
 * Test-local: no shared helper answers the breach step on the way.
 */
function walkRun(s: GameState): GameState {
  const take = (action: Action) => {
    const result = applyAction(s, action);
    if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
    s = result.state;
  };
  for (let i = 0; i < 80 && s.run; i++) {
    if (s.pendingChoice) {
      const ids = s.pendingChoice.options.map((o) => o.id);
      if (ids.join() !== "breach") {
        throw new Error(`a choice opened: ${ids.join(", ")}`);
      }
      take({ type: "choose_option", optionId: "breach" });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "steal_agenda") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    take(next);
  }
  if (s.run) throw new Error("the run did not end");
  return s;
}

/**
 * Pass the windows of the run until the Corp may rez `iceId` (as the Runner
 * approaches it, CR 6.9.2b) and rez it, paying its cost.
 */
function rezOnApproach(s: GameState, iceId: string): GameState {
  for (let i = 0; i < 20; i++) {
    const legal = legalActions(s);
    const rezIce = legal.find(
      (a) => a.type === "rez_ice" && a.cardId === iceId,
    );
    const pass = legal.find((a) => a.type === "pass_window");
    const next = rezIce ?? pass;
    if (!next) break;
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(`${next.type}: ${result.error}`);
    s = result.state;
    if (rezIce) return s;
  }
  throw new Error(`${iceId} could not be rezzed (at ${s.timingKey})`);
}

/**
 * The Corp installs SYNC BRE on R&D (7 credits by the Runner's turn). The
 * Runner plays The Maker's Eye; the Corp rezzes SYNC BRE as the Runner
 * approaches it, or (`rezSyncBre` false) does not; the run goes on to its
 * end.
 */
function makersEyeRun(rezSyncBre: boolean): GameState {
  let s = newGame({
    hq: ["sync-bre"],
    rd: ["hedge-fund", ...Array(6).fill("breaking-news")],
    grip: ["the-makers-eye"],
  });
  s = corpInstall(s, SYNC_BRE, { ice: "rd" });
  s = endTurn(s);
  s = toRunnerAction(s);
  s = act(s, {
    type: "play_event",
    cardId: "the-makers-eye-1",
    serverId: "rd",
  });
  if (rezSyncBre) s = rezOnApproach(s, SYNC_BRE);
  s = walkRun(s);
  expect(s.cards[SYNC_BRE]!.rezzed).toBe(rezSyncBre);
  return s;
}

describe("SYNC BRE: the Runner accesses 1 fewer card when they breach R&D (CR 7.3.5)", () => {
  it("after SYNC BRE's second subroutine, The Maker's Eye's breach of R&D accesses 2 cards, not 3 (CR 7.3.5, 7.3.5b)", () => {
    const s = makersEyeRun(true);
    expect(s.runner.scoreArea).toHaveLength(2);
  });

  it("control: with SYNC BRE unrezzed, The Maker's Eye's breach of R&D accesses 3 cards (CR 7.3.5b)", () => {
    const s = makersEyeRun(false);
    expect(s.runner.scoreArea).toHaveLength(3);
  });
});
