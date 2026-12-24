/**
 * TL-survivors-3a, pending choices: how many cards from HQ the Corp may and
 * must trash for Time Bomb's "sabotage 3".
 *
 * - CR 10.12.2: the Corp chooses which cards to trash from HQ, and the rest
 *   come from the top of R&D; all are trashed simultaneously. 10.12.2a: they
 *   enter Archives facedown.
 * - CR 10.12.3a: with fewer than N cards in R&D but at least N in HQ and R&D
 *   combined, the Corp must choose enough from HQ to make up N. 10.12.3b:
 *   with fewer than N combined, all of HQ and R&D is trashed.
 *
 * Time Bomb: "When you install this hardware, place 1 power counter on it.
 * When your turn begins, if there are 3 or more hosted power counters, trash
 * this hardware and sabotage 3. Otherwise, place 1 power counter on this
 * hardware." Installed on the Runner's turn 1 it sabotages on their turn 4.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";
import { snapshot } from "../../effects/kind-coverage.js";
import { drive, must } from "../../rulings/rulings-helpers.js";

const BOMB = "time-bomb-1";

const sabotageOpen = (s: GameState) =>
  s.activeSide === "runner" &&
  (legalActions(s).some((a) => a.type === "resolve_sabotage") ||
    !!s.pendingChoice);

/**
 * The start of the Runner's turn 4, where Time Bomb sabotages 3, with `hq`
 * cards in HQ (1 to 4) and `rd` in R&D, every one a Hedge Fund.
 */
function atSabotage(hq: number, rd: number): GameState {
  let s = newGame({
    rd: Array<string>(20).fill("hedge-fund"),
    grip: ["time-bomb"],
  });
  // R&D's size at the start: the Corp draws on turns 2, 3 and 4.
  setZone(s, "corp:rd", s.corp.deck.slice(0, rd + 3));
  s = endTurn(s);
  s = passRun(startRun(s, "archives", "initiation", null));
  s = runnerInstall(s, BOMB);
  for (let turn = 0; turn < 5; turn++) s = endTurn(s);
  expect(s.activeSide).toBe("corp");
  expect(s.runner.installed).toEqual([BOMB]);
  // The Corp's turn 4: 4 cards drawn, so play the ones too many.
  while (s.corp.hand.length > hq) s = play(s, s.corp.hand[0]!);
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, (x) => sabotageOpen(x) || x.timingKey === "runner.takeAction");
  return s;
}

/** The HQ cards the Corp may add to the sabotage now. */
function offered(s: GameState): string[] {
  expect(s.pendingChoice?.chooser).toBe("corp");
  return s.pendingChoice!.options.map((o) => o.id.replace(/^sabotage-hq:/, ""));
}

const isListed = (s: GameState, action: Action) =>
  legalActions(s).some((a) => JSON.stringify(a) === JSON.stringify(action));

function expectRefused(s: GameState, hqCardIds: string[]): void {
  const before = snapshot(s);
  const action: Action = { type: "resolve_sabotage", hqCardIds };
  expect(isListed(s, action), `${hqCardIds.join()} is offered`).toBe(false);
  expect(applyAction(s, action).ok, `${hqCardIds.join()}`).toBe(false);
  expect(s).toEqual(before);
}

/** Choose `ids` in HQ one at a time, then take the rest from R&D. */
function sabotage(s: GameState, ids: readonly string[]): GameState {
  const left = new Set(s.corp.hand);
  for (const id of ids) {
    // Each card not yet chosen is offered, and none twice (CR 10.12.2).
    expect(anyOrder(offered(s))).toEqual(anyOrder([...left]));
    s = must(s, { type: "choose_option", optionId: `sabotage-hq:${id}` });
    left.delete(id);
  }
  const rest: Action = { type: "resolve_sabotage", hqCardIds: [...ids] };
  if (isListed(s, rest)) s = must(s, rest);
  return s;
}

/** `hq` cards from HQ and the top `rd` of R&D, and nothing else, moved. */
function expectSabotaged(
  before: GameState,
  s: GameState,
  hq: readonly string[],
  rd: number,
): void {
  const fromRd = before.corp.deck.slice(0, rd);
  const trashed = [...hq, ...fromRd];
  expect(s.corp.hand).toEqual(
    before.corp.hand.filter((id) => !hq.includes(id)),
  );
  expect(s.corp.deck).toEqual(before.corp.deck.slice(rd));
  expect(anyOrder(s.corp.discardPile)).toEqual(
    anyOrder([...before.corp.discardPile, ...trashed]),
  );
  // Facedown (CR 10.12.2a): the Runner sees how many, not which.
  const seen = engineIdView(s, "runner").opponent;
  for (const id of trashed) {
    expect(s.cards[id]!.faceup, `${id} is facedown`).toBe(false);
    expect(seen.discardPileFaceup).not.toContain(id);
  }
  expect(seen.handCount).toBe(before.corp.hand.length - hq.length);
  expect(seen.deckCount).toBe(before.corp.deck.length - rd);
  expect(s.runner.installed).toEqual([]);
  expect(s.runner.discardPile).toContain(BOMB);
  // Play goes on to the Runner's first action, with all 4 clicks.
  for (let i = 0; i < 4 && s.timingKey !== "runner.takeAction"; i++) {
    s = must(s, { type: "pass_window" });
  }
  expect(s.timingKey).toBe("runner.takeAction");
  expect(s.runner.clicks).toBe(4);
}

