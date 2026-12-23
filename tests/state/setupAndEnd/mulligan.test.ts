/**
 * CR 1.6.6a opening mulligan — keep_starting_hand / mulligan, on a game set
 * up from two decks (`setupGame`, CR 1.6). Checked on state and events: each
 * decision records `choose_mulligan`, and each card a
 * mulligan moves records a `move_card`.
 */
import { describe, expect, it, beforeAll } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  createInitialState,
  queryLegality,
  setupGame,
  startingHandSizeFor,
} from "../../../src/index.js";
import type { Action } from "../../../src/state/types/actions.js";
import type { GameEvent } from "../../../src/state/types/events.js";
import type { GameState } from "../../../src/state/types/game.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) {
    throw new Error("Run `npm run fetch-cr` before tests.");
  }
  if (!cardsDataPresent()) throw new Error("Run `npm run fetch-cards`.");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function step(
  state: GameState,
  action: Action,
): { state: GameState; events: GameEvent[] } {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.cites)}`);
  return { state: r.state, events: r.events };
}

function must(state: GameState, action: Action): GameState {
  return step(state, action).state;
}

/** A game set up from two decks of one card each (CR 1.6). */
function game(runnerIdentity = "the-catalyst-convention-breaker"): GameState {
  return setupGame({
    corp: {
      identityId: "haas-bioroid-precision-design",
      cards: Array.from({ length: 44 }, (_, n) => ({
        id: `c-${n}`,
        defId: "hedge-fund",
      })),
    },
    runner: {
      identityId: runnerIdentity,
      cards: Array.from({ length: 45 }, (_, n) => ({
        id: `r-${n}`,
        defId: "sure-gamble",
      })),
    },
    random: () => 0.5,
  });
}

describe("CR 1.6.6a opening mulligan", () => {
  it("new game offers Corp only keep_starting_hand and mulligan; Runner has none", () => {
    const s = createInitialState();
    expect(s.timingKey).toBe("opening.corpMulligan");
    const view = queryLegality(s);
    expect(view.priority).toBe("corp");
    expect(view.legal.map((e) => e.action.type).sort()).toEqual([
      "keep_starting_hand",
      "mulligan",
    ]);
    for (const e of view.legal) {
      expect(e.actor).toBe("corp");
      expect(e.cites).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ number: "1.6.6a", id: "rule_mulligan" }),
        ]),
      );
    }
    expect(view.legal.some((e) => e.action.type === "pass_window")).toBe(false);
    expect(view.legal.some((e) => e.actor === "runner")).toBe(false);
  });

  it("Corp mulligan shuffles the hand back with moveCard, redraws startingHandSize, and keeps every card", () => {
    const s = game();
    const before = [...s.corp.hand, ...s.corp.deck].sort();
    const hand = [...s.corp.hand];
    expect(hand).toHaveLength(5);
    const { state: after, events } = step(s, { type: "mulligan" });
    expect(after.timingKey).toBe("opening.runnerMulligan");
    expect(events[0]).toEqual({
      kind: "choose_mulligan",
      side: "corp",
      take: true,
    });
    // Each card of the old hand goes back to R&D, then 5 are drawn.
    for (const id of hand) {
      expect(events).toContainEqual({
        kind: "move_card",
        card: id,
        from: "corp:hq",
        to: "corp:rd",
      });
    }
    expect(
      events.filter(
        (e) =>
          e.kind === "move_card" && e.from === "corp:rd" && e.to === "corp:hq",
      ),
    ).toHaveLength(5);
    expect(after.corp.hand.length).toBe(
      startingHandSizeFor(after.cards[after.corp.identityId]),
    );
    expect([...after.corp.hand, ...after.corp.deck].sort()).toEqual(before);
    for (const id of after.corp.hand) {
      expect(after.cards[id].zone).toBe("corp:hq");
      expect(after.cards[id].faceup).toBe(false);
    }
    for (const id of after.corp.deck) {
      expect(after.cards[id].zone).toBe("corp:rd");
    }
  });

  it("Corp is not offered a second mulligan; Runner then chooses", () => {
    let s = game();
    s = must(s, { type: "mulligan" });
    expect(s.timingKey).toBe("opening.runnerMulligan");
    const view = queryLegality(s);
    expect(view.priority).toBe("runner");
    expect(view.legal.map((e) => e.action.type).sort()).toEqual([
      "keep_starting_hand",
      "mulligan",
    ]);
    for (const e of view.legal) {
      expect(e.actor).toBe("runner");
    }
  });

  it("after Runner keeps, timingKey is corp.gainClicks and Corp is offered pass_window", () => {
    let s = game();
    s = must(s, { type: "keep_starting_hand" });
    const { state, events } = step(s, { type: "keep_starting_hand" });
    expect(events[0]).toEqual({
      kind: "choose_mulligan",
      side: "runner",
      take: false,
    });
    // Keeping moves no card.
    expect(events.some((e) => e.kind === "move_card")).toBe(false);
    expect(state.timingKey).toBe("corp.gainClicks");
    const view = queryLegality(state);
    expect(view.priority).toBe("corp");
    expect(view.legal.some((e) => e.action.type === "pass_window")).toBe(true);
  });

  it("identity with startingHandSize 9 draws and redraws 9", () => {
    let s = game("andromeda-dispossessed-ristie");
    expect(startingHandSizeFor(s.cards[s.runner.identityId])).toBe(9);
    expect(s.runner.hand.length).toBe(9);
    const before = [...s.runner.hand, ...s.runner.deck].sort();

    s = must(s, { type: "keep_starting_hand" }); // Corp keeps
    expect(s.timingKey).toBe("opening.runnerMulligan");
    const { state, events } = step(s, { type: "mulligan" });
    expect(events[0]).toEqual({
      kind: "choose_mulligan",
      side: "runner",
      take: true,
    });
    expect(state.runner.hand.length).toBe(9);
    expect([...state.runner.hand, ...state.runner.deck].sort()).toEqual(before);
  });

  it("Runner cannot mulligan while Corp is still choosing", () => {
    const s = game();
    expect(s.timingKey).toBe("opening.corpMulligan");
    const view = queryLegality(s);
    expect(view.legal.every((e) => e.actor === "corp")).toBe(true);
    // The mulligan taken now is the Corp's; the Runner chooses after.
    const { state, events } = step(s, { type: "mulligan" });
    expect(events[0]).toEqual({
      kind: "choose_mulligan",
      side: "corp",
      take: true,
    });
    expect(state.timingKey).toBe("opening.runnerMulligan");
    const runnerView = queryLegality(state);
    expect(runnerView.legal.every((e) => e.actor === "runner")).toBe(true);
  });

  it("the decisions are events that name no card, and the engine log is not part of a seat's view (CR 10.2.2a)", () => {
    let s = game();
    const corp = step(s, { type: "mulligan" });
    s = corp.state;
    const runner = step(s, { type: "keep_starting_hand" });
    const decisions = [...corp.events, ...runner.events].filter(
      (e) => e.kind === "choose_mulligan",
    );
    expect(decisions).toEqual([
      { kind: "choose_mulligan", side: "corp", take: true },
      { kind: "choose_mulligan", side: "runner", take: false },
    ]);
    // Hosts write their own log from what each seat may see.
    expect("log" in engineIdView(runner.state, "corp")).toBe(false);
  });
});
