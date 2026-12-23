/**
 * A run's access bonus belongs to the run's own breach, not to another
 * breach during the run (CR 7.3.5, 7.3.5a, 7.3.5b, 6.7.4b).
 *
 * - The Maker's Eye: "Run R&D. If successful, access 2 additional cards
 *   when you breach R&D."
 * - Shiro: "[subroutine] You may pay 1[credit]. If you do not, the Runner
 *   breaches R&D. They cannot access cards in the root of R&D during that
 *   breach."
 * - CR 6.7.4: "If successful" means "After the run created this way becomes
 *   successful". CR 6.7.4b: the lingering effects it creates "apply to the
 *   breach permitted by the rules for this run (see rule 6.7.5)".
 * - CR 7.3.5: the random access limit is set before each breach of HQ or
 *   R&D; CR 7.3.5a: "By default, the random access limit is 1."; CR 7.3.5b:
 *   "access additional cards" increases it.
 *
 * So Shiro's breach of R&D, during the encounter, has a limit of 1, and the
 * run's own breach of R&D a limit of 3. R&D's top cards are all Breaking
 * News, so each access steals one. Every game is set up by legal actions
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

const SHIRO = "shiro-1";

interface Walked {
  s: GameState;
  /** The agendas stolen in each breach, in the order the breaches began. */
  stolenByBreach: string[][];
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
    const next = rezIce ?? legal.find((a) => a.type === "pass_window");
    if (!next) break;
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(`${next.type}: ${result.error}`);
    s = result.state;
    if (rezIce) return s;
  }
  throw new Error(`${iceId} could not be rezzed (at ${s.timingKey})`);
}

/**
 * Walk the run to its end with the passive step (access the first card
 * offered, steal, finish, continue, pass; the lone "breach" step). Shiro's
 * choices: the Corp keeps R&D's top cards in order, and pays 1 credit
 * (`corpPays`) or lets the Runner breach R&D. Records each breach's steals
 * from the events. Test-local: no shared helper splits a run's accesses by
 * breach.
 */
function walkRun(s: GameState, corpPays: boolean): Walked {
  const stolenByBreach: string[][] = [];
  const take = (action: Action) => {
    const result = applyAction(s, action);
    if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
    for (const e of result.events) {
      if (e.kind === "breach_server") stolenByBreach.push([]);
      if (e.kind === "steal_agenda") stolenByBreach.at(-1)?.push(e.card);
    }
    s = result.state;
  };
  for (let i = 0; i < 120 && s.run; i++) {
    const choice = s.pendingChoice;
    if (choice) {
      const ids = choice.options.map((o) => o.id);
      const option =
        ids.find((id) => id.startsWith("rd-arrange:")) ??
        (ids.includes("pay") ? (corpPays ? "pay" : "breach") : undefined) ??
        (ids.join() === "breach" ? "breach" : undefined);
      if (!option) throw new Error(`a choice opened: ${ids.join(", ")}`);
      take({ type: "choose_option", optionId: option });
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
  return { s, stolenByBreach };
}

/**
 * The Corp installs Shiro on R&D (7 credits by the Runner's turn). The
 * Runner plays The Maker's Eye; the Corp rezzes Shiro as the Runner
 * approaches it; the Runner breaks nothing.
 */
function makersEyeThroughShiro(corpPays: boolean): Walked {
  let s = newGame({
    hq: ["shiro"],
    rd: ["hedge-fund", ...Array(8).fill("breaking-news")],
    grip: ["the-makers-eye"],
  });
  s = corpInstall(s, SHIRO, { ice: "rd" });
  s = endTurn(s);
  s = toRunnerAction(s);
  s = act(s, {
    type: "play_event",
    cardId: "the-makers-eye-1",
    serverId: "rd",
  });
  s = rezOnApproach(s, SHIRO);
  return walkRun(s, corpPays);
}

describe("The Maker's Eye's additional accesses belong to the run's own breach of R&D (CR 7.3.5b, 6.7.4b)", () => {
  it("Shiro's breach of R&D during a Maker's Eye run accesses 1 card, and the run's own breach of R&D accesses 3 (CR 7.3.5a, 7.3.5b, 6.7.4b)", () => {
    const { s, stolenByBreach } = makersEyeThroughShiro(false);
    expect(stolenByBreach.map((b) => b.length)).toEqual([1, 3]);
    expect(s.runner.scoreArea).toHaveLength(4);
  });

  it("control: when the Corp pays for Shiro, the run's only breach of R&D accesses 3 cards (CR 7.3.5b)", () => {
    const { s, stolenByBreach } = makersEyeThroughShiro(true);
    expect(stolenByBreach.map((b) => b.length)).toEqual([3]);
    expect(s.runner.scoreArea).toHaveLength(3);
  });
});
