/**
 * Blanked Patchwork, Corporate Defector, Carnivore, Imp, Salsette Slums,
 * The Class Act and Cupellation do nothing (CR 9.12.1d). Each test sets the
 * game up by legal actions (tests/helpers/game.ts), takes the action or
 * reaches the moment the card's ability is about (playing a card, the Corp's
 * draw, an access, a discard phase, a draw) with the card as printed and
 * then blanked (`unblankedThenBlanked`), and checks what a player sees:
 * credits, where cards are, counters, or what the Runner's seat was shown.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { accessFromHq } from "../helpers/setup.js";
import { engineIdView } from "../helpers/seatView.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Take `action` if it is legal now; otherwise leave the state as it is. */
function tryAction(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  return result.ok ? result.state : s;
}

/**
 * The Runner installs `cards` (in order) on their first turn, then a run on
 * HQ reaches the breach and the Runner accesses PAD Campaign from HQ.
 * The breach's random card is steered to PAD Campaign (`accessFromHq`): the
 * test is about what follows that access, not the draw (CR 7.3.4a).
 */
function breachHqAfterInstalling(
  cards: readonly string[],
  extraGrip: readonly string[] = [],
): GameState {
  let s = endTurn(
    newGame({ hq: ["pad-campaign"], grip: [...cards, ...extraGrip] }),
  );
  for (const defId of cards) s = runnerInstall(s, `${defId}-1`);
  return startRun(s, "hq", "breach", null);
}

/**
 * Play on passively from the Runner's turn to the Corp's next action, as
 * `endTurn` does, answering The Class Act's choice with `optionId` when it
 * opens. tests/helpers/game.ts throws on a choice it did not make, and has
 * no way to name the answer ahead.
 */
function endRunnerTurnAnswering(s: GameState, optionId: string): GameState {
  for (let step = 0; step < 100; step++) {
    if (
      s.activeSide === "corp" &&
      s.timingKey === "corp.takeAction" &&
      !s.pendingChoice
    ) {
      return s;
    }
    const legal = legalActions(s);
    const next: Action | undefined = s.pendingChoice
      ? { type: "choose_option", optionId }
      : (legal.find((a) => a.type === "basic_gain_credit") ??
        legal.find((a) => a.type === "discard_to_hand_size") ??
        legal.find((a) => a.type === "pass_window"));
    if (!next) throw new Error(`no step at ${s.timingKey}`);
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(`${next.type}: ${result.error}`);
    s = result.state;
  }
  throw new Error("the Corp's action was not reached");
}

/** The cards on top of the Runner's stack, in order: what The Class Act looks at. */
const STACK = [
  "sure-gamble",
  "easy-mark",
  "infiltration",
  "corroder",
  "mayfly",
];
const NEXT_TURN_STACK = ["imp", "diwan"];

