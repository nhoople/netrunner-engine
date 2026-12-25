/**
 * The bad publicity fund pays costs during a run (CR 10.6.2, 1.10.3c,
 * 1.16.1): the trash cost of an accessed card and the additional cost to
 * steal NAPD Contract. And two abilities pending as the Runner's turn begins,
 * in either order (CR 9.2.8d, 9.6.10, 10.9.1).
 *
 * Every position is played with the game builder (tests/helpers/game.ts): the
 * bad publicity comes from scoring Profiteering, and the Runner's credits from
 * their clicks and what they install.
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
import type { GameEvent } from "../../../src/state/types/events.js";
import { expectStateDelta } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import { ofKind } from "../../helpers/events.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  optionFor,
  runToAccess,
  runnerInstall,
  score,
  serverOf,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const PAD = "pad-campaign-1";
const NAPD = "napd-contract-1";
const DAILY = "daily-casts-1";
const PAWNSHOP = "aesops-pawnshop-1";
const CORRODER = "corroder-1";

/** The cards an action's events say were trashed, in order. */
const trashedIn = (events: readonly GameEvent[]) =>
  ofKind(events, "trash_card").map((e) => e.card);

/** Where an action's events say cards moved, in order. */
const movesIn = (events: readonly GameEvent[]) =>
  ofKind(events, "move_card").map(({ card, from, to }) => ({ card, from, to }));

/**
 * The Corp scores Profiteering, taking `badPublicity`, and installs `target`
 * alone in a remote with no ice. The Runner has 9 credits as their second turn
 * begins, spends some installing `spendOn`, and runs that remote; returns
 * where they have just accessed `target` (CR 7.2.2).
 */
function accessing(
  target: typeof PAD | typeof NAPD,
  badPublicity: 0 | 1 | 2,
  spendOn: "garrote-1" | "morning-star-1" | null,
): GameState {
  let s = newGame({
    hq: ["profiteering", "pad-campaign", "napd-contract"],
    grip: ["garrote", "morning-star"],
  });
  s = corpInstall(s, "profiteering-1", "new");
  s = advance(s, "profiteering-1");
  s = advance(s, "profiteering-1");
  s = toCorpAction(endTurn(s));
  s = advance(s, "profiteering-1");
  s = score(s, "profiteering-1");
  // "When you score this agenda, take up to 3 bad publicity."
  s = act(s, {
    type: "choose_option",
    optionId: `profiteering-${badPublicity}`,
  });
  s = endTurn(corpInstall(s, target, "new"));
  if (spendOn) s = runnerInstall(s, spendOn);
  s = runToAccess(s, serverOf(s, target), target);
  expect(s.corp.badPublicity ?? 0).toBe(badPublicity);
  return s;
}

describe("the bad publicity fund pays a trash cost (CR 10.6.2, 1.10.3c, 1.16.1)", () => {
  const trashPad: Action = { type: "trash_accessed", cardId: PAD };

  it("control: with 9 credits in the pool and no bad publicity, the Runner pays PAD Campaign's trash cost of 4 from the pool (CR 1.10.3c)", () => {
    const s = accessing(PAD, 0, null);
    expect(s.runner.credits).toBe(9);
    const { before, state: after, events } = takeListed(s, trashPad);
    expectStateDelta(before, after, {
      "runner.credits": -4,
      [`cards.${PAD}.zone`]: { to: "corp:archives" },
    });
    expect(trashedIn(events)).toEqual([PAD]);
  });

  it.skip("with 2 credits in the pool and 2 in the fund, the Runner may pay PAD Campaign's trash cost of 4 with all of them (filed, area 15, CR 10.6.2, 1.10.3c)", () => {
    const s = accessing(PAD, 2, "garrote-1");
    expect(s.runner.credits).toBe(2);
    expect(s.badPublicityFund).toBe(2);
    const { before, state: after, events } = takeListed(s, trashPad);
    expectStateDelta(before, after, {
      "runner.credits": { from: 2, to: 0 },
      badPublicityFund: { from: 2, to: 0 },
      [`cards.${PAD}.zone`]: { to: "corp:archives" },
    });
    expect(trashedIn(events)).toEqual([PAD]);
    expect(movesIn(events)).toEqual([
      { card: PAD, from: before.cards[PAD]!.zone, to: "corp:archives" },
    ]);
  });

  it("control: with 2 credits in the pool and 1 in the fund, the Runner cannot pay a trash cost of 4 (CR 1.16.1)", () => {
    const s = accessing(PAD, 1, "garrote-1");
    expect(s.runner.credits).toBe(2);
    expect(s.badPublicityFund).toBe(1);
    expect(legalActions(s)).not.toContainEqual(trashPad);
    expect(applyAction(s, trashPad).ok).toBe(false);
  });
});