describe("Time Bomb's sabotage 3: HQ 4 cards, R&D 10", () => {
  for (const n of [0, 1, 2, 3]) {
    it(`the Corp may trash ${n} from HQ and ${3 - n} from the top of R&D, facedown (CR 10.12.2, 10.12.2a)`, () => {
      const s = atSabotage(4, 10);
      expect(s.corp.hand).toHaveLength(4);
      expect(s.corp.deck).toHaveLength(10);
      expect(s.runner.discardPile).toContain(BOMB);
      const ids = s.corp.hand.slice(0, n);
      expectSabotaged(s, sabotage(s, ids), ids, 3 - n);
    });
  }

  it("the Corp may not trash 4 from HQ, nor name the same card twice (CR 10.12.1, 10.12.2)", () => {
    let s = atSabotage(4, 10);
    const [a, b, c, d] = s.corp.hand as [string, string, string, string];
    expectRefused(s, [a, b, c, d]);
    expectRefused(s, [a, a]);
    const before = s;
    s = must(s, { type: "choose_option", optionId: `sabotage-hq:${a}` });
    // The same card again is refused (it is no longer offered).
    expect(
      applyAction(s, { type: "choose_option", optionId: `sabotage-hq:${a}` })
        .ok,
    ).toBe(false);
    s = must(s, { type: "choose_option", optionId: `sabotage-hq:${b}` });
    s = must(s, { type: "choose_option", optionId: `sabotage-hq:${c}` });
    // After the third, no fourth card can be added.
    expect(
      applyAction(s, { type: "choose_option", optionId: `sabotage-hq:${d}` })
        .ok,
    ).toBe(false);
    const rest: Action = { type: "resolve_sabotage", hqCardIds: [a, b, c] };
    if (isListed(s, rest)) s = must(s, rest);
    expectSabotaged(before, s, [a, b, c], 0);
  });
});

describe("Time Bomb's sabotage 3 with few cards in HQ or R&D", () => {
  it("HQ 2, R&D 10: both cards in HQ may go with 1 from R&D, and no third card from HQ (CR 10.12.2)", () => {
    const s = atSabotage(2, 10);
    expect(s.corp.hand).toHaveLength(2);
    expect(s.corp.deck).toHaveLength(10);
    const [a, b] = s.corp.hand as [string, string];
    expect(anyOrder(offered(s))).toEqual(anyOrder([a, b]));
    expectRefused(s, [a, b, s.corp.deck[0]!]);
    expectSabotaged(s, sabotage(s, [a, b]), [a, b], 1);
  });

  it("R&D exactly 3: the Corp may still trash 0 from HQ, which empties R&D, and play goes on (CR 10.12.3a)", () => {
    const s = atSabotage(4, 3);
    expect(s.corp.hand).toHaveLength(4);
    expect(s.corp.deck).toHaveLength(3);
    const after = sabotage(s, []);
    expectSabotaged(s, after, [], 3);
    expect(after.corp.deck).toEqual([]);
    expect(after.done).toBe(false);
  });

  it("R&D 2, HQ 4: the Corp must trash at least 1 from HQ (CR 10.12.3a)", () => {
    const s = atSabotage(4, 2);
    expect(s.corp.hand).toHaveLength(4);
    expect(s.corp.deck).toHaveLength(2);
    expectRefused(s, []);
    const ids = s.corp.hand.slice(0, 1);
    expectSabotaged(s, sabotage(s, ids), ids, 2);
  });

  it("HQ 1, R&D 1: whatever the Corp does, both cards are trashed (CR 10.12.3b)", () => {
    const s = atSabotage(1, 1);
    expect(s.corp.hand).toHaveLength(1);
    expect(s.corp.deck).toHaveLength(1);
    const ids = s.corp.hand.slice();
    const moves = legalActions(s);
    expect(moves.length).toBeGreaterThan(0);
    for (const move of moves) {
      const after = must(s, move);
      expectSabotaged(s, after, ids, 1);
      expect(after.corp.hand).toEqual([]);
      expect(after.corp.deck).toEqual([]);
      expect(after.done).toBe(false);
    }
  });
});