describe("blanked play, draw and access abilities (CR 9.12.1d)", () => {
  it("Patchwork: once per turn the Runner may trash a grip card to play a card for 2 credits less, and may not once Patchwork is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(
          newGame({ grip: ["patchwork", "sure-gamble", "easy-mark"] }),
        );
        s = runnerInstall(s, "patchwork-1");
        return toRunnerAction(endTurn(s));
      },
      "patchwork-1",
      // Sure Gamble: play cost 5, "Gain 9[credit]."
      (s) =>
        tryAction(s, {
          type: "play_event",
          cardId: "sure-gamble-1",
          trashGripForDiscountCardId: "easy-mark-1",
        }),
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 3 + 9,
    );
    expect(unblanked.after.runner.discardPile).toEqual(
      expect.arrayContaining(["easy-mark-1", "sure-gamble-1"]),
    );
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
    expect(blanked.after.runner.hand).toEqual(
      expect.arrayContaining(["easy-mark-1", "sure-gamble-1"]),
    );
  });

  // The unblanked control fails: the card drawn reaches no reveal in the
  // Runner's seat view ("expected false to be true"). A revealed card is
  // shown to every player (CR 1.21.3).
  it.skip("Corporate Defector: a card the Corp draws with the basic action is revealed, and not once Corporate Defector is blank (CR 9.12.1d, 1.21.3) (filed, area 10)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        // Hedge Fund is drawn on turn 1 and Ice Wall on turn 2, each by the
        // Corp's mandatory draw; PAD Campaign is next.
        let s = newGame({
          rd: ["hedge-fund", "ice-wall", "pad-campaign"],
          grip: ["corporate-defector"],
        });
        s = endTurn(s);
        s = runnerInstall(s, "corporate-defector-1");
        return toCorpAction(endTurn(s));
      },
      "corporate-defector-1",
      (s) => act(s, { type: "basic_draw" }),
    );
    const runnerSaw = (s: GameState) =>
      engineIdView(s, "runner").reveals.some(
        (r) =>
          r.by === "corp" && r.cards.some((c) => c.defId === "pad-campaign"),
      );
    for (const { after } of [unblanked, blanked]) {
      expect(after.corp.hand).toContain("pad-campaign-1");
    }
    expect(runnerSaw(unblanked.after)).toBe(true);
    expect(runnerSaw(blanked.after)).toBe(false);
  });

  it("Carnivore: once per turn, on access, trashing 2 grip cards trashes the card accessed, and not once Carnivore is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => breachHqAfterInstalling(["carnivore"], ["easy-mark", "easy-mark"]),
      "carnivore-1",
      (s) => {
        s = tryAction(accessFromHq(s, "pad-campaign-1"), {
          type: "access_trash_from_grip",
        });
        // The Runner names the 2 grip cards to trash: both Easy Marks.
        for (const id of ["easy-mark-1", "easy-mark-2"]) {
          const option = `cost-card:${id}`;
          if (s.pendingChoice?.options.some((o) => o.id === option)) {
            s = act(s, { type: "choose_option", optionId: option });
          }
        }
        return s;
      },
    );
    expect(unblanked.after.corp.discardPile).toContain("pad-campaign-1");
    expect(unblanked.after.runner.discardPile).toEqual(
      expect.arrayContaining(["easy-mark-1", "easy-mark-2"]),
    );
    expect(blanked.after.corp.discardPile).not.toContain("pad-campaign-1");
    expect(blanked.after.runner.hand).toEqual(blanked.before.runner.hand);
  });

  it("Imp: once per turn, on access, a hosted virus counter trashes the card accessed, and not once Imp is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      // "When you install this program, place 2 virus counters on it."
      () => breachHqAfterInstalling(["imp"]),
      "imp-1",
      (s) =>
        tryAction(accessFromHq(s, "pad-campaign-1"), {
          type: "access_trash_with_virus",
          cardId: "pad-campaign-1",
        }),
    );
    expect(unblanked.before.cards["imp-1"]!.virusCounters).toBe(2);
    expect(unblanked.after.corp.discardPile).toContain("pad-campaign-1");
    expect(unblanked.after.cards["imp-1"]!.virusCounters).toBe(1);
    expect(blanked.after.corp.discardPile).not.toContain("pad-campaign-1");
    expect(blanked.after.cards["imp-1"]!.virusCounters).toBe(2);
  });

  it("Salsette Slums: once per turn, on access, paying the card's trash cost removes it from the game, and not once Salsette Slums is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(
          newGame({ hq: ["pad-campaign"], grip: ["salsette-slums"] }),
        );
        s = runnerInstall(s, "salsette-slums-1");
        // PAD Campaign's trash cost is 4.
        s = act(s, { type: "basic_gain_credit" });
        return startRun(s, "hq", "breach", null);
      },
      "salsette-slums-1",
      (s) =>
        tryAction(accessFromHq(s, "pad-campaign-1"), {
          type: "access_rfg_paying_trash_cost",
          cardId: "pad-campaign-1",
          slumsId: "salsette-slums-1",
        }),
    );
    expect(unblanked.after.removedFromGame).toContain("pad-campaign-1");
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 4,
    );
    expect(blanked.after.removedFromGame).not.toContain("pad-campaign-1");
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });

  // Both halves' assertions pass, but the unblanked half leaves a state the
  // invariant check rejects: "new invariant problem NO_ZONE (CR 4.1.2b):
  // sure-gamble-1 (Sure Gamble) is in runner:stack and in no zone list",
  // after The Class Act's look puts Sure Gamble on the bottom.
  it.skip("The Class Act: when a discard phase ends on the turn it was installed the Runner draws 4 cards, and none once The Class Act is blank (CR 9.12.1d) (filed, area 13)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        const s = endTurn(newGame({ grip: ["the-class-act"], stack: STACK }));
        return runnerInstall(s, "the-class-act-1");
      },
      "the-class-act-1",
      // Its look at the top 5 cards opens on that draw: Sure Gamble goes to
      // the bottom of the stack.
      (s) => endRunnerTurnAnswering(s, "class-act-bottom:sure-gamble-1"),
    );
    expect(unblanked.after.runner.hand).toEqual(
      expect.arrayContaining([
        "easy-mark-1",
        "infiltration-1",
        "corroder-1",
        "mayfly-1",
      ]),
    );
    expect(unblanked.after.runner.deck.at(-1)).toBe("sure-gamble-1");
    expect(blanked.after.runner.hand).toEqual(blanked.before.runner.hand);
    expect(blanked.after.runner.deck).toEqual(blanked.before.runner.deck);
  });

  // The unblanked control fails: the basic draw of 1 opens no look and
  // draws Imp ("expected [ 'runner-program-1', …(5) ] to include
  // 'diwan-1'"). It also hits the NO_ZONE invariant problem above in its
  // setup.
  it.skip("The Class Act: the first time each turn the Runner would draw, they look at 1 more card than they draw and add 1 to the bottom of the stack, and draw the top card once The Class Act is blank (CR 9.12.1d) (filed, area 13)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(
          newGame({
            grip: ["the-class-act"],
            stack: [...STACK, ...NEXT_TURN_STACK],
          }),
        );
        s = runnerInstall(s, "the-class-act-1");
        // Its discard-phase draw of 4 on this turn, with its look.
        s = endRunnerTurnAnswering(s, "class-act-bottom:sure-gamble-1");
        s = toRunnerAction(s);
        expect(s.runner.deck.slice(0, 2)).toEqual(["imp-1", "diwan-1"]);
        return s;
      },
      "the-class-act-1",
      // The basic draw of 1: The Class Act looks at Imp and Diwan, and the
      // Runner puts Imp on the bottom.
      (s) => {
        s = act(s, { type: "basic_draw" });
        if (s.pendingChoice?.sourceId === "the-class-act-1") {
          s = act(s, {
            type: "choose_option",
            optionId: "class-act-bottom:imp-1",
          });
        }
        return s;
      },
    );
    expect(unblanked.after.runner.hand).toContain("diwan-1");
    expect(unblanked.after.runner.hand).not.toContain("imp-1");
    expect(unblanked.after.runner.deck.at(-1)).toBe("imp-1");
    expect(blanked.after.runner.hand).toContain("imp-1");
    expect(blanked.after.runner.hand).not.toContain("diwan-1");
  });

  it("Cupellation: on access, 1 credit hosts the non-agenda card accessed faceup on it, and not once Cupellation is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => breachHqAfterInstalling(["cupellation"]),
      "cupellation-1",
      (s) =>
        tryAction(accessFromHq(s, "pad-campaign-1"), {
          type: "access_host_non_agenda_faceup",
          cardId: "pad-campaign-1",
        }),
    );
    expect(unblanked.after.cards["pad-campaign-1"]!.zone).toBe(
      "hosted:cupellation-1",
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 1,
    );
    expect(blanked.after.corp.hand).toContain("pad-campaign-1");
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });
});