describe("the bad publicity fund pays an additional cost to steal (CR 10.6.2, 1.10.3c, 1.16.1)", () => {
  const stealNapd: Action = { type: "steal_agenda", cardId: NAPD };

  it("control: with 9 credits in the pool and no bad publicity, the Runner steals NAPD Contract by paying 4 from the pool (CR 1.17.3d)", () => {
    const s = accessing(NAPD, 0, null);
    expect(s.runner.credits).toBe(9);
    const { before, state: after, events } = takeListed(s, stealNapd);
    expectStateDelta(before, after, { "runner.credits": -4 });
    expect(after.runner.scoreArea).toEqual([NAPD]);
    expect(events).toContainEqual({ kind: "steal_agenda", card: NAPD });
  });

  it.skip("with 2 credits in the pool and 2 in the fund, the Runner may steal NAPD Contract by paying 4 with all of them (filed, area 15, CR 10.6.2, 1.10.3c)", () => {
    const s = accessing(NAPD, 2, "garrote-1");
    expect(s.runner.credits).toBe(2);
    expect(s.badPublicityFund).toBe(2);
    const { before, state: after, events } = takeListed(s, stealNapd);
    expectStateDelta(before, after, {
      "runner.credits": { from: 2, to: 0 },
      badPublicityFund: { from: 2, to: 0 },
    });
    expect(after.runner.scoreArea).toEqual([NAPD]);
    expect(events).toContainEqual({ kind: "steal_agenda", card: NAPD });
    expect(trashedIn(events)).toEqual([]);
  });

  it("control: with 1 credit in the pool and 2 in the fund, the Runner cannot steal NAPD Contract (CR 1.16.1, 1.17.3d)", () => {
    const s = accessing(NAPD, 2, "morning-star-1");
    expect(s.runner.credits).toBe(1);
    expect(s.badPublicityFund).toBe(2);
    expect(legalActions(s)).not.toContainEqual(stealNapd);
    expect(applyAction(s, stealNapd).ok).toBe(false);
    // The run ends with the agenda still in its server.
    const end = walk(s, (x) => !x.run);
    expect(end.cards[NAPD]!.zone).toBe(s.cards[NAPD]!.zone);
    expect(end.runner.scoreArea).toEqual([]);
  });
});

describe("Daily Casts and Aesop's Pawnshop as the Runner's turn begins (CR 9.2.8d, 9.6.10, 10.9.1)", () => {
  /** The cards Aesop's Pawnshop offers to trash. */
  const pawnTargets = (s: GameState) =>
    anyOrder(s.pendingChoice!.options.map((o) => o.id.replace(/^aesop:/, "")));

  /**
   * Daily Casts is installed on the Runner's first turn and gives 2 credits
   * as each of the next three begins, so it holds its last 2. Corroder and
   * Aesop's Pawnshop are installed on the last of those turns. Returns where
   * the Runner's next turn begins, with both abilities pending.
   */
  function bothPending(): GameState {
    let s = newGame({ grip: ["daily-casts", "aesops-pawnshop", "corroder"] });
    s = runnerInstall(endTurn(s), DAILY);
    for (let turn = 0; turn < 3; turn++) s = endTurn(endTurn(s));
    s = runnerInstall(s, CORRODER);
    s = runnerInstall(s, PAWNSHOP);
    s = toTurnBeginChoice(endTurn(s), "runner");
    expect(s.cards[DAILY]!.hostedCredits).toBe(2);
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.label))).toEqual(
      anyOrder(["Daily Casts", "Aesop’s Pawnshop"]),
    );
    return s;
  }

  it("Daily Casts first: the Runner gains 2 and it is trashed empty before Aesop's Pawnshop resolves, which can trash Corroder but not Daily Casts (CR 9.2.8d, 10.9.1)", () => {
    const s = bothPending();
    const daily = takeListed(s, optionFor(s, "Daily Casts"));
    expectStateDelta(daily.before, daily.state, {
      "runner.credits": 2,
      [`cards.${DAILY}.zone`]: {
        from: "runner:installed",
        to: "runner:heap",
      },
    });
    expect(trashedIn(daily.events)).toEqual([DAILY]);
    expect(movesIn(daily.events)).toEqual([
      { card: DAILY, from: "runner:installed", to: "runner:heap" },
    ]);

    // Aesop's Pawnshop has not resolved yet: Corroder is still installed.
    expect(daily.state.cards[CORRODER]!.zone).toBe("runner:installed");
    // "You may trash 1 of your other installed cards."
    const choosing = takeOffer(daily.state);
    expect(pawnTargets(choosing)).toEqual([CORRODER]);
    const pawned = takeListed(choosing, {
      type: "choose_option",
      optionId: `aesop:${CORRODER}`,
    });
    expectStateDelta(pawned.before, pawned.state, {
      "runner.credits": 3,
      [`cards.${CORRODER}.zone`]: {
        from: "runner:installed",
        to: "runner:heap",
      },
    });
    expect(trashedIn(pawned.events)).toEqual([CORRODER]);
  });

  it("Aesop's Pawnshop first, trashing Daily Casts: the Runner gains 3 and never the 2 from Daily Casts (CR 9.6.10)", () => {
    const s = bothPending();
    const choosing = takeOffer(takeOffer(s, "Aesop’s Pawnshop"));
    expect(pawnTargets(choosing)).toEqual(anyOrder([CORRODER, DAILY]));
    const pawned = takeListed(choosing, {
      type: "choose_option",
      optionId: `aesop:${DAILY}`,
    });
    expectStateDelta(pawned.before, pawned.state, {
      "runner.credits": 3,
      [`cards.${DAILY}.zone`]: {
        from: "runner:installed",
        to: "runner:heap",
      },
    });
    expect(trashedIn(pawned.events)).toEqual([DAILY]);
    expect(movesIn(pawned.events)).toEqual([
      { card: DAILY, from: "runner:installed", to: "runner:heap" },
    ]);

    // No choice is left to make: play reaches the Runner's first action
    // with 3 credits more than the turn began with, not 5.
    const atAction = toRunnerAction(pawned.state);
    expect(atAction.runner.credits).toBe(s.runner.credits + 3);
    expect(atAction.cards[CORRODER]!.zone).toBe("runner:installed");
  });
});
