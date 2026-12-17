/**
 * Data Hound looks at the top X cards of the stack, trashes 1 and arranges
 * the rest, written from the CR and the printed text alone.
 *
 * Data Hound: "[subroutine] Trace[2]. If successful, look at the top X
 * cards of the stack, where X is equal to the amount by which your trace
 * strength exceeded the Runner's link strength. Trash 1 of those cards and
 * arrange the rest in any order."
 * Access to Globalsec: "+1[link]".
 *
 * - CR 10.8.2, 10.8.6c: "The Corp may spend credits to increase the trace
 *   strength"; the trace strength is the base trace strength plus the
 *   credits spent.
 * - CR 10.8.3, 10.8.4: the Runner's link strength is their link value plus
 *   the credits they spend; the trace succeeds when the trace strength
 *   exceeds it.
 * - CR 1.21.2: the Corp looks at the cards, so it sees their front faces.
 * - CR 1.19.1: the trashed card goes to the Runner's heap.
 *
 * The stack, top to bottom: Sure Gamble, Corroder, Datasucker, Daily Casts,
 * then the stack's default cards. The Runner's link is 0 unless Access to
 * Globalsec is installed, and the Runner spends nothing on link.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";
import { must } from "../../rulings/rulings-helpers.js";

const STACK = ["sure-gamble", "corroder", "datasucker", "daily-casts"];
const [GAMBLE, CORRODER, SUCKER, CASTS] = STACK.map((c) => `${c}-1`) as [
  string,
  string,
  string,
  string,
];

/**
 * Corp turn 1: Data Hound protecting HQ. Runner turn 1 (Access to
 * Globalsec installed first when `link`): a run on HQ, the Corp rezzes Data Hound,
 * and the Runner lets its subroutine fire. Returns at the trace, once the
 * subroutine has started it, or at the first choice it opens.
 */
function subroutineFires(link: boolean): GameState {
  let s = newGame({
    hq: ["data-hound"],
    grip: link ? ["access-to-globalsec"] : [],
    stack: STACK,
  });
  s = corpInstall(s, "data-hound-1", { ice: "hq" });
  s = endTurn(s);
  if (link) s = runnerInstall(s, "access-to-globalsec-1");
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["data-hound-1"] });
  for (let i = 0; i < 10 && !s.trace && !s.pendingChoice; i++) {
    s = must(s, { type: "pass_window" });
  }
  return s;
}

/**
 * The trace with the Corp spending `corp` credits and the Runner none.
 * Spending 0 is the same as being asked nothing, so only a spend of 1 or
 * more needs the offer.
 */
function trace(s: GameState, corp: number): GameState {
  const offered = legalActions(s).some(
    (a) => a.type === "boost_trace" && a.credits === corp,
  );
  if (corp > 0) {
    expect(
      offered,
      `the Corp is offered to spend ${corp} on the trace (CR 10.8.6c)`,
    ).toBe(true);
  }
  if (offered) s = must(s, { type: "boost_trace", credits: corp });
  for (let i = 0; i < 10 && s.trace; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "spend_link" && a.amount === 0) ??
      legal.find((a) => a.type === "resolve_trace") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) break;
    s = must(s, next);
  }
  return s;
}

/** The option of the open choice whose id names `cardId`, or the "as is" one. */
function optionFor(s: GameState, match: (id: string) => boolean): string {
  const option = s.pendingChoice?.options.find((o) => match(o.id));
  if (!option) {
    throw new Error(
      `no such option: ${s.pendingChoice?.options.map((o) => o.id).join(", ")}`,
    );
  }
  return option.id;
}

const trashOptionCards = (s: GameState, cards: readonly string[]) =>
  cards.filter((c) => s.pendingChoice?.options.some((o) => o.id.includes(c)));

describe("Data Hound: look at X cards, trash 1, arrange the rest (CR 10.8.4, 1.21.2)", () => {
  it.skip("the Corp spends 1 (trace 3 against link 0, X = 3): the Corp trashes Corroder of the top 3 and puts Datasucker first, so the stack is Datasucker, Sure Gamble, Daily Casts (CR 10.8.6c; filed, area 11)", () => {
    let s = trace(subroutineFires(false), 1);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(trashOptionCards(s, [GAMBLE, CORRODER, SUCKER, CASTS])).toEqual([
      GAMBLE,
      CORRODER,
      SUCKER,
    ]);
    s = must(s, {
      type: "choose_option",
      optionId: optionFor(s, (id) => id.includes(CORRODER)),
    });
    expect(s.cards[CORRODER]!.zone).toBe("runner:heap");
    s = must(s, {
      type: "choose_option",
      optionId: optionFor(s, (id) => id.includes(SUCKER)),
    });
    while (s.pendingChoice?.chooser === "corp") {
      // One card is left to place: it goes next.
      s = must(s, {
        type: "choose_option",
        optionId: s.pendingChoice.options[0]!.id,
      });
    }
    expect(s.runner.deck.slice(0, 3)).toEqual([SUCKER, GAMBLE, CASTS]);
    expect(s.runner.discardPile).toEqual([CORRODER]);
  });

  it.skip("the Corp spends 1 and trashes Sure Gamble, then leaves the rest as they are: the stack is Corroder, Datasucker, Daily Casts (CR 10.8.6c; filed, area 11)", () => {
    let s = trace(subroutineFires(false), 1);
    s = must(s, {
      type: "choose_option",
      optionId: optionFor(s, (id) => id.includes(GAMBLE)),
    });
    s = must(s, {
      type: "choose_option",
      optionId: optionFor(s, (id) => /as-is/.test(id)),
    });
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.deck.slice(0, 3)).toEqual([CORRODER, SUCKER, CASTS]);
    expect(s.runner.discardPile).toEqual([GAMBLE]);
  });

  it.skip("control: the Corp spends 0 against link 0 (X = 2): only Sure Gamble and Corroder are offered to trash (CR 4.1.2b, 8.3.3; filed, area 13)", () => {
    const s = trace(subroutineFires(false), 0);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(trashOptionCards(s, [GAMBLE, CORRODER, SUCKER, CASTS])).toEqual([
      GAMBLE,
      CORRODER,
    ]);
  });

  it.skip("control: the Corp spends 0 against link 1 from Access to Globalsec (X = 1): Sure Gamble alone is looked at and trashed, with no arrange choice (CR 4.1.2b, 8.3.3; filed, area 13)", () => {
    let s = trace(subroutineFires(true), 0);
    if (s.pendingChoice) {
      // A choice with only Sure Gamble to trash is the Corp's to make.
      expect(trashOptionCards(s, [GAMBLE, CORRODER, SUCKER, CASTS])).toEqual([
        GAMBLE,
      ]);
      expect(s.pendingChoice.options).toHaveLength(1);
      s = must(s, {
        type: "choose_option",
        optionId: s.pendingChoice.options[0]!.id,
      });
    }
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual([GAMBLE]);
    expect(s.runner.deck.slice(0, 3)).toEqual([CORRODER, SUCKER, CASTS]);
  });
});
