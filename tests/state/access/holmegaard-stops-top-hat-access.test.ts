/**
 * Holmegaard's "cannot access cards" holds against an ability that accesses
 * cards instead of breaching (CR 7.4.2, 9.9.11a).
 *
 * - Holmegaard: "[subroutine] Trace[4]. If successful, the Runner cannot
 *   access cards or breach the attacked server for the remainder of this
 *   run."
 * - Top Hat: "Whenever you make a successful run on R&D, instead of
 *   breaching R&D, you may choose 1 of the top 5 cards in R&D and access
 *   it."
 * - CR 7.4.2: "If at any time the Runner is prohibited from accessing an
 *   object, that object ceases to be a candidate. It cannot become a
 *   candidate as long as accessing it remains prohibited."
 * - CR 9.9.11a: "A replacement effect cannot apply without something to
 *   replace." Either way the Runner accesses nothing, and no breach of R&D
 *   happens after Top Hat's ability.
 *
 * R&D's top cards are all Breaking News, so any access steals one. The
 * Runner has no link and boosts nothing, and the trace strength is 4, so the
 * trace succeeds (CR 10.8.4). Every game is set up by legal actions
 * (tests/helpers/game.ts).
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
import type { Action, GameEvent, GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HOLMEGAARD = "holmegaard-1";
const TOP_HAT = "top-hat-1";

interface Walked {
  s: GameState;
  events: GameEvent[];
  /** Every card an `access_card` action offered on the way. */
  offered: string[];
}

/**
 * Walk the run to its end, keeping its events: the passive step each time
 * (steal, finish, continue, pass; the first card offered is accessed), and
 * at a choice, Top Hat's: its trigger first, then the top card of R&D.
 * Test-local: no shared helper walks a run through Top Hat's choice.
 */
function walkRun(s: GameState): Walked {
  const events: GameEvent[] = [];
  const offered: string[] = [];
  const take = (action: Action) => {
    const result = applyAction(s, action);
    if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
    events.push(...result.events);
    s = result.state;
  };
  for (let i = 0; i < 80 && s.run; i++) {
    const choice = s.pendingChoice;
    if (choice) {
      const option =
        choice.options.find((o) => o.label === "Top Hat") ??
        choice.options.find((o) => o.id.startsWith("top-hat-access:")) ??
        (choice.options.length === 1 ? choice.options[0] : undefined);
      if (!option) {
        throw new Error(
          `a choice opened: ${choice.options.map((o) => o.id).join(", ")}`,
        );
      }
      take({ type: "choose_option", optionId: option.id });
      continue;
    }
    const legal = legalActions(s);
    for (const a of legal) if (a.type === "access_card") offered.push(a.cardId);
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
  return { s, events, offered };
}

/**
 * The Corp installs Holmegaard on R&D (7 credits by the Runner's turn); the
 * Runner installs Top Hat and runs R&D. The Corp rezzes Holmegaard as the
 * Runner approaches it, or (`rezHolmegaard` false) does not.
 */
function topHatRun(rezHolmegaard: boolean): Walked {
  let s = newGame({
    hq: ["holmegaard"],
    rd: ["hedge-fund", ...Array(6).fill("breaking-news")],
    grip: ["top-hat"],
  });
  s = corpInstall(s, HOLMEGAARD, { ice: "rd" });
  s = endTurn(s);
  s = runnerInstall(s, TOP_HAT);
  // Rezzed ice is encountered (CR 6.9.2c); unrezzed ice is only approached.
  s = rezHolmegaard
    ? startRun(s, "rd", "encounter_ice", 0, { rez: [HOLMEGAARD] })
    : startRun(s, "rd", "approach_ice", 0);
  return walkRun(s);
}

describe("Holmegaard's prohibition holds against Top Hat's access instead of breaching (CR 7.4.2)", () => {
  it("after Holmegaard's trace succeeds, Top Hat's ability accesses no card from R&D and no breach of R&D follows (CR 7.4.2, 9.9.11a)", () => {
    const { s, events, offered } = topHatRun(true);
    expect(s.cards[HOLMEGAARD]!.rezzed).toBe(true);
    expect(s.runner.scoreArea).toEqual([]);
    expect(offered).toEqual([]);
    expect(events.filter((e) => e.kind === "access_card")).toEqual([]);
    expect(events.filter((e) => e.kind === "breach_server")).toEqual([]);
  });

  it("control: with Holmegaard unrezzed, Top Hat's ability accesses a card from the top of R&D and the Runner steals it", () => {
    const { s } = topHatRun(false);
    expect(s.cards[HOLMEGAARD]!.rezzed).toBe(false);
    expect(s.runner.scoreArea).toHaveLength(1);
    expect(s.cards[s.runner.scoreArea[0]!]!.defId).toBe("breaking-news");
  });
});
